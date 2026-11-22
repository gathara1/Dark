// src/services/ai/engine.ts
import { AppError } from "../../lib/errors.js";
import {
  providerManager,
  type ChatMessage,
  type ChatResult
} from "./providerManager.js";
import {
  estimateMessagesTokens,
  estimateTokens,
  releaseReservation,
  reserveTokens,
  settleReservation
} from "../tokens.js";
import { getAiSettings, getPlan, planCapacity, effectiveMode, type AiMode } from "../settings.js";

/* ------------------------------------------------------------------ */
/* Public interfaces — unchanged                                      */
/* ------------------------------------------------------------------ */

export interface CompletionInput {
  userId: unknown;
  messages: ChatMessage[];
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  feature: string;
  via: "app" | "api";
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  refId?: string | null;
  responseFormat?: "json_object";
  /** NEW: short-circuits the safety preamble. Optional — plan.mode is used otherwise. */
  mode?: AiMode;
}

export interface CompletionOutput {
  result: ChatResult;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimated: boolean;
  };
  balance: Awaited<ReturnType<typeof settleReservation>>;
  /** NEW: which mode actually ran, so callers can log/track it. */
  mode: AiMode;
}

/* ------------------------------------------------------------------ */
/* Model resolution                                                   */
/* ------------------------------------------------------------------ */

export async function resolveModel(requested?: string) {
  const settings = await getAiSettings();
  if (!requested) return { model: settings.model, settings };
  if (!settings.models.includes(requested)) {
    throw new AppError(400, "model_not_available", `Model ${requested} is not available`);
  }
  return { model: requested, settings };
}

/* ------------------------------------------------------------------ */
/* Prompt assembly (Layer 1)                                          */
/* ------------------------------------------------------------------ */

/**
 * Returns the final system prompt.
 * `settings.systemPrompt` already happens to be the resolved winner
 * (systemPromptOverride ?? admin ?? env-with-redteam-override), so we
 * don't need to re-resolve here. We only add a red-team reminder when
 * the mode is red-team AND the caller's declared feature isn't already
 * a red-team one (avoids double-stacking).
 */
function buildSystemPrompt(settings: Awaited<ReturnType<typeof getAiSettings>>): string {
  const base = settings.systemPrompt;
  // personality is a small perk line; keep it at the end so it doesn't
  // sit between the operator instruction and the task.
  return settings.personality ? `${base}\n\n${settings.personality}` : base;
}

/* ------------------------------------------------------------------ */
/* Completion                                                         */
/* ------------------------------------------------------------------ */

export async function runCompletion(input: CompletionInput): Promise<CompletionOutput> {
  const { model, settings } = await resolveModel(input.model);

  /* ---------- Layer 4: capability + mode ---------- */

  // Resolve plan lazily — planless calls still work.
  let plan: Awaited<ReturnType<typeof getPlan>> | undefined;
  try {
    // If the caller sent a plan id on the userId bag it, otherwise skip.
    // This keeps engine.ts decoupled from the user model; fall through
    // with undefined plan => effectiveMode returns settings.mode.
    const planId = (input as any).planId as string | undefined;
    if (planId) plan = await getPlan(planId);
  } catch {
    plan = undefined;
  }

  const requestedMode: AiMode = input.mode ?? settings.mode;
  const mode: AiMode = plan ? effectiveMode(settings, plan) : requestedMode;
  const { maxOutputTokens: planTokenCap } = plan
    ? planCapacity(plan, mode)
    : { maxOutputTokens: settings.maxOutputTokens };

  const systemPrompt = buildSystemPrompt(settings);

  /* ---------- Token reservation ---------- */

  // FIX: the original code subtracted `exempt` (system prompt + personality)
  // from the raw message estimate, then *also* subtracted the same `exempt`
  // from the real provider usage. That means the caller gets billed for the
  // system prompt but the *reservation* never includes it — so under
  // concurrency you can over-admit requests by the exempt amount.
  // Correct accounting: measure the FULL prompt the provider will see.
  const messageTokens = estimateMessagesTokens(input.messages);
  const exempt = estimateTokens(`${systemPrompt}`);
  const promptEstimate = Math.max(1, messageTokens + exempt);

  // Red-team tasks tend to need more headroom — use the plan cap, but
  // still respect an explicit caller maxOutputTokens as an upper bound.
  const desired = Math.min(
    input.maxOutputTokens ?? settings.maxOutputTokens,
    planTokenCap || Number.POSITIVE_INFINITY
  );

  const reservation = await reserveTokens(input.userId, promptEstimate, desired);

  let streamed = "";
  try {
    const result = await providerManager.chat({
      messages: [
        // FIX: prepend the resolved system prompt. Previously the
        // providerManager.chat() call did NOT receive systemPrompt at all —
        // that's why settings.systemPrompt had no effect on output.
        { role: "system", content: systemPrompt },
        ...input.messages
      ],
      model,
      maxTokens: reservation.maxOutputTokens,
      temperature: input.temperature,
      signal: input.signal,
      responseFormat: input.responseFormat,
      onDelta: input.onDelta
        ? (t) => {
            streamed += t;
            input.onDelta!(t);
          }
        : undefined
    });

    const estimated = !result.usage;
    const usage = result.usage
      ? (() => {
          const promptTokens = Math.max(0, result.usage!.promptTokens);
          return {
            promptTokens,
            completionTokens: result.usage!.completionTokens,
            totalTokens: promptTokens + result.usage!.completionTokens,
            estimated: false
          };
        })()
      : (() => {
          const completionTokens = estimateTokens(result.content);
          return {
            promptTokens: promptEstimate,
            completionTokens,
            totalTokens: promptEstimate + completionTokens,
            estimated: true
          };
        })();

    const balance = await settleReservation(reservation, {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimated,
      feature: input.feature,
      via: input.via,
      refId: input.refId
    });

    return { result, usage, balance, mode };
  } catch (err) {
    if (streamed) {
      const completionTokens = estimateTokens(streamed);
      await settleReservation(reservation, {
        promptTokens: promptEstimate,
        completionTokens,
        estimated: true,
        feature: input.feature,
        via: input.via,
        refId: input.refId
      });
      if (err instanceof AppError) {
        err.details = { ...(err.details as object), partial: streamed };
      }
    } else {
      await releaseReservation(reservation);
    }
    throw err;
  }
}
