/**
 * The whole marking flow through the real API routes, with an in-memory database, file store and AI:
 * new batch -> guide (from an exam, and read from a document) -> scripts scanned and marked -> the
 * teacher's corrections -> a key fixed in the guide -> scores to the report card and parents.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/* ---------------- an in-memory database (the parts of supabase-js the routes use) ---------------- */
type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const files = new Map<string, Uint8Array>();
let ids = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  let payload: any = null, conflict: string[] = [], limitN = Infinity, orderBy: { col: string; asc: boolean } | null = null;
  const rows = () => (db[table] ??= []);
  const run = (): { data: any; error: any } => {
    if (op === "insert") {
      const list: any[] = (Array.isArray(payload) ? payload : [payload]).map((r: Row) => ({ id: uuid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r }));
      if (table === "marking_scripts") for (const r of list) if (r.student_id && rows().some(x => x.batch_id === r.batch_id && x.student_id === r.student_id)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
      rows().push(...list);
      return { data: list, error: null };
    }
    if (op === "upsert") {
      for (const r of payload as Row[]) {
        const hit = rows().find(x => conflict.every(c => x[c] === r[c]));
        if (hit) Object.assign(hit, r); else rows().push({ id: uuid(), ...r });
      }
      return { data: payload, error: null };
    }
    let hit = rows().filter(r => filters.every(f => f(r)));
    if (op === "update") { for (const r of hit) Object.assign(r, structuredClone(payload)); return { data: hit, error: null }; }
    if (op === "delete") {
      db[table] = rows().filter(r => !hit.includes(r));
      if (table === "marking_batches") db.marking_scripts = (db.marking_scripts ?? []).filter(s => !hit.some(b => b.id === s.batch_id));
      return { data: hit, error: null };
    }
    if (orderBy) hit = [...hit].sort((a, b) => (a[orderBy!.col] > b[orderBy!.col] ? 1 : -1) * (orderBy!.asc ? 1 : -1));
    return { data: hit.slice(0, limitN).map(r => structuredClone(r)), error: null };
  };
  const b: any = {
    select: () => b, eq: (c: string, v: any) => (filters.push(r => r[c] === v), b), neq: (c: string, v: any) => (filters.push(r => r[c] !== v), b),
    in: (c: string, v: any[]) => (filters.push(r => v.includes(r[c])), b), not: (c: string, _o: string, _v: any) => (filters.push(r => r[c] !== null && r[c] !== undefined), b),
    gte: () => b, like: () => b, order: (col: string, o?: { ascending?: boolean }) => ((orderBy = { col, asc: o?.ascending !== false }), b), limit: (n: number) => ((limitN = n), b),
    insert: (p: any) => ((op = "insert"), (payload = p), b), update: (p: any) => ((op = "update"), (payload = p), b), delete: () => ((op = "delete"), b),
    upsert: (p: any, o: { onConflict: string }) => ((op = "upsert"), (payload = p), (conflict = o.onConflict.split(",")), b),
    maybeSingle: async () => { const r = run(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error }; },
    single: async () => { const r = run(); const d = Array.isArray(r.data) ? r.data[0] ?? null : r.data; return { data: d, error: r.error ?? (d ? null : { message: "no rows" }) }; },
    then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej)
  };
  return b;
}
const storage = {
  from: () => ({
    upload: async (p: string, bytes: Uint8Array) => { files.set(p, bytes); return { error: null }; },
    download: async (p: string) => (files.has(p) ? { data: new Blob([files.get(p)! as BlobPart]), error: null } : { data: null, error: { message: "not found" } }),
    remove: async (ps: string[]) => { for (const p of ps) files.delete(p); return { error: null }; },
    createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://files.test/${p}` }, error: null })
  })
};
const sb = { from: query, storage };

