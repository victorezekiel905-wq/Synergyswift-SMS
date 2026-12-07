import { describe, it, expect } from "vitest";
import {
  GuideSchema, applyEdits, clampScore, countedTheory, guideFromAi, guideFromExam, keyLetter, markObjective, markingSystem, maxScore,
  matchStudent, normN, objectiveItem, scaleTo, scriptFromAi, totalScript, guidePrompt, type Guide, type GuideItem, type ScriptItem
} from "../src/lib/marking/marking";
import { fitSize, levels, stretchLevels } from "../src/lib/marking/enhance";
import { modulesInGroups, planModules, DEFAULT_PLANS, MODULE_GROUPS } from "../src/lib/saas";
import { NAV } from "../src/lib/nav";

const obj = (n: string, answer: string, marks = 1): GuideItem => ({ n, section: "objective", question: "", answer, marks });
const th = (n: string, marks: number, compulsory?: boolean): GuideItem => ({ n, section: "theory", question: `Q${n}`, answer: "points", marks, compulsory });
const guide = (items: GuideItem[], theory_best: number | null = null): Guide => ({ items, theory_best, notes: "" });

describe("objective answers are marked by the key", () => {
  it("compares letters, whatever the case, brackets or full stop", () => {
    const q = obj("1", "B. Abuja", 2);
    for (const w of ["B", "b", "(B)", "B.", " b "]) expect(markObjective(q, w)).toEqual({ score: 2, correct: true });
    for (const w of ["A", "C", "E"]) expect(markObjective(q, w)).toEqual({ score: 0, correct: false });
  });
  it("gives nothing for no answer, two answers or a scribble", () => {
    const q = obj("1", "B");
    for (const w of ["", "  ", "B/C", "BC", "B or C", "?"]) expect(markObjective(q, w).score).toBe(0);
  });
  it("accepts the option's words when the student wrote them instead of the letter", () => {
    expect(markObjective(obj("1", "C. Lagos State"), "lagos state").correct).toBe(true);
    expect(markObjective(obj("1", "C. Lagos State"), "Lagos").correct).toBe(false);
  });
  it("marks True/False, words and numbers", () => {
    expect(markObjective(obj("1", "True"), "T").correct).toBe(true);
    expect(markObjective(obj("1", "False"), "true").correct).toBe(false);
    expect(markObjective(obj("1", "Abuja or FCT"), "fct").correct).toBe(true);
    expect(markObjective(obj("1", "photosynthesis"), "Photosynthesis.").correct).toBe(true);
    expect(markObjective(obj("1", "25"), "25").correct).toBe(true);
    expect(markObjective(obj("1", "25"), "52").correct).toBe(false);
  });
  it("reads the key's letter", () => {
    expect(keyLetter("B")).toBe("B");
    expect(keyLetter("(c) water")).toBe("C");
    expect(keyLetter("d. Ten")).toBe("D");
    expect(keyLetter("Abuja")).toBe(null);
    expect(keyLetter("True")).toBe(null);
    expect(keyLetter("A")).toBe("A");
  });
  it("an empty key never marks anything right", () => {
    expect(markObjective(obj("1", ""), "B").score).toBe(0);
  });
  it("counts a letter written with its option's words", () => {
    const q = obj("1", "B. Abuja");
    for (const w of ["B. Abuja", "b) abuja", "(B) Abuja", "Option B", "B - Abuja", "B Abuja"]) expect(markObjective(q, w).correct).toBe(true);
    expect(markObjective(q, "C. Abuja").correct).toBe(false);
  });
  it("a key that starts with the word 'A' is a word, not option A", () => {
    expect(keyLetter("A noun")).toBe(null);
    expect(keyLetter("A. noun")).toBe("A");
    expect(markObjective(obj("1", "A noun"), "a noun").correct).toBe(true);
    expect(markObjective(obj("1", "A noun"), "A").correct).toBe(false);
  });
  it("matches question numbers however they were written", () => {
    for (const s of ["1", "Q1", "q 1", "1.", "Question 1", "No. 1", " 1 "]) expect(normN(s)).toBe("1");
    for (const s of ["1a", "1(a)", "1 (a)", "1.a", "Q1a"]) expect(normN(s)).toBe("1a");
    expect(normN("10")).not.toBe(normN("1"));
  });
  it("says why an objective answer is right or wrong", () => {
    expect(objectiveItem(obj("1", "B"), "B")).toMatchObject({ score: 1, found: true, why: "Correct." });
    const wrong = objectiveItem(obj("1", "B"), "c");
    expect(wrong.score).toBe(0);
    expect(wrong.why).toContain("B");
    expect(wrong.should_have).toBe("Answer: B");
    expect(objectiveItem(obj("1", "B"), "").found).toBe(false);
  });
  it("re-marks objective answers when the key is corrected", () => {
    const g1 = guide([obj("1", "B"), obj("2", "C")]);
    const first = applyEdits(g1, [], [{ section: "objective", n: "1", student_answer: "B" }, { section: "objective", n: "2", student_answer: "D" }]);
    expect(first.score).toBe(1);
    const fixed = applyEdits(guide([obj("1", "B"), obj("2", "D")]), first.items, []);
    expect(fixed.score).toBe(2);
    expect(fixed.items.find(i => i.n === "2")?.why).toBe("Correct.");
  });
});

