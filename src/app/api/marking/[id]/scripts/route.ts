import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod/v4";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { AiUnavailable, AiDeclined } from "@/lib/ai";
import { applyEdits, matchStudent } from "@/lib/marking/marking";
import { BUCKET, loadBatch, markWithAi, pagesAsFiles, readPages, storePages, type Batch } from "@/lib/marking/server";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const COLS = "id,student_id,student_name,pages,status,result,score,max_score,error,marked_at,updated_at";
const out = (s: any) => ({ ...s, pages: (s.pages ?? []).length });

async function subjectOf(sb: any, batch: Batch) {
  return batch.subject_id ? ((await sb.from("subjects").select("name").eq("id", batch.subject_id).maybeSingle()).data?.name ?? null) : null;
}

/** Who the marking is for: the signed-in client, or (after the response has gone) the service client. */
type Who = { sb: any; tenantId: string; userId: string | null };
/** A script scanned without choosing the student: no student, and no name but the scanner's own label. */
const SCAN_LABEL = /^Scan \d+( \([^)]*\))?$/;
const isQuick = (s: { student_id?: string | null; student_name?: string | null }) => !s.student_id && (!s.student_name || SCAN_LABEL.test(s.student_name));

/** Runs after the response has been sent (straight away where there is no request, as in tests). */
function later(job: () => Promise<unknown>) { try { after(job); } catch { void job(); } }
const whoOf = (ctx: any): Who => ({ sb: ctx.sb, tenantId: ctx.tenant.id, userId: ctx.userId ?? null });

/** The class's student named on the script, when the name fits one student clearly and they have no script here yet. */
async function findStudent(who: Who, batch: Batch, batchId: string, seen: string): Promise<string | null> {
  if (!batch.class_group_id || !seen.trim()) return null;
  const { data: studs } = await who.sb.from("students").select("id,first_name,last_name,other_names")
    .eq("tenant_id", who.tenantId).eq("class_group_id", batch.class_group_id).eq("status", "active").limit(400);
  const sid = matchStudent(seen, (studs ?? []).map((s: any) => ({ id: s.id, name: [s.first_name, s.other_names, s.last_name].filter(Boolean).join(" ") })));
  if (!sid) return null;
  const { data: dup } = await who.sb.from("marking_scripts").select("id").eq("batch_id", batchId).eq("student_id", sid).maybeSingle();
  return dup ? null : sid;
}

/**
 * Marks a script from its stored pages and saves the marks (or why it could not be marked). A script scanned
 * without choosing the student takes the name written on it, and is linked to that student of the class when
 * the name fits one clearly (the teacher can change it when checking).
 */
async function mark(who: Who, batch: Batch, batchId: string, script: { id: string; pages: string[]; student_id?: string | null; student_name?: string | null }, label?: string | null) {
  const svc = createServiceClient();
  const now = new Date().toISOString();
  try {
    const files = await pagesAsFiles(svc, script.pages);
    const m = await markWithAi(batch, files, await subjectOf(who.sb, batch), { tenantId: who.tenantId, userId: who.userId });
    const seen = (m.name_seen ?? "").trim().slice(0, 160);
    // Only a quick scan (no student chosen, no name typed: at most its "Scan 3 (10:42)" label) is named and linked from the paper.
    const quick = isQuick(script);
    const named = quick ? { student_name: seen || label || script.student_name || null } : {};
    let { data, error } = await who.sb.from("marking_scripts").update({
      status: "marked", result: m.result, score: m.score, max_score: m.max_score, error: null, marked_at: now, updated_at: now, checked_by: null, ...named
    }).eq("id", script.id).select(COLS).single();
    if (error) throw new Error(error.message);
    if (quick && seen) {
      const sid = await findStudent(who, batch, batchId, seen).catch(() => null);
      // A separate step: if another scan of the same student got there first, this one just stays unlinked.
      if (sid) {
        const linked = await who.sb.from("marking_scripts").update({ student_id: sid }).eq("id", script.id).select(COLS).single();
        if (!linked.error && linked.data) data = linked.data;
      }
    }
    return { script: out(data), name_seen: m.name_seen };
  } catch (e) {
    const msg = e instanceof AiUnavailable || e instanceof AiDeclined || e instanceof Error ? e.message : "The script could not be marked just now. Try again.";
    // A quick scan that failed keeps its scan label, so it can be found in the list (and is still named from the paper when marked again).
    const keepLabel = isQuick(script) && !script.student_name && label ? { student_name: label } : {};
    const { data } = await who.sb.from("marking_scripts").update({ status: "failed", error: msg.slice(0, 1000), updated_at: now, ...keepLabel }).eq("id", script.id).select(COLS).single();
    return { script: out(data ?? { id: script.id }), error: msg };
  }
}

const Json = z.discriminatedUnion("action", [
  z.object({ action: z.literal("remark"), script_id: z.string().uuid(), background: z.boolean().optional() }),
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
 *  - a form (student_id or student_name, script_id to replace pages, or none of them for a quick scan named from
 *    the paper; file × pages): saves the pages and marks it;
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
      if (b.background) {
        await ctx.sb.from("marking_scripts").update({ status: "new", error: null, updated_at: new Date().toISOString() }).eq("id", s.id);
        later(() => mark({ sb: createServiceClient(), tenantId: ctx.tenant.id, userId: ctx.userId ?? null }, batch, id, s));
        return NextResponse.json({ script: out({ ...s, status: "new", error: null }), queued: true });
      }
      return NextResponse.json(await mark(whoOf(ctx), batch, id, s));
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
  // No student chosen (quick scan): the name written on the script is used; `label` names it if none can be read.
  const label = String(form.get("label") ?? "").trim().slice(0, 160) || null;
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
  const script = { ...row, pages: paths };
  // background=1 (the scanner): answer at once and mark after the response, so the next script can be scanned
  // straight away and a slow AI never meets the host's time limit. The page checks back for the result.
  if (String(form.get("background") ?? "") === "1") {
    later(() => mark({ sb: createServiceClient(), tenantId: ctx.tenant.id, userId: ctx.userId ?? null }, batch, id, script, label));
    return NextResponse.json({ script: out({ ...row, pages: paths, status: "new", error: null }), queued: true });
  }
  return NextResponse.json(await mark(whoOf(ctx), batch, id, script, label));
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
