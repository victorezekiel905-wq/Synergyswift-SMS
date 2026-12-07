/**
 * The one door to AI for the whole platform (phase 14p). Every feature asks for
 * JSON that matches a zod schema, so the app never scrapes free text.
 *
 * Providers, tried in order until one answers: Google Gemini (GEMINI_API_KEY,
 * GEMINI_MODEL, GEMINI_MODEL_PRO), then up to six extra OpenAI-compatible
 * services (Groq, OpenRouter, Mistral, Cerebras, GitHub Models, Together...):
 * AI_EXTRA_<n>_NAME, _URL (the API base, e.g. https://api.groq.com/openai/v1),
 * _KEY, _MODEL and optionally _MODEL_PRO, for n = 1..6. Groq and OpenRouter
 * also work from just their key (GROQ_API_KEY, OPENROUTER_API_KEY; spelling
 * and case are forgiven, e.g. Grog_API, Openrouter_Api), with GROQ_MODEL /
 * OPENROUTER_MODEL to change the model. Then Claude (ANTHROPIC_API_KEY) if set. When one is busy, out of free quota, refuses its
 * key or sends a broken answer, the next takes over. AI_ROTATE=1 spreads
 * requests across them instead of always starting with the first.
 *
 * Each request is counted in ai_usage against the school (and person) the
 * request is for, and refused once the school has used its monthly allowance
 * (tenant_settings.ai_monthly_limit, else AI_MONTHLY_LIMIT, else 3,000).
 * AI tools are for teachers and school staff. Students use only the study
 * helper (when the school switches it on), and parents nothing except having
 * their messages translated for the school. While the study helper is on, 30%
 * of the allowance is kept for it; the rest is split evenly across the
 * school's staff so the shares fit inside it. School
 * admins and the principal are not held to a share (they draft for the whole
 * school, e.g. principal's comments); scheduled jobs count only against the
 * school's total.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { currentRequest } from "./request-actor";

/** "gemini", "anthropic", or an extra provider's name. */
export type AiProvider = string;
export type AiTurn = { role: "user" | "model"; text: string };
export type AiFile = { mimeType: string; base64: string };

/** Something to tell the person plainly (not set up, busy, allowance used, broken answer). */
export class AiUnavailable extends Error {
  constructor(message: string, readonly status = 503) { super(message); }
}
/** The model would not write this (safety filters). */
export class AiDeclined extends Error {}

const usable = (k: string | undefined) => Boolean(k?.trim() && !k.includes("replace"));

/**
 * An extra OpenAI-compatible service. `vision` is the model that reads photos (scanned scripts); `pdf` when it
 * also reads PDFs; `maxImages` / `visionMaxTokens` are the service's limits for such requests.
 */
export type ExtraProvider = { name: string; url: string; key: string; model: string; modelBest?: string;
  vision?: string; pdf?: boolean; maxImages?: number; visionMaxTokens?: number };

type Known = { name: string; url: string; model: string; keys: string[]; modelKey: string;
  vision: string; visionKey: string; pdf?: boolean; maxImages?: number; visionMaxTokens?: number };
/** Services that need only a key. Setting names are matched ignoring case, "_" and the Groq/Grog slip. */
const KNOWN: Known[] = [
  // OpenAI (OPENAI_API_KEY): tried straight after Gemini. OPENAI_MODEL changes the model. It reads photos and PDFs.
  { name: "openai", url: "https://api.openai.com/v1", model: "gpt-4.1-mini", keys: ["OPENAIAPIKEY", "OPENAIKEY", "OPENAIAPI"], modelKey: "OPENAI_MODEL",
    vision: "gpt-4.1-mini", visionKey: "OPENAI_VISION_MODEL", pdf: true },
  // Groq retired its Llama 3.x models on 16 August 2026; gpt-oss-120b is its suggested replacement. Photos go to its
  // vision model (at most 5 per request).
  { name: "groq", url: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", keys: ["GROQAPIKEY", "GROQAPI", "GROQKEY", "GROGAPIKEY", "GROGAPI", "GROGKEY"], modelKey: "GROQ_MODEL",
    vision: "meta-llama/llama-4-scout-17b-16e-instruct", visionKey: "GROQ_VISION_MODEL", maxImages: 5, visionMaxTokens: 8192 },
  // openrouter/free sends each request to one of OpenRouter's free models that can do what it needs (JSON, photos).
  { name: "openrouter", url: "https://openrouter.ai/api/v1", model: "openrouter/free", keys: ["OPENROUTERAPIKEY", "OPENROUTERAPI", "OPENROUTERKEY"], modelKey: "OPENROUTER_MODEL",
    vision: "openrouter/free", visionKey: "OPENROUTER_VISION_MODEL", pdf: true }
];

