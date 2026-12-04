import { forgetSchoolData } from "@/lib/school";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireCtx, ROLES, readJson, jsonError } from "@/lib/auth";
import { schoolCached, audienceOf } from "@/lib/shared-cache";
import { jsonWithEtag } from "@/lib/http-json";
import { fetchAllSafe } from "@/lib/fetch-all";

/**
 * Class groups (arms), subjects, subject-teacher assignments and the staff list for pickers.
 * ?mine=1: only the classes this person teaches, unless they see every class (migration 8300).
 */
export async function GET(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff);
  if (ctx instanceof NextResponse) return ctx;
  const tid = ctx.tenant.id;
  // The school's classes, subjects, teachers and class sizes: staff only (checked above), and every member
  // of staff may read all of them, so the answer is read once and shared by the school's staff.
  const base = await schoolCached({ tenant: tid, audience: audienceOf(ctx.roles), key: "structure", tables: ["class_groups", "subjects", "subject_offerings", "users", "students", "departments"] }, async () => {
    const [groups, subjects, offerings, teachers, students, departments] = await Promise.all([
      ctx.sb.from("class_groups").select("id,name,level,form_teacher_id,scheme_id").eq("tenant_id", tid).order("level").order("name"),
      ctx.sb.from("subjects").select("id,name,code,department_id").eq("tenant_id", tid).order("name"),
      ctx.sb.from("subject_offerings").select("id,class_group_id,subject_id,teacher_id").eq("tenant_id", tid),
      ctx.sb.from("users").select("id,full_name,email,role,extra_roles").eq("tenant_id", tid)
        .not("role", "in", "(student,parent)").eq("active", true).order("full_name"),
      // Every active student, page by page (one read stops at 1,000: big schools' class sizes were short).
      fetchAllSafe<{ class_group_id: string | null }>(() => ctx.sb.from("students").select("class_group_id").eq("tenant_id", tid).eq("status", "active").order("id")),
      ctx.sb.from("departments").select("id,name,head_user_id").eq("tenant_id", tid).order("name")
    ]);
    const counts: Record<string, number> = {};
    for (const s of students) if (s.class_group_id) counts[s.class_group_id] = (counts[s.class_group_id] ?? 0) + 1;
    return {
      class_groups: (groups.data ?? []).map((g: any) => ({ ...g, students: counts[g.id] ?? 0 })) as any[],
      subjects: subjects.data ?? [],
      offerings: (offerings.data ?? []) as any[],
      staff: teachers.data ?? [],
      departments: departments.data ?? []
    };
  });
  let mine: Set<string> | null = null;
  if (new URL(req.url).searchParams.get("mine") === "1") {
    // Before migration 8300 the check does not exist: show every class, as before. (Per person: not shared.)
    const { data: all, error: noRule } = await ctx.sb.rpc("sees_all_classes");
    if (!noRule && all !== true) {
      const { data: staff } = await ctx.sb.from("class_staff").select("class_group_id").eq("tenant_id", tid).eq("user_id", ctx.userId);
      mine = new Set<string>([
        ...base.class_groups.filter((g: any) => g.form_teacher_id === ctx.userId).map((g: any) => g.id),
        ...base.offerings.filter((o: any) => o.teacher_id === ctx.userId).map((o: any) => o.class_group_id),
        ...(staff ?? []).map((s: any) => s.class_group_id)
      ]);
    }
  }
  return jsonWithEtag(mine ? { ...base, class_groups: base.class_groups.filter((g: any) => mine!.has(g.id)) } : base);
}

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("class_group"), id: z.string().uuid().optional(), name: z.string().trim().min(1).max(60),
    level: z.string().trim().max(40).nullish(), form_teacher_id: z.string().uuid().nullish(), scheme_id: z.string().uuid().nullish() }),
  z.object({ kind: z.literal("subject"), id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80), code: z.string().trim().max(20).nullish() }),
  z.object({ kind: z.literal("offering"), class_group_id: z.string().uuid(), subject_id: z.string().uuid(), teacher_id: z.string().uuid().nullish() }),
  z.object({ kind: z.literal("offer_all"), class_group_id: z.string().uuid() }),
  z.object({ kind: z.literal("department"), id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80), head_user_id: z.string().uuid().nullish() }),
  z.object({ kind: z.literal("subject_department"), subject_id: z.string().uuid(), department_id: z.string().uuid().nullish() }),
  z.object({ kind: z.literal("delete"), table: z.enum(["class_groups", "subjects", "subject_offerings", "departments"]), id: z.string().uuid() })
]);

