"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Eye, Minus, Plus, SkipForward, Trophy } from "lucide-react";
import { cn } from "@/live/lib/utils";
import { getSound } from "@/live/lib/sound";
import { AnswerPad } from "./AnswerPad";
import type { BoardQ, Deck, Team } from "./questions";
import { Stage3D } from "./three/Stage3D";
import type { TugState } from "./three/scenes";

/** The result of a game: the winning teams (more than one is a tie; none is a draw). */
export type Result = { winners: number[]; scores?: number[]; note?: string };

type Flash = "right" | "wrong" | null;

/** Seconds left; calls onDone once at zero. 0 seconds means no timer. */
export function useCountdown(seconds: number, running: boolean, onDone: () => void, restart: unknown = null) {
  // The time left belongs to one round (restart) and one length (seconds): a new round starts full
  // in the very same render, so the last round's zero can never end the new one.
  const [st, setSt] = useState({ k: restart, s: seconds, left: seconds });
  const left = st.k === restart && st.s === seconds ? st.left : seconds;
  const done = useRef(onDone); done.current = onDone;
  // The interval only counts down; reaching zero is handled below, once, outside the state update.
  useEffect(() => {
    if (!seconds || !running) return;
    const t = window.setInterval(() => setSt((p) => (p.k === restart && p.s === seconds
      ? { ...p, left: Math.max(0, p.left - 1) } : { k: restart, s: seconds, left: seconds - 1 })), 1000);
    return () => window.clearInterval(t);
  }, [seconds, running, restart]);
  const firedFor = useRef<unknown>(undefined);
  useEffect(() => {
    if (!seconds || !running) return;
    if (left === 0) { if (firedFor.current !== restart) { firedFor.current = restart; done.current(); } }
    else if (left <= 5) getSound().effect("tick");
  }, [left, seconds, running, restart]);
  return left;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Each team's own question, when it appeared (for speed bonuses), and the short flash after an answer. */
export function useTeamQuestions(decks: Deck[]) {
  const [qs, setQs] = useState<BoardQ[]>(() => decks.map((d) => d.next()));
  const [flash, setFlash] = useState<Flash[]>(() => decks.map(() => null));
  const shownAt = useRef<number[]>(decks.map(() => Date.now()));
  const answer = useCallback((i: number, right: boolean) => {
    getSound().effect(right ? "correct" : "wrong");
    setFlash((f) => f.map((x, j) => (j === i ? (right ? "right" : "wrong") : x)));
    window.setTimeout(() => {
      setFlash((f) => f.map((x, j) => (j === i ? null : x)));
      setQs((q) => q.map((x, j) => (j === i ? decks[i]!.next() : x)));
      shownAt.current[i] = Date.now();
    }, right ? 250 : 700);
  }, [decks]);
  /** Seconds since team i's question appeared. */
  const secondsOn = (i: number) => (Date.now() - (shownAt.current[i] ?? Date.now())) / 1000;
  return { qs, flash, answer, secondsOn };
}

/** Ends a game once, with a fanfare and a short pause so the last move is seen. */
export function useFinish(onEnd: (r: Result) => void, delay = 900) {
  const ended = useRef(false);
  const [won, setWon] = useState<Result | null>(null);
  const finish = (r: Result) => { if (ended.current) return; ended.current = true; setWon(r); getSound().effect("fanfare"); window.setTimeout(() => onEnd(r), delay); };
  /** The single winner for a 3D scene: undefined while playing, null for a draw or a shared win. */
  const winner = won ? (won.winners.length === 1 ? won.winners[0]! : null) : undefined;
  return { over: won !== null, finish, winner };
}

/** The teams with the highest score (none when nobody scored). */
export const leaders = (scores: number[]) => { const best = Math.max(...scores); return best > 0 ? scores.flatMap((x, i) => (x === best ? [i] : [])) : []; };

// ---------------------------------------------------------------- Tug of war

/** Two drawn players leaning back on the rope, in the team's colour. */
function Puller({ x, color, dir }: { x: number; color: string; dir: 1 | -1 }) {
  // dir -1 pulls to the left, 1 to the right; the body leans away from the centre.
  const lean = dir * 14;
  return (
    <g transform={`translate(${x} 0)`}>
      <circle cx={lean} cy={92} r={15} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
      <path d={`M${lean} 108 L0 160`} stroke={color} strokeWidth={22} strokeLinecap="round" />
      <path d={`M${lean * 0.6} 124 L${-dir * 34} 168`} stroke={color} strokeWidth={9} strokeLinecap="round" />
      <path d={`M0 160 L${dir * 22} 214 M0 160 L${-dir * 12} 214`} stroke="#334155" strokeWidth={10} strokeLinecap="round" />
    </g>
  );
}

/** Two arms locked over a table: the clasped hands lean towards the team that is losing. */
function ArmWrestle({ teams, pos, target }: { teams: Team[]; pos: number; target: number }) {
  const a = (-pos / target) * (75 * Math.PI / 180); // team 1 ahead (pos < 0): hands go over to team 2's side
  const hx = 300 + 105 * Math.sin(a), hy = 196 - 105 * Math.cos(a);
  const arm = (ex: number) => `M${ex} 196 L${hx.toFixed(1)} ${hy.toFixed(1)}`;
  const tween = { transition: "d .45s cubic-bezier(.3,1.4,.5,1), cx .45s cubic-bezier(.3,1.4,.5,1), cy .45s cubic-bezier(.3,1.4,.5,1)" };
  return (
    <svg viewBox="0 0 600 260" className="mt-2 w-full" role="img" aria-label={pos === 0 ? "Arms level" : `${pos < 0 ? teams[0]!.name : teams[1]!.name} is ${Math.abs(pos)} of ${target} ahead`}>
      <rect x={60} y={196} width={480} height={22} rx={6} fill="#92400e" />
      <rect x={80} y={218} width={18} height={42} fill="#78350f" /><rect x={502} y={218} width={18} height={42} fill="#78350f" />
      <rect x={110} y={186} width={60} height={10} rx={3} fill={teams[1]!.color} opacity={0.35} />
      <rect x={430} y={186} width={60} height={10} rx={3} fill={teams[0]!.color} opacity={0.35} />
      <path d={arm(210)} style={{ ...tween, d: `path("${arm(210)}")` } as React.CSSProperties} stroke={teams[0]!.color} strokeWidth={34} strokeLinecap="round" fill="none" />
      <path d={arm(390)} style={{ ...tween, d: `path("${arm(390)}")` } as React.CSSProperties} stroke={teams[1]!.color} strokeWidth={34} strokeLinecap="round" fill="none" />
      <circle cx={hx} cy={hy} r={24} style={tween} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
    </svg>
  );
}

export function TugOfWar({ teams, decks, target, seconds, onEnd, skin = "rope" }: {
  teams: Team[]; decks: Deck[]; target: number; seconds: number; onEnd: (r: Result) => void;
  /** The same contest drawn as a rope (tug of war) or as two arms on a table (arm wrestle). */
  skin?: "rope" | "arm";
}) {
  const [pos, setPos] = useState(0); // below 0: the rope is on team 1's side
  const [pulls, setPulls] = useState([0, 0]);
  const [over, setOver] = useState(false);
  const [winner, setWinner] = useState<number | null | undefined>(undefined);
  const [pull, setPull] = useState<{ team: number; at: number } | null>(null);
  const { qs, flash, answer } = useTeamQuestions(decks);
  const posRef = useRef(0);
  const ended = useRef(false);
  const finish = (r: Result) => {
    if (ended.current) return;
    ended.current = true; setOver(true); setWinner(r.winners.length === 1 ? r.winners[0]! : null);
    getSound().effect("fanfare"); window.setTimeout(() => onEnd(r), 1900);
  };
  const left = useCountdown(seconds, !over, () => {
    const p = posRef.current;
    finish({ winners: p < 0 ? [0] : p > 0 ? [1] : [], note: "Time up" });
  });

  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    if (!right) return;
    setPull({ team: i, at: Date.now() });
    setPulls((p) => p.map((x, j) => (j === i ? x + 1 : x)));
    const next = posRef.current + (i === 0 ? -1 : 1);
    posRef.current = next;
    setPos(next);
    if (Math.abs(next) >= target) finish({ winners: [next < 0 ? 0 : 1] });
  };

  const step = 190 / target;
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] gap-4">
      <AnswerPad team={teams[0]!} q={qs[0]!} flash={flash[0]} disabled={over} onAnswer={(r) => onAnswer(0, r)} />
      <div className="flex min-h-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-b from-sky-100 to-emerald-50 p-4">
        <div className="flex w-full items-center justify-between font-display text-2xl font-bold">
          <span style={{ color: teams[0]!.color }}>{pulls[0]}</span>
          {seconds > 0 && <span className={cn("rounded-xl bg-white px-4 py-1 tabular-nums shadow-sm", left <= 10 && "text-rose-700")}>{clock(left)}</span>}
          <span style={{ color: teams[1]!.color }}>{pulls[1]}</span>
        </div>
        {skin === "arm" ? <Stage3D scene="arm" className="mt-2 min-h-[220px] flex-1"
          label={pos === 0 ? "Arms level" : `${pos < 0 ? teams[0]!.name : teams[1]!.name} is ${Math.abs(pos)} of ${target} ahead`}
          state={{ pos, target, colors: teams.map((t) => t.color), pull, winner } satisfies TugState}
          fallback={<ArmWrestle teams={teams} pos={pos} target={target} />} /> : <Stage3D scene="tug" className="mt-2 min-h-[220px] flex-1"
          label={`Rope ${pos === 0 ? "in the middle" : `${Math.abs(pos)} step${Math.abs(pos) === 1 ? "" : "s"} towards ${pos < 0 ? teams[0]!.name : teams[1]!.name}`}`}
          state={{ pos, target, colors: teams.map((t) => t.color), pull, winner } satisfies TugState}
          fallback={<svg viewBox="0 0 600 260" className="mt-2 w-full" role="img" aria-label={`Rope ${pos === 0 ? "in the middle" : `${Math.abs(pos)} step${Math.abs(pos) === 1 ? "" : "s"} towards ${pos < 0 ? teams[0]!.name : teams[1]!.name}`}`}>
          <rect x={0} y={214} width={600} height={46} fill="#86efac" />
          <line x1={300} y1={40} x2={300} y2={240} stroke="#0f172a" strokeWidth={2} strokeDasharray="6 6" />
          <line x1={300 - 190} y1={190} x2={300 - 190} y2={240} stroke={teams[0]!.color} strokeWidth={5} />
          <line x1={300 + 190} y1={190} x2={300 + 190} y2={240} stroke={teams[1]!.color} strokeWidth={5} />
          <g style={{ transform: `translateX(${pos * step}px)`, transition: "transform .45s cubic-bezier(.3,1.4,.5,1)" }}>
            <path d="M40 168 Q300 182 560 168" fill="none" stroke="#92400e" strokeWidth={7} strokeLinecap="round" />
            <rect x={294} y={150} width={12} height={42} rx={3} fill="#dc2626" />
            <Puller x={120} color={teams[0]!.color} dir={-1} />
            <Puller x={190} color={teams[0]!.color} dir={-1} />
            <Puller x={410} color={teams[1]!.color} dir={1} />
            <Puller x={480} color={teams[1]!.color} dir={1} />
          </g>
        </svg>} />}
        <p className="mt-2 text-center text-sm font-medium text-ink-600">{skin === "arm"
          ? `Every right answer pushes the arms your way. Pin the other team's arm to the table (${target} pushes) to win.`
          : `Every right answer pulls the rope one step. Pull the red marker past your line (${target} steps) to win.`}</p>
      </div>
      <AnswerPad team={teams[1]!} q={qs[1]!} flash={flash[1]} disabled={over} onAnswer={(r) => onAnswer(1, r)} />
    </div>
  );
}