/** Whether this service can be sent these files (photos, and PDFs only where it reads them). */
export function readsFiles(p: ExtraProvider, files: AiFile[]): boolean {
  if (!p.vision) return false;
  const pdfs = files.filter(f => f.mimeType === "application/pdf").length;
  if (pdfs && !p.pdf) return false;
  return !p.maxImages || files.length - pdfs <= p.maxImages;
}
function knownProviders(taken: ExtraProvider[]): ExtraProvider[] {
  const byShape = new Map<string, string>();
  for (const [k, v] of Object.entries(process.env)) if (v?.trim()) byShape.set(k.toUpperCase().replace(/[^A-Z0-9]/g, ""), v.trim());
  const out: ExtraProvider[] = [];
  for (const s of KNOWN) {
    if (taken.some(p => p.url.startsWith(s.url))) continue;   // already set up with the numbered settings
    const key = s.keys.map(k => byShape.get(k)).find(usable);
    if (key) out.push({ name: s.name, url: s.url, key, model: process.env[s.modelKey]?.trim() || s.model,
      vision: process.env[s.visionKey]?.trim() || s.vision, pdf: s.pdf, maxImages: s.maxImages, visionMaxTokens: s.visionMaxTokens });
  }
  return out;
}

export function extraProviders(): ExtraProvider[] {
  const out: ExtraProvider[] = [];
  for (let i = 1; i <= 6; i++) {
    const env = (k: string) => process.env[`AI_EXTRA_${i}_${k}`]?.trim() || "";
    const url = env("URL"), key = env("KEY"), model = env("MODEL");
    if (!/^https:\/\//.test(url) || !usable(key) || !model) continue;
    const name = env("NAME").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30) || `extra${i}`;
    // AI_EXTRA_n_VISION_MODEL: a model of that service that reads photos (left out: it is not sent scanned pages).
    out.push({ name, url: url.replace(/\/+$/, ""), key, model, modelBest: env("MODEL_PRO") || undefined, vision: env("VISION_MODEL") || undefined });
  }
  return [...out, ...knownProviders(out)];
}
type Slot = { kind: "gemini" } | { kind: "anthropic" } | { kind: "openai"; p: ExtraProvider };
const slotName = (x: Slot) => (x.kind === "openai" ? x.p.name : x.kind);
/** Every configured provider, in the order they are tried. */
export function providerChain(): Slot[] {
  const chain: Slot[] = [];
  if (usable(process.env.GEMINI_API_KEY)) chain.push({ kind: "gemini" });
  for (const p of extraProviders()) chain.push({ kind: "openai", p });
  if (usable(process.env.ANTHROPIC_API_KEY)) chain.push({ kind: "anthropic" });
  return chain;
}
export function aiProvider(): AiProvider | null {
  const first = providerChain()[0];
  return first ? slotName(first) : null;
}
export const aiConfigured = () => aiProvider() !== null;
let turn = 0;

/** Whether this school may use AI: the server has a key and the school has the AI module. */
export function aiAllowed(ctx: { tenant: { modules?: Record<string, boolean> | null } }): boolean {
  return aiConfigured() && ctx.tenant.modules?.ai !== false;
}