async function POST_write(req: NextRequest) {
  const ctx = await requireCtx(ROLES.admin);
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = parsed.data;
  const tid = ctx.tenant.id;
  const sb = ctx.sb;
  const dup = (m: string) => (m.includes("duplicate") ? "that name already exists" : m);

  if (b.kind === "class_group") {
    const row = { tenant_id: tid, name: b.name, level: b.level ?? null, form_teacher_id: b.form_teacher_id ?? null, scheme_id: b.scheme_id ?? null };
    const { data, error } = b.id
      ? await sb.from("class_groups").update(row).eq("tenant_id", tid).eq("id", b.id).select("id").single()
      : await sb.from("class_groups").insert(row).select("id").single();
    return error ? jsonError(dup(error.message)) : NextResponse.json(data);
  }
  if (b.kind === "department") {
    const row = { tenant_id: tid, name: b.name, head_user_id: b.head_user_id ?? null };
    const { data, error } = b.id
      ? await sb.from("departments").update(row).eq("tenant_id", tid).eq("id", b.id).select("id").single()
      : await sb.from("departments").insert(row).select("id").single();
    return error ? jsonError(dup(error.message)) : NextResponse.json(data);
  }
  if (b.kind === "subject_department") {
    const { error } = await sb.from("subjects").update({ department_id: b.department_id ?? null }).eq("tenant_id", tid).eq("id", b.subject_id);
    return error ? jsonError(error.message) : NextResponse.json({ ok: true });
  }
  if (b.kind === "subject") {
    const row = { tenant_id: tid, name: b.name, code: b.code ?? null };
    const { data, error } = b.id
      ? await sb.from("subjects").update(row).eq("tenant_id", tid).eq("id", b.id).select("id").single()
      : await sb.from("subjects").insert(row).select("id").single();
    return error ? jsonError(dup(error.message)) : NextResponse.json(data);
  }
  if (b.kind === "offering") {
    const { data, error } = await sb.from("subject_offerings").upsert(
      { tenant_id: tid, class_group_id: b.class_group_id, subject_id: b.subject_id, teacher_id: b.teacher_id ?? null },
      { onConflict: "class_group_id,subject_id" }).select("id").single();
    return error ? jsonError(error.message) : NextResponse.json(data);
  }
  if (b.kind === "offer_all") {
    const { data: subs } = await sb.from("subjects").select("id").eq("tenant_id", tid);
    const rows = (subs ?? []).map((s: { id: string }) => ({ tenant_id: tid, class_group_id: b.class_group_id, subject_id: s.id }));
    if (rows.length) {
      const { error } = await sb.from("subject_offerings").upsert(rows, { onConflict: "class_group_id,subject_id", ignoreDuplicates: true });
      if (error) return jsonError(error.message);
    }
    return NextResponse.json({ ok: true, added: rows.length });
  }
  const { error } = await sb.from(b.table).delete().eq("tenant_id", tid).eq("id", b.id);
  return error ? jsonError(error.message) : NextResponse.json({ ok: true });
}

/** Terms, grading schemes and classes changed here: the remembered school data is read fresh next time. */
export async function POST(...args: Parameters<typeof POST_write>) {
  try { return await POST_write(...args); } finally { forgetSchoolData(); }
}
