/**
 * Script marking: pen-and-paper scripts, scanned, marked by AI against the marking guide.
 *  - The guide: objective items (a key) and theory items (what earns the marks), each with its marks;
 *    theory may be "answer any N" with some questions compulsory.
 *  - Objective answers are marked here, by comparing the letter the student wrote with the key, so a
 *    wrong reading by the AI can be seen and changed but the rule is never "creative".
 *  - Theory is marked by the AI, fairly and (by default) not strictly: right ideas in the student's own
 *    words earn the marks; spelling and grammar cost nothing unless the meaning is lost.
 *  - Questions answered in a different order (or a shuffled paper) are matched by their content.
 * Pure: shared by the server and the browser, unit tested.
 */
import { z } from "zod/v4";

export const STRICTNESS = [
  { id: "lenient", label: "Lenient (recommended)", hint: "Credit for right ideas in the student's own words; generous part marks" },
  { id: "balanced", label: "Balanced", hint: "Main points needed for full marks; fair part marks" },
  { id: "strict", label: "Strict", hint: "Close to the guide; part marks only for clearly correct points" }
] as const;
export type Strictness = (typeof STRICTNESS)[number]["id"];

const label = z.string().trim().min(1).max(12);
export const GuideItemSchema = z.object({
  n: label,
  section: z.enum(["objective", "theory"]),
  question: z.string().max(2000).default(""),
  /** Objective: the key, e.g. "B" or "B. Abuja" or "True". Theory: what earns the marks. */
  answer: z.string().max(8000).default(""),
  marks: z.number().min(0).max(100),
  compulsory: z.boolean().optional()
});
export type GuideItem = z.infer<typeof GuideItemSchema>;

export const GuideSchema = z.object({
  items: z.array(GuideItemSchema).max(300),
  /** Theory: count only the best N questions answered (with compulsory ones always counted). Null: all. */
  theory_best: z.number().int().min(1).max(50).nullable().default(null),
  notes: z.string().max(4000).default("")
});
export type Guide = z.infer<typeof GuideSchema>;

/** One question's mark on a script. */
export type ScriptItem = {
  n: string; section: "objective" | "theory";
  /** What the student wrote (objective: the letter or word; theory: a short transcript). */
  student_answer: string;
  score: number; max: number;
  /** Why this mark. */
  why: string;
  /** What the student should have written or done (empty when full marks). */
  should_have: string;
  /** The student answered it (false: left out). */
  found: boolean;
  /** Theory beyond "answer any N": marked but not counted. */
  not_counted?: boolean;
};
export type ScriptResult = { items: ScriptItem[]; overall: string; unreadable: string[] };

/* ---------------- the guide from an exam in the system ---------------- */

type ExamQuestion = { id: string; type: string; prompt: string; points: number; data: Record<string, any>; answer: Record<string, any>; section?: string | null };
const THEORY_TYPES = new Set(["essay", "code", "drawing", "audio_response", "file_upload"]);
const LETTERS = "ABCDEFGHIJ";

