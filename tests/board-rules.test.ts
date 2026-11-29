import { describe, it, expect } from "vitest";
import { shootout, punch, carStep, towerStep, homes, neighbours, startMap, regionMove, clampBet, settleBet, maxBet, fuseSeconds, nextIn, type Kick } from "@/live/components/board/rules";

const k = (team: 0 | 1, goal: boolean): Kick => ({ team, goal });
/** Kicks in turn from a string per team: "11010" = goal, goal, miss, goal, miss. */
const kicks = (a: string, b: string): Kick[] => {
  const out: Kick[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(k(0, a[i] === "1"));
    if (i < b.length) out.push(k(1, b[i] === "1"));
  }
  return out;
};

describe("penalty shootout", () => {
  it("team 1 kicks first and the teams take turns", () => {
    expect(shootout([]).next).toBe(0);
    expect(shootout([k(0, true)]).next).toBe(1);
    expect(shootout([k(0, true), k(1, false)]).next).toBe(0);
  });
  it("ends as soon as one team cannot be caught", () => {
    // 3-0 after three each: team 2 has two kicks left and can reach at most 2.
    const s = shootout(kicks("111", "000"));
    expect(s.over).toBe(true); expect(s.winner).toBe(0); expect(s.score).toEqual([3, 0]);
    // 2-0 after two each: still catchable.
    expect(shootout(kicks("11", "00")).over).toBe(false);
  });
  it("team 2 can win before taking its last kick when team 1 has finished", () => {
    const s = shootout(kicks("10000", "1111"));
    expect(s.over).toBe(true); expect(s.winner).toBe(1);
  });
  it("level after 5 each goes to sudden death, decided after a full pair", () => {
    const level = shootout(kicks("11000", "10100"));
    expect(level.over).toBe(false); expect(level.suddenDeath).toBe(true);
    expect(shootout([...kicks("11000", "10100"), k(0, true)]).over).toBe(false); // team 2 still to kick
    const won = shootout([...kicks("11000", "10100"), k(0, true), k(1, false)]);
    expect(won.over).toBe(true); expect(won.winner).toBe(0);
    const again = shootout([...kicks("11000", "10100"), k(0, true), k(1, true)]);
    expect(again.over).toBe(false); expect(again.suddenDeath).toBe(true);
  });
});

describe("boxing", () => {
  it("10 a punch, +5 within 5 seconds, +10 on every third in a row", () => {
    expect(punch(8, 1)).toBe(10);
    expect(punch(3, 1)).toBe(15);
    expect(punch(8, 3)).toBe(20);
    expect(punch(2, 6)).toBe(25);
    expect(punch(2, 4)).toBe(15);
  });
  it("a knock-out takes at least 4 punches", () => {
    let hp = 100, n = 0, streak = 0;
    while (hp > 0) { streak++; hp -= punch(0, streak); n++; }
    expect(n).toBeGreaterThanOrEqual(4);
  });
});

describe("car race", () => {
  it("every third right answer in a row is a boost worth two; a wrong one resets the streak", () => {
    let streak = 0, pos = 0;
    for (const right of [true, true, true, false, true, true, true]) { const s = carStep(streak, right); streak = s.streak; pos += s.gain; }
    expect(pos).toBe(8); // 1+1+2, then 0, then 1+1+2
  });
});

describe("tower build", () => {
  it("right adds a block; one wrong wobbles; two wrong in a row knock the top off", () => {
    let t = { height: 0, wrongInRow: 0 };
    for (let i = 0; i < 3; i++) t = towerStep(t, true);
    const w = towerStep(t, false);
    expect(w).toMatchObject({ height: 3, wrongInRow: 1, wobble: true, fell: false });
    const f = towerStep(w, false);
    expect(f).toMatchObject({ height: 2, wrongInRow: 0, fell: true });
    expect(towerStep(towerStep(f, false), true)).toMatchObject({ height: 3, wrongInRow: 0 }); // a right answer clears the warning
    expect(towerStep({ height: 0, wrongInRow: 1 }, false)).toMatchObject({ height: 0, fell: false }); // never below the ground
  });
});

describe("territory", () => {
  it("teams start in the corners of a 5 × 4 map", () => {
    expect(homes(4)).toEqual([0, 19, 4, 15]);
    expect(startMap(2).filter((c) => c !== null)).toHaveLength(2);
    expect(neighbours(0).sort()).toEqual([1, 5]);
    expect(neighbours(7).sort((a, b) => a - b)).toEqual([2, 6, 8, 12]);
  });
  it("claim free land next to yours; attack a neighbour's land but never a home", () => {
    const m = startMap(2); // team 0 at 0, team 1 at 19
    expect(regionMove(m, 1, 0, 2)).toBe("claim");
    expect(regionMove(m, 2, 0, 2)).toBeNull(); // not next to team 0's land
    expect(regionMove(m, 0, 0, 2)).toBeNull(); // already yours
    const meet = [...m]; meet[1] = 0; meet[2] = 1; meet[3] = 1; meet[4] = 1;
    expect(regionMove(meet, 2, 0, 2)).toBe("attack");
    expect(regionMove(meet, 3, 0, 2)).toBeNull(); // not next to team 0
    expect(regionMove(meet, 19, 0, 2)).toBeNull(); // a home
  });
  it("a team boxed in with no free land next to it may claim any free land", () => {
    const m = startMap(2);
    m[1] = 1; m[5] = 1; // team 0 at 0 is surrounded
    expect(regionMove(m, 12, 0, 2)).toBe("claim");
  });
});

describe("bet and answer", () => {
  it("bets run from 0 to all a team has; with nothing a team can still bet 10", () => {
    expect(clampBet(100, 150)).toBe(100);
    expect(clampBet(100, -5)).toBe(0);
    expect(maxBet(0)).toBe(10);
    expect(clampBet(0, 50)).toBe(10);
    expect(settleBet(100, 40, true)).toBe(140);
    expect(settleBet(100, 100, false)).toBe(0);
    expect(settleBet(0, 10, true)).toBe(10);
    expect(settleBet(0, 10, false)).toBe(0);
  });
});

describe("bomb defuse", () => {
  it("the fuse is 20 to 45 seconds", () => {
    expect(fuseSeconds(() => 0)).toBe(20);
    expect(fuseSeconds(() => 0.9999)).toBe(45);
  });
  it("the bomb passes to the next team still in", () => {
    expect(nextIn([true, true, true], 0)).toBe(1);
    expect(nextIn([true, false, true], 0)).toBe(2);
    expect(nextIn([true, false, true], 2)).toBe(0);
    expect(nextIn([false, true, false], 1)).toBe(1);
  });
});
