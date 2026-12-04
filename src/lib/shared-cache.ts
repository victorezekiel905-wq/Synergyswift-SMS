/**
 * The shared school cache: one database read for a rush of identical requests.
 *
 * What it does
 *   - Coalescing: when many requests ask for the same thing at once, the first one reads the database
 *     and the others wait for that answer (one query instead of hundreds at 8 a.m. or on results day).
 *   - Short-term memory: the answer is kept and served from memory until something it depends on
 *     changes, or its time runs out.
 *
 * Why it stays correct
 *   - Every key starts with the school (tenant) and the group asking (staff, students, parents). One school's
 *     answer can never reach another school, and staff, students and parents never share an answer, even
 *     where the database would show them the same rows today: if those rules change, nothing can leak.
 *   - Each entry names the tables it was read from. A database trigger (migration 11400) bumps a version
 *     for (school, table) on every change, made anywhere; each server looks for new versions about once
 *     a second and drops what changed, so both servers stay in step within about a second.
 *   - Whoever just saved something reads fresh: the browser sends "x-ss-fresh: 1" for a few seconds
 *     after any save (components/ui.tsx), and those requests skip the memory and refill it.
 *   - Permissions are not cached: each route still checks who is asking before it reads from here, and
 *     only shares an answer between people the database rules would show the same rows to.
 *   - Until the version table exists (or while it cannot be read) nothing is kept for more than 5 seconds.
 *
 * Cached values are shared between requests: treat them as read-only (in development they are frozen,
 * so a route that changes one fails loudly in tests instead of corrupting other people's answers).
 */
import { forget } from "@/lib/memo";

type Entry = { at: number; ttl: number; deps: string[]; vers: number[]; value: unknown; bytes: number };

const entries = new Map<string, Entry>();          // oldest first (a hit moves the entry to the end)
const pending = new Map<string, Promise<unknown>>();
const versions = new Map<string, number>();        // `${tenant}:${table}` -> local version
let usedBytes = 0;

export const LIMITS = { maxEntries: 3000, maxBytes: 24 * 1024 * 1024, maxEntryBytes: 4 * 1024 * 1024 };
/** How long anything is kept while changes cannot be followed (no version table yet). */
export const FALLBACK_TTL = 5_000;
const POLL_MS = 1_000;
/** Re-read versions changed this long before the last one seen: covers transactions that committed late. */
const OVERLAP_MS = 5_000;

export const stats = { hits: 0, misses: 0, coalesced: 0, fresh: 0, evicted: 0, invalidations: 0 };

const vkey = (tenant: string, table: string) => `${tenant}:${table}`;
const ver = (k: string) => versions.get(k) ?? 0;

/** The school data each module already keeps (lib/memo.ts) is dropped with the tables it comes from. */
const MEMO_TABLES: Record<string, (tenant: string) => void> = {
  tenants: t => forget(`ctx-school:${t}`),
  terms: t => forget(`sd:${t}:`),
  academic_sessions: t => forget(`sd:${t}:`),
  grading_schemes: t => forget(`sd:${t}:`),
  class_groups: t => forget(`sd:${t}:`)
};

/** Tables of a school changed: everything read from them is read again next time. */
export function tablesChanged(tenant: string, tables: readonly string[]) {
  for (const t of tables) {
    const k = vkey(tenant, t);
    versions.set(k, ver(k) + 1);
    MEMO_TABLES[t]?.(tenant);
  }
  stats.invalidations++;
}

// ------------------------------------------------------------------ following changes in the database

type VersionRow = { tenant_id: string; tbl: string; version: number | string; changed_at: string };
const watch = { started: false, healthy: false, lastOk: 0, busy: false, since: null as string | null, seen: new Map<string, number>() };

/** Whether changes made on other servers are being followed right now. */
export function following() { return watch.healthy && Date.now() - watch.lastOk < FALLBACK_TTL; }

/**
 * New rows from the version table (exported for tests). The first read only sets the starting point;
 * after that, a version higher than the one last seen (or a row not seen before) is a change.
 */
export function applyVersionRows(rows: VersionRow[], first = false) {
  for (const r of rows) {
    const k = vkey(r.tenant_id, r.tbl), v = Number(r.version), before = watch.seen.get(k);
    if (!first && (before === undefined || v > before)) tablesChanged(r.tenant_id, [r.tbl]);
    if (before === undefined || v > before) watch.seen.set(k, v);
    if (!watch.since || r.changed_at > watch.since) watch.since = r.changed_at;
  }
  watch.healthy = true;
  watch.lastOk = Date.now();
}

async function poll() {
  if (watch.busy) return;
  watch.busy = true;
  try {
    const { createServiceClient } = await import("@/lib/supabase/service");
    const svc = createServiceClient();
    const first = !watch.since && !watch.healthy;
    let q = svc.from("cache_versions").select("tenant_id,tbl,version,changed_at");
    // First time: only the latest change, as the starting point (nothing is cached from before it).
    q = first ? q.order("changed_at", { ascending: false }).limit(1)
              : q.gt("changed_at", new Date(Date.parse(watch.since ?? new Date(0).toISOString()) - OVERLAP_MS).toISOString()).order("changed_at").limit(5000);
    const { data, error } = await q;
    if (error) { watch.healthy = false; return; }
    if (first && !(data ?? []).length) watch.since = new Date().toISOString();
    applyVersionRows((data ?? []) as VersionRow[], first);
  } catch { watch.healthy = false; }
  finally { watch.busy = false; }
}

