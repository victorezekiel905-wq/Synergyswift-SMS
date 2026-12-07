import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { AiUnavailable, AiDeclined } from "@/lib/ai";
import { applyEdits } from "@/lib/marking/marking";
import { BUCKET, loadBatch, markWithAi, pagesAsFiles, readPages, storePages, type Batch } from "@/lib/marking/server";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const COLS = "id,student_id,student_name,pages,status,result,score,max_score,error,marked_at,updated_at";
const out = (s: any) => ({ ...s, pages: (s.pages ?? []).length });

async function subjectOf(sb: any, batch: Batch) {
  return batch.subject_id ? ((await sb.from("subjects").select("name").eq("id", batch.subject_id).maybeSingle()).data?.name ?? null) : null;
}

/** Marks a script from its stored pages and saves the marks (or why it could not be marked). */
async function mark(ctx: any, batch: Batch, script: { id: string; pages: string[] }) {
  const svc = createServiceClient();
  const now = new Date().toISOString();
  try {
    const files = await pagesAsFiles(svc, script.pages);
    const m = await markWithAi(batch, files, await subjectOf(ctx.sb, batch));
    const { data, error } = await ctx.sb.from("marking_scripts").update({
      status: "marked", result: m.result, score: m.score, max_score: m.max_score, error: null, marked_at: now, updated_at: now, checked_by: null
    }).eq("id", script.id).select(COLS).single();
    if (error) throw new Error(error.message);
    return { script: out(data), name_seen: m.name_seen };
  } catch (e) {
    const msg = e instanceof AiUnavailable || e instanceof AiDeclined || e instanceof Error ? e.message : "The script could not be marked just now. Try again.";
    const { data } = await ctx.sb.from("marking_scripts").update({ status: "failed", error: msg.slice(0, 1000), updated_at: now }).eq("id", script.id).select(COLS).single();
    return { script: out(data ?? { id: script.id }), error: msg };
  }
}

const Json = z.discriminatedUnion("action", [
  z.object({ action: z.literal("remark"), script_id: z.string().uuid() }),
  z.object({
    action: z.literal("save"), script_id: z.string().uuid(), checked: z.boolean().default(false), overall: z.string().max(1200).optional(),
    student_id: z.string().uuid().nullable().optional(), student_name: z.string().trim().max(160).optional(),
    items: z.array(z.object({
      n: z.string().max(12), section: z.enum(["objective", "theory"]),
      student_answer: z.string().max(1500).optional(), score: z.number().optional(), why: z.string().max(600).optional(), should_have: z.string().max(1200).optional()
    })).max(300).default([])
  })
]);

/**
 * A script:
 *  - a form (student_id or student_name, script_id to replace pages, file × pages): saves the pages and marks it;
 *  - JSON remark { script_id }: marks it again from its pages;
 *  - JSON save { script_id, items, overall, checked }: the teacher's changes (totals are worked out here).
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);

  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const p = Json.safeParse(await readJson(req));
    if (!p.success) return jsonError(p.error.issues[0]?.message ?? "that request was not understood");
    const b = p.data;
    const { data: s } = await ctx.sb.from("marking_scripts").select(COLS).eq("batch_id", id).eq("id", b.script_id).maybeSingle();
    if (!s) return jsonError("that script was not found", 404);
    if (b.action === "remark") {
      if (!batch.guide.items.length) return jsonError("add the marking guide first");
      if (!s.pages?.length) return jsonError("this script has no pages; upload them again");
      return NextResponse.json(await mark(ctx, batch, s));
    }
    if (!s.result) return jsonError("this script has not been marked yet");
    if (b.student_id) {
      const { data: st } = await ctx.sb.from("students").select("id").eq("tenant_id", ctx.tenant.id).eq("id", b.student_id).maybeSingle();
      if (!st) return jsonError("that student was not found", 404);
      const { data: dup } = await ctx.sb.from("marking_scripts").select("id").eq("batch_id", id).eq("student_id", b.student_id).neq("id", s.id).maybeSingle();
      if (dup) return jsonError("that student already has a script in this batch");
    }
    const t = applyEdits(batch.guide, s.result.items ?? [], b.items);
    const now = new Date().toISOString();
    const { data, error: e } = await ctx.sb.from("marking_scripts").update({
      result: { ...s.result, items: t.items, overall: b.overall ?? s.result.overall ?? "" }, score: t.score, max_score: t.max,
      status: b.checked ? "checked" : "marked", checked_by: b.checked ? ctx.userId : null, updated_at: now,
      ...(b.student_id !== undefined ? { student_id: b.student_id } : {}), ...(b.student_name !== undefined ? { student_name: b.student_name || null } : {})
    }).eq("id", s.id).select(COLS).single();
    if (e) return jsonError(e.message, 500);
    return NextResponse.json({ script: out(data) });
  }

  // New pages for a script.
  if (!batch.guide.items.length) return jsonError("add the marking guide first (step 1)");
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError("add the scanned pages");
  const studentId = String(form.get("student_id") ?? "").trim() || null;
  const studentName = String(form.get("student_name") ?? "").trim().slice(0, 160) || null;
  const scriptId = String(form.get("script_id") ?? "").trim() || null;
  if (!studentId && !studentName && !scriptId) return jsonError("choose the student (or type their name)");
  const { pages, error: pe } = await readPages(form.getAll("file").filter((f): f is File => f instanceof File));
  if (pe) return jsonError(pe);
  if (studentId) {
    const { data: st } = await ctx.sb.from("students").select("id").eq("tenant_id", ctx.tenant.id).eq("id", studentId).maybeSingle();
    if (!st) return jsonError("that student was not found", 404);
  }
  // The student's script in this batch is replaced, never doubled.
  let row: any = null;
  if (scriptId) row = (await ctx.sb.from("marking_scripts").select(COLS).eq("batch_id", id).eq("id", scriptId).maybeSingle()).data;
  else if (studentId) row = (await ctx.sb.from("marking_scripts").select(COLS).eq("batch_id", id).eq("student_id", studentId).maybeSingle()).data;
  if (scriptId && !row) return jsonError("that script was not found", 404);
  if (!row) {
    const { data, error: e } = await ctx.sb.from("marking_scripts").insert({ tenant_id: ctx.tenant.id, batch_id: id, student_id: studentId, student_name: studentId ? null : studentName })
      .select(COLS).single();
    if (e) return jsonError(/duplicate|unique/i.test(e.message) ? "that student already has a script in this batch" : e.message, 409);
    row = data;
  }
  let paths: string[];
  try { paths = await storePages(createServiceClient(), ctx.tenant.id, id, row.id, pages, row.pages ?? []); }
  catch (e) { return jsonError((e as Error).message, 500); }
  await ctx.sb.from("marking_scripts").update({ pages: paths, status: "new", error: null, updated_at: new Date().toISOString() }).eq("id", row.id);
  return NextResponse.json(await mark(ctx, batch, { id: row.id, pages: paths }));
}

/** Removes a script and its scanned pages. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const sid = req.nextUrl.searchParams.get("script_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(sid)) return jsonError("that script was not found", 404);
  const { data: s } = await ctx.sb.from("marking_scripts").select("id,pages").eq("tenant_id", ctx.tenant.id).eq("batch_id", id).eq("id", sid).maybeSingle();
  if (!s) return jsonError("that script was not found", 404);
  const { error } = await ctx.sb.from("marking_scripts").delete().eq("id", s.id);
  if (error) return jsonError(error.message, 500);
  if (s.pages?.length) await createServiceClient().storage.from(BUCKET).remove(s.pages).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