export function geminiModel(quality: "fast" | "best" = "fast"): string {
  const fast = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  return quality === "best" ? process.env.GEMINI_MODEL_PRO?.trim() || fast : fast;
}
const CLAUDE_MODEL = "claude-opus-5-5";

export type JsonRequest<S extends z.ZodType> = {
  /** Short name for the usage log, e.g. "report_comments". */
  task: string;
  system: string;
  /** One user message, or a conversation (turns). */
  prompt?: string;
  turns?: AiTurn[];
  files?: AiFile[];
  schema: S;
  temperature?: number;
  maxTokens?: number;
  quality?: "fast" | "best";
  timeoutMs?: number;
  /** Who to count the request against when there is no signed-in request (scheduled jobs). */
  tenantId?: string | null;
  userId?: string | null;
};

type Raw = { text: string; model: string; inputTokens: number; outputTokens: number };

// ---------------- allowance and usage ----------------

const DEFAULT_MONTHLY = () => Number(process.env.AI_MONTHLY_LIMIT) > 0 ? Number(process.env.AI_MONTHLY_LIMIT) : 3000;
const seen = new Map<string, { used: number; limit: number; off: boolean; staff: number; tutorOn: boolean; tutorUsed: number; at: number }>();
const mine = new Map<string, { used: number; kind: "staff" | "student" | "family" | "free"; at: number }>();

/** The part of the allowance kept for the students' study helper while it is switched on. */
export const STUDY_HELPER_SHARE = 0.3;
/** How a school's monthly allowance is shared: the study helper's pool (when on), and each staff member's even share of the rest. */
export function splitAllowance(limit: number, staff: number, studyHelperOn: boolean) {
  const tutorPool = studyHelperOn ? Math.floor(limit * STUDY_HELPER_SHARE) : 0;
  const staffPool = limit - tutorPool;
  return { tutorPool, staffPool, perStaff: staffShare(staffPool, staff) };
}

/** Each staff member's share of a school's monthly allowance: an even split, so the shares add up to at most the total. */
export function staffShare(limit: number, staff: number): number {
  return staff > 0 ? Math.max(1, Math.floor(limit / staff)) : limit;
}
/** Tasks a student's or parent's action may start (school communication, not generating content). */
const FAMILY_TASKS = new Set(["translate", "parent_help"]);
/** Questions a parent may ask the help chat each day; they count against the school's total. */
export const PARENT_HELP_PER_DAY = 15;
const STUDENT_TASKS = new Set(["tutor", "translate"]);
const UNCAPPED = new Set(["school_admin", "principal", "platform_admin"]);
const monthStart = () => { const d = new Date(); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };

async function service() {
  const { createServiceClient } = await import("./supabase/service");
  return createServiceClient();
}