/** Plain text of a prompt that may be HTML. */
export function plain(s: unknown): string {
  return String(s ?? "").replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** The objective key in words: "B. Abuja", "True", "Lagos or Ikeja"… */
function objectiveKey(q: ExamQuestion): string {
  const d = q.data ?? {}, a = q.answer ?? {};
  const opts: { id: string; text: string }[] = d.options ?? [];
  const lettered = (id: string) => { const i = opts.findIndex(o => o.id === id); return i < 0 ? "" : `${LETTERS[i]}. ${plain(opts[i]!.text)}`; };
  switch (q.type) {
    case "mcq_single": return lettered(a.correct);
    case "mcq_multi": return (a.correct ?? []).map(lettered).filter(Boolean).join("; ");
    case "true_false": return a.correct === true || a.correct === "true" ? "True" : "False";
    case "short_answer": return (a.accepted ?? []).join(" or ");
    case "numeric": return `${a.value}${d.unit ? ` ${d.unit}` : ""}`;
    default: return plain(a.reference ?? a.rubric ?? a.expression ?? a.equation ?? "");
  }
}

/** Objective questions numbered 1, 2, 3…; theory numbered 1, 2, 3… again (as on most papers). */
export function guideFromExam(questions: ExamQuestion[]): Guide {
  const items: GuideItem[] = [];
  let o = 0, t = 0;
  for (const q of questions) {
    if (q.type === "passage" || !(Number(q.points) > 0)) continue;
    const theory = THEORY_TYPES.has(q.type);
    const opts: { text: string }[] = q.data?.options ?? [];
    const question = plain(q.prompt) + (!theory && opts.length ? "\n" + opts.map((x, i) => `${LETTERS[i]}. ${plain(x.text)}`).join("   ") : "");
    items.push({
      n: String(theory ? ++t : ++o), section: theory ? "theory" : "objective", question: question.slice(0, 2000),
      answer: (theory ? plain(q.answer?.rubric ?? q.answer?.reference ?? q.answer?.guide ?? "") : objectiveKey(q)).slice(0, 8000),
      marks: Math.min(100, Number(q.points))
    });
  }
  return { items, theory_best: null, notes: "" };
}

/* ---------------- marking objective answers ---------------- */

// A lettered option (A to E): "B", "(b)", "B.", "B) Abuja", "B - Abuja", "B Abuja".
const LETTERED = /^\s*\(?([A-E])\)?(?:\s*[.):-]\s*(.*)|\s+(.+)|\s*)$/is;

/**
 * The option letter of a key ("B. Abuja" -> "B"), or null when the key is a word or number. "A noun" or
 * "A cell wall" are words, not option A; "True"/"False" are not letters.
 */
export function keyLetter(key: string): string | null {
  const m = LETTERED.exec(key);
  if (!m) return null;
  const letter = m[1]!.toUpperCase();
  if (m[3] !== undefined && letter === "A") return null;
  return letter;
}
const keyText = (key: string) => { const m = LETTERED.exec(key); return m ? (m[2] ?? m[3] ?? "").trim() : key.trim(); };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A question number as printed or read: "Q1", "1.", "No. 1", "1(a)", "1 a" -> "1", "1a". */
export const normN = (s: string) => s.toLowerCase().trim().replace(/^(q(uestion)?|no\.?|number)\s*/, "").replace(/[\s().:,-]+/g, "");

/**
 * Marks one objective answer against its key. A letter is compared with the key's letter (a letter
 * followed by the option's words, "B. Abuja", counts as the letter); a word or number with the key's
 * words (any of "x or y"), ignoring case, spaces and punctuation. Unclear ("B/C", "B, C", crossed out)
 * earns nothing, as on a marked paper.
 */
export function markObjective(item: GuideItem, written: string): { score: number; correct: boolean } {
  const w = written.trim();
  if (!w) return { score: 0, correct: false };
  const right = { score: item.marks, correct: true }, wrong = { score: 0, correct: false };
  const kl = keyLetter(item.answer);
  if (kl) {
    const m = /^(?:option\s+)?\(?([A-E])\)?(?:\s*[.):-]\s*.*)?$/is.exec(w);
    if (m) return m[1]!.toUpperCase() === kl ? right : wrong;
    // The option's words written instead of the letter ("Abuja", or "B Abuja").
    const text = norm(keyText(item.answer));
    return text && (norm(w) === text || norm(w) === `${kl.toLowerCase()} ${text}`) ? right : wrong;
  }
  const tf = (s: string) => (/^(t|true|yes)$/i.test(s.trim()) ? "true" : /^(f|false|no)$/i.test(s.trim()) ? "false" : null);
  if (tf(item.answer) && tf(w)) { const ok = tf(item.answer) === tf(w); return { score: ok ? item.marks : 0, correct: ok }; }
  const ok = item.answer.split(/\s+or\s+|;|\//i).map(norm).filter(Boolean).includes(norm(w));
  return { score: ok ? item.marks : 0, correct: ok };
}

