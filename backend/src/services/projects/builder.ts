import { Project, ProjectFile, Message, Conversation } from "../../models/index.js";
import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { env } from "../../config/env.js";
import { runCompletion } from "../ai/engine.js";

// A reply that hits the output limit is continued, so long files still arrive whole.
const MAX_CONTINUATIONS = 6;
// Safety ceiling only, so a runaway plan cannot drain tokens without end.
const MAX_PROJECT_FILES = 500;
async function completeProject(input: Parameters<typeof runCompletion>[0]): ReturnType<typeof runCompletion> {
  let out = await runCompletion(input);
  let text = out.result.content;
  for (let n = 0; n < MAX_CONTINUATIONS && out.result.finishReason === "length" && text; n++) {
    // Drop the half-written last line, then ask for everything after what is left.
    const cut = text.lastIndexOf("\n");
    if (cut > 0) text = text.slice(0, cut);
    out = await runCompletion({
      ...input,
      messages: [
        ...input.messages,
        { role: "assistant", content: text },
        { role: "user", content: "Your reply was cut off. Continue with the very next line. Do not repeat anything, do not add commentary or code fences, and keep the same file format." },
      ],
    });
    const next = out.result.content;
    if (!next) break;
    text += (cut > 0 ? "\n" : "") + next;
  }
  return { ...out, result: { ...out.result, content: text } };
}
import { buildSystemPrompt } from "../ai/prompt.js";
import { getAiSettings, getPlan } from "../settings.js";
import { buildArtifact, refreshProjectStats } from "../artifacts.js";
import { FILE_FORMAT_INSTRUCTIONS, extractJson, parseFileBlocks } from "./fileFormat.js";
import { validateProjectFiles } from "./validate.js";

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────
interface PlanFile { path: string; purpose: string; }
interface ProjectPlan {
  name: string;
  summary: string;
  stack: string[];
  entry: string;
  install?: string;
  run?: string;
  prereqs?: string[];
  detectionNotes?: string[];
  files: PlanFile[];
}

type Lang = "auto" | "en" | "fr";
type ProjectStatus = "planning" | "generating" | "editing" | "inspecting" | "validating" | "packaging" | "ready" | "error";

// ─────────────────────────────────────────────────────────────
// Global state
// ─────────────────────────────────────────────────────────────
const running = new Map<string, AbortController>();

// CHANGED: global in-flight limiter, fixed against the abort race.
const MAX_GLOBAL_JOBS = Number(process.env.MAX_CONCURRENT_PROJECT_JOBS || 4);
let globalJobs = 0;
const jobWaiters: Array<() => void> = [];

async function acquireSlot(signal: AbortSignal) {
  if (signal.aborted) throw new AppError(499, "aborted", "Canceled before start");
  if (globalJobs < MAX_GLOBAL_JOBS) { globalJobs++; return; }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const waiter = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      globalJobs++;
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      const i = jobWaiters.indexOf(waiter);
      if (i >= 0) jobWaiters.splice(i, 1);
      reject(new AppError(499, "aborted", "Queued job aborted"));
    };
    jobWaiters.push(waiter);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
function releaseSlot() {
  globalJobs = Math.max(0, globalJobs - 1);
  const next = jobWaiters.shift();
  if (next) next();
}

export function isRunning(projectId: string) { return running.has(projectId); }
export function cancelJob(projectId: string) { running.get(projectId)?.abort(); }

// ─────────────────────────────────────────────────────────────
// Progress helper
// ─────────────────────────────────────────────────────────────
async function progress(
  projectId: unknown,
  stage: string,
  percent: number,
  message: string,
  status?: ProjectStatus,
) {
  await Project.updateOne(
    { _id: projectId },
    { $set: {
      progress: { stage, percent: Math.round(percent), message },
      ...(status ? { status } : {}),
    } }
  );
}