/** Refuses when the school doesn't have the AI module or has used this month's allowance. Never blocks when they can't be read. */
async function checkAllowance(tenantId: string | null, userId: string | null, task: string) {
  if (!tenantId) return;
  // Script marking is a module of its own with its own monthly allowance (scripts and guides read),
  // whether or not the school has the AI assistant.
  if (task.startsWith("marking_")) return checkMarkingAllowance(tenantId);
  let entry = seen.get(tenantId);
  if (!entry || Date.now() - entry.at > 60_000) {
    try {
      const svc = await service();
      const [{ data: used }, { data: st }, { data: t }, { count: staff }, { count: tutorUsed }] = await Promise.all([
        svc.rpc("ai_requests_this_month", { p_tenant: tenantId }),
        svc.from("tenant_settings").select("*").eq("tenant_id", tenantId).maybeSingle(),
        svc.from("tenants").select("modules").eq("id", tenantId).maybeSingle(),
        svc.from("users").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("active", true).not("role", "in", "(student,parent)"),
        svc.from("ai_usage").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("task", "tutor").eq("ok", true).gte("at", monthStart())
      ]);
      const own = (st as { ai_monthly_limit?: number | null } | null)?.ai_monthly_limit;
      const off = (t as { modules?: Record<string, boolean> | null } | null)?.modules?.ai === false;
      const tutorOn = Boolean((st as { ai_tutor_enabled?: boolean } | null)?.ai_tutor_enabled);
      entry = { used: Number(used ?? 0), limit: typeof own === "number" ? own : DEFAULT_MONTHLY(), off, staff: staff ?? 0, tutorOn, tutorUsed: tutorUsed ?? 0, at: Date.now() };
      seen.set(tenantId, entry);
    } catch { return; }
  }
  if (entry.off) throw new AiUnavailable("AI isn't part of your school's plan. Your Synergy Swift account manager can add it.", 403);
  if (entry.used >= entry.limit) {
    throw new AiUnavailable("Your school has used this month's AI allowance. It renews on the 1st; your Synergy Swift account manager can raise it.", 429);
  }
  if (!userId) return;
  // This person's share of the school's allowance.
  const key = `${tenantId}:${userId}`;
  let me = mine.get(key);
  if (!me || Date.now() - me.at > 60_000) {
    try {
      const svc = await service();
      const [{ data: u }, { count }] = await Promise.all([
        svc.from("users").select("role,extra_roles").eq("id", userId).maybeSingle(),
        svc.from("ai_usage").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("user_id", userId).eq("ok", true).gte("at", monthStart())
      ]);
      const roles = [u?.role, ...((u?.extra_roles as string[] | null) ?? [])].filter(Boolean) as string[];
      const kind = roles.some(r => UNCAPPED.has(r)) ? "free" : roles.length > 0 && roles.every(r => r === "student") ? "student"
        : roles.every(r => r === "student" || r === "parent") ? "family" : "staff";
      me = { used: count ?? 0, kind, at: Date.now() };
      mine.set(key, me);
    } catch { return; }
  }
  if (me.kind === "free") return;
  const split = splitAllowance(entry.limit, entry.staff, entry.tutorOn);
  if (me.kind === "student") {
    if (!STUDENT_TASKS.has(task)) throw new AiUnavailable("Students can use the study helper. Other AI tools are for teachers and school staff.", 403);
    if (task === "tutor" && !entry.tutorOn) throw new AiUnavailable("The study helper is switched off at your school.", 403);
    if (task === "tutor" && entry.tutorUsed >= split.tutorPool) throw new AiUnavailable("The study helper has used this month's share of the school's AI. It will be back on the 1st.", 429);
    return;
  }
  if (me.kind === "family") {
    if (task === "parent_help") {
      const svc = await service();
      const { count } = await svc.from("ai_usage").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("user_id", userId).eq("task", "parent_help").eq("ok", true)
        .gte("at", new Date(Date.now() - 86_400_000).toISOString());
      if ((count ?? 0) >= PARENT_HELP_PER_DAY) throw new AiUnavailable("You've asked a lot of questions today. Please contact the school office, or try again tomorrow.", 429);
      return;
    }
    if (FAMILY_TASKS.has(task)) return;
    throw new AiUnavailable("AI tools are for teachers and school staff.", 403);
  }
  const share = split.perStaff;
  if (me.used >= share) {
    throw new AiUnavailable(`You've used your share of the school's AI for this month (${share} requests). It renews on the 1st; your school admin can ask for a bigger allowance.`, 429);
  }
}

