import { describe, it, expect, beforeEach } from "vitest";
import { mathsQuestion, mathsDeck, listDeck, parseTyped, fromLesson, isRight, selfMarking, defaultTeams, loadTeamPrefs, saveTeamPrefs, TEAM_COLORS } from "@/live/components/board/questions";
import { captureResult, lines } from "@/live/components/board/Games";

/** A repeatable random number source. */
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

describe("maths questions", () => {
  it("are always right, never negative, and division always comes out exact", () => {
    const r = seeded(7);
    for (const level of ["easy", "medium", "hard"] as const) {
      for (let i = 0; i < 2000; i++) {
        const q = mathsQuestion(["+", "-", "×", "÷"], level, r);
        const [, a, op, b] = q.prompt.match(/^(\d+) (.) (\d+) = \?$/)!;
        const x = Number(a), y = Number(b), ans = Number(q.answer);
        expect(ans).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(ans)).toBe(true);
        expect(ans).toBe(op === "+" ? x + y : op === "-" ? x - y : op === "×" ? x * y : x / y);
        if (level === "easy" && op === "+") expect(Math.max(x, y)).toBeLessThanOrEqual(10);
      }
    }
  });
  it("a team never gets the same sum twice in a row", () => {
    const d = mathsDeck(["+"], "easy", seeded(3));
    let last = "";
    for (let i = 0; i < 500; i++) { const q = d.next(); expect(q.prompt).not.toBe(last); last = q.prompt; }
  });
});

describe("question lists", () => {
  it("go through every question before repeating, with options shuffled", () => {
    const pool = Array.from({ length: 6 }, (_, i) => ({ prompt: `Q${i}`, answer: "a", options: ["a", "b", "c", "d"] }));
    const d = listDeck(pool, seeded(5));
    const first = Array.from({ length: 6 }, () => d.next());
    expect(new Set(first.map((q) => q.prompt)).size).toBe(6);
    for (const q of first) expect([...q.options!].sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("an empty list gives a placeholder, never a crash", () => {
    expect(listDeck([]).next().prompt).toBe("No questions");
  });
});

describe("typed questions", () => {
  it("reads number answers, options with the right one first, and word answers", () => {
    const qs = parseTyped("What is 12 × 3? = 36\nWhich prints? | Printer | Mouse | Scanner\n\nCapital of Nigeria? = Abuja\nno answer here\nOnly one | option");
    expect(qs).toEqual([
      { prompt: "What is 12 × 3?", answer: "36" },
      { prompt: "Which prints?", answer: "Printer", options: ["Printer", "Mouse", "Scanner"] },
      { prompt: "Capital of Nigeria?", answer: "Abuja" }
    ]);
    // Keypad games need answers a team can check itself: numbers or options.
    expect(qs.map(selfMarking)).toEqual([true, true, false]);
  });
  it("a sum written with = keeps its own = sign in the question", () => {
    expect(parseTyped("7 + 4 = ? = 11")).toEqual([{ prompt: "7 + 4 = ?", answer: "11" }]);
  });
});

describe("lesson quiz questions", () => {
  it("uses choice and true/false questions with exactly one right option, in order, without HTML", () => {
    const qs = fromLesson([
      { kind: "mcq", prompt: "<p>The <b>CPU</b> is the:</p>", question_options: [
        { label: "Printer", is_correct: false, position: 2 }, { label: "Brain", is_correct: true, position: 1 }, { label: "Mouse", is_correct: false, position: 3 }] },
      { kind: "true_false", prompt: "A mouse is an input device.", question_options: [{ label: "True", is_correct: true, position: 1 }, { label: "False", is_correct: false, position: 2 }] },
      { kind: "multi_select", prompt: "Pick two", question_options: [{ label: "a", is_correct: true, position: 1 }, { label: "b", is_correct: true, position: 2 }] },
      { kind: "mcq", prompt: "No right answer", question_options: [{ label: "a", is_correct: false, position: 1 }, { label: "b", is_correct: false, position: 2 }] },
      { kind: "open", prompt: "Explain", question_options: [] }
    ]);
    expect(qs).toEqual([
      { prompt: "The CPU is the:", answer: "Brain", options: ["Brain", "Printer", "Mouse"] },
      { prompt: "A mouse is an input device.", answer: "True", options: ["True", "False"] }
    ]);
  });
});

describe("marking", () => {
  it("numbers by value, words ignoring case and spaces", () => {
    expect(isRight({ prompt: "", answer: "7" }, "07")).toBe(true);
    expect(isRight({ prompt: "", answer: "7" }, "70")).toBe(false);
    expect(isRight({ prompt: "", answer: "Printer" }, " printer ")).toBe(true);
  });
});

describe("square capture", () => {
  it("has 8 lines on 3 × 3 and 10 on 4 × 4", () => {
    expect(lines(3)).toHaveLength(8);
    expect(lines(4)).toHaveLength(10);
  });
  it("a full line wins at once; a full board goes to the most squares; level boards share", () => {
    const _ = null;
    expect(captureResult([0, 0, 0, 1, 1, _, _, _, _], 3, 2)).toEqual({ winners: [0], note: "A full line" });
    expect(captureResult([0, _, 1, _, 0, 1, _, _, 0], 3, 2)?.winners).toEqual([0]); // diagonal
    expect(captureResult([0, 1, _, _, _, _, _, _, _], 3, 2)).toBeNull();
    // Full 3 × 3 with no line: 5 squares to 4.
    expect(captureResult([0, 1, 0, 0, 1, 1, 1, 0, 0], 3, 2)).toEqual({ winners: [0], scores: [5, 4], note: "Most squares" });
    // Full 4 × 4 for 4 teams, no line, all level.
    const noLine = [0, 1, 2, 3, 2, 3, 0, 1, 3, 2, 1, 0, 1, 0, 3, 2];
    expect(lines(4).some((l) => l.every((k) => noLine[k] === noLine[l[0]!]))).toBe(false);
    expect(captureResult(noLine, 4, 4)).toEqual({ winners: [0, 1, 2, 3], scores: [4, 4, 4, 4], note: "Most squares" });
  });
});

describe("teams", () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* no storage in this environment */ } });
  it("up to 8 teams, each with its own colour", () => {
    const t = defaultTeams(8);
    expect(t.map((x) => x.name)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4", "Team 5", "Team 6", "Team 7", "Team 8"]);
    expect(new Set(t.map((x) => x.color)).size).toBe(8);
    expect(TEAM_COLORS).toHaveLength(8);
  });
  it("the usual number of teams is remembered, kept between 2 and 8", () => {
    const store = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: Storage };
    const had = g.localStorage;
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    try {
      expect(loadTeamPrefs()).toEqual({ count: 2, names: [] });
      saveTeamPrefs(5, ["Lions", "Eagles"]);
      expect(loadTeamPrefs()).toEqual({ count: 5, names: ["Lions", "Eagles"] });
      saveTeamPrefs(40, []);
      expect(loadTeamPrefs().count).toBe(8);
    } finally { g.localStorage = had; }
  });
});
