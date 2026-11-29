/**
 * The scoring rules of the board games, as pure functions so they are tested without a browser.
 */

// ---------------------------------------------------------------- Penalty shootout

export type Kick = { team: 0 | 1; goal: boolean };
export type Shootout = { score: [number, number]; next: 0 | 1; over: boolean; winner: 0 | 1 | null; suddenDeath: boolean; taken: [number, number] };

/**
 * Teams kick in turn, team 1 first, 5 each. It ends as soon as one team cannot be caught;
 * level after 5 each, it goes to sudden death in pairs.
 */
export function shootout(kicks: Kick[], regulation = 5): Shootout {
  const score: [number, number] = [0, 0], taken: [number, number] = [0, 0];
  for (const k of kicks) { taken[k.team]++; if (k.goal) score[k.team]++; }
  const next = (kicks.length % 2) as 0 | 1;
  const suddenDeath = taken[0] >= regulation && taken[1] >= regulation;
  let winner: 0 | 1 | null = null;
  if (!suddenDeath) {
    const left0 = regulation - Math.min(regulation, taken[0]), left1 = regulation - Math.min(regulation, taken[1]);
    if (score[0] > score[1] + left1) winner = 0;
    else if (score[1] > score[0] + left0) winner = 1;
  } else if (taken[0] === taken[1] && score[0] !== score[1]) winner = score[0] > score[1] ? 0 : 1;
  return { score, next, over: winner !== null, winner, suddenDeath: suddenDeath && winner === null, taken };
}

// ---------------------------------------------------------------- Boxing

/** A right answer's punch: 10, +5 when answered within 5 seconds, +10 on every third in a row. */
export function punch(secondsTaken: number, streak: number) {
  return 10 + (secondsTaken <= 5 ? 5 : 0) + (streak > 0 && streak % 3 === 0 ? 10 : 0);
}

// ---------------------------------------------------------------- Car race

/** Every right answer is a step; every third in a row is a boost worth two. */
export function carStep(streakBefore: number, right: boolean) {
  if (!right) return { gain: 0, streak: 0, boost: false };
  const streak = streakBefore + 1;
  const boost = streak % 3 === 0;
  return { gain: boost ? 2 : 1, streak, boost };
}

// ---------------------------------------------------------------- Tower build

export type Tower = { height: number; wrongInRow: number };

/** Right adds a block; a wrong answer wobbles the tower; two wrong in a row knock the top block off. */
export function towerStep(t: Tower, right: boolean): Tower & { wobble: boolean; fell: boolean } {
  if (right) return { height: t.height + 1, wrongInRow: 0, wobble: false, fell: false };
  const wrong = t.wrongInRow + 1;
  if (wrong >= 2) return { height: Math.max(0, t.height - 1), wrongInRow: 0, wobble: true, fell: t.height > 0 };
  return { height: t.height, wrongInRow: wrong, wobble: true, fell: false };
}

// ---------------------------------------------------------------- Territory

export const MAP = { cols: 5, rows: 4 };

/** Each team starts in a corner: top-left, bottom-right, top-right, bottom-left. */
export function homes(teams: number, cols = MAP.cols, rows = MAP.rows) {
  return [0, cols * rows - 1, cols - 1, (rows - 1) * cols].slice(0, teams);
}

export function neighbours(i: number, cols = MAP.cols, rows = MAP.rows) {
  const r = Math.floor(i / cols), c = i % cols, out: number[] = [];
  if (r > 0) out.push(i - cols);
  if (r < rows - 1) out.push(i + cols);
  if (c > 0) out.push(i - 1);
  if (c < cols - 1) out.push(i + 1);
  return out;
}

export function startMap(teams: number, cols = MAP.cols, rows = MAP.rows): (number | null)[] {
  const cells: (number | null)[] = Array(cols * rows).fill(null);
  homes(teams, cols, rows).forEach((h, t) => { cells[h] = t; });
  return cells;
}

const touches = (cells: (number | null)[], i: number, team: number, cols: number, rows: number) => neighbours(i, cols, rows).some((n) => cells[n] === team);

/**
 * What a team may do with a region: claim a free one next to its land (any free one if it has
 * none next to it), or attack another team's region next to its land (never a home).
 */
export function regionMove(cells: (number | null)[], i: number, team: number, teams: number, cols = MAP.cols, rows = MAP.rows): "claim" | "attack" | null {
  const owner = cells[i];
  if (owner === null || owner === undefined) {
    if (touches(cells, i, team, cols, rows)) return "claim";
    const anyNext = cells.some((c, k) => c === null && touches(cells, k, team, cols, rows));
    return anyNext ? null : "claim";
  }
  if (owner === team || homes(teams, cols, rows).includes(i)) return null;
  return touches(cells, i, team, cols, rows) ? "attack" : null;
}

// ---------------------------------------------------------------- Bet and answer

/** Bets run from 0 to everything a team has; a team with nothing may still bet 10 to get back in. */
export const maxBet = (points: number) => (points > 0 ? points : 10);
export const clampBet = (points: number, bet: number) => Math.max(0, Math.min(maxBet(points), Math.round(bet)));
export const settleBet = (points: number, bet: number, right: boolean) => Math.max(0, points + (right ? bet : -bet));

// ---------------------------------------------------------------- Bomb defuse

/** A hidden fuse of 20 to 45 seconds, so nobody knows when it will go off. */
export const fuseSeconds = (r: () => number = Math.random) => 20 + Math.floor(r() * 26);

/** The next team still in, after `from`. */
export function nextIn(alive: boolean[], from: number) {
  for (let k = 1; k <= alive.length; k++) { const i = (from + k) % alive.length; if (alive[i]) return i; }
  return from;
}