describe("totals", () => {
  const g = guide([obj("1", "A"), obj("2", "B"), th("1", 10), th("2", 10), th("3", 10)]);
  const items = (scores: number[]): ScriptItem[] => [
    { n: "1", section: "objective", student_answer: "A", score: 1, max: 1, why: "", should_have: "", found: true },
    { n: "2", section: "objective", student_answer: "C", score: 0, max: 1, why: "", should_have: "", found: true },
    ...scores.map((s, i) => ({ n: String(i + 1), section: "theory" as const, student_answer: "x", score: s, max: 10, why: "", should_have: "", found: true }))
  ];
  it("adds every question when all count", () => {
    expect(maxScore(g)).toBe(32);
    expect(totalScript(g, items([7, 5.5, 3]))).toMatchObject({ score: 16.5, max: 32 });
  });
  it("answer any 2: the best two theory answers count, the rest are shown as not counted", () => {
    const g2 = { ...g, theory_best: 2 };
    expect(maxScore(g2)).toBe(22);
    const t = totalScript(g2, items([4, 9, 6]));
    expect(t.score).toBe(1 + 9 + 6);
    expect(t.items.filter(i => i.not_counted).map(i => i.n)).toEqual(["1"]);
  });
  it("a compulsory question always counts, even when it scored least", () => {
    const g3 = guide([th("1", 10, true), th("2", 10), th("3", 10)], 2);
    const its = [1, 9, 6].map((s, i) => ({ n: String(i + 1), section: "theory" as const, student_answer: "", score: s, max: 10, why: "", should_have: "", found: true }));
    expect([...countedTheory(g3, its)].sort()).toEqual(["1", "2"]);
    expect(totalScript(g3, its).score).toBe(10);
  });
  it("full marks with different marks per question: compulsory plus the largest others", () => {
    expect(maxScore(guide([th("1", 20, true), th("2", 10), th("3", 15), th("4", 5)], 3))).toBe(20 + 15 + 10);
  });
  it("scores stay between 0 and the question's marks, in halves", () => {
    expect(clampScore(11, 10)).toBe(10);
    expect(clampScore(-2, 10)).toBe(0);
    expect(clampScore(6.3, 10)).toBe(6.5);
    expect(clampScore(6.2, 10)).toBe(6);
    expect(clampScore(Number.NaN, 10)).toBe(0);
  });
  it("scales a score into the report card's part", () => {
    expect(scaleTo(34, 50, 60)).toBe(40.8);
    expect(scaleTo(50, 50, 60)).toBe(60);
    expect(scaleTo(0, 50, 60)).toBe(0);
    expect(scaleTo(10, 0, 60)).toBe(0);
    expect(scaleTo(1, 3, 40)).toBe(13.33);
  });
});

