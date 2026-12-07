import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { loadQuestions } from "@/lib/exams/server";
import { guideFromExam } from "@/lib/marking/marking";
import { MISSING, tableMissing } from "@/lib/marking/server";

export const dynamic = "force-dynamic";

/** The school's marking batches (one per paper and class), newest first. */
export async function GET() {
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.sb.from("marking_batches")
    .select("id,title,exam_id,class_group_id,subject_id,term_id,component_id,strictness,created_at,updated_at,sent_at,class_groups(name),subjects(name),marking_scripts(status)")
    .eq("tenant_id", ctx.tenant.id).order("created_at", { ascending: false }).limit(200);
  if (error) return tableMissing(error.message) ? jsonError(MISSING, 503) : jsonError(error.message, 500);
  const batches = (data ?? []).map((b: any) => {
    const s: { status: string }[] = b.marking_scripts ?? [];
    return { id: b.id, title: b.title, exam_id: b.exam_id, class_name: b.class_groups?.name ?? null, subject: b.subjects?.name ?? null, strictness: b.strictness,
      created_at: b.created_at, sent_at: b.sent_at, scripts: s.length, marked: s.filter(x => x.status === "marked" || x.status === "checked").length,
      checked: s.filter(x => x.status === "checked").length };
  });
  return NextResponse.json({ batches });
}

const Create = z.object({
  title: z.string().trim().min(1).max(160),
  exam_id: z.string().uuid().nullish(),
  class_group_id: z.string().uuid().nullish(),
  subject_id: z.string().uuid().nullish(),
  term_id: z.string().uuid().nullish(),
  component_id: z.string().uuid().nullish(),
  strictness: z.enum(["lenient", "balanced", "strict"]).default("lenient")
});

/** A new batch. With an exam from the system, its questions, key and guides become the marking guide. */
export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const p = Create.safeParse(await readJson(req));
  if (!p.success) return jsonError(p.error.issues[0]?.message ?? "check the details");
  const b = p.data;
  let guide = { items: [] as unknown[], theory_best: null as number | null, notes: "" };
  let fromExam: any = null;
  if (b.exam_id) {
    const { data: exam } = await ctx.sb.from("exams").select("id,title,class_group_id,subject_id,term_id,component_id").eq("tenant_id", ctx.tenant.id).eq("id", b.exam_id).maybeSingle();
    if (!exam) return jsonError("that exam was not found", 404);
    fromExam = exam;
    guide = guideFromExam(await loadQuestions(createServiceClient(), exam.id) as any);
  }
  const { data, error } = await ctx.sb.from("marking_batches").insert({
    tenant_id: ctx.tenant.id, title: b.title, exam_id: b.exam_id ?? null, strictness: b.strictness, guide, created_by: ctx.userId,
    class_group_id: b.class_group_id ?? fromExam?.class_group_id ?? null, subject_id: b.subject_id ?? fromExam?.subject_id ?? null,
    term_id: b.term_id ?? fromExam?.term_id ?? null, component_id: b.component_id ?? fromExam?.component_id ?? null
  }).select("id").single();
  if (error) return tableMissing(error.message) ? jsonError(MISSING, 503) : jsonError(error.message, 500);
  return NextResponse.json({ id: data.id }, { status: 201 });
}
