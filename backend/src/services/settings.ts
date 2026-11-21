import { env } from "../config/env.js";
import { providerConfig } from "../config/provider.js";
import { AdminSetting } from "../models/index.js";
import { applyOverrides, basePlans, type PlanDefinition, type PlanId, type PlanOverrides } from "../config/plans.js";

export interface AiSettings {
  displayName: string;
  personality: string;
  systemPrompt: string;
  welcomeMessage: string;
  welcomeMessageFr: string;
  welcomeSubtitle: { en: string; fr: string };
  suggestions: { en: string[]; fr: string[] };
  defaultLanguage: "auto" | "en" | "fr";
  provider: string;
  model: string;
  models: string[];
  capabilities: { vision: boolean; audio: boolean; tools: boolean };
  maxOutputTokens: number;
}

const legacyBrand = /obsydia\s*ai/gi;
const legacyName = /obsydia/gi;

function rebrandText(value: string) {
  return value.replace(legacyBrand, "Alurb AI").replace(legacyName, "Alurb");
}

export function envAiSettings(): AiSettings {
  const e = env();
  const pc = providerConfig();
  return {
    displayName: process.env.APP_DISPLAY_NAME?.trim() || "Alurb",
    personality: e.AI_PERSONALITY,
    systemPrompt: rebrandText(e.AI_SYSTEM_PROMPT),
    welcomeMessage: rebrandText(e.AI_WELCOME_MESSAGE || "Welcome to Alurb AI. What would you like to create today?"),
    welcomeMessageFr: "Bienvenue sur Alurb AI. Que souhaitez-vous créer aujourd'hui ?",
    welcomeSubtitle: { en: "Think. Create. Build. Deploy.", fr: "Pensez. Créez. Construisez. Déployez." },
    suggestions: {
      en: [
        "build: Build a responsive portfolio website with a dark theme",
        "Explain how JWT authentication works with an example",
        "Find the bug in my JavaScript function",
        "Plan a REST API for a task manager with Express and MongoDB"
      ],
      fr: [
        "build: Crée un site portfolio responsive au thème sombre",
        "Explique le fonctionnement de l'authentification JWT avec un exemple",
        "Trouve le bug dans ma fonction JavaScript",
        "Planifie une API REST de gestion de tâches avec Express et MongoDB"
      ]
    },
    defaultLanguage: e.AI_DEFAULT_LANGUAGE,
    provider: pc.name,
    model: pc.model,
    models: pc.models,
    capabilities: { ...pc.capabilities },
    maxOutputTokens: e.AI_MAX_OUTPUT_TOKENS
  };
}

const cache = new Map<string, { value: unknown; at: number }>();
const TTL = 5000;

async function readSetting<T>(key: string): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T | null;
  const doc = await AdminSetting.findOne({ key }).lean<any>();
  const value = doc ? (doc.value as T) : null;
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function writeSetting(key: string, value: unknown, userId?: unknown) {
  await AdminSetting.updateOne({ key }, { $set: { value, updatedBy: userId ?? null } }, { upsert: true });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}

/** One-time-safe startup migration for legacy branding stored in admin settings. */
export async function migrateLegacyAiBranding() {
  const doc = await AdminSetting.findOne({ key: "ai" });
  if (!doc || !doc.value || typeof doc.value !== "object") return;
  const current = doc.value as Record<string, unknown>;
  let changed = false;
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      const updated = rebrandText(value);
      if (updated !== value) changed = true;
      return updated;
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    }
    return value;
  };
  const updated = visit(current) as Record<string, unknown>;
  if (changed) {
    doc.value = updated;
    doc.markModified("value");
    await doc.save();
    clearSettingsCache();
  }
}

export async function getAiSettings(): Promise<AiSettings> {
  const base = envAiSettings();
  const raw = (await readSetting<Partial<AiSettings> & { modelsProvider?: string }>("ai")) || {};
  const overrides: Record<string, unknown> = { ...raw };
  delete overrides.provider;
  delete overrides.modelsProvider;
  if (raw.modelsProvider !== base.provider) {
    delete overrides.model;
    delete overrides.models;
    delete overrides.capabilities;
    delete overrides.maxOutputTokens;
  }
  const merged: AiSettings = { ...base };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined || v === null || v === "") continue;
    (merged as any)[k] = k === "capabilities" || k === "welcomeSubtitle" || k === "suggestions" ? { ...(base as any)[k], ...(v as object) } : v;
  }
  // Keep the assistant identity and welcome copy aligned with the environment branding.
  merged.displayName = process.env.APP_DISPLAY_NAME?.trim() || "Alurb";
  merged.welcomeMessage = rebrandText(merged.welcomeMessage || "Welcome to Alurb AI. What would you like to create today?");
  merged.welcomeMessageFr = rebrandText(merged.welcomeMessageFr || "Bienvenue sur Alurb AI. Que souhaitez-vous créer aujourd'hui?");
  if (!merged.models.includes(merged.model)) merged.models = [merged.model, ...merged.models];
  return merged;
}

export async function getAiOverrides() {
  return (await readSetting<Partial<AiSettings>>("ai")) || {};
}

export async function getPlans(): Promise<Record<PlanId, PlanDefinition>> {
  const overrides = await readSetting<PlanOverrides>("plans");
  return applyOverrides(basePlans(), overrides || undefined);
}

export async function getPlan(id: string): Promise<PlanDefinition> {
  const plans = await getPlans();
  return plans[(id as PlanId) in plans ? (id as PlanId) : "free"];
}

export async function getPlanOverrides() {
  return (await readSetting<PlanOverrides>("plans")) || {};
}
