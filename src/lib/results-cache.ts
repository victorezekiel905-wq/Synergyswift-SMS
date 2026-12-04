/**
 * Results day: thousands of parents and students open their results within minutes. Instead of one
 * query each, the school's published report cards are read once (only the light columns, about 300
 * bytes a card, never the full card), kept until a card is published, withdrawn or changed, and each
 * person is handed only the cards of the children they are allowed to see.
 *
 * Callers pass the student ids they have already checked the person may see (their own record, or
 * their children); nothing else is ever returned.
 */
import { schoolCached } from "@/lib/shared-cache";
import { fetchAll } from "@/lib/fetch-all";

export type PublishedCard = {
  id: string; student_id: string; kind: string | null; average: number | null; position: number | null; class_size: number | null;
  published_at: string | null; access_token: string; term_label: string | null; class_name: string | null; show_position: boolean | null; data_kind: string | null;
};

/** Schools with more cards than this are read per request (kept memory small on the servers). */
const MAX_CARDS = 25_000;
const COLS = "id,student_id,kind,average,position,class_size,published_at,access_token,term_label:data->>term_label,class_name:data->>class_name,show_position:data->scheme->show_position,data_kind:data->>kind";

async function readCards(svc: any, tenantId: string, studentIds?: string[]): Promise<PublishedCard[]> {
  return fetchAll<PublishedCard>(() => {
    let q = svc.from("report_cards").select(COLS).eq("tenant_id", tenantId).eq("status", "published");
    if (studentIds) q = q.in("student_id", studentIds);
    return q.order("published_at", { ascending: false }).order("id");
  }, MAX_CARDS + 1);
}

/** Published cards of these students, newest first (as one query would give them). */
export async function publishedCards(svc: any, tenantId: string, studentIds: string[]): Promise<PublishedCard[]> {
  if (!studentIds.length) return [];
  const index = await schoolCached<Map<string, PublishedCard[]> | null>(
    { tenant: tenantId, key: "published-cards", tables: ["report_cards"], ttlMs: 10 * 60_000, size: m => (m ? [...m.values()].reduce((n, l) => n + l.length, 0) * 600 : 0) },
    async () => {
      const rows = await readCards(svc, tenantId);
      if (rows.length > MAX_CARDS) return null;           // too many to keep: read per request instead
      const byStudent = new Map<string, PublishedCard[]>();
      for (const r of rows) { const l = byStudent.get(r.student_id); if (l) l.push(r); else byStudent.set(r.student_id, [r]); }
      return byStudent;
    });
  if (!index) return readCards(svc, tenantId, studentIds);
  const wanted = new Set(studentIds);
  const out = [...wanted].flatMap(id => index.get(id) ?? []);
  // Newest first across the children, like the single query it replaces.
  return out.sort((a, b) => String(b.published_at ?? "").localeCompare(String(a.published_at ?? "")) || a.id.localeCompare(b.id));
}