describe("the AI's answer becomes the script's marks", () => {
  const g = guide([obj("1", "B. Abuja"), obj("2", "C"), obj("3", "A"), th("1", 10), th("2", 5)]);
  it("objective is marked here by the key (not by the AI); theory is capped and checked", () => {
    const r = scriptFromAi(g, {
      student_name: "Ada Obi",
      objective: [{ n: "1", written: "b" }, { n: "2", written: "D" }, { n: "3", written: "" }],
      theory: [
        { n: "1", found: true, student_answer: "Plants make food using light", score: 14, why: "Good", should_have: "" },
        { n: "2", found: true, student_answer: "x", score: 2.3, why: "Partly", should_have: "Name two" }
      ],
      overall: "Well done", unreadable: ["3"]
    });
    const by = Object.fromEntries(r.items.map(i => [`${i.section}${i.n}`, i]));
    expect(by.objective1).toMatchObject({ score: 1, found: true, should_have: "" });
    expect(by.objective2).toMatchObject({ score: 0, student_answer: "D", should_have: "Answer: C" });
    expect(by.objective3).toMatchObject({ score: 0, found: false });
    expect(by.theory1!.score).toBe(10);
    expect(by.theory1!.should_have).toBe("");
    expect(by.theory2!.score).toBe(2.5);
    expect(r.unreadable).toEqual(["3"]);
    expect(totalScript(g, r.items)).toMatchObject({ score: 13.5, max: 18 });
  });
  it("questions the AI did not report are not attempted (0), and every guide question is on the script", () => {
    const r = scriptFromAi(g, { student_name: "", objective: [], theory: [{ n: "9", found: true, student_answer: "?", score: 5, why: "", should_have: "" }], overall: "", unreadable: [] });
    expect(r.items.map(i => `${i.section}${i.n}`)).toEqual(["objective1", "objective2", "objective3", "theory1", "theory2"]);
    expect(r.items.every(i => i.score === 0)).toBe(true);
    expect(r.items.find(i => i.section === "theory" && i.n === "1")!.should_have).toBe("points");
  });
  it("a question reported twice keeps the attempted, better-marked answer", () => {
    const r = scriptFromAi(g, { student_name: "", objective: [{ n: "1", written: "A" }, { n: "1", written: "B" }], overall: "", unreadable: [],
      theory: [{ n: "1", found: false, student_answer: "", score: 0, why: "", should_have: "" }, { n: "1", found: true, student_answer: "a", score: 6, why: "", should_have: "x" }] });
    expect(r.items.find(i => i.section === "theory" && i.n === "1")!.score).toBe(6);
    // The first reading of an objective answer is kept (a second, different one is not used to raise the score).
    expect(r.items.find(i => i.section === "objective" && i.n === "1")!.score).toBe(0);
  });
  it("a theory answer the AI marked 'not found' scores 0 whatever score it gave", () => {
    const r = scriptFromAi(g, { student_name: "", objective: [], overall: "", unreadable: [], theory: [{ n: "1", found: false, student_answer: "", score: 7, why: "", should_have: "" }] });
    expect(r.items.find(i => i.section === "theory" && i.n === "1")!.score).toBe(0);
  });
});

