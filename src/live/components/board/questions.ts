/**
 * Questions for the board games (played by teams at the interactive panel, no devices).
 * Three sources: maths made on the spot, a lesson quiz, or questions the teacher types.
 * Pure functions, so they are tested without a browser.
 */

/** One question. With options it is answered by tapping; without, by typing a number on the keypad. */
export type BoardQ = { prompt: string; answer: string; options?: string[] };

/** Gives a team its next question. Each team has its own, so neighbours cannot copy. */
export type Deck = { next(): BoardQ };

export type MathsOp = "+" | "-" | "×" | "÷";
export type MathsLevel = "easy" | "medium" | "hard";

const rnd = (lo: number, hi: number, r: () => number) => lo + Math.floor(r() * (hi - lo + 1));

/** Ranges per level: easy is to 10, medium to 20 (tables to 10), hard to 100 (tables to 12). */
const RANGE: Record<MathsLevel, { add: number; times: number }> = {
  easy: { add: 10, times: 5 }, medium: { add: 20, times: 10 }, hard: { add: 100, times: 12 }
};

/** A maths question: never a negative answer, and division always comes out exact. */
export function mathsQuestion(ops: MathsOp[], level: MathsLevel, r: () => number = Math.random): BoardQ {
  const op = ops.length ? ops[Math.floor(r() * ops.length)]! : "+";
  const { add, times } = RANGE[level];
  let a: number, b: number, ans: number;
  switch (op) {
    case "+": a = rnd(1, add, r); b = rnd(1, add, r); ans = a + b; break;
    case "-": a = rnd(1, add, r); b = rnd(0, a, r); ans = a - b; break;
    case "×": a = rnd(1, times, r); b = rnd(1, times, r); ans = a * b; break;
    case "÷": b = rnd(1, times, r); ans = rnd(1, times, r); a = b * ans; break;
  }
  return { prompt: `${a} ${op} ${b} = ?`, answer: String(ans) };
}

export function mathsDeck(ops: MathsOp[], level: MathsLevel, r: () => number = Math.random): Deck {
  let last = "";
  return { next() {
    // Never the same sum twice in a row.
    for (let i = 0; i < 5; i++) { const q = mathsQuestion(ops, level, r); if (q.prompt !== last) { last = q.prompt; return q; } }
    const q = mathsQuestion(ops, level, r); last = q.prompt; return q;
  } };
}

export function shuffle<T>(xs: readonly T[], r: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** Goes through a list in a random order (options shuffled too), then starts again in a new order. */
export function listDeck(pool: BoardQ[], r: () => number = Math.random): Deck {
  let order: BoardQ[] = [];
  let last: BoardQ | null = null;
  return { next() {
    if (!pool.length) return { prompt: "No questions", answer: "" };
    if (!order.length) {
      order = shuffle(pool, r);
      if (order.length > 1 && order[0] === last) order.push(order.shift()!);
    }
    const q = order.shift()!;
    last = q;
    // Always a new object, so the answer pad clears even when the same question comes round again.
    return q.options ? { ...q, options: shuffle(q.options, r) } : { ...q };
  } };
}

const isNumber = (s: string) => /^-?\d+(\.\d+)?$/.test(s.trim());

/**
 * The teacher's own questions, one a line:
 *   What is 7 × 8? = 56                       typed on the keypad (number answers)
 *   Which device prints? | Printer | Mouse | Scanner   tapped: the first answer is the right one
 *   Capital of Nigeria? = Abuja               words: only for Quiz show, where the teacher marks
 */
export function parseTyped(text: string): BoardQ[] {
  const out: BoardQ[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.includes("|")) {
      const [prompt, ...opts] = line.split("|").map((s) => s.trim());
      const options = [...new Set(opts.filter(Boolean))];
      if (prompt && options.length >= 2) out.push({ prompt, answer: options[0]!, options });
      continue;
    }
    const at = line.lastIndexOf("=");
    if (at > 0) {
      const prompt = line.slice(0, at).trim(), answer = line.slice(at + 1).trim();
      if (prompt && answer) out.push({ prompt, answer });
    }
  }
  return out;
}

/** Can a team answer this on its own (keypad or options), without the teacher marking it? */
export const selfMarking = (q: BoardQ) => Boolean(q.options?.length) || isNumber(q.answer);

type OptionRow = { label: string | null; is_correct: boolean | null; position: number | null };
export type QuestionRow = { kind: string; prompt: string | null; question_options?: OptionRow[] | null };

const plain = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/** A lesson quiz's questions with exactly one right option (choice and true/false). */
export function fromLesson(rows: QuestionRow[]): BoardQ[] {
  const out: BoardQ[] = [];
  for (const r of rows) {
    if (!["mcq", "true_false"].includes(r.kind)) continue;
    const opts = [...(r.question_options ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((o) => ({ label: plain(o.label ?? ""), ok: Boolean(o.is_correct) })).filter((o) => o.label);
    const right = opts.filter((o) => o.ok);
    const prompt = plain(r.prompt ?? "");
    if (!prompt || right.length !== 1 || opts.length < 2) continue;
    out.push({ prompt, answer: right[0]!.label, options: [...new Set(opts.map((o) => o.label))] });
  }
  return out;
}

/** Same answer? Numbers by value ("07" is 7), words ignoring case and spaces. */
export function isRight(q: BoardQ, given: string) {
  if (isNumber(q.answer) && isNumber(given)) return Number(q.answer) === Number(given);
  return q.answer.trim().toLowerCase() === given.trim().toLowerCase();
}

// ---------------------------------------------------------------- teams

export type Team = { name: string; color: string };

/** Team colours: the game tiles, then two more, so up to 8 teams never share a colour. */
export const TEAM_COLORS = ["#2B4ADB", "#C2410C", "#0E7A6E", "#B0179A", "#6D28D9", "#A16207", "#BE123C", "#0369A1"];

export const defaultTeams = (n: number): Team[] => Array.from({ length: n }, (_, i) => ({ name: `Team ${i + 1}`, color: TEAM_COLORS[i % TEAM_COLORS.length]! }));

const TEAMS_KEY = "ss-board-teams";

/** The teacher's usual number of teams and their names (kept on this device). */
export function loadTeamPrefs(): { count: number; names: string[] } {
  try {
    const v = JSON.parse(localStorage.getItem(TEAMS_KEY) ?? "null") as { count?: number; names?: string[] } | null;
    const count = Math.min(8, Math.max(2, Math.round(Number(v?.count) || 2)));
    return { count, names: Array.isArray(v?.names) ? v!.names.filter((s) => typeof s === "string").slice(0, 8) : [] };
  } catch { return { count: 2, names: [] }; }
}

export function saveTeamPrefs(count: number, names: string[]) {
  try { localStorage.setItem(TEAMS_KEY, JSON.stringify({ count, names })); } catch { /* private window: fine */ }
}