/** An objective answer's mark, and the reason, by the key. */
export function objectiveItem(g: GuideItem, written: string): Pick<ScriptItem, "student_answer" | "score" | "found" | "why" | "should_have"> {
  const w = written.trim();
  const m = markObjective(g, w);
  const key = g.answer.trim();
  return {
    student_answer: w, score: m.score, found: Boolean(w),
    why: !w ? "No answer (or more than one, or unclear)." : m.correct ? "Correct." : `Chose ${w}; the answer is ${key || "not in the key"}.`,
    should_have: m.correct ? "" : key ? `Answer: ${key}` : ""
  };
}

/* ---------------- totals ---------------- */

const half = (n: number) => Math.round(n * 2) / 2;
export const clampScore = (score: number, max: number) => Math.max(0, Math.min(max, half(Number.isFinite(score) ? score : 0)));

/** Theory questions that count under "answer any N": compulsory ones, then the best of the rest. */
export function countedTheory(guide: Guide, items: ScriptItem[]): Set<string> {
  const theory = items.filter(i => i.section === "theory");
  if (!guide.theory_best) return new Set(theory.map(i => i.n));
  const compulsory = new Set(guide.items.filter(g => g.section === "theory" && g.compulsory).map(g => g.n));
  const must = theory.filter(i => compulsory.has(i.n));
  const rest = theory.filter(i => !compulsory.has(i.n)).sort((a, b) => b.score - a.score || a.n.localeCompare(b.n, undefined, { numeric: true }));
  const room = Math.max(0, guide.theory_best - must.length);
  return new Set([...must, ...rest.slice(0, room)].map(i => i.n));
}

/** The paper's full marks: every objective item, and the theory that counts. */
export function maxScore(guide: Guide): number {
  const obj = guide.items.filter(i => i.section === "objective").reduce((s, i) => s + i.marks, 0);
  const theory = guide.items.filter(i => i.section === "theory");
  if (!guide.theory_best) return obj + theory.reduce((s, i) => s + i.marks, 0);
  const must = theory.filter(i => i.compulsory);
  const rest = theory.filter(i => !i.compulsory).map(i => i.marks).sort((a, b) => b - a);
  return obj + must.reduce((s, i) => s + i.marks, 0) + rest.slice(0, Math.max(0, guide.theory_best - must.length)).reduce((s, m) => s + m, 0);
}

/** Marks the "not counted" theory and adds up the script. */
export function totalScript(guide: Guide, items: ScriptItem[]): { items: ScriptItem[]; score: number; max: number } {
  const counted = countedTheory(guide, items);
  const out = items.map(i => (i.section === "theory" ? { ...i, not_counted: !counted.has(i.n) } : { ...i, not_counted: undefined }));
  const score = half(out.filter(i => !i.not_counted).reduce((s, i) => s + i.score, 0));
  return { items: out, score, max: maxScore(guide) };
}

/** A teacher's change to one question on a script. */
export type ItemEdit = { n: string; section: "objective" | "theory"; student_answer?: string; score?: number; why?: string; should_have?: string };

/**
 * The teacher's changes, applied by the guide's rules: an objective answer is re-marked from the
 * (corrected) letter or word against the key; a theory mark is kept between 0 and the question's
 * marks in halves. Questions missing from the script are added (as not answered) so the total is
 * always out of the whole paper.
 */