describe("the teacher's corrections", () => {
  const g = guide([obj("1", "B"), obj("2", "C"), th("1", 10), th("2", 10)], 1);
  const start = scriptFromAi(g, { student_name: "", objective: [{ n: "1", written: "A" }, { n: "2", written: "C" }], overall: "", unreadable: [],
    theory: [{ n: "1", found: true, student_answer: "a", score: 4, why: "w", should_have: "s" }, { n: "2", found: true, student_answer: "b", score: 6, why: "w", should_have: "s" }] }).items;
  it("a corrected objective letter is re-marked by the key", () => {
    const t = applyEdits(g, start, [{ n: "1", section: "objective", student_answer: "B" }]);
    expect(t.items.find(i => i.section === "objective" && i.n === "1")).toMatchObject({ score: 1, why: "Correct.", should_have: "" });
    expect(t.score).toBe(1 + 1 + 6);
  });
  it("an objective score cannot be typed in: it always follows the key", () => {
    const t = applyEdits(g, start, [{ n: "1", section: "objective", score: 1 }]);
    expect(t.items.find(i => i.section === "objective" && i.n === "1")!.score).toBe(0);
  });
  it("a theory score is kept within its marks and the best-N rule is applied again", () => {
    const t = applyEdits(g, start, [{ n: "1", section: "theory", score: 9.7 }]);
    expect(t.items.find(i => i.section === "theory" && i.n === "1")!.score).toBe(9.5);
    expect(t.items.find(i => i.section === "theory" && i.n === "2")!.not_counted).toBe(true);
    expect(t.score).toBe(0 + 1 + 9.5);
    expect(applyEdits(g, start, [{ n: "2", section: "theory", score: 50 }]).items.find(i => i.n === "2" && i.section === "theory")!.score).toBe(10);
  });
  it("a question added to the guide later appears on the script as not answered", () => {
    const g2 = guide([...g.items, obj("3", "D")], 1);
    const t = applyEdits(g2, start, []);
    expect(t.items.find(i => i.section === "objective" && i.n === "3")).toMatchObject({ score: 0, found: false });
    expect(t.max).toBe(3 + 10);
  });
  it("saving with no changes keeps every mark", () => {
    expect(applyEdits(g, start, []).score).toBe(totalScript(g, start).score);
  });
});

describe("guides", () => {
  it("from an exam in the system: objective numbered 1.. with lettered keys, theory 1.. with its guide", () => {
    const g = guideFromExam([
      { id: "p", type: "passage", prompt: "Read", points: 0, data: {}, answer: {} },
      { id: "a", type: "mcq_single", prompt: "<p>Capital?</p>", points: 1, data: { options: [{ id: "x", text: "Lagos" }, { id: "y", text: "Abuja" }] }, answer: { correct: "y" } },
      { id: "b", type: "true_false", prompt: "Sky is blue", points: 1, data: {}, answer: { correct: true } },
      { id: "c", type: "essay", prompt: "Explain osmosis", points: 10, data: {}, answer: { rubric: "Movement of water…" } },
      { id: "d", type: "short_answer", prompt: "H2O is?", points: 2, data: {}, answer: { accepted: ["water", "Water"] } }
    ]);
    expect(g.items.map(i => `${i.section}:${i.n}:${i.answer}:${i.marks}`)).toEqual(["objective:1:B. Abuja:1", "objective:2:True:1", "theory:1:Movement of water…:10", "objective:3:water or Water:2"]);
    expect(g.items[0]!.question).toContain("A. Lagos");
    expect(GuideSchema.safeParse(g).success).toBe(true);
  });
  it("read by the AI: cleaned (numbers, duplicates, marks, any-N)", () => {
    const g = guideFromAi({ notes: "", theory_best: 2, items: [
      { n: "Q1.", section: "objective", question: "", answer: "B", marks: 0, compulsory: false },
      { n: "1", section: "objective", question: "", answer: "C", marks: 1, compulsory: false },
      { n: "1", section: "theory", question: "", answer: "x", marks: 0, compulsory: true },
      { n: "2", section: "theory", question: "", answer: "y", marks: 15, compulsory: true },
      { n: "3", section: "theory", question: "", answer: "z", marks: 250, compulsory: false }
    ] });
    expect(g.items.map(i => `${i.section}:${i.n}:${i.marks}:${i.compulsory ?? ""}`)).toEqual(["objective:1:1:", "theory:1:10:true", "theory:2:15:true", "theory:3:100:"]);
    expect(g.theory_best).toBe(2);
    expect(guideFromAi({ notes: "", theory_best: 5, items: [{ n: "1", section: "theory", question: "", answer: "", marks: 10, compulsory: false }] }).theory_best).toBe(null);
  });
  it("the marker is told the marks, the guide, how strict to be, and to flag what it cannot read", () => {
    const g = guide([obj("1", "D. Zebra crossing"), th("1", 10, true)], 1);
    const p = guidePrompt(g);
    expect(p).toContain("Question 1 [10 marks, compulsory]");
    expect(p).not.toContain("Zebra"); // the objective key is never shown to the AI: the system marks objective itself
    const lenient = markingSystem("lenient", g, "Biology");
    expect(lenient).toContain("LENIENTLY");
    expect(lenient).toContain("own words");
    expect(lenient).toContain("CONTENT");
    expect(lenient).toContain("unreadable");
    expect(markingSystem("strict", g, null)).toContain("STRICTLY");
  });
});

