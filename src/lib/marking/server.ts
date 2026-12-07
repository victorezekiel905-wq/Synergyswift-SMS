/**
 * Script marking on the server: the batch (with its guide), storing scanned pages, and marking one
 * script with the AI. Server only.
 */
import { generateJson, type AiFile } from "@/lib/ai";
import { AiScriptSchema, GuideSchema, guidePrompt, markingSystem, scriptFromAi, totalScript, type Guide, type Strictness } from "./marking";

export const BUCKET = "marking-scripts";
export const MAX_PAGES = 16;
// The AI accepts about 20 MB per request once encoded (a third larger), and Claude 5 MB per photo.
export const MAX_PAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_BYTES = 14 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 14 * 1024 * 1024;

export const MISSING = "Script marking is not set up yet. Run the SQL file \"Synergy Swift - Script marking (run this).sql\" in Supabase, then try again.";
export const tableMissing = (m?: string | null) => Boolean(m && /marking_(batches|scripts)/.test(m) && /does not exist|schema cache|not find/i.test(m));

export type Batch = {
  id: string; tenant_id: string; title: string; exam_id: string | null; class_group_id: string | null; subject_id: string | null;
  term_id: string | null; component_id: string | null; strictness: Strictness; guide: Guide; created_at: string; updated_at: string; sent_at: string | null;
};

export async function loadBatch(sb: any, tenantId: string, id: string): Promise<{ batch: Batch | null; error: string | null }> {
  const { data, error } = await sb.from("marking_batches").select("*").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (error) return { batch: null, error: tableMissing(error.message) ? MISSING : error.message };
  if (!data) return { batch: null, error: null };
  const g = GuideSchema.safeParse(data.guide ?? {});
  return { batch: { ...data, guide: g.success ? g.data : { items: [], theory_best: null, notes: "" } }, error: null };
}

/** JPG, PNG, WebP or PDF, by the file's first bytes. */
export function pageType(b: Uint8Array): { ext: string; type: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { ext: "webp", type: "image/webp" };
  if (String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return { ext: "pdf", type: "application/pdf" };
  return null;
}
const TYPE_OF: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

/** Reads uploaded files into checked pages (bytes and type), or says what is wrong. */
export async function readPages(files: File[]): Promise<{ pages: { bytes: Uint8Array; ext: string; type: string }[]; error: string | null }> {
  if (!files.length) return { pages: [], error: "add the scanned pages (photos or a PDF)" };
  if (files.length > MAX_PAGES) return { pages: [], error: `at most ${MAX_PAGES} pages for one script` };
  const pages = [];
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const t = pageType(bytes);
    if (!t) return { pages: [], error: `${f.name}: use photos (JPG, PNG, WebP) or a PDF` };
    if (bytes.length > (t.ext === "pdf" ? MAX_PDF_BYTES : MAX_PAGE_BYTES)) return { pages: [], error: `${f.name} is too large (photos up to 5 MB, a PDF up to 14 MB)` };
    pages.push({ bytes, ...t });
  }
  if (pages.reduce((s, p) => s + p.bytes.length, 0) > MAX_TOTAL_BYTES) return { pages: [], error: "these pages are too large together (over 14 MB): take the photos at a lower size, or upload fewer pages" };
  return { pages, error: null };
}

/** Stores a script's pages (replacing any before) and returns their paths. */
export async function storePages(svc: any, tenantId: string, batchId: string, scriptId: string, pages: { bytes: Uint8Array; ext: string; type: string }[], old: string[] = []) {
  const stamp = Date.now().toString(36);
  const paths: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]!;
    const path = `${tenantId}/${batchId}/${scriptId}/${stamp}-${i + 1}.${p.ext}`;
    const { error } = await svc.storage.from(BUCKET).upload(path, p.bytes, { contentType: p.type, upsert: true });
    if (error) {
      if (paths.length) await svc.storage.from(BUCKET).remove(paths);
      throw new Error(/bucket/i.test(error.message) ? MISSING : `the pages couldn't be saved: ${error.message}`);
    }
    paths.push(path);
  }
  if (old.length) await svc.storage.from(BUCKET).remove(old.filter(o => !paths.includes(o)));
  return paths;
}

/** The stored pages as files for the AI. */
export async function pagesAsFiles(svc: any, paths: string[]): Promise<AiFile[]> {
  const out: AiFile[] = [];
  for (const p of paths) {
    const { data, error } = await svc.storage.from(BUCKET).download(p);
    if (error || !data) throw new Error("a scanned page could not be read back; upload the script again");
    out.push({ mimeType: TYPE_OF[p.split(".").pop() ?? ""] ?? "image/jpeg", base64: Buffer.from(await data.arrayBuffer()).toString("base64") });
  }
  return out;
}

/** Marks one script with the AI; returns what to save on the script row. */
export async function markWithAi(batch: Batch, files: AiFile[], subject: string | null, who?: { tenantId: string; userId: string | null }) {
  const ai = await generateJson({
    task: "marking_script", schema: AiScriptSchema, files, temperature: 0.1, maxTokens: 32000, quality: "best", timeoutMs: 150_000,
    // Named explicitly: marking may run after the upload's response has gone (no request to read them from).
    ...(who ? { tenantId: who.tenantId, userId: who.userId } : {}),
    system: markingSystem(batch.strictness, batch.guide, subject),
    prompt: `The marking guide:\n\n${guidePrompt(batch.guide)}\n\nThe scanned pages of the student's script are attached (${files.length} file${files.length === 1 ? "" : "s"}). Mark it.`
  });
  const r = scriptFromAi(batch.guide, ai);
  const t = totalScript(batch.guide, r.items);
  return { result: { items: t.items, overall: r.overall, unreadable: r.unreadable }, score: t.score, max_score: t.max, name_seen: r.student_name };
}
