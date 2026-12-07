import { NextRequest, NextResponse } from "next/server";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { schemeFor, subjectPartsFor, studentName } from "@/lib/school";
import { notifyGuardians } from "@/lib/notify";
import { broadcast } from "@/lib/messaging/templates";
import { scaleTo } from "@/lib/marking/marking";
import { loadBatch } from "@/lib/marking/server";

export const dynamic = "force-dynamic";

/**
 * Sends the checked scripts' scores to the report card's score sheet (score / paper total × the
 * part's marks, for the batch's term, subject and part), and when asked tells each parent the score.
 * Only scripts the teacher has checked, and only those linked to a student, are sent.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { to_results = true, to_parents = false } = await readJson<{ to_results?: boolean; to_parents?: boolean }>(req);
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);
  const { data: scripts } = await ctx.sb.from("marking_scripts").select("id,student_id,status,score,max_score").eq("batch_id", id);
  const ready = (scripts ?? []).filter((s: any) => s.status === "checked" && s.student_id && Number(s.max_score) > 0);
  const notReady = (scripts ?? []).filter((s: any) => s.status !== "checked").length;
  const noStudent = (scripts ?? []).filter((s: any) => s.status === "checked" && !s.student_id).length;
  if (!ready.length) return jsonError(notReady ? "check the scripts first: only checked scripts are sent" : "no checked scripts linked to a student yet");

  let pushed = 0;
  if (to_results) {
    if (!batch.term_id || !batch.subject_id || !batch.component_id || !batch.class_group_id) {
      return jsonError("set the class, subject, term and report-card part (Settings) before sending scores to the report card");
    }
    const own = (await subjectPartsFor(ctx.sb, ctx.tenant.id, batch.class_group_id)).get(batch.subject_id);
    const scheme = await schemeFor(ctx.sb, ctx.tenant.id, batch.class_group_id);
    const comp = (own ?? scheme?.components ?? []).find(c => c.id === batch.component_id);
    if (!comp) return jsonError(own ? "the chosen report-card part is not one of this subject's parts in this class" : "the chosen report-card part is not in this class's grading scheme");
    const now = new Date().toISOString();
    const rows = ready.map((s: any) => ({ tenant_id: ctx.tenant.id, term_id: batch.term_id, subject_id: batch.subject_id, component_id: comp.id, student_id: s.student_id,
      score: scaleTo(Number(s.score), Number(s.max_score), comp.max_score), source: `marking:${batch.id}`, entered_by: ctx.userId, updated_at: now }));
    // RLS: only the subject teacher, form teacher or admins may write these scores.
    const { error: e } = await ctx.sb.from("score_entries").upsert(rows, { onConflict: "term_id,student_id,subject_id,component_id" });
    if (e) return jsonError(e.message.includes("row-level security") ? "you can only send scores for subjects you teach" : e.message, 403);
    pushed = rows.length;
  }

  let parents = 0;
  if (to_parents) {
    const svc = createServiceClient();
    const ids = ready.map((s: any) => s.student_id as string);
    const { data: studs } = await svc.from("students").select("id,first_name,last_name,other_names").eq("tenant_id", ctx.tenant.id).in("id", ids);
    const byId = new Map((studs ?? []).map((s: any) => [s.id, s]));
    const score = new Map(ready.map((s: any) => [s.student_id, s]));
    const subject = batch.subject_id ? (await svc.from("subjects").select("name").eq("id", batch.subject_id).maybeSingle()).data?.name ?? null : null;
    const title = `${batch.title}${subject && !batch.title.toLowerCase().includes(subject.toLowerCase()) ? ` (${subject})` : ""}`;
    const base = new URL(req.url).origin;
    const r = await notifyGuardians(svc, {
      tenantId: ctx.tenant.id, studentIds: ids, kind: "exam_result", refId: batch.id, createdBy: ctx.userId,
      build: (brand, g, sid) => {
        const st: any = byId.get(sid); const s: any = score.get(sid);
        const pct = Math.round((Number(s.score) / Number(s.max_score)) * 100);
        return broadcast(brand, { guardianName: g.full_name, title: `${studentName(st)}: ${title}`,
          body: `${studentName(st)} scored ${Number(s.score)} out of ${Number(s.max_score)} (${pct}%) in ${title}.\n\nSee the report in the parent app: ${base}/parent` });
      }
    });
    parents = r.queued;
  }
  await ctx.sb.from("marking_batches").update({ sent_at: new Date().toISOString() }).eq("id", id);
  return NextResponse.json({ pushed, parents, not_checked: notReady, no_student: noStudent });
}