describe("phone photos", () => {
  const px = (vals: number[]) => { const d = new Uint8ClampedArray(vals.length * 4); vals.forEach((v, i) => { d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }); return d; };
  it("a dim, grey photo is stretched: paper becomes white, pen dark", () => {
    const vals = Array.from({ length: 4000 }, (_, i) => (i % 10 === 0 ? 70 : 150));
    const d = px(vals);
    expect(stretchLevels(d)).toBe(true);
    const { lo, hi } = levels(d, 1);
    expect(lo).toBeLessThanOrEqual(10);
    expect(hi).toBeGreaterThanOrEqual(245);
  });
  it("a clear photo, or a blank page, is left alone", () => {
    const clear = px(Array.from({ length: 4000 }, (_, i) => (i % 10 === 0 ? 5 : 250)));
    const copy = clear.slice();
    expect(stretchLevels(clear)).toBe(false);
    expect(clear).toEqual(copy);
    expect(stretchLevels(px(Array.from({ length: 4000 }, () => 200)))).toBe(false);
  });
  it("pen colours keep their colour (the same stretch for red, green and blue)", () => {
    const d = new Uint8ClampedArray(4000 * 4);
    for (let i = 0; i < 4000; i++) { const red = i % 10 === 0; d.set(red ? [160, 60, 60, 255] : [150, 150, 150, 255], i * 4); }
    stretchLevels(d);
    expect(d[0]!).toBeGreaterThan(d[1]! + 60);
  });
  it("big photos are made smaller, small ones never bigger", () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 2400, h: 1800 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
    expect(fitSize(3000, 6000)).toEqual({ w: 1200, h: 2400 });
  });
});

describe("a module of its own", () => {
  it("is sold separately, in no plan, with its own menu section", () => {
    expect(MODULE_GROUPS.map(g => g.key)).toContain("marking");
    expect(modulesInGroups(["marking"])).toEqual(["marking"]);
    for (const p of DEFAULT_PLANS) expect(planModules(p.groups)).not.toContain("marking");
    const sec = NAV.find(s => s.id === "marking");
    expect(sec?.title).toBe("Marking");
    expect(sec?.links.every(l => l.module === "marking")).toBe(true);
  });
});

describe("a quick scan is matched to the student written on it", () => {
  const cls = [{ id: "a", name: "Ada Obi" }, { id: "b", name: "Bayo Obi" }, { id: "c", name: "Chinedu Ada Eze" }, { id: "d", name: "Ngozi Okafor" }, { id: "e", name: "Ngozi Okafor" }];
  it("needs two of the student's names, in any order, case and accents ignored", () => {
    expect(matchStudent("Ada Obi", cls)).toBe("a");
    expect(matchStudent("OBI, ADA", cls)).toBe("a");
    expect(matchStudent("Name: Bayo Obi  JSS2", cls)).toBe("b");
    expect(matchStudent("Chinedu Eze", cls)).toBe("c");
    expect(matchStudent("Adá Obí", cls)).toBe("a");
  });
  it("leaves anything doubtful for the teacher", () => {
    expect(matchStudent("Obi", cls)).toBe(null);
    expect(matchStudent("", cls)).toBe(null);
    expect(matchStudent("Emeka Obi", cls)).toBe(null);
    expect(matchStudent("Ngozi Okafor", cls)).toBe(null); // two students share the name
  });
  it("prefers the student whose names fit best", () => {
    expect(matchStudent("Chinedu Ada Eze", cls)).toBe("c");
  });
});
