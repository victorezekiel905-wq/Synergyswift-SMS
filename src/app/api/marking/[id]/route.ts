import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { studentName } from "@/lib/school";
import { GuideSchema, maxScore, totalScript, type ScriptItem } from "@/lib/marking/marking";
import { BUCKET, loadBatch } from "@/lib/marking/server";

export const dynamic = "force-dynamic";

/** One batch: its settings and guide, the class's students, and every script with its marks. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);
  const [{ data: scripts }, { data: studs }, subject, klass] = await Promise.all([
    ctx.sb.from("marking_scripts").select("id,student_id,student_name,pages,status,result,score,max_score,error,marked_at,updated_at").eq("batch_id", id).order("created_at"),
    batch.class_group_id
      ? ctx.sb.from("students").select("id,first_name,last_name,other_names,admission_no").eq("tenant_id", ctx.tenant.id).eq("class_group_id", batch.class_group_id).eq("status", "active").order("last_name").limit(400)
      : Promise.resolve({ data: [] }),
    batch.subject_id ? ctx.sb.from("subjects").select("name").eq("id", batch.subject_id).maybeSingle().then((r: any) => r.data?.name ?? null) : null,
    batch.class_group_id ? ctx.sb.from("class_groups").select("name").eq("id", batch.class_group_id).maybeSingle().then((r: any) => r.data?.name ?? null) : null
  ]);
  return NextResponse.json({
    batch: { ...batch, max: maxScore(batch.guide), subject, class_name: klass },
    students: (studs ?? []).map((s: any) => ({ id: s.id, name: studentName(s), admission_no: s.admission_no })),
    scripts: (scripts ?? []).map((s: any) => ({ ...s, pages: (s.pages ?? []).length }))
  });
}

const Patch = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  class_group_id: z.string().uuid().nullable().optional(),
  subject_id: z.string().uuid().nullable().optional(),
  term_id: z.string().uuid().nullable().optional(),
  component_id: z.string().uuid().nullable().optional(),
  strictness: z.enum(["lenient", "balanced", "strict"]).optional(),
  guide: GuideSchema.optional()
});

/** Changes the settings or the guide. A new guide re-adds every script (marks already given stay). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const p = Patch.safeParse(await readJson(req));
  if (!p.success) return jsonError(p.error.issues[0]?.message ?? "check the details");
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);
  const { error: e } = await ctx.sb.from("marking_batches").update({ ...p.data, updated_at: new Date().toISOString() }).eq("id", id);
  if (e) return jsonError(e.message, 500);
  // Totals follow the guide ("answer any N", marks per question).
  if (p.data.guide) {
    const guide = p.data.guide;
    const { data: scripts } = await ctx.sb.from("marking_scripts").select("id,result").eq("batch_id", id).not("result", "is", null);
    for (const s of scripts ?? []) {
      const marks = new Map(guide.items.map(g => [`${g.section}:${g.n}`, g.marks]));
      const items: ScriptItem[] = ((s.result?.items ?? []) as ScriptItem[]).filter(i => marks.has(`${i.section}:${i.n}`))
        .map(i => { const max = marks.get(`${i.section}:${i.n}`)!; return { ...i, max, score: Math.min(i.score, max) }; });
      const t = totalScript(guide, items);
      await ctx.sb.from("marking_scripts").update({ result: { ...s.result, items: t.items }, score: t.score, max_score: t.max, updated_at: new Date().toISOString() }).eq("id", s.id);
    }
  }
  return NextResponse.json({ ok: true });
}

/** Deletes the batch, its scripts and their scanned pages (scores already sent stay on the score sheet). */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { batch, error } = await loadBatch(ctx.sb, ctx.tenant.id, id);
  if (error) return jsonError(error, 503);
  if (!batch) return jsonError("not found", 404);
  const { data: scripts } = await ctx.sb.from("marking_scripts").select("pages").eq("batch_id", id);
  const paths = (scripts ?? []).flatMap((s: any) => s.pages ?? []);
  const { error: e } = await ctx.sb.from("marking_batches").delete().eq("id", id);
  if (e) return jsonError(e.message, 500);
  if (paths.length) await createServiceClient().storage.from(BUCKET).remove(paths).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