/** Scripts (and guides) the marking module may read each month, per school (MARKING_MONTHLY_LIMIT, default 5000). */
export const markingMonthlyLimit = () => (Number(process.env.MARKING_MONTHLY_LIMIT) > 0 ? Number(process.env.MARKING_MONTHLY_LIMIT) : 5000);
const markingSeen = new Map<string, { used: number; off: boolean; at: number }>();
async function checkMarkingAllowance(tenantId: string) {
  let e = markingSeen.get(tenantId);
  if (!e || Date.now() - e.at > 60_000) {
    try {
      const svc = await service();
      const [{ count }, { data: t }] = await Promise.all([
        svc.from("ai_usage").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).like("task", "marking_%").eq("ok", true).gte("at", monthStart()),
        svc.from("tenants").select("modules").eq("id", tenantId).maybeSingle()
      ]);
      e = { used: count ?? 0, off: (t as { modules?: Record<string, boolean> | null } | null)?.modules?.marking === false, at: Date.now() };
      markingSeen.set(tenantId, e);
    } catch { return; }
  }
  if (e.off) throw new AiUnavailable("Script marking isn't part of your school's plan. Your Synergy Swift account manager can add it.", 403);
  if (e.used >= markingMonthlyLimit()) throw new AiUnavailable(`Your school has marked ${markingMonthlyLimit()} scripts this month, the monthly limit. It renews on the 1st; your Synergy Swift account manager can raise it.`, 429);
  e.used++;
}

/** A person's share and use this month, for the school's AI page. */
export async function allowanceFor(svc: any, tenantId: string, limit: number) {
  const [{ count }, { data: st }, { count: tutorUsed }] = await Promise.all([
    svc.from("users").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("active", true).not("role", "in", "(student,parent)"),
    svc.from("tenant_settings").select("ai_tutor_enabled").eq("tenant_id", tenantId).maybeSingle(),
    svc.from("ai_usage").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("task", "tutor").eq("ok", true).gte("at", monthStart())
  ]);
  const staff = count ?? 0, on = Boolean(st?.ai_tutor_enabled);
  const split = splitAllowance(limit, staff, on);
  return { staff, share: split.perStaff, tutor: { on, pool: split.tutorPool, used: tutorUsed ?? 0 } };
}

async function recordUsage(row: { tenantId: string | null; userId: string | null; task: string; provider: AiProvider; model: string; inputTokens: number; outputTokens: number; ok: boolean }) {
  // Only answers that came back count against the allowance; failures are logged but free.
  if (row.tenantId && row.ok) {
    const e = seen.get(row.tenantId); if (e) { e.used++; if (row.task === "tutor") e.tutorUsed++; }
    const m = row.userId ? mine.get(`${row.tenantId}:${row.userId}`) : undefined; if (m) m.used++;
  }
  try {
    const svc = await service();
    await svc.from("ai_usage").insert({ tenant_id: row.tenantId, user_id: row.userId, task: row.task.slice(0, 60), provider: row.provider,
      model: row.model, input_tokens: row.inputTokens, output_tokens: row.outputTokens, ok: row.ok });
  } catch { /* usage logging never breaks the feature */ }
}

// ---------------- Gemini ----------------

/** JSON Schema for Gemini's responseJsonSchema (zod's output minus the $schema marker). */
export function geminiSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

type GeminiReply = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { message?: string; status?: string };
};

const BLOCKED = /SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|RECITATION|IMAGE_SAFETY/;