/* ---------------- the modules around the routes ---------------- */
const T = "10000000-0000-4000-8000-000000000001", TEACHER = "20000000-0000-4000-8000-000000000001";
vi.mock("@/lib/auth", async orig => ({ ...(await orig<any>()), requireCtx: vi.fn(async () => ({ sb, tenant: { id: T, name: "Test School", modules: {} }, userId: TEACHER, role: "teacher" })) }));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => sb }));
const gen = vi.fn();
vi.mock("@/lib/ai", async orig => ({ ...(await orig<any>()), generateJson: (...a: any[]) => gen(...a) }));
const examQuestions = vi.fn();
vi.mock("@/lib/exams/server", () => ({ loadQuestions: (...a: any[]) => examQuestions(...a) }));
const PART = "30000000-0000-4000-8000-000000000001";
vi.mock("@/lib/school", async orig => ({ ...(await orig<any>()),
  schemeFor: async () => ({ components: [{ id: PART, name: "Exam", max_score: 60 }] }), subjectPartsFor: async () => new Map() }));
const notify = vi.fn(async (_svc: any, o: any) => ({ queued: o.studentIds.length }));
vi.mock("@/lib/notify", async orig => ({ ...(await orig<any>()), notifyGuardians: (...a: any[]) => notify(...(a as [any, any])) }));

const batches = await import("../src/app/api/marking/route");
const batch = await import("../src/app/api/marking/[id]/route");
const guideRoute = await import("../src/app/api/marking/[id]/guide/route");
const scriptsRoute = await import("../src/app/api/marking/[id]/scripts/route");
const sendRoute = await import("../src/app/api/marking/[id]/send/route");
const pageRoute = await import("../src/app/api/marking/[id]/page/route");
const { AiUnavailable } = await import("../src/lib/ai");

const json = (url: string, body: unknown, method = "POST") => new NextRequest(`https://x.test${url}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const form = (url: string, fields: Record<string, string>, pages: { name: string; bytes: Uint8Array }[]) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const p of pages) fd.append("file", new File([p.bytes as BlobPart], p.name));
  return new NextRequest(`https://x.test${url}`, { method: "POST", body: fd });
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);

const CLASS = "40000000-0000-4000-8000-000000000001", SUBJECT = "50000000-0000-4000-8000-000000000001", TERM = "60000000-0000-4000-8000-000000000001";
const ADA = "70000000-0000-4000-8000-000000000001", BAYO = "70000000-0000-4000-8000-000000000002", CHI = "70000000-0000-4000-8000-000000000003";

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  files.clear(); gen.mockReset(); notify.mockClear(); examQuestions.mockReset();
  db.students = [ADA, BAYO, CHI].map((id, i) => ({ id, tenant_id: T, class_group_id: CLASS, status: "active", first_name: ["Ada", "Bayo", "Chi"][i], last_name: "Test", other_names: null, admission_no: `A${i}` }));
  db.subjects = [{ id: SUBJECT, name: "Basic Science" }];
  db.class_groups = [{ id: CLASS, name: "JSS 1" }];
});

/** The AI reading a script: objective choices and theory marks as a script would come back. */
const aiScript = (objective: [string, string][], theory: { n: string; score: number; found?: boolean }[], extra: Partial<{ unreadable: string[] }> = {}) => ({
  student_name: "Ada Test", overall: "Good effort.", unreadable: extra.unreadable ?? [],
  objective: objective.map(([n, written]) => ({ n, written })),
  theory: theory.map(t => ({ n: t.n, found: t.found ?? true, student_answer: "…", score: t.score, why: "Some points", should_have: "More detail" }))
});

