/**
 * Everything a guardian may see about their own children. Used by the
 * logged-in parent portal and the passwordless /g/<token> portal.
 */
import { startOfTodayIso, studentName } from "./school";
import { familyExtras } from "./family";
import { familyGlance } from "./portal-server";
import { beginRequest } from "./request-actor";
import { reportKindOf, termName } from "./report-kind";
import { signPaths } from "./signed-urls";

export async function guardianByToken(svc: any, token: string) {
  const store = beginRequest();
  if (!/^[0-9a-f]{32,128}$/i.test(token)) return null;
  const { data } = await svc.from("guardians").select("id,tenant_id,full_name,email,phone,whatsapp_phone,notify_email,notify_whatsapp,tenants(status,timezone)")
    .eq("portal_token", token).maybeSingle();
  if (!data || data.tenants?.status !== "active") return null;
  store.actor = `guardian:${data.id}`;
  return data as { id: string; tenant_id: string; full_name: string; notify_email: boolean; notify_whatsapp: boolean; tenants: { timezone: string } };
}

export async function guardianOverview(svc: any, tenantId: string, guardianId: string, timezone: string) {
  // Two rounds of reads, each side by side: who the family is, then everything about the children.
  const [{ data: g }, { data: school }, { data: links }] = await Promise.all([
    svc.from("guardians").select("id,full_name,email,phone,whatsapp_phone,notify_email,notify_whatsapp,language")
      .eq("tenant_id", tenantId).eq("id", guardianId).maybeSingle(),
    svc.from("tenant_settings").select("school_name,logo_url,brand_color,phone,email,address").eq("tenant_id", tenantId).maybeSingle(),
    svc.from("student_guardians")
      .select("relation,can_pickup,students(id,user_id,first_name,last_name,other_names,admission_no,photo_url,status,class_group_id,class_groups(name))")
      .eq("tenant_id", tenantId).eq("guardian_id", guardianId)
  ]);
  if (!g) return null;
  const students = (links ?? []).filter((l: any) => l.students && l.students.status === "active");
  const ids = students.map((l: any) => l.students.id);
  const today = startOfTodayIso(timezone);
  const none = Promise.resolve({ data: [] });

  // Classroom points this week and the latest class story posts (photos as short-lived links).
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const classIds = [...new Set(students.map((l: any) => l.students.class_group_id).filter(Boolean))] as string[];
  const userIds = students.map((l: any) => l.students.user_id).filter(Boolean) as string[];
  const [gate, reports, codes, loans, { data: pts }, { data: posts }, extras, glance, { data: examScores }] = await Promise.all([
    ids.length ? svc.from("gate_events").select("student_id,direction,method,late,at,note").eq("tenant_id", tenantId).in("student_id", ids)
      .order("at", { ascending: false }).limit(60) : none,
    ids.length ? svc.from("report_cards").select("id,student_id,kind,average,position,class_size,published_at,access_token,data")
      .eq("tenant_id", tenantId).in("student_id", ids).eq("status", "published").order("published_at", { ascending: false }) : none,
    ids.length ? svc.from("pickup_codes").select("id,student_id,delegate_name,expires_at,created_at").eq("tenant_id", tenantId)
      .eq("guardian_id", guardianId).eq("status", "active").gt("expires_at", new Date().toISOString()) : none,
    ids.length ? svc.from("library_loans").select("student_id,due_at,library_books(title)").eq("tenant_id", tenantId).in("student_id", ids).is("returned_at", null) : none,
    ids.length ? svc.from("point_events").select("student_id,skill_name,points,note,created_at").eq("tenant_id", tenantId).in("student_id", ids).gte("created_at", weekAgo).order("created_at", { ascending: false }).limit(300) : none,
    ids.length && classIds.length ? svc.from("class_story_posts").select("id,class_group_id,body,photos,created_at,users:author_id(full_name)").eq("tenant_id", tenantId).in("class_group_id", classIds).order("created_at", { ascending: false }).limit(12) : none,
    familyExtras(svc, tenantId, guardianId, ids, classIds),
    familyGlance(svc, tenantId, timezone, students.map((l: any) => ({ id: l.students.id, class_group_id: l.students.class_group_id }))).catch(() => ({} as Record<string, any>)),
    // Exam scores the teacher sent to parents (results sent with "Parents" ticked). Empty until the
    // exam columns exist (the query fails quietly).
    userIds.length ? svc.from("exam_attempts").select("exam_id,student_user_id,total_score,max_score,submitted_at,exams!inner(title,results_released,results_to_parents,subjects(name))")
      .eq("tenant_id", tenantId).in("student_user_id", userIds).eq("status", "graded").eq("exams.results_released", true).eq("exams.results_to_parents", true)
      .order("submitted_at", { ascending: false }).limit(100) : none
  ]);
  const signed = await signPaths(svc, "class-story", (posts ?? []).flatMap((p: any) => p.photos ?? []), 3600);
  const story: { id: string; class_group_id: string; body: string | null; photos: string[]; author: string; created_at: string }[] = (posts ?? []).map((p: any) => ({
    id: p.id, class_group_id: p.class_group_id, body: p.body,
    photos: (p.photos ?? []).map((path: string) => signed.get(path)).filter(Boolean) as string[],
    author: p.users?.full_name ?? "Teacher", created_at: p.created_at
  }));
  return {
    guardian: g,
    school: school ?? null,
    extras,
    children: students.map((l: any) => {
      const s = l.students;
      const events = (gate.data ?? []).filter((e: any) => e.student_id === s.id);
      const todays = events.filter((e: any) => e.at >= today);
      return {
        id: s.id, name: studentName(s), admission_no: s.admission_no, photo_url: s.photo_url, class_group_id: s.class_group_id,
        class_name: s.class_groups?.name ?? null, relation: l.relation, can_pickup: l.can_pickup,
        on_site: todays.length ? todays[0].direction === "in" : false,
        today: todays.reverse(),
        recent_events: events.slice(0, 15),
        results: (reports.data ?? []).filter((r: any) => r.student_id === s.id).map((r: any) => ({
          id: r.id, kind: reportKindOf(r.kind, r.data), term: termName(r.data?.term_label), average: r.average, position: r.data?.scheme?.show_position ? r.position : null,
          class_size: r.class_size, published_at: r.published_at, access_token: r.access_token
        })),
        pickup_codes: (codes.data ?? []).filter((c: any) => c.student_id === s.id),
        loans: (loans.data ?? []).filter((x: any) => x.student_id === s.id).map((x: any) => ({ title: x.library_books?.title, due_at: x.due_at })),
        exams: s.user_id ? (examScores ?? []).filter((a: any) => a.student_user_id === s.user_id && Number(a.max_score)).slice(0, 20).map((a: any) => ({
          exam_id: a.exam_id, title: a.exams?.title ?? "Exam", subject: a.exams?.subjects?.name ?? null, score: Number(a.total_score), max: Number(a.max_score),
          percent: Math.round((Number(a.total_score) / Number(a.max_score)) * 100), at: a.submitted_at })) : [],
        glance: glance[s.id] ?? null,
        points: (() => { const mine = (pts ?? []).filter((e: any) => e.student_id === s.id); return { week: mine.reduce((n: number, e: any) => n + e.points, 0), recent: mine.slice(0, 10) }; })(),
        story: story.filter(p => p.class_group_id === s.class_group_id).slice(0, 6)
      };
    })
  };
}