export function applyEdits(guide: Guide, current: ScriptItem[], edits: ItemEdit[]): { items: ScriptItem[]; score: number; max: number } {
  const have = new Map(current.map(i => [`${i.section}:${i.n}`, i]));
  const change = new Map(edits.map(e => [`${e.section}:${e.n}`, e]));
  const items: ScriptItem[] = guide.items.map(g => {
    const k = `${g.section}:${g.n}`;
    const was: ScriptItem = have.get(k) ?? { n: g.n, section: g.section, student_answer: "", score: 0, max: g.marks, why: "Not attempted.", should_have: g.answer, found: false };
    const e = change.get(k);
    const next: ScriptItem = { ...was, max: g.marks };
    if (e?.why !== undefined) next.why = e.why.slice(0, 600);
    if (e?.should_have !== undefined) next.should_have = e.should_have.slice(0, 1200);
    if (g.section === "objective") {
      // Always re-marked by the key as it is now (a key corrected in the guide changes the mark and the reason).
      if (e?.student_answer !== undefined) next.student_answer = e.student_answer.trim().slice(0, 200);
      const o = objectiveItem(g, next.student_answer);
      next.score = o.score; next.found = o.found;
      if (e?.why === undefined) next.why = o.why;
      if (e?.should_have === undefined) next.should_have = o.should_have;
    } else {
      if (e?.student_answer !== undefined) next.student_answer = e.student_answer.slice(0, 1500);
      if (e?.score !== undefined) { next.score = clampScore(e.score, g.marks); if (next.score > 0) next.found = true; }
      next.score = clampScore(next.score, g.marks);
    }
    return next;
  });
  return totalScript(guide, items);
}

/* ---------------- the AI's part ---------------- */

/** What the AI sends back for one script (objective: only what was written; the server marks it). */
export const AiScriptSchema = z.object({
  student_name: z.string().describe("The name written on the script, or empty"),
  objective: z.array(z.object({
    n: z.string().describe("The guide's objective number this answer belongs to"),
    written: z.string().describe("Exactly what the student chose or wrote: a letter like B, or a word/number. Empty if left out, unclear or more than one choice")
  })),
  theory: z.array(z.object({
    n: z.string().describe("The guide's theory number (match by content if the student numbered differently)"),
    found: z.boolean().describe("Whether the student attempted it"),
    student_answer: z.string().describe("A short faithful transcript or summary of what the student wrote (max ~60 words)"),
    score: z.number().describe("Marks awarded, in steps of 0.5, from 0 to the question's marks"),
    why: z.string().describe("One or two sentences: which points earned marks and which were missing"),
    should_have: z.string().describe("What a full-mark answer needed that this one lacked; empty for full marks")
  })),
  overall: z.string().describe("Two or three sentences of feedback to the student: strengths and what to work on"),
  unreadable: z.array(z.string()).describe("Question numbers that could not be read clearly")
});
export type AiScript = z.infer<typeof AiScriptSchema>;

const STRICT_TEXT: Record<Strictness, string> = {
  lenient: `Mark LENIENTLY, as a kind but fair teacher would:
- Give the marks for every correct idea, fact or step, even in the student's own words, a different order, or with other correct points the guide does not list.
- Spelling, grammar and handwriting cost nothing, unless a misspelling changes the meaning (e.g. a different scientific term).
- Give generous part marks (in halves) for answers that are partly right or on the right track; working that is right earns method marks even when the final answer is wrong.
- When in doubt between two marks, give the higher one.`,
  balanced: `Mark FAIRLY: the main points of the guide are needed for full marks; give fair part marks (in halves) for each correct point or step in the student's own words. Spelling costs nothing unless the meaning changes.`,
  strict: `Mark STRICTLY but fairly: follow the guide closely; give part marks (in halves) only for points that are clearly correct. Spelling of key terms matters.`
};

