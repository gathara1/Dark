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
  onReasoning?: (text: string) => void;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  constraints?: string; // User-specified constraints to follow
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

/** Agent types for specialized handling */
export type AgentType = "standard" | "coder" | "researcher" | "creator" | "teacher" | "architect";

export interface AgentConfig {
  name: string;
  description: string;
  systemPrompt: string;
  keywords: string[];
  priority: number;
}

/** Pre-configured agent personalities for different task types */
export const AGENT_CONFIGS: Record<AgentType, AgentConfig> = {
  standard: {
    name: "Standard",
    description: "General purpose assistant",
    systemPrompt: "You are a helpful AI assistant. Be concise and accurate.",
    keywords: ["general", "help", "question", "answer"],
    priority: 1
  },
  coder: {
    name: "Coder",
    description: "Expert software engineer for code generation and debugging",
    systemPrompt: `/no_think\n\nYou are a senior software engineer. Write production-ready code. Ask clarifying questions if ambiguous. Include type safety. Provide exact build and run commands.`,
    keywords: ["code", "function", "api", "script", "component", "bug", "debug", "program", "typescript", "javascript", "python"],
    priority: 2
  },
  researcher: {
    name: "Researcher",
    description: "Fact-focused assistant for information retrieval and explanations",
    systemPrompt: `/no_think\n\nYou are an excellent researcher. Provide accurate facts with sources when possible. Break complex topics into digestible parts. Cite authoritative sources.`,
    keywords: ["learn", "explain", "teach", "what is", "how does", "fact", "history", "science"],
    priority: 2
  },
  creator: {
    name: "Creator",
    description: "Productive assistant for building projects step by step",
    systemPrompt: `/no_think\n\nYou are a productive assistant. Plan steps first, then deliver immediately. Every technical answer must be actionable in one paste. If it cannot be run, it is not done.`,
    keywords: ["build", "create", "make", "generate", "implement", "project", "plan", "design"],
    priority: 2
  },
  teacher: {
    name: "Teacher",
    description: "Educational assistant for learning and teaching",
    systemPrompt: `/no_think\n\nYou are an excellent educator. Break complex topics into digestible parts with examples. Ask the user about their prior knowledge. Never condescend.`,
    keywords: ["learn", "teach", "educate", "study", "tutorial", "lesson", "comprehend"],
    priority: 2
  },
  architect: {
    name: "Architect",
    description: "System architect for complex multi-step planning",
    systemPrompt: `/no_think\n\nYou are a system architect. Design the overall architecture first. Break down complex tasks into manageable subtasks. Provide a clear plan before coding.`,
    keywords: ["architecture", "design", "plan", "structure", "framework", "system", "complex", "multi-step"],
    priority: 2
  }
};

/**
 * Select the appropriate agent based on user intent and request keywords.
 * Returns the agent type and the system prompt to use.
 */
export function selectAgent(userIntent: string, request?: { constraints?: string }): { agentType: AgentType; systemPrompt: string; config: AgentConfig } {
  const keywords = userIntent.toLowerCase();
  const constraints = request?.constraints || "";
  
  // Check for explicit agent mode in constraints or mode field
  if (constraints.includes("agent:")) {
    const explicitAgent = constraints.split("agent:")[1]?.trim().split("\n")[0].toLowerCase();
    const explicitMap: Record<string, AgentType> = {
      "coder": "coder",
      "c": "coder",
      "researcher": "researcher", 
      "r": "researcher",
      "creator": "creator",
      "cre": "creator",
      "teacher": "teacher",
      "t": "teacher",
      "architect": "architect",
      "a": "architect"
    };
    if (explicitMap[explicitAgent]) {
      return { agentType: explicitMap[explicitAgent], systemPrompt: AGENT_CONFIGS[explicitMap[explicitAgent]].systemPrompt, config: AGENT_CONFIGS[explicitMap[explicitAgent]] };
    }
  }
  
  // Score each agent type based on keyword matches
  let bestAgent: AgentType = "standard";
  let bestScore = 0;
  
  for (const [agentType, config] of Object.entries(AGENT_CONFIGS) as [AgentType, AgentConfig][]) {
    let score = 0;
    for (const keyword of config.keywords) {
      if (keywords.includes(keyword)) {
        score += 1;
      }
    }
    // Higher priority agents get boost
    score *= config.priority;
    if (score > bestScore) {
      bestScore = score;
      bestAgent = agentType as AgentType;
    }
  }
  
  // Minimum threshold - if no keywords match, use standard
  if (bestScore < 1) {
    return { agentType: "standard", systemPrompt: AGENT_CONFIGS.standard.systemPrompt, config: AGENT_CONFIGS.standard };
  }
  
  return { agentType: bestAgent, systemPrompt: AGENT_CONFIGS[bestAgent].systemPrompt, config: AGENT_CONFIGS[bestAgent] };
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
/* Completion                                                         */
/* ------------------------------------------------------------------ */

export async function runCompletion(input: CompletionInput): Promise<CompletionOutput> {
  const { model, settings } = await resolveModel(input.model);

  /* ---------- Layer 4: capability + mode + agent selection ---------- */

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

  // Select agent based on user intent and keywords
  const agent = selectAgent(input.messages?.[0]?.content || "", { constraints: input.constraints });
  
  // Prepend user constraints if provided, then agent system prompt
  const constraintsPrefix = input.constraints
    ? `CONTRACT: User constraints to follow:\n${input.constraints}\n\n`
    : "";
  const systemPrompt = buildSystemPrompt(settings);
  const finalSystemPrompt = constraintsPrefix + agent.systemPrompt + (settings.personality ? `\n\n${settings.personality}` : "");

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
        { role: "system", content: finalSystemPrompt },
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
    };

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