// ---------------------------------------------------------------- Team race

export function TeamRace({ teams, decks, target, seconds, onEnd }: {
  teams: Team[]; decks: Deck[]; target: number; seconds: number; onEnd: (r: Result) => void;
}) {
  const [steps, setSteps] = useState(() => teams.map(() => 0));
  const stepsRef = useRef(steps);
  const [over, setOver] = useState(false);
  const { qs, flash, answer } = useTeamQuestions(decks);
  const ended = useRef(false);
  const finish = (r: Result) => { if (ended.current) return; ended.current = true; setOver(true); getSound().effect("fanfare"); window.setTimeout(() => onEnd(r), 900); };
  const left = useCountdown(seconds, !over, () => {
    const s = stepsRef.current, best = Math.max(...s);
    finish({ winners: best > 0 ? s.flatMap((x, i) => (x === best ? [i] : [])) : [], scores: s, note: "Time up" });
  });
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    if (!right) return;
    const next = stepsRef.current.map((x, j) => (j === i ? x + 1 : x));
    stepsRef.current = next; setSteps(next);
    if (next[i]! >= target) finish({ winners: [i], scores: next });
  };
  const n = teams.length;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="rounded-2xl bg-ink-900 p-3">
        {seconds > 0 && <p className={cn("mb-1 text-right font-display text-xl font-bold tabular-nums", left <= 10 ? "text-rose-300" : "text-white")}>{clock(left)}</p>}
        <div className="space-y-1.5">
          {teams.map((t, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="w-28 truncate text-sm font-bold text-white">{t.name}</span>
              <div className="relative h-8 flex-1 rounded-full bg-white/10">
                <div className="absolute inset-y-0 right-0 w-1.5 rounded-r-full bg-[repeating-linear-gradient(0deg,#fff_0_6px,#0f172a_6px_12px)]" aria-hidden />
                <div className="absolute top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-base font-bold text-white shadow-lg ring-2 ring-white transition-[left] duration-500"
                  style={{ background: t.color, left: `calc(${(Math.min(steps[i]!, target) / target) * 100}% - ${(Math.min(steps[i]!, target) / target) * 36}px)` }}>{steps[i]}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3", n <= 4 ? ["", "", "grid-cols-2", "grid-cols-3", "grid-cols-4"][n] : "grid-cols-3 grid-rows-2")}>
        {teams.map((t, i) => <AnswerPad key={i} team={t} q={qs[i]!} flash={flash[i]} disabled={over} compact={n > 2} onAnswer={(r) => onAnswer(i, r)} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Quiz show

/** One question on the board for every team; teams answer aloud and the teacher awards the points. */
export function QuizShow({ teams, deck, rounds, seconds, onEnd }: {
  teams: Team[]; deck: Deck; rounds: number; seconds: number; onEnd: (r: Result) => void;
}) {
  const [round, setRound] = useState(1);
  const [q, setQ] = useState(() => deck.next());
  const [shown, setShown] = useState(false);
  const [scores, setScores] = useState(() => teams.map(() => 0));
  const [scoredThis, setScoredThis] = useState<number[]>([]);
  const left = useCountdown(seconds, !shown, () => { getSound().effect("timeup"); setShown(true); }, round);
  const award = (i: number, delta: number) => {
    if (delta > 0) getSound().effect("correct");
    setScores((s) => s.map((x, j) => (j === i ? Math.max(0, x + delta) : x)));
    setScoredThis((s) => (delta > 0 ? [...s, i] : s.filter((x, k) => k !== s.lastIndexOf(i))));
  };
  const next = () => {
    if (round >= rounds) {
      const best = Math.max(...scores);
      getSound().effect("fanfare");
      onEnd({ winners: best > 0 ? scores.flatMap((x, i) => (x === best ? [i] : [])) : [], scores });
      return;
    }
    setRound((r) => r + 1); setQ(deck.next()); setShown(false); setScoredThis([]);
  };
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
      <div className="flex min-h-0 flex-col rounded-2xl bg-ink-900 p-6 text-white">
        <div className="flex items-center justify-between text-lg font-semibold text-ink-300">
          <span>Question {round} of {rounds}</span>
          {seconds > 0 && !shown && <span className={cn("rounded-xl bg-white/10 px-4 py-1 font-display text-2xl font-bold tabular-nums", left <= 5 ? "text-rose-300" : "text-white")}>{left}</span>}
        </div>
        <p className="mt-6 font-display text-4xl font-bold leading-tight md:text-5xl">{q.prompt}</p>
        {q.options && (
          <div className="mt-8 grid grid-cols-2 gap-3">
            {q.options.map((o, i) => (
              <div key={o} className={cn("rounded-2xl px-5 py-4 font-display text-2xl font-bold transition-colors",
                shown ? (o === q.answer ? "bg-emerald-500 text-white" : "bg-white/5 text-white/40") : "bg-white/10")}>
                <span className="mr-3 text-white/50">{String.fromCharCode(65 + i)}</span>{o}
              </div>
            ))}
          </div>
        )}
        {shown && !q.options && <p className="mt-8 rounded-2xl bg-emerald-500 px-5 py-4 font-display text-3xl font-bold">Answer: {q.answer}</p>}
        <div className="mt-auto flex flex-wrap gap-3 pt-6">
          {!shown && <button type="button" className="btn btn-accent btn-lg" onClick={() => { getSound().effect("reveal"); setShown(true); }}><Eye className="h-5 w-5" />Show the answer</button>}
          <button type="button" className="btn btn-lg bg-white text-ink-900" onClick={next}>{round >= rounds ? <><Trophy className="h-5 w-5" />See the winners</> : <><SkipForward className="h-5 w-5" />Next question</>}</button>
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-2 overflow-auto">
        <p className="text-sm font-semibold text-ink-600">Tap + for the team that answered correctly (+1 point).</p>
        {teams.map((t, i) => (
          <div key={i} className={cn("flex items-center gap-3 rounded-2xl p-3 text-white transition-transform", scoredThis.includes(i) && "scale-[1.02]")} style={{ background: t.color }}>
            <span className="min-w-0 flex-1 truncate font-display text-xl font-bold">{t.name}</span>
            <span className="w-12 text-center font-display text-3xl font-bold tabular-nums">{scores[i]}</span>
            <button type="button" aria-label={`Take a point from ${t.name}`} className="grid h-11 w-11 place-items-center rounded-xl bg-white/20 active:scale-95" onClick={() => award(i, -1)}><Minus className="h-5 w-5" /></button>
            <button type="button" aria-label={`Give ${t.name} a point`} className="grid h-11 w-14 place-items-center rounded-xl bg-white text-ink-900 active:scale-95" onClick={() => award(i, 1)}><Plus className="h-6 w-6" strokeWidth={3} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Square capture

/** Rows, columns and both diagonals of a size × size board. */
export function lines(size: number): number[][] {
  const out: number[][] = [];
  for (let r = 0; r < size; r++) out.push(Array.from({ length: size }, (_, c) => r * size + c));
  for (let c = 0; c < size; c++) out.push(Array.from({ length: size }, (_, r) => r * size + c));
  out.push(Array.from({ length: size }, (_, i) => i * size + i));
  out.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)));
  return out;
}

/** The winner of a board: a full line wins at once; a full board goes to the most squares. */
export function captureResult(cells: (number | null)[], size: number, teams: number): Result | null {
  for (const l of lines(size)) {
    const o = cells[l[0]!];
    if (o !== null && o !== undefined && l.every((k) => cells[k] === o)) return { winners: [o], note: "A full line" };
  }
  if (cells.some((c) => c === null)) return null;
  const count = Array.from({ length: teams }, (_, t) => cells.filter((c) => c === t).length);
  const best = Math.max(...count);
  return { winners: count.flatMap((x, i) => (x === best ? [i] : [])), scores: count, note: "Most squares" };
}

export function SquareCapture({ teams, deck, onEnd }: { teams: Team[]; deck: Deck; onEnd: (r: Result) => void }) {
  const size = teams.length === 2 ? 3 : 4;
  const [cells, setCells] = useState<(number | null)[]>(() => Array(size * size).fill(null));
  const [turn, setTurn] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [q, setQ] = useState<BoardQ | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const t = teams[turn]!;
  const pick = (k: number) => { if (cells[k] !== null || picked !== null) return; setPicked(k); setQ(deck.next()); };
  const onAnswer = (right: boolean) => {
    getSound().effect(right ? "correct" : "wrong");
    setFlash(right ? "right" : "wrong");
    window.setTimeout(() => {
      const next = right ? cells.map((c, k) => (k === picked ? turn : c)) : cells;
      setCells(next); setFlash(null); setPicked(null); setQ(null);
      const r = captureResult(next, size, teams.length);
      if (r) { getSound().effect("fanfare"); onEnd(r); return; }
      setTurn((x) => (x + 1) % teams.length);
    }, right ? 350 : 800);
  };
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-4">
      <div className="flex min-h-0 flex-col items-center justify-center">
        <p className="mb-3 font-display text-2xl font-bold" style={{ color: t.color }}>{picked === null ? `${t.name}: choose a square` : `${t.name}: answer to win the square`}</p>
        <div className="grid aspect-square h-full max-h-[70vh] gap-2" style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}>
          {cells.map((c, k) => (
            <button key={k} type="button" onPointerDown={(e) => { e.preventDefault(); pick(k); }} onClick={(e) => { if (e.detail === 0) pick(k); }} disabled={c !== null}
              aria-label={c === null ? `Square ${k + 1}, free` : `Square ${k + 1}, ${teams[c]!.name}`}
              className={cn("grid place-items-center rounded-2xl font-display text-4xl font-bold text-white shadow-sm transition-all select-none touch-none",
                c === null ? "bg-ink-100 hover:bg-ink-200" : "", picked === k && "ring-8 ring-offset-2")}
              style={c !== null ? { background: teams[c]!.color } : picked === k ? { ["--tw-ring-color" as string]: t.color } : undefined}>
              {c !== null ? teams[c]!.name.slice(0, 1).toUpperCase() + (teams[c]!.name.match(/\d+$/)?.[0] ?? "") : <span className="text-2xl text-ink-400">{k + 1}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {teams.map((x, i) => (
            <span key={i} className={cn("rounded-xl px-3 py-1.5 text-sm font-bold text-white", i === turn ? "ring-4 ring-ink-900/30" : "opacity-70")} style={{ background: x.color }}>
              {x.name}: {cells.filter((c) => c === i).length}
            </span>
          ))}
        </div>
        {q ? <div className="min-h-0 flex-1"><AnswerPad team={t} q={q} flash={flash} onAnswer={onAnswer} /></div>
          : <div className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed border-ink-200 p-6 text-center text-lg text-ink-500">
              {size === 3 ? "Get three squares in a row to win." : "Get four squares in a row, or the most squares when the board is full."}<br />A wrong answer passes the turn.
            </div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the end

export function Winners({ teams, result, onAgain, onSettings }: { teams: Team[]; result: Result; onAgain: () => void; onSettings: () => void }) {
  const names = result.winners.map((i) => teams[i]!.name);
  const order = useMemo(() => result.scores ? teams.map((t, i) => ({ t, s: result.scores![i]! })).sort((a, b) => b.s - a.s) : null, [teams, result]);
  return (
    <div className="grid h-full place-items-center">
      <div className="max-w-xl text-center">
        <Trophy className="mx-auto h-24 w-24 text-amber-500" aria-hidden />
        <h2 className="mt-4 font-display text-5xl font-bold text-ink-900">
          {names.length === 0 ? "It's a draw" : names.length === 1 ? `${names[0]} wins!` : `${names.join(" and ")} share the win!`}
        </h2>
        {result.note && <p className="mt-2 text-lg text-ink-600">{result.note}</p>}
        {order && (
          <ol className="mx-auto mt-6 max-w-sm space-y-2 text-left">
            {order.map(({ t, s }, i) => (
              <li key={t.name + i} className="flex items-center gap-3 rounded-xl px-4 py-2 font-bold text-white" style={{ background: t.color }}>
                <span className="w-6">{i + 1}</span><span className="flex-1 truncate">{t.name}</span><span className="tabular-nums">{s}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-8 flex justify-center gap-3">
          <button type="button" className="btn btn-primary btn-lg" onClick={onAgain}><Check className="h-5 w-5" />Play again</button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onSettings}>Change the game</button>
        </div>
      </div>
    </div>
  );
}