export function markingSystem(strictness: Strictness, guide: Guide, subject: string | null): string {
  return `You are an experienced teacher in a Nigerian school marking a student's handwritten ${subject ? `${subject} ` : ""}exam script from the scanned pages given.
The pages are phone photos of any quality: they may be dim, blurred, tilted, sideways or upside down, cut at the edges, or show the page behind. Read them as a teacher would, turning them in your mind; use every page.
If something truly cannot be read, do NOT guess: put its question number in "unreadable" (and for objective leave "written" empty; for theory mark only what can be read and say so in "why"), so the teacher checks it against the page.
Read every page carefully. Then:
1. OBJECTIVE: for each objective question in the guide, report exactly what the student chose or wrote (usually a letter A-E). Do not judge it; the school's system marks it against the key.
   - The student may have answered on an answer sheet ("1. B"), circled, ticked or underlined an option, or written the word.
   - If the student's paper is shuffled (a different order or paper type), match each answer to the guide's question by its CONTENT (the question words and options), not only by the number.
   - Leave "written" empty when nothing was chosen, two choices were made, or it cannot be read.
2. THEORY: for each theory question in the guide, find the student's answer anywhere in the pages (students often answer out of order or number differently; match by what the answer is about), and mark it out of that question's marks.
${STRICT_TEXT[strictness]}
   - If the student did not attempt a question, set found=false and score 0 with a short "should_have".
   - Never give more than the question's marks. Use only 0.5 steps.
3. "why" and "should_have" are for the student and the teacher: short, specific, kind, in plain British English.
${guide.theory_best ? `The paper says to answer ${guide.theory_best} theory question(s)${guide.items.some(i => i.compulsory) ? " including the compulsory one(s)" : ""}; mark EVERY theory answer you find (the system counts the best ones).` : ""}
Use only what is on the pages. Never invent answers the student did not write.`;
}

/** The guide as the AI sees it (numbers, marks, the questions and what earns the marks). */
export function guidePrompt(guide: Guide): string {
  const obj = guide.items.filter(i => i.section === "objective");
  const th = guide.items.filter(i => i.section === "theory");
  const lines = [
    obj.length ? `OBJECTIVE (${obj.length} questions; the student's choice only is needed):` : "",
    ...obj.map(i => `${i.n}. ${i.question ? i.question.replace(/\s+/g, " ").slice(0, 400) : "(question text not given: use the number)"}`),
    th.length ? `\nTHEORY (${th.length} questions):` : "",
    ...th.map(i => `Question ${i.n} [${i.marks} marks${i.compulsory ? ", compulsory" : ""}]: ${i.question || "(question text not given)"}\nMarking guide: ${i.answer || "(no guide: mark on accuracy and completeness)"}`),
    guide.notes ? `\nTeacher's notes: ${guide.notes}` : ""
  ];
  return lines.filter(Boolean).join("\n");
}

/** Turns the AI's answer into the script's marks: objective marked by the key, theory checked and capped. */
export function scriptFromAi(guide: Guide, ai: AiScript): ScriptResult & { student_name: string } {
  // Numbers as the AI wrote them ("Q1", "1.", "1(a)") are matched to the guide's ("1", "1a").
  const written = new Map<string, string>();
  for (const o of ai.objective) { const k = normN(o.n); const w = (o.written ?? "").trim(); if (!written.get(k)) written.set(k, w); }
  const theory = new Map<string, AiScript["theory"][number]>();
  for (const t of ai.theory) { const k = normN(t.n); const had = theory.get(k); if (!had || (t.found && (!had.found || t.score > had.score))) theory.set(k, t); }
  const items: ScriptItem[] = guide.items.map(g => {
    if (g.section === "objective") return { n: g.n, section: "objective", max: g.marks, ...objectiveItem(g, (written.get(normN(g.n)) ?? "").slice(0, 200)) };
    const t = theory.get(normN(g.n));
    if (!t || !t.found) {
      return { n: g.n, section: "theory", student_answer: t?.student_answer?.slice(0, 1500) ?? "", score: 0, max: g.marks, found: false,
        why: t?.why?.slice(0, 600) || "Not attempted.", should_have: (t?.should_have || g.answer).slice(0, 1200) };
    }
    const score = clampScore(t.score, g.marks);
    return { n: g.n, section: "theory", student_answer: t.student_answer.slice(0, 1500), score, max: g.marks, found: true,
      why: t.why.slice(0, 600), should_have: score >= g.marks ? "" : t.should_have.slice(0, 1200) };
  });
  return { items, overall: ai.overall.slice(0, 1200), unreadable: ai.unreadable.map(s => s.slice(0, 12)).slice(0, 50), student_name: ai.student_name.slice(0, 160) };
}

