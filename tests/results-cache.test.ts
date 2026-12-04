import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
import { publishedCards } from "@/lib/results-cache";
import { resetSharedCache, applyVersionRows, tablesChanged } from "@/lib/shared-cache";

const T = "11111111-0000-0000-0000-000000000001";
const card = (id: string, student: string, at: string) => ({ id, student_id: student, kind: "term", average: 70, position: 3, class_size: 30, published_at: at,
  access_token: "tok-" + id, term_label: "First Term 2026/2027", class_name: "JSS 1", show_position: true, data_kind: null });
let rows = [card("c1", "s1", "2026-12-01"), card("c2", "s2", "2026-12-02"), card("c3", "s1", "2026-12-03"), card("c4", "s3", "2026-12-01")];
let reads = 0;
let filtered: string[] | null = null;

// A stand-in for the database client: report_cards, published, optionally filtered to some students.
function fakeSvc() {
  const q: any = {
    _ids: null as string[] | null,
    select() { return q; }, eq() { return q; }, order() { return q; },
    in(_c: string, ids: string[]) { q._ids = ids; return q; },
    range(from: number, to: number) {
      reads++;
      filtered = q._ids;
      const all = (q._ids ? rows.filter(r => q._ids.includes(r.student_id)) : rows).slice().sort((a, b) => b.published_at.localeCompare(a.published_at));
      return Promise.resolve({ data: all.slice(from, to + 1), error: null });
    }
  };
  return { from: () => q };
}

beforeEach(() => { resetSharedCache(); applyVersionRows([], true); reads = 0; filtered = null;
  rows = [card("c1", "s1", "2026-12-01"), card("c2", "s2", "2026-12-02"), card("c3", "s1", "2026-12-03"), card("c4", "s3", "2026-12-01")]; });

describe("results day: the school's published results are read once", () => {
  it("each family gets only its own children's cards, newest first", async () => {
    const svc = fakeSvc();
    const mine = await publishedCards(svc, T, ["s1"]);
    expect(mine.map(c => c.id)).toEqual(["c3", "c1"]);
    const two = await publishedCards(svc, T, ["s2", "s3"]);
    expect(two.map(c => c.id)).toEqual(["c2", "c4"]);
    expect(await publishedCards(svc, T, ["nobody"])).toEqual([]);
    expect(await publishedCards(svc, T, [])).toEqual([]);
  });

  it("1,000 families opening results together read the database once", async () => {
    const svc = fakeSvc();
    await Promise.all(Array.from({ length: 1000 }, (_, i) => publishedCards(svc, T, ["s" + (1 + (i % 3))])));
    expect(reads).toBe(1);
  });

  it("publishing (a change to report cards) is seen at once", async () => {
    const svc = fakeSvc();
    expect((await publishedCards(svc, T, ["s2"])).length).toBe(1);
    rows.push(card("c5", "s2", "2026-12-04"));
    tablesChanged(T, ["report_cards"]);
    expect((await publishedCards(svc, T, ["s2"])).map(c => c.id)).toEqual(["c5", "c2"]);
  });

  it("a school too big to keep in memory is read per family instead (only their children)", async () => {
    rows = Array.from({ length: 25_001 }, (_, i) => card("x" + i, "s" + (i % 500), "2026-11-01"));
    const svc = fakeSvc();
    const got = await publishedCards(svc, T, ["s7"]);
    expect(got.every(c => c.student_id === "s7")).toBe(true);
    expect(filtered).toEqual(["s7"]);
  });
});