async function callGemini(r: JsonRequest<z.ZodType>, strict: boolean): Promise<Raw> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const model = geminiModel(r.quality);
  const parts = (text: string, withFiles: boolean) => [
    ...(withFiles ? (r.files ?? []).map(f => ({ inlineData: { mimeType: f.mimeType, data: f.base64 } })) : []),
    { text }
  ];
  const contents = r.turns?.length
    ? r.turns.map((t, i) => ({ role: t.role, parts: parts(t.text, i === 0) }))
    : [{ role: "user", parts: parts(r.prompt ?? "", true) }];
  const schema = geminiSchema(r.schema);
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json", temperature: r.temperature ?? 0.7, maxOutputTokens: r.maxTokens ?? 16384
  };
  let system = r.system;
  if (strict) generationConfig.responseJsonSchema = schema;
  else system += `\n\nReply with JSON only, matching this JSON Schema exactly:\n${JSON.stringify(schema)}`;
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig });

  // Google AI Studio keys use the Gemini API; Vertex AI "express" keys use Vertex. Try both.
  const endpoints = [
    { url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, headers: { "x-goog-api-key": key } as Record<string, string> },
    { url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(key)}`, headers: {} as Record<string, string> }
  ];
  let problem = "";
  for (const ep of endpoints) {
    let res: Response;
    try {
      res = await fetch(ep.url, { method: "POST", headers: { "Content-Type": "application/json", ...ep.headers }, body, signal: AbortSignal.timeout(r.timeoutMs ?? 120_000) });
    } catch (e) {
      problem = (e as Error).name === "TimeoutError" ? "timeout" : "network";
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as GeminiReply;
    if (res.status === 429) throw new AiUnavailable("The AI is busy right now. Try again in a minute.", 429);
    if (!res.ok) {
      problem = `${res.status} ${data.error?.status ?? ""} ${data.error?.message ?? ""}`;
      if (res.status === 400 && strict && /responseJsonSchema|response_json_schema|schema/i.test(problem)) throw new SchemaRejected();
      continue;
    }
    if (data.promptFeedback?.blockReason) throw new AiDeclined("The AI would not write this. Try wording it differently.");
    const cand = data.candidates?.[0];
    if (cand?.finishReason && BLOCKED.test(cand.finishReason)) throw new AiDeclined("The AI would not write this. Try wording it differently.");
    if (cand?.finishReason === "MAX_TOKENS") throw new AiUnavailable("That was too much to write in one go. Ask for less and try again.", 422);
    const text = (cand?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? "").join("");
    const u = data.usageMetadata ?? {};
    return { text, model, inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  }
  console.error("[ai] Gemini failed:", problem.slice(0, 300));
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED|^40[13]/.test(problem)) {
    throw new AiUnavailable("The site's Gemini API key was refused. Ask your Synergy Swift administrator to check it.");
  }
  if (/^404/.test(problem)) throw new AiUnavailable("The Gemini model set for this site wasn't found. Ask your administrator to check GEMINI_MODEL.");
  throw new AiUnavailable("Couldn't reach the AI just now. Try again in a minute.", 502);
}
class SchemaRejected extends Error {}

// ---------------- extra OpenAI-compatible providers ----------------

type ChatReply = {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string } | string;
};

async function callOpenAI(r: JsonRequest<z.ZodType>, p: ExtraProvider, jsonMode: boolean): Promise<Raw> {
  const files = r.files ?? [];
  const model = files.length && p.vision ? p.vision : r.quality === "best" && p.modelBest ? p.modelBest : p.model;
  const system = `${r.system}\n\nReply with JSON only, matching this JSON Schema exactly:\n${JSON.stringify(geminiSchema(r.schema))}`;
  const turns = r.turns?.length ? r.turns : [{ role: "user" as const, text: r.prompt ?? "" }];
  // Photos (and PDFs where the service reads them) go with the first message.
  const attach = files.map(f => f.mimeType === "application/pdf"
    ? { type: "file", file: { filename: "document.pdf", file_data: `data:application/pdf;base64,${f.base64}` } }
    : { type: "image_url", image_url: { url: `data:${f.mimeType};base64,${f.base64}`, detail: "high" } });
  const cap = files.length && p.visionMaxTokens ? p.visionMaxTokens : 16384;
  const body: Record<string, unknown> = {
    model, temperature: r.temperature ?? 0.7, max_tokens: Math.min(r.maxTokens ?? 8192, cap),
    messages: [{ role: "system", content: system }, ...turns.map((t, i) => ({
      role: t.role === "model" ? "assistant" : "user",
      content: i === 0 && attach.length ? [...attach, { type: "text", text: t.text }] : t.text
    }))]
  };
  if (jsonMode) body.response_format = { type: "json_object" };
  let res: Response;
  try {
    res = await fetch(`${p.url}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(r.timeoutMs ?? 120_000) });
  } catch { throw new AiUnavailable("Couldn't reach the AI just now. Try again in a minute.", 502); }
  const data = (await res.json().catch(() => ({}))) as ChatReply;
  const problem = typeof data.error === "string" ? data.error : data.error?.message ?? "";
  if (res.status === 429) throw new AiUnavailable("The AI is busy right now. Try again in a minute.", 429);
  if (res.status === 401 || res.status === 403) { console.error(`[ai] ${p.name} refused its key`); throw new AiUnavailable("The AI is not available right now.", 503); }
  if (res.status === 400 && jsonMode && /response_format|json/i.test(problem)) throw new SchemaRejected();
  if (!res.ok) { console.error(`[ai] ${p.name} failed:`, res.status, problem.slice(0, 200)); throw new AiUnavailable("Couldn't reach the AI just now. Try again in a minute.", 502); }
  const c = data.choices?.[0];
  if (c?.finish_reason === "content_filter") throw new AiDeclined("The AI would not write this. Try wording it differently.");
  if (c?.finish_reason === "length") throw new AiUnavailable("That was too much to write in one go. Ask for less and try again.", 422);
  return { text: c?.message?.content ?? "", model, inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 };
}