async function newBatch() {
  const r = await batches.POST(json("/api/marking", { title: "First Term Exam", class_group_id: CLASS, subject_id: SUBJECT, term_id: TERM, component_id: PART }));
  expect(r.status).toBe(201);
  return (await r.json()).id as string;
}
async function readGuide(id: string, guide: any) {
  gen.mockResolvedValueOnce(guide);
  const r = await guideRoute.POST(form(`/api/marking/${id}/guide`, { text: "OBJECTIVE 1. B 2. C ... THEORY ..." }, []), params(id));
  expect(r.status).toBe(200);
  return (await r.json()).guide;
}
const GUIDE = { notes: "", theory_best: 2, items: [
  { n: "1", section: "objective", question: "Capital of Nigeria? A. Lagos B. Abuja", answer: "B. Abuja", marks: 1, compulsory: false },
  { n: "2", section: "objective", question: "", answer: "C", marks: 1, compulsory: false },
  { n: "3", section: "objective", question: "", answer: "True", marks: 1, compulsory: false },
  { n: "1", section: "theory", question: "Define osmosis", answer: "movement of water…", marks: 10, compulsory: true },
  { n: "2", section: "theory", question: "Explain diffusion", answer: "…", marks: 10, compulsory: false },
  { n: "3", section: "theory", question: "Explain photosynthesis", answer: "…", marks: 10, compulsory: false }
] };
async function upload(id: string, fields: Record<string, string>, ai: any, pages = [{ name: "p1.jpg", bytes: JPEG }, { name: "p2.png", bytes: PNG }]) {
  if (ai instanceof Error) gen.mockRejectedValueOnce(ai); else gen.mockResolvedValueOnce(ai);
  const r = await scriptsRoute.POST(form(`/api/marking/${id}/scripts`, fields, pages), params(id));
  return { status: r.status, body: await r.json() };
}

