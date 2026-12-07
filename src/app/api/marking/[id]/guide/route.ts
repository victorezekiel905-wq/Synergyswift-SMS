import { NextRequest, NextResponse } from "next/server";
import mammoth from "mammoth";
import { requireCtx, ROLES, jsonError } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { generateJson, aiErrorMessage, type AiFile } from "@/lib/ai";
import { loadQuestions } from "@/lib/exams/server";
import { AiGuideSchema, GUIDE_SYSTEM, guideFromAi, guideFromExam } from "@/lib/marking/marking";
import { MAX_TOTAL_BYTES, loadBatch, pageType } from "@/lib/marking/server";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * Makes the batch's marking guide:
 *  - JSON { from: "exam" }: from the exam it follows (questions, key, theory guides);
 *  - a form with files (question paper and/or marking guide: Word, PDF or photos) and/or pasted text:
 *    the AI reads them into numbered questions, keys, guides and marks.
 * The teacher checks the result on the page before marking.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);
  const save = async (guide: unknown) => {
    const { error: e } = await ctx.sb.from("marking_batches").update({ guide, updated_at: new Date().toISOString() }).eq("id", id);
    return e ? jsonError(e.message, 500) : NextResponse.json({ guide });
  };

  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    if (!batch.exam_id) return jsonError("this batch does not follow an exam in the system");
    return save(guideFromExam(await loadQuestions(createServiceClient(), batch.exam_id) as any));
  }

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError("add the question paper or marking guide");
  const files = form.getAll("file").filter((f): f is File => f instanceof File).slice(0, 12);
  const pasted = String(form.get("text") ?? "").slice(0, 60_000);
  const texts: string[] = pasted.trim() ? [pasted] : [];
  const ai: AiFile[] = [];
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (bytes.length > MAX_TOTAL_BYTES) return jsonError(`${f.name} is larger than 14 MB`);
    if (/\.docx$/i.test(f.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      try { texts.push((await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value.slice(0, 60_000)); }
      catch { return jsonError(`${f.name}: this Word file could not be read; save it as .docx or PDF`); }
      continue;
    }
    if (/\.txt$/i.test(f.name)) { texts.push(new TextDecoder().decode(bytes).slice(0, 60_000)); continue; }
    const t = pageType(bytes);
    if (!t) return jsonError(`${f.name}: use Word (.docx), PDF or photos`);
    ai.push({ mimeType: t.type, base64: Buffer.from(bytes).toString("base64") });
  }
  if (ai.reduce((s, f) => s + f.base64.length * 0.75, 0) > MAX_TOTAL_BYTES) return jsonError("those files are too large together (over 14 MB): upload fewer pages, or the Word file");
  if (!ai.length && !texts.join("").trim()) return jsonError("add the question paper or marking guide (a file or pasted text)");
  try {
    const out = await generateJson({
      task: "marking_guide", schema: AiGuideSchema, files: ai.length ? ai : undefined, temperature: 0.1, maxTokens: 32000, quality: "best", timeoutMs: 150_000,
      system: GUIDE_SYSTEM,
      prompt: `${texts.length ? `The documents as text:\n\n${texts.join("\n\n----\n\n")}\n\n` : ""}${ai.length ? `${ai.length} scanned or PDF file(s) are attached too.\n\n` : ""}Write out the marking guide.`
    });
    const guide = guideFromAi(out);
    if (!guide.items.length) return jsonError("no questions were found in those documents; check they are the question paper or marking guide", 422);
    return save(guide);
  } catch (e) {
    const m = aiErrorMessage(e);
    return jsonError(m.message, m.status);
  }
}