function startFollowing() {
  if (watch.started || typeof window !== "undefined" || process.env.NODE_ENV === "test" || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  watch.started = true;
  void poll();
  const timer = setInterval(() => { void poll(); }, POLL_MS);
  (timer as { unref?: () => void }).unref?.();
}

// ------------------------------------------------------------------ reading

/** This request asked for fresh data (the person has just saved something). */
async function freshRequested(): Promise<boolean> {
  try {
    const { headers } = await import("next/headers");
    return (await headers()).get("x-ss-fresh") === "1";
  } catch { return false; }  // outside a request (jobs, tests)
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    if (v instanceof Map) v.forEach(x => deepFreeze(x));
    else for (const x of Object.values(v as Record<string, unknown>)) deepFreeze(x);
  }
  return v;
}

function store(k: string, value: unknown, deps: string[], vers: number[], ttl: number, size?: (v: unknown) => number) {
  let bytes: number;
  try { bytes = size ? size(value) : JSON.stringify(value ?? null).length * 2; } catch { return; }
  if (bytes > LIMITS.maxEntryBytes) return;               // too big to keep: served, not remembered
  const old = entries.get(k);
  if (old) { usedBytes -= old.bytes; entries.delete(k); }
  if (process.env.NODE_ENV !== "production") deepFreeze(value);
  entries.set(k, { at: Date.now(), ttl, deps, vers, value, bytes });
  usedBytes += bytes;
  while (entries.size > LIMITS.maxEntries || usedBytes > LIMITS.maxBytes) {
    const [oldest, e] = entries.entries().next().value as [string, Entry];
    entries.delete(oldest); usedBytes -= e.bytes; stats.evicted++;
  }
}

/** The group a person's answers are shared within: staff, students or parents (never across them). */
export function audienceOf(roles: ReadonlySet<string> | readonly string[]): "staff" | "student" | "parent" | "member" {
  const r = new Set(roles);
  if (STAFF_ROLES.some(x => r.has(x))) return "staff";
  if (r.has("student")) return "student";
  if (r.has("parent")) return "parent";
  return "member";
}
const STAFF_ROLES = ["teacher", "school_admin", "it_admin", "platform_admin", "principal", "bursar", "librarian", "hr_manager", "qa_officer", "gate_officer",
  "transport_officer", "hostel_warden", "nurse", "admissions_officer", "cashier", "counsellor", "exam_officer"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A school's answer, read once and shared within one group of that school.
 * @param o.tenant    the school: always part of the key
 * @param o.audience  who may share it (audienceOf the person's roles): always part of the key
 * @param o.key     what is asked (include everything that changes the answer: class, teacher, date…)
 * @param o.tables  every table the answer is read from (a change to any of them drops it)
 * @param o.ttlMs   the most it is kept even without a change (default one minute)
 * @param o.size    for values JSON cannot measure (a Map): their approximate size in bytes
 */
export async function schoolCached<T>(
  o: { tenant: string; audience: ReturnType<typeof audienceOf>; key: string; tables: readonly string[]; ttlMs?: number; size?: (v: T) => number },
  load: () => Promise<T>
): Promise<T> {
  // No school, no sharing: an answer is never kept under a missing or malformed school.
  if (!UUID.test(o.tenant)) return load();
  startFollowing();
  const ttl = Math.min(o.ttlMs ?? 60_000, following() ? Number.POSITIVE_INFINITY : FALLBACK_TTL);
  const k = `${o.tenant}|${o.audience}|${o.key}`;
  const deps = o.tables.map(t => vkey(o.tenant, t));
  const fresh = await freshRequested();
  if (fresh) stats.fresh++;
  else {
    const e = entries.get(k);
    if (e && Date.now() - e.at < Math.min(e.ttl, ttl) && e.deps.every((d, i) => ver(d) === e.vers[i])) {
      entries.delete(k); entries.set(k, e);                 // most recently used
      stats.hits++;
      return e.value as T;
    }
    const p = pending.get(k);
    if (p) { stats.coalesced++; return p as Promise<T>; }
  }
  stats.misses++;
  const vers = deps.map(ver);                               // the versions this read starts from
  const p = load().then(value => {
    store(k, value, deps, vers, o.ttlMs ?? 60_000, o.size as ((v: unknown) => number) | undefined);
    return value;
  });
  const settled = p.finally(() => { if (pending.get(k) === settled) pending.delete(k); });
  pending.set(k, settled);
  return settled;
}

/** For tests: start empty. */
export function resetSharedCache() {
  entries.clear(); pending.clear(); versions.clear(); usedBytes = 0;
  watch.started = false; watch.healthy = false; watch.lastOk = 0; watch.since = null; watch.seen.clear();
  for (const k of Object.keys(stats) as (keyof typeof stats)[]) stats[k] = 0;
}
export const cacheSize = () => ({ entries: entries.size, bytes: usedBytes });