describe("marking, end to end", () => {
  it("guide -> scripts -> corrections -> report card and parents, with every total exact", async () => {
    const id = await newBatch();
    const guide = await readGuide(id, GUIDE);
    expect(guide.items).toHaveLength(6);
    expect((await (await batch.GET(json(`/api/marking/${id}`, {}), params(id))).json()).batch.max).toBe(3 + 10 + 10);

    // Ada: objective B, C, T (all right); theory 1 = 8, 2 = 6, 3 = 7.5 (any 2 with Q1 compulsory: 8 + 7.5).
    const a = await upload(id, { student_id: ADA }, aiScript([["1", "B"], ["Q2", "c"], ["3.", "T"]], [{ n: "1", score: 8 }, { n: "2", score: 6 }, { n: "3", score: 7.5 }]));
    expect(a.status).toBe(200);
    expect(a.body.error).toBeUndefined();
    expect(a.body.script).toMatchObject({ status: "marked", score: 3 + 8 + 7.5, max_score: 23, pages: 2 });
    const notCounted = a.body.script.result.items.filter((i: any) => i.not_counted).map((i: any) => i.n);
    expect(notCounted).toEqual(["2"]);
    // The AI was given the photos and the guide, but never the objective key.
    const call = gen.mock.calls.at(-1)![0];
    expect(call.files.map((f: any) => f.mimeType)).toEqual(["image/jpeg", "image/png"]);
    expect(call.prompt).toContain("Define osmosis");
    expect(call.prompt).toContain("Marking guide: movement of water");
    expect(call.prompt).not.toContain("True"); // objective 3's key
    expect(call.task).toBe("marking_script");

    // Bayo: wrote "B. Abuja" for 1 (right), "D" for 2 (wrong), nothing for 3; theory 1 over-marked by the AI (12 -> 10), 2 = 3.3 (-> 3.5), 3 not attempted.
    const b = await upload(id, { student_id: BAYO }, aiScript([["1", "B. Abuja"], ["2", "D"], ["3", ""]], [{ n: "1", score: 12 }, { n: "2", score: 3.3 }, { n: "3", score: 5, found: false }], { unreadable: ["3"] }));
    expect(b.body.script.score).toBe(1 + 10 + 3.5);
    const bi = Object.fromEntries(b.body.script.result.items.map((i: any) => [`${i.section}${i.n}`, i]));
    expect(bi.objective2).toMatchObject({ score: 0, should_have: "Answer: C" });
    expect(bi.objective3).toMatchObject({ score: 0, found: false });
    expect(bi.theory3).toMatchObject({ score: 0, found: false });
    expect(b.body.script.result.unreadable).toEqual(["3"]);

    // The same student scanned again replaces the script (never two).
    const b2 = await upload(id, { student_id: BAYO }, aiScript([["1", "B"], ["2", "C"], ["3", "F"]], [{ n: "1", score: 9 }, { n: "2", score: 4 }]));
    expect(b2.body.script.id).toBe(b.body.script.id);
    expect(b2.body.script.score).toBe(2 + 9 + 4);
    expect(db.marking_scripts!.filter(s => s.student_id === BAYO)).toHaveLength(1);
    expect([...files.keys()].filter(k => k.includes(b.body.script.id))).toHaveLength(2); // old pages removed

    // The AI is down for Chi: the pages are kept, the script says why, and "Mark again" works later.
    const c = await upload(id, { student_id: CHI }, new AiUnavailable("The AI is busy right now. Try again in a minute.", 429));
    expect(c.status).toBe(200);
    expect(c.body.error).toContain("busy");
    expect(c.body.script.status).toBe("failed");
    gen.mockResolvedValueOnce(aiScript([["1", "A"], ["2", "C"], ["3", "True"]], [{ n: "1", score: 5 }]));
    const c2 = await (await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "remark", script_id: c.body.script.id }), params(id))).json();
    expect(c2.script).toMatchObject({ status: "marked", score: 2 + 5 });

    // The teacher corrects Chi: objective 1 was really "B" (re-marked by the key), theory 2 earns 6.5; then checks it.
    const save = await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: c.body.script.id, checked: true,
      items: [{ n: "1", section: "objective", student_answer: "B" }, { n: "2", section: "theory", score: 6.5, why: "Two points", should_have: "" }] }), params(id));
    const saved = (await save.json()).script;
    expect(saved).toMatchObject({ status: "checked", score: 3 + 5 + 6.5 });
    expect(saved.result.items.find((i: any) => i.section === "objective" && i.n === "1")).toMatchObject({ score: 1, why: "Correct." });

    // A wrong key fixed in the guide re-marks every script's objective answer (Bayo wrote D for 2).
    const fixed = { ...guide, items: guide.items.map((g: any) => (g.section === "objective" && g.n === "2" ? { ...g, answer: "D" } : g)) };
    const p = await batch.PATCH(json(`/api/marking/${id}`, { guide: fixed }, "PATCH"), params(id));
    expect(p.status).toBe(200);
    const after = Object.fromEntries(db.marking_scripts!.map(s => [s.student_id, s]));
    expect(after[ADA].score).toBe(2 + 8 + 7.5);          // Ada wrote C: now wrong
    expect(after[BAYO].score).toBe(1 + 9 + 4);            // the rescanned Bayo wrote C too: now wrong; 3 = F against True: wrong
    expect(after[CHI].status).toBe("checked");
    expect(after[CHI].score).toBe(2 + 5 + 6.5);           // Chi wrote C: now wrong; theory kept

    // Only checked scripts are sent; each into the report card part out of 60.
    let s = await sendRoute.POST(json(`/api/marking/${id}/send`, { to_results: true, to_parents: true }), params(id));
    let sj = await s.json();
    expect(sj).toMatchObject({ pushed: 1, parents: 1, not_checked: 2 });
    expect(db.score_entries).toEqual([expect.objectContaining({ student_id: CHI, term_id: TERM, subject_id: SUBJECT, component_id: PART, score: Math.round((13.5 / 23) * 60 * 100) / 100, source: `marking:${id}` })]);
    expect(notify.mock.calls[0]![1].studentIds).toEqual([CHI]);

    // Check the others and send again: scores are updated in place, never doubled.
    for (const st of db.marking_scripts!.filter(x => x.status !== "checked")) {
      await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: st.id, checked: true, items: [] }), params(id));
    }
    s = await sendRoute.POST(json(`/api/marking/${id}/send`, { to_results: true }), params(id));
    sj = await s.json();
    expect(sj.pushed).toBe(3);
    expect(db.score_entries).toHaveLength(3);
    const byStudent = Object.fromEntries(db.score_entries!.map(e => [e.student_id, e.score]));
    expect(byStudent[ADA]).toBe(Math.round((17.5 / 23) * 60 * 100) / 100);
    expect(byStudent[BAYO]).toBe(Math.round((14 / 23) * 60 * 100) / 100);
    expect(db.marking_batches![0]!.sent_at).toBeTruthy();
  });

  it("a guide from an exam in the system, and a script for a student not on the class list", async () => {
    examQuestions.mockResolvedValue([
      { id: "q1", type: "mcq_single", prompt: "2 + 2?", points: 1, data: { options: [{ id: "a", text: "3" }, { id: "b", text: "4" }] }, answer: { correct: "b" } },
      { id: "q2", type: "essay", prompt: "Explain zero", points: 5, data: {}, answer: { rubric: "Nothing; place holder" } }
    ]);
    db.exams = [{ id: "80000000-0000-4000-8000-000000000001", tenant_id: T, title: "Maths test", class_group_id: CLASS, subject_id: SUBJECT, term_id: TERM, component_id: PART }];
    const r = await batches.POST(json("/api/marking", { title: "Maths test", exam_id: db.exams[0]!.id }));
    const id = (await r.json()).id;
    const b = db.marking_batches!.find(x => x.id === id)!;
    expect(b.guide.items.map((i: any) => `${i.section}${i.n}:${i.answer}`)).toEqual(["objective1:B. 4", "theory1:Nothing; place holder"]);
    expect(b).toMatchObject({ class_group_id: CLASS, term_id: TERM, component_id: PART });
    const v = await upload(id, { student_name: "New pupil" }, aiScript([["1", "4"]], [{ n: "1", score: 5 }]));
    expect(v.body.script).toMatchObject({ student_id: null, student_name: "New pupil", score: 6, max_score: 6 });
    // Checked but not linked to a student: not sent (and said so).
    await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: v.body.script.id, checked: true, items: [] }), params(id));
    const s = await (await sendRoute.POST(json(`/api/marking/${id}/send`, {}), params(id))).json();
    expect(s.error).toContain("no checked scripts linked to a student");
    // Linked to a student: sent.
    await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: v.body.script.id, checked: true, student_id: ADA, items: [] }), params(id));
    expect((await (await sendRoute.POST(json(`/api/marking/${id}/send`, {}), params(id))).json()).pushed).toBe(1);
  });

  it("refuses what it should: no guide yet, bad files, a student of another school, too many pages, a second script for one student", async () => {
    const id = await newBatch();
    expect((await upload(id, { student_id: ADA }, aiScript([], []))).body.error).toContain("marking guide first");
    gen.mockReset();
    await readGuide(id, GUIDE);
    expect((await upload(id, { student_id: ADA }, aiScript([], []), [{ name: "x.heic", bytes: new Uint8Array([0, 0, 0, 24, 0x66, 0x74]) }])).body.error).toContain("use photos");
    expect((await upload(id, { student_id: ADA }, aiScript([], []), [])).body.error).toContain("add the scanned pages");
    expect((await upload(id, { student_id: "90000000-0000-4000-8000-000000000009" }, aiScript([], []))).status).toBe(404);
    const many = Array.from({ length: 17 }, (_, i) => ({ name: `p${i}.jpg`, bytes: JPEG }));
    expect((await upload(id, { student_id: ADA }, aiScript([], []), many)).body.error).toContain("at most 16");
    const big = new Uint8Array(6 * 1024 * 1024); big.set(JPEG);
    expect((await upload(id, { student_id: ADA }, aiScript([], []), [{ name: "big.jpg", bytes: big }])).body.error).toContain("too large");
    gen.mockReset();
    const a = await upload(id, { student_id: ADA }, aiScript([["1", "B"]], []));
    const nameOnly = await upload(id, { student_name: "Visitor" }, aiScript([], []));
    const clash = await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: nameOnly.body.script.id, student_id: ADA, items: [] }), params(id));
    expect((await clash.json()).error).toContain("already has a script");
    expect(a.body.script.id).toBeTruthy();
    // Sending with no part chosen is refused clearly.
    await batch.PATCH(json(`/api/marking/${id}`, { component_id: null }, "PATCH"), params(id));
    await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "save", script_id: a.body.script.id, checked: true, items: [] }), params(id));
    expect((await (await sendRoute.POST(json(`/api/marking/${id}/send`, {}), params(id))).json()).error).toContain("report-card part");
  });

  it("quick scan: no student chosen; named from the paper and matched to the class only when clear", async () => {
    const id = await newBatch();
    await readGuide(id, GUIDE);
    const named = (who: string) => ({ ...aiScript([["1", "B"]], [{ n: "1", score: 7 }]), student_name: who });
    // "Test Ada" in any order -> Ada; one photo, one script.
    const a = await upload(id, { label: "Scan 1 (10:00)" }, named("TEST, Ada"), [{ name: "p.jpg", bytes: JPEG }]);
    expect(a.status).toBe(200);
    expect(a.body.script).toMatchObject({ student_id: ADA, status: "marked", score: 8, pages: 1 });
    // The same name again: Ada already has a script, so this one stays unlinked (the teacher decides).
    const again = await upload(id, { label: "Scan 2 (10:00)" }, named("Ada Test"));
    expect(again.body.script).toMatchObject({ student_id: null, student_name: "Ada Test" });
    // No readable name: called by its scan label; one name alone is not enough to link.
    expect((await upload(id, { label: "Scan 3 (10:00)" }, named(""))).body.script).toMatchObject({ student_id: null, student_name: "Scan 3 (10:00)" });
    expect((await upload(id, { label: "Scan 4" }, named("Bayo"))).body.script).toMatchObject({ student_id: null, student_name: "Bayo" });
    // A name typed by the teacher is kept, never swapped for a match.
    expect((await upload(id, { student_name: "Visitor" }, named("Chi Test"))).body.script).toMatchObject({ student_id: null, student_name: "Visitor" });
    // A failed quick scan keeps its label and can be marked again.
    const failed = await upload(id, { label: "Scan 6" }, new Error("AI down"));
    expect(failed.body.script).toMatchObject({ status: "failed", student_name: "Scan 6" });
    gen.mockResolvedValueOnce(named("Chi Test"));
    const re = await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "remark", script_id: failed.body.script.id }), params(id));
    expect((await re.json()).script).toMatchObject({ status: "marked", student_id: CHI });
    // Without a class nothing is linked; scripts are named from the paper.
    const r = await batches.POST(json("/api/marking", { title: "Quick" }));
    const loose = (await r.json()).id;
    await readGuide(loose, GUIDE);
    expect((await upload(loose, {}, named("Bayo Test"))).body.script).toMatchObject({ student_id: null, student_name: "Bayo Test", score: 8 });
    const all = await (await batch.GET(json(`/api/marking/${loose}`, {}), params(loose))).json();
    expect(all.students).toEqual([]);
    expect(all.scripts).toHaveLength(1);
  });

  it("the scanner: each scan is answered at once and marked in the background", async () => {
    const id = await newBatch();
    await readGuide(id, GUIDE);
    const settle = async (sid: string) => { for (let i = 0; i < 50 && db.marking_scripts!.find(s => s.id === sid)?.status === "new"; i++) await new Promise(r => setTimeout(r, 5)); };
    const names = ["Ada Test", "Bayo Test", "Chi Test", "", "Someone Else"];
    const sent: any[] = [];
    for (const [i, n] of names.entries()) {
      gen.mockResolvedValueOnce({ ...aiScript([["1", "B"]], [{ n: "1", score: 6 }]), student_name: n });
      const s = await (await scriptsRoute.POST(form(`/api/marking/${id}/scripts`, { label: `Scan ${i + 1}`, background: "1" }, [{ name: "p.jpg", bytes: JPEG }]), params(id))).json();
      expect(s).toMatchObject({ queued: true, script: { status: "new", pages: 1 } });
      await settle(s.script.id);
      sent.push(s);
    }
    const rows = sent.map(s => db.marking_scripts!.find(x => x.id === s.script.id)!);
    expect(rows.map(r => r.status)).toEqual(["marked", "marked", "marked", "marked", "marked"]);
    expect(rows.map(r => r.score)).toEqual([7, 7, 7, 7, 7]);
    expect(rows.map(r => r.student_id)).toEqual([ADA, BAYO, CHI, null, null]);
    expect(rows[3]!.student_name).toBe("Scan 4");
    // Usage is counted against the school and the teacher even though no request is open any more.
    expect(gen.mock.calls.at(-1)![0]).toMatchObject({ task: "marking_script", tenantId: T });
    // An AI failure in the background is saved on the script, and "Try again" marks it in the background too.
    gen.mockRejectedValueOnce(new Error("The AI is busy right now."));
    const bad = await (await scriptsRoute.POST(form(`/api/marking/${id}/scripts`, { label: "Scan 6", background: "1" }, [{ name: "p.jpg", bytes: JPEG }]), params(id))).json();
    await settle(bad.script.id);
    expect(db.marking_scripts!.find(x => x.id === bad.script.id)).toMatchObject({ status: "failed", error: "The AI is busy right now." });
    gen.mockResolvedValueOnce({ ...aiScript([["1", "A"]], []), student_name: "" });
    const re = await (await scriptsRoute.POST(json(`/api/marking/${id}/scripts`, { action: "remark", script_id: bad.script.id, background: true }), params(id))).json();
    expect(re).toMatchObject({ queued: true, script: { status: "new" } });
    await settle(bad.script.id);
    expect(db.marking_scripts!.find(x => x.id === bad.script.id)).toMatchObject({ status: "marked", score: 0, student_name: "Scan 6" });
  });

  it("pages open through a short-lived link; deleting a script or the batch removes its pages", async () => {
    const id = await newBatch();
    await readGuide(id, GUIDE);
    const a = await upload(id, { student_id: ADA }, aiScript([["1", "B"]], []));
    const page = await pageRoute.GET(new NextRequest(`https://x.test/api/marking/${id}/page?script=${a.body.script.id}&i=1`), params(id));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toContain(`/${a.body.script.id}/`);
    expect((await pageRoute.GET(new NextRequest(`https://x.test/api/marking/${id}/page?script=${a.body.script.id}&i=5`), params(id))).status).toBe(404);
    expect(files.size).toBe(2);
    await scriptsRoute.DELETE(new NextRequest(`https://x.test/api/marking/${id}/scripts?script_id=${a.body.script.id}`, { method: "DELETE" }), params(id));
    expect(files.size).toBe(0);
    await upload(id, { student_id: BAYO }, aiScript([], []));
    expect(files.size).toBe(2);
    await batch.DELETE(new NextRequest(`https://x.test/api/marking/${id}`, { method: "DELETE" }), params(id));
    expect(files.size).toBe(0);
    expect(db.marking_scripts).toHaveLength(0);
  });

  it("reading a guide: Word text and photos go to the AI; nothing found is said plainly", async () => {
    const id = await newBatch();
    gen.mockResolvedValueOnce({ notes: "", theory_best: null, items: [] });
    const r = await guideRoute.POST(form(`/api/marking/${id}/guide`, {}, [{ name: "guide.jpg", bytes: JPEG }]), params(id));
    expect(r.status).toBe(422);
    expect(gen.mock.calls[0]![0].files[0].mimeType).toBe("image/jpeg");
    expect((await guideRoute.POST(form(`/api/marking/${id}/guide`, {}, []), params(id))).status).toBe(400);
  });
});
