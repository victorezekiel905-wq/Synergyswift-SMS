import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The "fresh after a save" header, as the request would carry it.
let freshHeader = false;
vi.mock("next/headers", () => ({ headers: async () => new Headers(freshHeader ? { "x-ss-fresh": "1" } : {}) }));

import { schoolCached, tablesChanged, applyVersionRows, resetSharedCache, stats, LIMITS, FALLBACK_TTL, following, cacheSize, audienceOf } from "@/lib/shared-cache";
import { cached as memo } from "@/lib/memo";

const A = "aaaaaaaa-0000-0000-0000-000000000001", B = "bbbbbbbb-0000-0000-0000-000000000002";
const later = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { resetSharedCache(); freshHeader = false; applyVersionRows([], true); /* following changes */ });
afterEach(() => { vi.useRealTimers(); Object.assign(LIMITS, { maxEntries: 3000, maxBytes: 24 * 1024 * 1024, maxEntryBytes: 4 * 1024 * 1024 }); });

describe("one database read for a rush of identical requests", () => {
  it("500 requests at once: the database is read once and all get the same answer", async () => {
    let reads = 0;
    // A read that takes a little while, as a real one does, so the rush arrives while it is still going.
    const load = async () => { reads++; await new Promise(r => setTimeout(r, 25)); return { timetable: ["Maths", "English"] }; };
    const answers = await Promise.all(Array.from({ length: 500 }, () => schoolCached({ tenant: A, audience: "staff", key: "tt", tables: ["timetable_entries"] }, load)));
    expect(reads).toBe(1);
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toEqual({ timetable: ["Maths", "English"] });
    expect(stats.coalesced + stats.hits).toBe(499);   // waited for the one read, or found its answer kept
    expect(stats.coalesced).toBeGreaterThan(0);
  });

  it("later requests are answered from memory", async () => {
    let reads = 0;
    const load = async () => ++reads;
    await schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, load);
    await schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, load);
    expect(reads).toBe(1);
    expect(stats.hits).toBe(1);
  });

  it("one school's answer never reaches another school", async () => {
    const a = await schoolCached({ tenant: A, audience: "staff", key: "settings", tables: ["tenant_settings"] }, async () => ({ school: "A" }));
    const b = await schoolCached({ tenant: B, audience: "staff", key: "settings", tables: ["tenant_settings"] }, async () => ({ school: "B" }));
    expect(a).toEqual({ school: "A" });
    expect(b).toEqual({ school: "B" });
    expect(await schoolCached({ tenant: B, audience: "staff", key: "settings", tables: ["tenant_settings"] }, async () => ({ school: "wrong" }))).toEqual({ school: "B" });
  });

  it("a failed read is not remembered: the next request tries again", async () => {
    let n = 0;
    const load = async () => { n++; if (n === 1) throw new Error("database down"); return "ok"; };
    await expect(schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, load)).rejects.toThrow("database down");
    expect(await schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, load)).toBe("ok");
    expect(n).toBe(2);
  });
});

describe("privacy: answers are shared only within one group of one school", () => {
  it("staff, students and parents of the same school never share an answer", async () => {
    const staff = await schoolCached({ tenant: A, audience: "staff", key: "tt", tables: ["timetable_entries"] }, async () => ({ for: "staff" }));
    const student = await schoolCached({ tenant: A, audience: "student", key: "tt", tables: ["timetable_entries"] }, async () => ({ for: "student" }));
    const parent = await schoolCached({ tenant: A, audience: "parent", key: "tt", tables: ["timetable_entries"] }, async () => ({ for: "parent" }));
    expect([staff, student, parent]).toEqual([{ for: "staff" }, { for: "student" }, { for: "parent" }]);
  });

  it("the group comes from the person's roles; any staff role makes them staff", () => {
    expect(audienceOf(["teacher"])).toBe("staff");
    expect(audienceOf(new Set(["parent", "bursar"]))).toBe("staff");
    expect(audienceOf(["student"])).toBe("student");
    expect(audienceOf(["parent"])).toBe("parent");
    expect(audienceOf(["alumni"])).toBe("member");
  });

  it("nothing is kept without a proper school id", async () => {
    let n = 0;
    await schoolCached({ tenant: "", audience: "staff", key: "k", tables: ["terms"] }, async () => ++n);
    await schoolCached({ tenant: "", audience: "staff", key: "k", tables: ["terms"] }, async () => ++n);
    await schoolCached({ tenant: "not-a-school", audience: "staff", key: "k", tables: ["terms"] }, async () => ++n);
    expect(n).toBe(3);
    expect(cacheSize().entries).toBe(0);
  });
});