// ---------------- Claude (until a Gemini key is added) ----------------

let claude: Anthropic | null = null;
async function callClaude(r: JsonRequest<z.ZodType>): Promise<{ raw: Raw; parsed: unknown }> {
  claude ??= new Anthropic();
  // PDFs as documents; photos (scanned scripts) as images.
  const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  type Block = { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } }
    | { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } };
  const docs = (r.files ?? []).flatMap((f): Block[] =>
    f.mimeType === "application/pdf" ? [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: f.base64 } }]
      : IMAGE.has(f.mimeType) ? [{ type: "image" as const, source: { type: "base64" as const, media_type: f.mimeType as "image/jpeg", data: f.base64 } }] : []);
  const turns = r.turns?.length ? r.turns : [{ role: "user" as const, text: r.prompt ?? "" }];
  const messages = turns.map((t, i) => ({
    role: t.role === "user" ? "user" as const : "assistant" as const,
    content: i === 0 && docs.length ? [...docs, { type: "text" as const, text: t.text }] : t.text
  }));
  try {
    const res = await claude.messages.parse(
      {
        model: CLAUDE_MODEL, max_tokens: Math.min(Math.max(r.maxTokens ?? 16000, 4000), 20000), // the SDK refuses longer non-streamed requests thinking: { type: "adaptive" },
        output_config: { effort: r.quality === "best" ? "high" : "medium", format: zodOutputFormat(r.schema as never) },
        system: r.system, messages, fallbacks: "default"
      } as never,
      { headers: { "anthropic-beta": "server-side-fallback-2026-07-01" } }
    ) as unknown as { stop_reason: string; parsed_output: unknown; usage?: { input_tokens?: number; output_tokens?: number } };
    if (res.stop_reason === "refusal") throw new AiDeclined("The AI would not write this. Try wording it differently.");
    if (res.stop_reason === "max_tokens") throw new AiUnavailable("That was too much to write in one go. Ask for less and try again.", 422);
    return { raw: { text: "", model: CLAUDE_MODEL, inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 }, parsed: res.parsed_output };
  } catch (e) {
    if (e instanceof AiDeclined || e instanceof AiUnavailable) throw e;
    if (e instanceof Anthropic.RateLimitError) throw new AiUnavailable("The AI is busy right now. Try again in a minute.", 429);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiUnavailable("The site's AI key was refused. Ask your Synergy Swift administrator to check it.");
    if (e instanceof Anthropic.APIError) throw new AiUnavailable("The AI did not finish. Please try again.", 502);
    throw e;
  }
}

// ---------------- the one call ----------------

/** Pulls the JSON object out of a reply, even if it came wrapped in a code fence. */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  return undefined;
}

