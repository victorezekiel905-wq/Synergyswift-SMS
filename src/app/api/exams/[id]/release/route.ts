import { NextRequest, NextResponse } from "next/server";
import { requireCtx, ROLES, readJson, jsonError, denyUnless } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { loadQuestions, autoSubmitIfExpired } from "@/lib/exams/server";
import { schemeFor, subjectPartsFor, studentName } from "@/lib/school";
import { notifyGuardians } from "@/lib/notify";
import { staffRows, enqueue, tryDispatch } from "@/lib/messaging/outbox";
import { broadcast } from "@/lib/messaging/templates";

/**
 * Sends an exam's results out: to the students' dashboards, to their parents (parent app),
 * into the report card's score sheet (score / max × component max, for the exam's term,
 * subject and assessment component), with a message to each when asked.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireCtx(ROLES.staff, "exams");
  if (ctx instanceof NextResponse) return ctx;
  { const denied = denyUnless(ctx, "exams.publish"); if (denied) return denied; }
  // release: students see their scores; to_parents: their parents too; push_to_results: into the
  // report card's score sheet; notify: a message to each of them.
  const { push_to_results = false, release = true, to_parents = false, notify = false } =
    await readJson<{ push_to_results?: boolean; release?: boolean; to_parents?: boolean; notify?: boolean }>(req);
  const { data: exam } = await ctx.sb.from("exams").select("*").eq("tenant_id", ctx.tenant.id).eq("id", params.id).maybeSingle();
  if (!exam) return jsonError("not found", 404);
  const svc = createServiceClient();
  const questions = await loadQuestions(svc, exam.id);
  const { data: attempts } = await svc.from("exam_attempts").select("*").eq("exam_id", exam.id);
  const final = [];
  for (const a of attempts ?? []) final.push(await autoSubmitIfExpired(svc, a, questions));
  const pending = final.filter(a => a.status === "submitted").length;
  const running = final.filter(a => a.status === "in_progress" || a.status === "locked").length;

  let pushed = 0;
  const skipped: string[] = [];
  if (push_to_results) {
    if (!exam.term_id || !exam.subject_id || !exam.component_id || !exam.class_group_id) {
      return jsonError("set the exam's class, subject, term and result component (Settings tab) before pushing scores");
    }
    if (pending) return jsonError(`${pending} scripts still need manual marking`);
    const scheme = await schemeFor(ctx.sb, ctx.tenant.id, exam.class_group_id);
    // The subject's own parts when its teacher set them (9200), else the class's grading system.
    const own = (await subjectPartsFor(ctx.sb, ctx.tenant.id, exam.class_group_id)).get(exam.subject_id);
    const comp = (own ?? scheme?.components ?? []).find(c => c.id === exam.component_id);
    if (!comp) return jsonError(own ? "the selected result component is not one of this subject's parts in this class" : "the selected result component is not in this class's grading scheme");
    const { data: studs } = await svc.from("students").select("id,user_id").eq("tenant_id", ctx.tenant.id).in("user_id", final.map(a => a.student_user_id));
    const byUser = new Map((studs ?? []).map((s: any) => [s.user_id, s.id]));
    const rows = [];
    for (const a of final.filter(x => x.status === "graded")) {
      const sid = byUser.get(a.student_user_id);
      if (!sid || !Number(a.max_score)) { skipped.push(a.student_user_id); continue; }
      const scaled = Math.round((Number(a.total_score) / Number(a.max_score)) * comp.max_score * 100) / 100;
      rows.push({ tenant_id: ctx.tenant.id, term_id: exam.term_id, subject_id: exam.subject_id, component_id: comp.id,
        student_id: sid, score: scaled, source: `exam:${exam.id}`, entered_by: ctx.userId, updated_at: new Date().toISOString() });
    }
    if (rows.length) {
      // RLS: only the subject teacher / form teacher / admins may write these scores.
      const { error } = await ctx.sb.from("score_entries").upsert(rows, { onConflict: "term_id,student_id,subject_id,component_id" });
      if (error) return jsonError(error.message.includes("row-level security") ? "you can only push scores for subjects you teach" : error.message, 403);
    }
    pushed = rows.length;
  }
  if (release || to_parents) {
    const patch: Record<string, unknown> = { results_released: true };
    if (to_parents) patch.results_to_parents = true;
    if (notify) patch.results_sent_at = new Date().toISOString();
    const { error } = await ctx.sb.from("exams").update(patch).eq("id", exam.id);
    if (error) return jsonError(/results_to_parents|results_sent_at/.test(error.message)
      ? "Sending results to parents needs a database update: run \"Synergy Swift - Exam results to parents (run this).sql\" in Supabase, then try again."
      : error.message);
  }

  // Messages: each student whose script is marked, and (when chosen) their parents.
  let toStudents = 0, toParents = 0;
  if (notify && (release || to_parents)) {
    const graded = final.filter(a => a.status === "graded" && Number(a.max_score));
    const subject = exam.subject_id ? (await svc.from("subjects").select("name").eq("id", exam.subject_id).maybeSingle()).data?.name ?? null : null;
    const title = `${exam.title}${subject && !exam.title.toLowerCase().includes(subject.toLowerCase()) ? ` (${subject})` : ""}`;
    const base = new URL(req.url).origin;
    const rows = await staffRows(svc, { tenantId: ctx.tenant.id, userIds: graded.map(a => a.student_user_id), kind: "exam_result", refId: exam.id,
      subject: `Your result: ${title}`, text: `Your result for ${title} is ready. Open your dashboard to see it.`, url: `${base}/student` });
    if (rows.length) { await enqueue(svc, rows); toStudents = rows.length; }
    if (to_parents && graded.length) {
      const { data: studs } = await svc.from("students").select("id,user_id,first_name,last_name,other_names").eq("tenant_id", ctx.tenant.id).in("user_id", graded.map(a => a.student_user_id));
      const byStudent = new Map((studs ?? []).map((s: any) => [s.id, s]));
      const score = new Map(graded.map(a => [a.student_user_id, a]));
      const r = await notifyGuardians(svc, {
        tenantId: ctx.tenant.id, studentIds: [...byStudent.keys()] as string[], kind: "exam_result", refId: exam.id, createdBy: ctx.userId,
        build: (brand, g, sid) => {
          const s: any = byStudent.get(sid); const a: any = score.get(s.user_id);
          const pct = Math.round((Number(a.total_score) / Number(a.max_score)) * 100);
          return broadcast(brand, { guardianName: g.full_name, title: `${studentName(s)}: ${title}`,
            body: `${studentName(s)} scored ${Number(a.total_score)} out of ${Number(a.max_score)} (${pct}%) in ${title}.\n\nSee it in the parent app: ${base}/parent` });
        }
      });
      toParents = r.queued;
    } else if (toStudents) await tryDispatch(svc, { budgetMs: 4000 });
  }
  return NextResponse.json({ released: release || to_parents, to_parents, pushed, skipped: skipped.length, still_running: running, pending_manual: pending,
    messages: { students: toStudents, parents: toParents }, sent_before: Boolean(exam.results_sent_at) });
}