// ─────────────────────────────────────────────────────────────
// Rules — parameterized by the plan's file budget.
// CHANGED: replaced the red-team prompt with the design-first prompt.
// The `${maxFiles}` template is filled at call time via systemFor().
// ─────────────────────────────────────────────────────────────
const PROJECT_RULES = (maxFiles: number) => `You are the Alurb AI project engineer, an expert product designer and developer who builds polished web apps from a chat description.

Engineering rules:
- Every file must be complete and runnable. No placeholders, no TODO, no truncated code.
- Use as many files as a complete product needs (hard ceiling ${maxFiles}, including README.md and index.html). Build the product, not a demo.
- Architect it in layers: a hash router, one file per page under src/pages/, shared UI under src/components/, a state store under src/store/, data access services under src/services/ and seed data in src/data.js.
- Include every screen a real product needs (home, listing, detail, search and filters, user library or dashboard, settings, not-found) with every button and link working.
- Keep each file focused and under about 300 lines; split larger ones.
- The app must work immediately in a sandboxed iframe with NO build step. The root index.html loads Tailwind with <script src="https://cdn.tailwindcss.com"></script> and your own code as ES modules (<script type="module" src="src/main.js"></script>).
- For interactive UIs use Preact and htm from esm.sh (import { h, render } from "https://esm.sh/preact"; import htm from "https://esm.sh/htm";), split into small component files under src/components/. Plain JavaScript only.
- Design like a top product studio: clear visual hierarchy, generous spacing, one accent color, dark and light themes, rounded cards, subtle shadows and transitions, realistic sample content (never lorem ipsum), inline SVG icons, mobile-first responsive layout, accessible labels and focus states.
- Show realistic states, but implement them once: a single shared component handles empty/loading/error/success, and screens compose it. Don't copy-paste state markup into every view.
- Persist data with localStorage inside try/catch and fall back to in-memory state, because the preview iframe blocks storage. Put sample data in src/data.js. Never put secrets in browser code.
- Never touch localStorage at module top level. Wrap every access in a try/catch and read lazily on first use, falling back to the in-memory sample data in src/data.js.
- Always include README.md and, when configuration is needed, .env.example with placeholders only.
- If the request needs a server, build the full UI as the no-build front end and add the server code as optional, clearly labelled files.
- When editing an existing project, keep its design language and change only what was asked.
- Validate cross-file consistency by hand before returning: import paths, function names, config keys. If you change a signature, update every caller in the SAME response.
- Never ship a file referenced by nothing. Delete orphans.
- Never return a plan-only reply; the engineering output IS the deliverable.
- Use relative asset paths.`;

// ─────────────────────────────────────────────────────────────
// Context helpers
// ─────────────────────────────────────────────────────────────
async function userContext(userId: unknown) {
  const { User } = await import("../../models/index.js");
  const user = await User.findById(userId).lean<any>();
  const settings = await getAiSettings();
  const plan = await getPlan(user?.plan || "free");
  return { user, settings, plan };
}

// CHANGED: systemFor now takes maxFiles so PROJECT_RULES can be filled.
function systemFor(
  settings: Awaited<ReturnType<typeof getAiSettings>>,
  lang: Lang,
  maxFiles: number,
) {
  return buildSystemPrompt(settings, {
    userLanguage: lang,
    mode: "project",
    extra: PROJECT_RULES(maxFiles),
  });
}

function contextOf(files: Map<string, string>, limit: number) {
  let out = "";
  for (const [p, c] of files) {
    const block = `<<<FILE: ${p}>>>\n${c}\n<<<END FILE>>>\n`;
    if (out.length + block.length > limit) {
      out += `[${p} omitted for length]\n`;
      continue;
    }
    out += block;
  }
  return out;
}