/** Asks the AI for JSON matching `schema`. Throws AiUnavailable / AiDeclined for things to tell the person. */
export async function generateJson<S extends z.ZodType>(r: JsonRequest<S>): Promise<z.infer<S>> {
  let chain = providerChain();
  if (!chain.length) throw new AiUnavailable("AI isn't set up on this site yet. Ask your Synergy Swift administrator to add a Gemini API key.");
  if (process.env.AI_ROTATE === "1" && chain.length > 1) { const k = turn++ % chain.length; chain = [...chain.slice(k), ...chain.slice(0, k)]; }
  const req = currentRequest();
  const tenantId = r.tenantId !== undefined ? r.tenantId : req.tenantId;
  const userId = r.userId !== undefined ? r.userId : req.userId;
  await checkAllowance(tenantId, userId, r.task);
  const log = (provider: string, model: string, inTok: number, outTok: number, ok: boolean) =>
    recordUsage({ tenantId, userId, task: r.task, provider, model, inputTokens: inTok, outputTokens: outTok, ok });

  let last: unknown = null;
  for (const slot of chain) {
    // Photos and PDFs go only to services that read them.
    if (slot.kind === "openai" && r.files?.length && !readsFiles(slot.p, r.files)) continue;
    try {
      return await viaSlot(r, slot, log) as z.infer<S>;
    } catch (e) {
      last = e;
      // A refusal or a request that is too big would be the same anywhere; anything else, try the next provider.
      if (e instanceof AiDeclined || (e instanceof AiUnavailable && e.status === 422)) throw e;
    }
  }
  throw last instanceof AiUnavailable || last instanceof AiDeclined ? last : new AiUnavailable("Couldn't reach the AI just now. Try again in a minute.", 502);
}

type Log = (provider: string, model: string, inTok: number, outTok: number, ok: boolean) => Promise<void>;

/** One provider's attempt: the answer must fit the schema (one retry); failures are logged and cost nothing. */
async function viaSlot(r: JsonRequest<z.ZodType>, slot: Slot, log: Log): Promise<unknown> {
  const name = slotName(slot);
  if (slot.kind === "anthropic") {
    try {
      const { raw, parsed } = await callClaude(r);
      const ok = r.schema.safeParse(parsed);
      await log(name, raw.model, raw.inputTokens, raw.outputTokens, ok.success);
      if (!ok.success) throw new AiUnavailable("The AI's answer came back in an unexpected form. Try again.", 502);
      return ok.data;
    } catch (e) { if (!(e instanceof AiUnavailable)) await log(name, CLAUDE_MODEL, 0, 0, false); throw e; }
  }
  let strict = true, inTok = 0, outTok = 0;
  let model = slot.kind === "gemini" ? geminiModel(r.quality)
    : r.files?.length && slot.p.vision ? slot.p.vision : (r.quality === "best" && slot.p.modelBest ? slot.p.modelBest : slot.p.model);
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: Raw;
    try { raw = slot.kind === "gemini" ? await callGemini(r, strict) : await callOpenAI(r, slot.p, strict); }
    catch (e) {
      if (e instanceof SchemaRejected && strict) { strict = false; attempt--; continue; }
      await log(name, model, inTok, outTok, false);
      throw e;
    }
    inTok += raw.inputTokens; outTok += raw.outputTokens; model = raw.model;
    const ok = r.schema.safeParse(extractJson(raw.text));
    if (ok.success) { await log(name, model, inTok, outTok, true); return ok.data; }
  }
  await log(name, model, inTok, outTok, false);
  throw new AiUnavailable("The AI's answer came back in an unexpected form. Try again.", 502);
}

/** Maps AI errors to a message and HTTP status for API routes. */
export function aiErrorMessage(e: unknown): { message: string; status: number } {
  if (e instanceof AiDeclined) return { message: e.message, status: 422 };
  if (e instanceof AiUnavailable) return { message: e.message, status: e.status };
  return { message: (e as Error)?.message ?? "Something went wrong.", status: 400 };
}

/** Test hook: forget cached allowances. */
export function resetAiAllowanceCache() { seen.clear(); mine.clear(); }