export type GuardianIdentity = { tenantId: string; guardianId: string; timezone: string; name: string };

/**
 * Identifies the parent behind a request: by the private link token when one
 * is given, otherwise by the signed-in session. Returns an error message when
 * neither identifies a guardian.
 */
export async function identifyGuardian(svc: any, token: string | null | undefined, session: () => Promise<{ tenantId: string; userId: string; timezone: string } | null>): Promise<GuardianIdentity | { error: string; status: number }> {
  if (token) {
    const g = await guardianByToken(svc, token);
    if (!g) return { error: "This link is invalid or has been replaced.", status: 404 };
    return { tenantId: g.tenant_id, guardianId: g.id, timezone: g.tenants.timezone, name: g.full_name };
  }
  const s = await session();
  if (!s) return { error: "unauthenticated", status: 401 };
  const { data: g } = await svc.from("guardians").select("id,full_name").eq("tenant_id", s.tenantId).eq("user_id", s.userId).maybeSingle();
  if (!g) return { error: "no guardian record is linked to this account", status: 403 };
  return { tenantId: s.tenantId, guardianId: g.id, timezone: s.timezone, name: g.full_name };
}

/** True when the guardian is linked to the student. */
export async function guardianHasChild(svc: any, tenantId: string, guardianId: string, studentId: string): Promise<boolean> {
  const { data } = await svc.from("student_guardians").select("student_id").eq("tenant_id", tenantId).eq("guardian_id", guardianId).eq("student_id", studentId).maybeSingle();
  return Boolean(data);
}