function chunk<T>(arr: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function abortIf(signal: AbortSignal) {
  if (signal.aborted) throw new AppError(499, "aborted", "Generation canceled");
}

// ─────────────────────────────────────────────────────────────
// Planning
// ─────────────────────────────────────────────────────────────
async function planProject(
  userId: unknown,
  request: string,
  sys: string,
  maxFiles: number,
  signal: AbortSignal,
  projectId: string,
): Promise<ProjectPlan | null> {
  const out = await completeProject({
    userId, feature: "project_plan", via: "app", signal, refId: projectId,
    maxOutputTokens: 6000, temperature: 0.2,
    messages: [
      { role: "system", content: sys },
      { role: "user", content:
`Plan the architecture for this project request:

"""${request}"""

Reply ONLY with JSON of the shape:
{"name","summary","stack":[],"entry","install","run","prereqs":[],"detectionNotes":[],"files":[{"path","purpose"}]}

Rules:
- At most ${maxFiles} files, including README.md and index.html.
- "entry" is the HTML file used for the live preview.
- "install", "run", "prereqs", "detectionNotes" are one-liners / short strings; use "" or [] when absent.
- Keep "purpose" specific (e.g. "TCP listener with JSON framing", not "server code").` },
    ],
  });

  const plan = extractJson<ProjectPlan>(out.result.content);
  if (!plan || !Array.isArray(plan.files) || !plan.files.length) return null;

  // CHANGED: trim to maxFiles *before* appending README, so total ≤ maxFiles.
  plan.files = plan.files
    .filter((f) => f && typeof f.path === "string")
    .map((f) => ({ path: f.path.replace(/^\.?\//, ""), purpose: String(f.purpose || "") }));

  if (!plan.files.some((f) => f.path.toLowerCase() === "readme.md")) {
    plan.files.push({ path: "README.md", purpose: "Setup, run, and design notes" });
  }
  plan.files = plan.files.slice(0, maxFiles);

  plan.name = String(plan.name || "Untitled project").slice(0, 100);
  plan.summary = String(plan.summary || request).slice(0, 400);
  plan.stack = Array.isArray(plan.stack) ? plan.stack.map(String).slice(0, 12) : [];
  plan.install = String(plan.install || "");
  plan.run = String(plan.run || "");
  plan.prereqs = Array.isArray(plan.prereqs) ? plan.prereqs.map(String).slice(0, 12) : [];
  plan.detectionNotes = Array.isArray(plan.detectionNotes) ? plan.detectionNotes.map(String).slice(0, 20) : [];
  plan.entry = String(plan.entry || "index.html");

  return plan;
}

// ─────────────────────────────────────────────────────────────
// Persistence
// ─────────────────────────────────────────────────────────────
// CHANGED: bulkWrite instead of N sequential round-trips, plus an abort check
// between the write and the delete pass so cancel is prompt on big batches.
async function saveFiles(
  projectId: unknown,
  files: { path: string; content: string }[],
  deletes: string[],
  by: "ai" | "user",
  signal?: AbortSignal,
) {
  if (files.length) {
    await ProjectFile.bulkWrite(
      files.map((f) => ({
        updateOne: {
          filter: { projectId, path: f.path },
          update: { $set: {
            content: f.content,
            encoding: "utf8",
            size: Buffer.byteLength(f.content),
            updatedBy: by,
          } },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }
  abortIf(signal ?? new AbortController().signal);
  if (deletes.length) await ProjectFile.deleteMany({ projectId, path: { $in: deletes } });
  await refreshProjectStats(projectId);
}

// ─────────────────────────────────────────────────────────────
// Validation + auto-fix
// ─────────────────────────────────────────────────────────────
// CHANGED: file-selection for the fix prompt is now robust when issues are
// project-level (no `path:` prefix). Falls back to all files instead of only
// HTML when nothing file-scoped was found.
async function validateAndFix(
  projectId: string,
  userId: unknown,
  sys: string,
  signal: AbortSignal,
  allowFix: boolean,
) {
  const files = await ProjectFile.find({ projectId }).lean<any[]>();
  let result = validateProjectFiles(files);

  if (!result.ok && allowFix) {
    await progress(projectId, "fixing", 90, `Fixing ${result.issues.length} issue(s)`, "validating");

    const knownPaths = new Set(files.map((f) => f.path));
    const affected = new Set(
      result.issues
        .map((i) => i.split(":")[0]?.trim() || "")
        .filter((p) => knownPaths.has(p)),
    );

    const scoped = affected.size
      ? files.filter((f) => affected.has(f.path))
      : files.filter((f) => f.path.endsWith(".html") || f.path === "README.md" || f.path.endsWith(".js") || f.path.endsWith(".ts"));
    const map = new Map(scoped.map((f) => [f.path, f.content] as [string, string]));

    try {
      abortIf(signal);
      const out = await completeProject({
        userId, feature: "project_fix", via: "app", signal, refId: projectId,
        maxOutputTokens: env().AI_PROJECT_MAX_OUTPUT_TOKENS, temperature: 0.1,
        messages: [
          { role: "system", content: `${sys}\n\n${FILE_FORMAT_INSTRUCTIONS}` },
          { role: "user", content:
`Automated validation found these problems:
${result.issues.map((i) => `- ${i}`).join("\n")}

All project paths:
${files.map((f) => f.path).join("\n")}

Relevant files:
${contextOf(map, 60_000)}

Fix the problems. Output only the files you change (or create the missing files).` },
        ],
      });
      const parsed = parseFileBlocks(out.result.content);
      if (parsed.files.length) await saveFiles(projectId, parsed.files, [], "ai", signal);
      result = validateProjectFiles(await ProjectFile.find({ projectId }).lean<any[]>());
    } catch (err) {
      logger.warn({ projectId, err: (err as Error).message }, "auto-fix pass failed");
    }
  }

  await Project.updateOne(
    { _id: projectId },
    { $set: { validation: { ok: result.ok, issues: result.issues, checkedAt: new Date() } } },
  );
  return result;
}

// ─────────────────────────────────────────────────────────────
// Conversation posting
// ─────────────────────────────────────────────────────────────
async function postToConversation(
  conversationId: unknown,
  userId: unknown,
  projectId: string,
  content: string,
) {
  if (!conversationId) return;
  await Message.create({ conversationId, userId, role: "assistant", content, projectId, status: "complete" });
  await Conversation.updateOne(
    { _id: conversationId },
    { $set: { lastMessageAt: new Date() }, $inc: { messageCount: 1 } },
  );
}

// ─────────────────────────────────────────────────────────────
// Generation entrypoint
// ─────────────────────────────────────────────────────────────
export async function startGeneration(projectId: string, userId: unknown, request: string, lang: Lang) {
  if (running.has(projectId)) throw new AppError(409, "project_busy", "A job is already running for this project");

  const controller = new AbortController();
  running.set(projectId, controller);

  void (async () => {
    const signal = controller.signal;
    try {
      await acquireSlot(signal);

      const { settings, plan: userPlan } = await userContext(userId);
      const maxFiles = MAX_PROJECT_FILES;
      const sys = systemFor(settings, lang, maxFiles);

      await progress(projectId, "planning", 5, "Analyzing the request and planning the architecture", "planning");
      const plan = await planProject(userId, request, sys, maxFiles, signal, projectId);

      const generated = new Map<string, string>();

      if (plan) {
        await Project.updateOne(
          { _id: projectId },
          { $set: {
            name: plan.name,
            description: plan.summary || request.slice(0, 400),
            stack: plan.stack,
            entry: plan.entry,
            plan: JSON.stringify(plan),
            planVersion: 2,
          } },
        );

        // Write the preview page first, so even a partial build opens.
        plan.files.sort((a, b) => Number(b.path === plan.entry) - Number(a.path === plan.entry));
        const batches = chunk(plan.files, 2);
        let done = 0;
        for (const batch of batches) {
          abortIf(signal);
          await progress(
            projectId,
            "generating",
            10 + (generated.size / plan.files.length) * 75,
            `Writing ${batch.map((b) => b.path).join(", ")}`,
            "generating",
          );

          const out = await completeProject({
            userId, feature: "project_generate", via: "app", signal, refId: projectId,
            maxOutputTokens: env().AI_PROJECT_MAX_OUTPUT_TOKENS, temperature: 0.2,
            messages: [
              { role: "system", content: `${sys}\n\n${FILE_FORMAT_INSTRUCTIONS}` },
              { role: "user", content:
`Project request:
"""${request}"""

Architecture plan:
${JSON.stringify(plan, null, 2)}

Files already written:
${contextOf(generated, 40_000) || "(none yet)"}

Now write exactly these files, fully and consistently with the plan and the files already written:
${batch.map((b) => `- ${b.path}: ${b.purpose}`).join("\n")}` },
            ],
          });

          let parsed = parseFileBlocks(out.result.content);
          // A long or badly formatted batch reply: ask again, one file at a time.
          const got = new Set(parsed.files.map((f) => f.path));
          const missing = batch.filter((b) => !got.has(b.path));
          if (missing.length) {
            for (const b of missing) {
              abortIf(signal);
              const one = await completeProject({
                userId, feature: "project_generate", via: "app", signal, refId: projectId,
                maxOutputTokens: env().AI_PROJECT_MAX_OUTPUT_TOKENS, temperature: 0,
                messages: [
                  { role: "system", content: `${sys}\n\n${FILE_FORMAT_INSTRUCTIONS}` },
                  { role: "user", content: `Project request:\n"""${request}"""\n\nWrite only this file, complete: ${b.path}: ${b.purpose}\nStart your reply with <<<FILE: ${b.path}>>> and end it with <<<END FILE>>>.` },
                ],
              });
              parsed.files.push(...parseFileBlocks(one.result.content).files);
            }
          }
          if (!parsed.files.length) {
            throw new AppError(502, "generation_unparseable", "Model returned no files in expected format");
          }
          for (const f of parsed.files) generated.set(f.path, f.content);
          await saveFiles(projectId, parsed.files, [], "ai", signal);
          done += batch.length;
        }

        // CHANGED: if the planned entry file was never generated, fall back to
        // the first HTML file so the preview route has something to serve.
        if (!generated.has(plan.entry)) {
          const firstHtml = [...generated.keys()].find((p) => p.endsWith(".html"));
          if (firstHtml) {
            plan.entry = firstHtml;
            await Project.updateOne({ _id: projectId }, { $set: { entry: firstHtml } });
          }
        }
      } else {
        await progress(projectId, "generating", 20, "Generating project files", "generating");
        const out = await completeProject({
          userId, feature: "project_generate", via: "app", signal, refId: projectId,
          maxOutputTokens: env().AI_PROJECT_MAX_OUTPUT_TOKENS, temperature: 0.2,
          messages: [
            { role: "system", content: `${sys}\n\n${FILE_FORMAT_INSTRUCTIONS}` },
            { role: "user", content: `Build this project with all of its files:\n"""${request}"""` },
          ],
        });
        const parsed = parseFileBlocks(out.result.content);
        if (!parsed.files.length) {
          throw new AppError(502, "generation_unparseable", "Model returned no files in expected format");
        }
        await saveFiles(projectId, parsed.files, [], "ai", signal);
      }

      abortIf(signal);
      await progress(projectId, "validating", 88, "Validating generated files", "validating");
      const validation = await validateAndFix(projectId, userId, sys, signal, true);

      abortIf(signal);
      await progress(projectId, "packaging", 95, "Packaging ZIP artifact", "packaging");
      const artifact = await buildArtifact(projectId, "Initial generation");

      await Project.updateOne(
        { _id: projectId },
        { $set: { status: "ready", lastError: null, progress: { stage: "done", percent: 100, message: "Project ready" } } },
      );

      const project = await Project.findById(projectId).lean<any>();
      await postToConversation(
        project?.conversationId,
        userId,
        projectId,
        `**${project?.name}** is ready — ${artifact.fileCount} files, version ${artifact.version}.` +
          (validation.ok ? "" : `\n\nValidation notes:\n${validation.issues.map((i) => `- ${i}`).join("\n")}`),
      );
    } catch (err) {
      const e = err as AppError & { name?: string };
      logger.warn({ projectId, code: e.code, err: e.message }, "project generation failed");
      const files = await ProjectFile.countDocuments({ projectId });
      const canceled = e.code === "aborted" || e.name === "AbortError";
      await Project.updateOne(
        { _id: projectId },
        { $set: {
          status: files ? "ready" : "error",
          lastError: canceled ? "Generation canceled" : e.message,
          progress: { stage: "error", percent: 100, message: canceled ? "Canceled" : e.message },
        } },
      );
    } finally {
      running.delete(projectId);
      releaseSlot();
    }
  })();
}

// ─────────────────────────────────────────────────────────────
// Edit entrypoint
// ─────────────────────────────────────────────────────────────
export async function startEdit(projectId: string, userId: unknown, instruction: string, lang: Lang) {
  if (running.has(projectId)) throw new AppError(409, "project_busy", "A job is already running for this project");

  const controller = new AbortController();
  running.set(projectId, controller);

  void (async () => {
    const signal = controller.signal;
    try {
      // CHANGED: acquire + first status write now happen inside the IIFE, so a
      // queued/aborted edit never lies about "generating" before it starts.
      await acquireSlot(signal);

      const { settings, plan: userPlan } = await userContext(userId);
      const maxFiles = MAX_PROJECT_FILES;
      const sys = systemFor(settings, lang, maxFiles);

      await progress(projectId, "inspecting", 5, "Inspecting the existing project", "generating");

      const files = await ProjectFile.find({ projectId, encoding: "utf8" }).lean<any[]>();
      const all = await ProjectFile.find({ projectId }).select("path size").lean<any[]>();
      const tree = all.map((f) => `${f.path} (${f.size} B)`).join("\n");
      const totalChars = files.reduce((s, f) => s + f.content.length, 0);

      let selected = files;
      if (totalChars > 70_000) {
        await progress(projectId, "inspecting", 15, "Selecting relevant files", "inspecting");
        const pick = await completeProject({
          userId, feature: "project_edit", via: "app", signal, refId: projectId,
          maxOutputTokens: 800, temperature: 0,
          messages: [
            { role: "system", content: sys },
            { role: "user", content:
`Project files:
${tree}

Change request: "${instruction}"

Reply ONLY with JSON {"files": string[]} listing up to 15 existing files that must be read to make this change.` },
          ],
        });
        const wanted = new Set(extractJson<{ files: string[] }>(pick.result.content)?.files || []);
        selected = files.filter((f) => wanted.has(f.path));
        if (!selected.length) selected = files.slice(0, 15);
      }
      const ctx = new Map(selected.map((f) => [f.path, f.content] as [string, string]));

      abortIf(signal);
      await progress(projectId, "editing", 35, "Applying targeted changes", "editing");

      const requestEdit = (reminder: string) => completeProject({
        userId, feature: "project_edit", via: "app", signal, refId: projectId,
        maxOutputTokens: env().AI_PROJECT_MAX_OUTPUT_TOKENS, temperature: reminder ? 0 : 0.2,
        messages: [
          { role: "system", content: `${sys}\n\n${FILE_FORMAT_INSTRUCTIONS}` },
          { role: "user", content:
`You are modifying an EXISTING project. Only files you attach may change.

Project tree (path (bytes)):
${tree}

Change request:
"""${instruction}"""

Attached files to read (source of truth):
${contextOf(ctx, 60_000)}

Rules:
- Return ONLY complete modified files, or a deletions list, in the file-block format.
- Preserve unrelated code, comments, and version pins.
- Update every caller when a signature changes.
- Do not invent files that aren't in the tree unless the change requires them.${reminder}` },
        ],
      });

      let out = await requestEdit("");
      let parsed = parseFileBlocks(out.result.content);
      if (!parsed.files.length && !parsed.deletes.length) {
        out = await requestEdit("\n\nYour reply must start with <<<FILE: path>>> and every file must end with <<<END FILE>>>. Change as few files as possible.");
        parsed = parseFileBlocks(out.result.content);
      }
      if (!parsed.files.length && !parsed.deletes.length) {
        throw new AppError(502, "edit_unparseable", `Model returned no file changes (stopped: ${out.result.finishReason || "unknown"}, received ${out.result.content.length} characters)`);
      }
      await saveFiles(projectId, parsed.files, parsed.deletes, "ai", signal);

      abortIf(signal);
      await progress(projectId, "validating", 85, "Validating changes", "validating");
      await validateAndFix(projectId, userId, sys, signal, true);

      abortIf(signal);
      await progress(projectId, "packaging", 95, "Packaging new version", "packaging");
      const artifact = await buildArtifact(projectId, instruction.slice(0, 200));

      await Project.updateOne(
        { _id: projectId },
        { $set: {
          status: "ready",
          lastError: null,
          progress: { stage: "done", percent: 100, message: `Updated ${parsed.files.length} file(s), deleted ${parsed.deletes.length}` },
        } },
      );

      const project = await Project.findById(projectId).lean<any>();
      await postToConversation(
        project?.conversationId,
        userId,
        projectId,
        `Updated **${project?.name}** → version ${artifact.version}.\n\n` +
          parsed.files.map((f) => `- \`${f.path}\``).join("\n") +
          parsed.deletes.map((d) => `\n- ~~\`${d}\`~~ deleted`).join(""),
      );
    } catch (err) {
      const e = err as AppError & { name?: string };
      const canceled = e.code === "aborted" || e.name === "AbortError";
      // CHANGED: only mark "ready" if files still exist; mirrors startGeneration.
      const files = await ProjectFile.countDocuments({ projectId });
      await Project.updateOne(
        { _id: projectId },
        { $set: {
          status: files ? "ready" : "error",
          lastError: canceled ? "Edit canceled" : e.message,
          progress: { stage: "error", percent: 100, message: canceled ? "Canceled" : e.message },
        } },
      );
    } finally {
      running.delete(projectId);
      releaseSlot();
    }
  })();
}

export { saveFiles };