/* ---------------- reading a guide from a document ---------------- */

export const AiGuideSchema = z.object({
  items: z.array(z.object({
    n: z.string().describe("Question number as printed, e.g. 1, 2, 3a"),
    section: z.enum(["objective", "theory"]),
    question: z.string().describe("The question (and options A-E for objective), shortened if very long"),
    answer: z.string().describe("Objective: the correct option, e.g. 'B. Abuja'. Theory: the marking guide's points for this question"),
    marks: z.number().describe("Marks for the question; objective usually 1"),
    compulsory: z.boolean().describe("Theory question the paper says must be answered")
  })),
  theory_best: z.number().nullable().describe("If the paper says 'answer any N (theory) questions', N; otherwise null"),
  notes: z.string().describe("Any general marking instructions from the guide, else empty")
});

export const GUIDE_SYSTEM = `You read a school exam's question paper and/or marking guide (scanned or typed) and write out its marking guide as data.
Number objective questions as on the paper (1, 2, 3...). Number theory questions as on the paper, restarting from 1 if the paper does; keep sub-parts within their question unless they carry separate marks on the paper (then 1a, 1b).
For objective questions give the correct option as "Letter. text". For theory give the points that earn marks, with their marks where the guide shows them.
If the marks are not shown: objective 1 mark each; theory split the paper's stated total evenly, else 10 each.
Copy what the documents say; do not invent answers. If an answer is not in the documents, leave "answer" empty.`;

/** The AI's reading of a guide, cleaned to the guide's own rules. */
export function guideFromAi(ai: z.infer<typeof AiGuideSchema>): Guide {
  const seen = new Set<string>();
  const items: GuideItem[] = [];
  for (const i of ai.items) {
    const n = i.n.trim().replace(/^q(uestion)?\s*/i, "").replace(/[.)]$/, "").slice(0, 12) || String(items.length + 1);
    const key = `${i.section}:${n.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ n, section: i.section, question: i.question.slice(0, 2000), answer: i.answer.slice(0, 8000),
      marks: Math.max(0, Math.min(100, Number.isFinite(i.marks) && i.marks > 0 ? i.marks : i.section === "objective" ? 1 : 10)), compulsory: i.section === "theory" && i.compulsory ? true : undefined });
  }
  const best = ai.theory_best && ai.theory_best > 0 && ai.theory_best < items.filter(i => i.section === "theory").length ? Math.floor(ai.theory_best) : null;
  return { items: items.slice(0, 300), theory_best: best, notes: ai.notes.slice(0, 4000) };
}

const nameWords = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter(t => t.length > 1);

/**
 * The class's student whose name was written on the script, or null when it is not clear: at least two of
 * the student's names must appear (in any order), and only one student may fit best. A wrong link would
 * put one student's score on another's report card, so anything doubtful is left for the teacher.
 */
export function matchStudent(seen: string, students: { id: string; name: string }[]): string | null {
  const w = new Set(nameWords(seen));
  if (w.size < 2) return null;
  const hits = students
    .map(s => { const t = [...new Set(nameWords(s.name))]; return { id: s.id, common: t.filter(x => w.has(x)).length }; })
    .filter(h => h.common >= 2)
    .sort((a, b) => b.common - a.common);
  if (!hits.length || (hits[1] && hits[1].common === hits[0].common)) return null;
  return hits[0].id;
}

/** A score out of `max` as the score sheet's part (e.g. 34/50 as an exam out of 60 -> 40.8). */
export const scaleTo = (score: number, max: number, partMax: number) => (max > 0 ? Math.round((score / max) * partMax * 100) / 100 : 0);