describe("a change is seen at once", () => {
  it("a change to a table drops what was read from it, and nothing else", async () => {
    let tt = 0, settings = 0;
    const readTt = () => schoolCached({ tenant: A, audience: "staff", key: "tt", tables: ["timetable_entries", "subjects"] }, async () => ++tt);
    const readSettings = () => schoolCached({ tenant: A, audience: "staff", key: "settings", tables: ["tenant_settings"] }, async () => ++settings);
    await readTt(); await readSettings();
    tablesChanged(A, ["subjects"]);
    expect(await readTt()).toBe(2);          // read again
    expect(await readSettings()).toBe(1);    // untouched
  });

  it("a change in one school does not drop another school's answers", async () => {
    let a = 0, b = 0;
    await schoolCached({ tenant: A, audience: "staff", key: "tt", tables: ["timetable_entries"] }, async () => ++a);
    await schoolCached({ tenant: B, audience: "staff", key: "tt", tables: ["timetable_entries"] }, async () => ++b);
    tablesChanged(A, ["timetable_entries"]);
    await schoolCached({ tenant: A, audience: "staff", key: "tt", tables: ["timetable_entries"] }, async () => ++a);
    await schoolCached({ tenant: B, audience: "staff", key: "tt", tables: ["timetable_entries"] }, async () => ++b);
    expect([a, b]).toEqual([2, 1]);
  });

  it("changes made on the other server (the database's version table) drop answers here", async () => {
    let n = 0;
    const read = () => schoolCached({ tenant: A, audience: "staff", key: "acad", tables: ["terms"] }, async () => ++n);
    applyVersionRows([{ tenant_id: A, tbl: "terms", version: 4, changed_at: "2026-12-04T09:00:00Z" }], true);  // starting point
    await read(); await read();
    expect(n).toBe(1);
    applyVersionRows([{ tenant_id: A, tbl: "terms", version: 4, changed_at: "2026-12-04T09:00:00Z" }]);         // seen again: no change
    await read();
    expect(n).toBe(1);
    applyVersionRows([{ tenant_id: A, tbl: "terms", version: 5, changed_at: "2026-12-04T09:00:02Z" }]);         // a new version
    await read();
    expect(n).toBe(2);
  });

  it("an answer read while a change was being made is not kept as current", async () => {
    let n = 0;
    let release!: () => void;
    const slow = new Promise<void>(r => { release = r; });
    let started!: () => void;
    const reading = new Promise<void>(r => { started = r; });
    const first = schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, async () => { started(); await slow; return ++n; });
    await reading;
    tablesChanged(A, ["terms"]);   // the change lands while the first read is still running
    release();
    await first;
    expect(await schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, async () => ++n)).toBe(2);
  });

  it("the person who just saved gets fresh data (and refreshes it for everyone)", async () => {
    let n = 0;
    const read = () => schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, async () => ++n);
    await read();
    freshHeader = true;
    expect(await read()).toBe(2);
    freshHeader = false;
    expect(await read()).toBe(2);   // the fresh answer now serves the others
    expect(stats.fresh).toBe(1);
  });

  it("the school data each module keeps (current term, grading) is dropped with its tables", async () => {
    let n = 0;
    const term = () => memo(`sd:${A}:term`, 30_000, async () => ++n);
    await term(); await term();
    expect(n).toBe(1);
    tablesChanged(A, ["terms"]);
    await term();
    expect(n).toBe(2);
  });
});

describe("safety limits", () => {
  it("without the version table nothing is kept longer than a few seconds", async () => {
    resetSharedCache();          // not following changes
    expect(following()).toBe(false);
    vi.useFakeTimers();
    let n = 0;
    const read = () => schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"], ttlMs: 60_000 }, async () => ++n);
    await read();
    vi.advanceTimersByTime(FALLBACK_TTL - 100);
    await read();
    expect(n).toBe(1);
    vi.advanceTimersByTime(200);
    await read();
    expect(n).toBe(2);
  });

  it("an answer's own time limit still applies while following changes", async () => {
    vi.useFakeTimers();
    applyVersionRows([], true);
    let n = 0;
    const read = () => schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"], ttlMs: 10_000 }, async () => ++n);
    await read();
    vi.advanceTimersByTime(3_000);
    applyVersionRows([], false);   // the watcher is still alive
    await read();
    expect(n).toBe(1);
    vi.advanceTimersByTime(8_000);
    applyVersionRows([], false);
    await read();
    expect(n).toBe(2);
  });

  it("memory is bounded: the least recently used answers make room", async () => {
    LIMITS.maxEntries = 3;
    for (const k of ["a", "b", "c", "d"]) await schoolCached({ tenant: A, audience: "staff", key: k, tables: ["terms"] }, async () => k);
    expect(cacheSize().entries).toBe(3);
    let reread = false;
    await schoolCached({ tenant: A, audience: "staff", key: "a", tables: ["terms"] }, async () => { reread = true; return "a"; });
    expect(reread).toBe(true);     // "a" was the oldest
    expect(stats.evicted).toBeGreaterThan(0);
  });

  it("a very large answer is served but not kept", async () => {
    LIMITS.maxEntryBytes = 1000;
    let n = 0;
    const big = async () => { n++; return "x".repeat(2000); };
    await schoolCached({ tenant: A, audience: "staff", key: "big", tables: ["terms"] }, big);
    await schoolCached({ tenant: A, audience: "staff", key: "big", tables: ["terms"] }, big);
    expect(n).toBe(2);
  });

  it("shared answers cannot be changed by one request (they are frozen outside production)", async () => {
    const v = await schoolCached({ tenant: A, audience: "staff", key: "k", tables: ["terms"] }, async () => ({ list: [3, 1, 2] }));
    expect(() => { (v.list as number[]).sort(); }).toThrow();
  });
});
