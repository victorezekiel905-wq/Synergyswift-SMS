"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Eye, SkipForward, Trophy, X } from "lucide-react";
import { cn } from "@/live/lib/utils";
import { getSound } from "@/live/lib/sound";
import { AnswerPad } from "./AnswerPad";
import { clock, leaders, useCountdown, useFinish, useTeamQuestions, type Result } from "./Games";
import { carStep, clampBet, fuseSeconds, MAP, maxBet, nextIn, punch, regionMove, settleBet, shootout, startMap, towerStep, type Kick, type Tower } from "./rules";
import type { BoardQ, Deck, Team } from "./questions";
import { Stage3D } from "./three/Stage3D";
import type { BoxState, CarState, Kick as Shot, ShootState } from "./three/scenes";

type Flash = "right" | "wrong" | null;
type Props = { teams: Team[]; decks: Deck[]; onEnd: (r: Result) => void };

/** Grid classes for 2 to 6 answer pads. */
const padGrid = (n: number) => (n <= 4 ? ["", "", "grid-cols-2", "grid-cols-3", "grid-cols-4"][n] : "grid-cols-3 grid-rows-2");

function Clock({ left, seconds, dark }: { left: number; seconds: number; dark?: boolean }) {
  if (!seconds) return null;
  return <span className={cn("rounded-xl px-4 py-1 font-display text-2xl font-bold tabular-nums shadow-sm", dark ? "bg-white/10" : "bg-white", left <= 10 ? "text-rose-600" : dark ? "text-white" : "text-ink-900")}>{clock(left)}</span>;
}

/** Two pads either side of the action in the middle. */
function Versus({ teams, qs, flash, over, onAnswer, children, locked, resting }: {
  teams: Team[]; qs: BoardQ[]; flash: Flash[]; over: boolean; onAnswer: (i: number, r: boolean) => void; children: React.ReactNode; locked?: boolean[];
  /** A team with nothing to answer this turn, and what it is doing instead. */
  resting?: { team: number; text: string } | null;
}) {
  const pad = (i: number) => resting?.team === i
    ? <div className="flex min-h-0 flex-col items-center justify-center rounded-2xl border-4 border-dashed p-6 text-center" style={{ borderColor: teams[i]!.color }}>
        <p className="font-display text-3xl font-bold" style={{ color: teams[i]!.color }}>{teams[i]!.name}</p>
        <p className="mt-2 text-lg font-medium text-ink-600">{resting.text}</p>
      </div>
    : <AnswerPad team={teams[i]!} q={qs[i]!} flash={flash[i]} disabled={over || locked?.[i]} onAnswer={(r) => onAnswer(i, r)} />;
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] gap-4">
      {pad(0)}
      <div className="flex min-h-0 flex-col items-center justify-center gap-3 rounded-2xl bg-gradient-to-b from-sky-100 to-emerald-50 p-4">{children}</div>
      {pad(1)}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="text-center text-sm font-medium text-ink-600">{children}</p>;

// ---------------------------------------------------------------- Car race (2 teams)

function Car({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 90 44" className="h-12 w-24 drop-shadow" aria-hidden>
      <path d="M6 30 L12 16 Q16 10 26 10 L52 10 Q60 10 66 18 L80 22 Q86 24 86 30 L86 34 L6 34 Z" fill={color} stroke="#0f172a" strokeWidth={2} />
      <path d="M28 14 L50 14 L58 21 L24 21 Z" fill="#bae6fd" />
      <circle cx={24} cy={35} r={7} fill="#0f172a" /><circle cx={68} cy={35} r={7} fill="#0f172a" />
      <circle cx={24} cy={35} r={3} fill="#cbd5e1" /><circle cx={68} cy={35} r={3} fill="#cbd5e1" />
    </svg>
  );
}

export function CarRace({ teams, decks, onEnd, target, seconds }: Props & { target: number; seconds: number }) {
  const n = teams.length;
  const { qs, flash, answer } = useTeamQuestions(decks);
  const { over, finish, winner } = useFinish(onEnd, 2200);
  const [pos, setPos] = useState(() => teams.map(() => 0));
  const [boost, setBoost] = useState<(number | null)[]>(() => teams.map(() => null));
  const posRef = useRef(teams.map(() => 0)), streak = useRef(teams.map(() => 0));
  const left = useCountdown(seconds, !over, () => finish({ winners: leaders(posRef.current), scores: posRef.current, note: "Time up" }));
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    const s = carStep(streak.current[i]!, right);
    streak.current[i] = s.streak;
    if (!right) return;
    if (s.boost) setBoost((b) => b.map((x, j) => (j === i ? Date.now() : x)));
    const next = posRef.current.map((x, j) => (j === i ? Math.min(target, x + s.gain) : x));
    posRef.current = next; setPos(next);
    if (next[i]! >= target) finish({ winners: [i], scores: next });
  };
  const track = (
    <>
      <Stage3D scene="car" className="min-h-[220px] flex-1" label={teams.map((t, i) => `${t.name} ${pos[i]} of ${target}`).join(", ")}
        state={{ pos, target, colors: teams.map((t) => t.color), boost, winner } satisfies CarState}
        fallback={<div className={cn("w-full rounded-2xl bg-slate-700 p-3", n > 2 ? "space-y-2" : "space-y-3")}>
        {teams.map((t, i) => (
          <div key={i} className={cn("relative rounded-xl border-y-4 border-dashed border-white/40 bg-slate-600", n > 2 ? "h-14" : "h-16")}>
            <div className="absolute inset-y-0 right-2 w-3 bg-[repeating-linear-gradient(0deg,#fff_0_8px,#0f172a_8px_16px)]" aria-hidden />
            <div className="absolute top-1/2 -translate-y-1/2 transition-[left] duration-500 ease-out" style={{ left: `calc(${(pos[i]! / target) * 100}% - ${(pos[i]! / target) * 104}px)` }}>
              <Car color={t.color} />
              {boost[i] && Date.now() - boost[i]! < 1500 && <span key={boost[i]} className="absolute -left-10 top-2 animate-fade-in rounded bg-amber-400 px-1.5 text-xs font-black text-ink-900">BOOST</span>}
            </div>
            <span className="absolute left-2 top-1 text-xs font-bold text-white/80">{t.name}: {pos[i]}/{target}</span>
          </div>
        ))}
      </div>} />
      <Note>Every right answer is a burst of speed past the others. Three right in a row is a boost worth double. First across the line wins.</Note>
    </>
  );
  const scores = teams.map((t, i) => <span key={i} style={{ color: t.color }}>{t.name} {pos[i]}/{target}</span>);
  if (n === 2) return (
    <Versus teams={teams} qs={qs} flash={flash} over={over} onAnswer={onAnswer}>
      <div className="flex w-full items-center justify-between font-display text-lg font-bold">{scores[0]}<Clock left={left} seconds={seconds} />{scores[1]}</div>
      {track}
    </Versus>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex min-h-0 flex-[1.4] flex-col items-center gap-2 rounded-2xl bg-gradient-to-b from-sky-100 to-emerald-50 p-3">
        <div className="flex w-full flex-wrap items-center justify-between gap-x-4 font-display text-lg font-bold">{scores}<Clock left={left} seconds={seconds} /></div>
        {track}
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3", padGrid(n))}>
        {teams.map((t, i) => <AnswerPad key={i} team={t} q={qs[i]!} flash={flash[i]} disabled={over} compact onAnswer={(r) => onAnswer(i, r)} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Boxing (2 teams)

function Boxer({ color, flip, hit }: { color: string; flip?: boolean; hit?: boolean }) {
  return (
    <svg viewBox="0 0 120 200" className={cn("h-52 w-32", hit && "animate-shake")} style={flip ? { transform: "scaleX(-1)" } : undefined} aria-hidden>
      <circle cx={52} cy={36} r={22} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
      <rect x={34} y={58} width={36} height={66} rx={12} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
      <rect x={32} y={110} width={40} height={30} rx={6} fill={color} />
      <path d="M40 140 L32 196 M64 140 L72 196" stroke="#334155" strokeWidth={12} strokeLinecap="round" />
      <path d="M66 70 L92 84" stroke="#f2c9a0" strokeWidth={11} strokeLinecap="round" />
      <circle cx={100} cy={84} r={14} fill={color} stroke="#0f172a" strokeWidth={2} />
      <path d="M40 72 L62 96" stroke="#f2c9a0" strokeWidth={11} strokeLinecap="round" />
      <circle cx={70} cy={100} r={13} fill={color} stroke="#0f172a" strokeWidth={2} />
    </svg>
  );
}

export function Boxing({ teams, decks, onEnd, seconds }: Props & { seconds: number }) {
  const { qs, flash, answer, secondsOn } = useTeamQuestions(decks);
  const { over, finish } = useFinish(onEnd, 2400);
  const [health, setHealth] = useState([100, 100]);
  const [hit, setHit] = useState<{ on: number; dmg: number; at: number } | null>(null);
  const hp = useRef([100, 100]), streak = useRef([0, 0]);
  const left = useCountdown(seconds, !over, () => {
    const [a, b] = hp.current as [number, number];
    finish({ winners: a > b ? [0] : b > a ? [1] : [], scores: hp.current, note: "Time up: most health left" });
  });
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    const took = secondsOn(i);
    answer(i, right);
    streak.current[i] = right ? streak.current[i]! + 1 : 0;
    if (!right) return;
    const other = 1 - i, dmg = punch(took, streak.current[i]!);
    const next = hp.current.map((x, j) => (j === other ? Math.max(0, x - dmg) : x));
    hp.current = next; setHealth(next); setHit({ on: other, dmg, at: Date.now() });
    if (next[other]! <= 0) finish({ winners: [i], scores: next, note: "Knock-out!" });
  };
  return (
    <Versus teams={teams} qs={qs} flash={flash} over={over} onAnswer={onAnswer}>
      <div className="flex w-full items-center gap-3">
        {teams.map((t, i) => (
          <div key={i} className={cn("flex-1", i === 1 && "order-3")}>
            <p className={cn("text-sm font-bold", i === 1 && "text-right")} style={{ color: t.color }}>{t.name} · {health[i]}</p>
            <div className="h-4 overflow-hidden rounded-full bg-white ring-1 ring-ink-200">
              <div className={cn("h-full transition-[width] duration-300", i === 1 && "ml-auto")} style={{ width: `${health[i]}%`, background: health[i]! > 30 ? t.color : "#dc2626" }} />
            </div>
          </div>
        ))}
        <span className="order-2"><Clock left={left} seconds={seconds} /></span>
      </div>
      <div className="relative w-full min-h-[220px] flex-1">
        <Stage3D scene="boxing" className="h-full" label={`${teams[0]!.name} ${health[0]} health, ${teams[1]!.name} ${health[1]} health`}
          state={{ colors: teams.map((t) => t.color), health, hit, ko: over && health.some((h) => h <= 0) ? health.findIndex((h) => h <= 0) : null } satisfies BoxState}
          fallback={<div className="relative flex items-end justify-center gap-2 rounded-2xl bg-[radial-gradient(circle_at_50%_80%,#fde68a,#fbbf24_70%)] px-8 pt-4">
            <Boxer color={teams[0]!.color} hit={hit?.on === 0 && Date.now() - hit.at < 600} key={`a${hit?.on === 0 ? hit.at : 0}`} />
            <Boxer color={teams[1]!.color} flip hit={hit?.on === 1 && Date.now() - hit.at < 600} key={`b${hit?.on === 1 ? hit.at : 0}`} />
          </div>} />
        {hit && <span key={hit.at} className={cn("pointer-events-none absolute top-10 z-10 animate-fade-in font-display text-5xl font-black text-rose-600 drop-shadow-[0_2px_2px_rgba(255,255,255,.8)]", hit.on === 0 ? "left-8" : "right-8")}>-{hit.dmg}</span>}
      </div>
      <Note>A right answer lands a punch (10). Within 5 seconds: +5. Every third in a row: a combo, +10. Knock the other team out to win.</Note>
    </Versus>
  );
}

// ---------------------------------------------------------------- Penalty shootout (2 teams)

export function PenaltyShootout({ teams, decks, onEnd, seconds }: Props & { seconds: number }) {
  const { over, finish } = useFinish(onEnd);
  const [kicks, setKicks] = useState<Kick[]>([]);
  const st = shootout(kicks);
  const kicker = st.next, keeper = (1 - kicker) as 0 | 1;
  // Only the shooting team answers: right scores, wrong (or too slow) and the keeper saves it.
  const [q, setQ] = useState<BoardQ>(() => decks[0]!.next());
  const [flash, setFlash] = useState<Flash>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [banner, setBanner] = useState<{ text: string; good: boolean } | null>(null);
  const settled = useRef(false);
  const settle = (goal: boolean, text: string) => {
    if (settled.current) return;
    settled.current = true;
    getSound().effect(goal ? "correct" : "wrong");
    setFlash(goal ? "right" : "wrong");
    setShot({ at: Date.now(), goal, dir: Math.random() < 0.5 ? -1 : 1, height: Math.random() });
    // The banner comes as the ball reaches the goal.
    window.setTimeout(() => { getSound().effect(goal ? "fanfare" : "reveal"); setBanner({ text, good: goal }); }, 1250);
    const next = [...kicks, { team: kicker, goal }];
    window.setTimeout(() => {
      setKicks(next); setBanner(null); setShot(null); setFlash(null);
      const s = shootout(next);
      if (s.over) { finish({ winners: [s.winner!], scores: s.score, note: s.suddenDeath ? "Sudden death" : `${s.score[0]} – ${s.score[1]}` }); return; }
      setQ(decks[s.next]!.next()); settled.current = false;
    }, 2200);
  };
  const left = useCountdown(seconds, !over && !shot, () => settle(false, "Too slow: SAVED!"), kicks.length);
  const onAnswer = (i: number, right: boolean) => {
    if (over || shot || settled.current || i !== kicker) return;
    settle(right, right ? "GOAL!" : "SAVED!");
  };
  const dots = (t: 0 | 1) => kicks.filter((k) => k.team === t);
  const qs = [q, q];
  const flashes: Flash[] = kicker === 0 ? [flash, null] : [null, flash];
  return (
    <Versus teams={teams} qs={qs} flash={flashes} over={over} onAnswer={onAnswer} locked={[Boolean(shot), Boolean(shot)]}
      resting={{ team: keeper, text: "is in goal. Get ready to shoot next!" }}>
      <div className="flex w-full items-center justify-between">
        {[0, 1].map((t) => (
          <div key={t} className={cn("flex flex-col gap-1", t === 1 && "items-end")}>
            <span className="font-display text-3xl font-black" style={{ color: teams[t]!.color }}>{st.score[t]}</span>
            <span className="flex gap-1">{Array.from({ length: Math.max(5, dots(t as 0 | 1).length) }, (_, k) => {
              const d = dots(t as 0 | 1)[k];
              return <span key={k} className={cn("grid h-5 w-5 place-items-center rounded-full text-[10px] font-black text-white", !d ? "bg-white ring-1 ring-ink-300" : d.goal ? "bg-emerald-600" : "bg-rose-600")}>{d ? (d.goal ? "●" : "✕") : ""}</span>;
            })}</span>
          </div>
        ))}
      </div>
      <div className="relative w-full min-h-[220px] flex-1">
        <Stage3D scene="shootout" className="h-full" label={`${teams[kicker]!.name} to shoot. ${st.score[0]} – ${st.score[1]}`}
          state={{ colors: teams.map((t) => t.color), kicker, kick: shot } satisfies ShootState}
          fallback={<svg viewBox="0 0 400 200" className="w-full" aria-hidden>
          <rect x={0} y={150} width={400} height={50} fill="#4ade80" />
          <path d="M60 150 L60 40 L340 40 L340 150" fill="none" stroke="#fff" strokeWidth={8} />
          <path d="M60 40 L340 40" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="4 6" />
          {Array.from({ length: 13 }, (_, k) => <line key={k} x1={60 + k * 23} y1={40} x2={60 + k * 23} y2={150} stroke="#e2e8f0" strokeWidth={1} />)}
          <g transform={`translate(${banner && !banner.good ? 250 : 200} 0)`} style={{ transition: "transform .3s" }}>
            <circle cx={0} cy={78} r={13} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
            <rect x={-14} y={92} width={28} height={40} rx={6} fill={teams[keeper]!.color} />
            <path d="M-14 100 L-40 80 M14 100 L40 80" stroke={teams[keeper]!.color} strokeWidth={9} strokeLinecap="round" />
            <path d="M-6 132 L-10 150 M6 132 L10 150" stroke="#334155" strokeWidth={8} strokeLinecap="round" />
          </g>
          <circle cx={shot?.goal ? 290 : 200} cy={shot?.goal ? 70 : 184} r={10} fill="#fff" stroke="#0f172a" strokeWidth={2} style={{ transition: "cx .4s, cy .4s" }} />
        </svg>} />
        {banner && <p className={cn("pointer-events-none absolute inset-x-0 top-1/4 z-10 animate-fade-in text-center font-display text-6xl font-black drop-shadow-[0_3px_3px_rgba(255,255,255,.9)]", banner.good ? "text-emerald-600" : "text-rose-600")}>{banner.text}</p>}
      </div>
      <p className="font-display text-lg font-bold text-ink-900"><span style={{ color: teams[kicker]!.color }}>{teams[kicker]!.name} shoots</span> · <span style={{ color: teams[keeper]!.color }}>{teams[keeper]!.name} in goal</span>{st.suddenDeath ? " · Sudden death" : ""}</p>
      <Clock left={left} seconds={seconds} />
      <Note>The shooting team answers. Right: GOAL! Wrong or too slow: the keeper catches it. The teams take turns, 5 kicks each, then sudden death.</Note>
    </Versus>
  );
}

// ---------------------------------------------------------------- Balloon pop (2 to 6 teams)

export function BalloonPop({ teams, decks, onEnd, target, seconds }: Props & { target: number; seconds: number }) {
  const { qs, flash, answer } = useTeamQuestions(decks);
  const { over, finish } = useFinish(onEnd);
  const [air, setAir] = useState(() => teams.map(() => 0));
  const [popped, setPopped] = useState<number | null>(null);
  const airRef = useRef(air);
  const left = useCountdown(seconds, !over, () => finish({ winners: leaders(airRef.current), scores: airRef.current, note: "Time up" }));
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    if (!right) return;
    const next = airRef.current.map((x, j) => (j === i ? x + 1 : x));
    airRef.current = next; setAir(next);
    if (next[i]! >= target) { setPopped(i); finish({ winners: [i], scores: next, note: "Pop!" }); }
  };
  const n = teams.length;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="relative flex items-end justify-around rounded-2xl bg-gradient-to-b from-sky-200 to-sky-50 px-4 pb-2 pt-6" style={{ height: "38%" }}>
        <span className="absolute right-3 top-3"><Clock left={left} seconds={seconds} /></span>
        {teams.map((t, i) => {
          const s = 0.35 + 0.65 * Math.min(1, air[i]! / target);
          return (
            <div key={i} className="flex h-full flex-col items-center justify-end">
              {popped === i ? <span className="animate-fade-in font-display text-5xl font-black" style={{ color: t.color }}>POP!</span> : (
                <svg viewBox="0 0 100 150" className="h-full max-h-[85%] transition-transform duration-300" style={{ transform: `scale(${s})`, transformOrigin: "50% 100%" }} aria-label={`${t.name}: ${air[i]} of ${target}`}>
                  <ellipse cx={50} cy={50} rx={40} ry={48} fill={t.color} />
                  <ellipse cx={36} cy={32} rx={9} ry={14} fill="#fff" opacity={0.35} />
                  <path d="M46 97 L54 97 L50 104 Z" fill={t.color} />
                  <path d="M50 104 Q44 120 52 135 Q58 145 50 150" fill="none" stroke="#475569" strokeWidth={2} />
                </svg>
              )}
              <span className="mt-1 text-xs font-bold" style={{ color: t.color }}>{t.name} {air[i]}/{target}</span>
            </div>
          );
        })}
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3", padGrid(n))}>
        {teams.map((t, i) => <AnswerPad key={i} team={t} q={qs[i]!} flash={flash[i]} disabled={over} compact={n > 2} onAnswer={(r) => onAnswer(i, r)} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Tower build (2 to 6 teams)

export function TowerBuild({ teams, decks, onEnd, target, seconds }: Props & { target: number; seconds: number }) {
  const { qs, flash, answer } = useTeamQuestions(decks);
  const { over, finish } = useFinish(onEnd);
  const [towers, setTowers] = useState<Tower[]>(() => teams.map(() => ({ height: 0, wrongInRow: 0 })));
  const [wobble, setWobble] = useState<number[]>(() => teams.map(() => 0));
  const ref = useRef(towers);
  const heights = () => ref.current.map((t) => t.height);
  const left = useCountdown(seconds, !over, () => finish({ winners: leaders(heights()), scores: heights(), note: "Time up: tallest tower" }));
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    const s = towerStep(ref.current[i]!, right);
    const next = ref.current.map((t, j) => (j === i ? { height: s.height, wrongInRow: s.wrongInRow } : t));
    ref.current = next; setTowers(next);
    if (s.wobble) setWobble((w) => w.map((x, j) => (j === i ? Date.now() : x)));
    if (s.height >= target) finish({ winners: [i], scores: next.map((t) => t.height) });
  };
  const n = teams.length;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="relative flex items-end justify-around rounded-2xl bg-gradient-to-b from-indigo-100 to-white px-4 pb-0 pt-8" style={{ height: "40%" }}>
        <span className="absolute right-3 top-2"><Clock left={left} seconds={seconds} /></span>
        <div className="absolute inset-x-4 border-t-2 border-dashed border-amber-500" style={{ bottom: "calc(100% - 2.5rem)" }} aria-hidden><span className="absolute -top-5 left-0 text-xs font-bold text-amber-700">Goal: {target} blocks</span></div>
        {teams.map((t, i) => (
          <div key={i} className="flex h-full flex-col items-center justify-end">
            <div key={wobble[i]} className={cn("flex w-16 flex-col-reverse", wobble[i] ? "animate-shake" : "")} style={{ height: "calc(100% - 2.5rem)" }} aria-label={`${t.name}: ${towers[i]!.height} blocks`}>
              {Array.from({ length: towers[i]!.height }, (_, k) => (
                <div key={k} className="w-full animate-fade-in rounded-sm border border-black/20" style={{ height: `${100 / target}%`, background: t.color, opacity: 0.75 + 0.25 * (k % 2) }} />
              ))}
            </div>
            <div className="h-2 w-20 rounded bg-ink-700" />
            <span className="py-1 text-xs font-bold" style={{ color: t.color }}>{t.name} {towers[i]!.height}{towers[i]!.wrongInRow ? " ⚠" : ""}</span>
          </div>
        ))}
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3", padGrid(n))}>
        {teams.map((t, i) => <AnswerPad key={i} team={t} q={qs[i]!} flash={flash[i]} disabled={over} compact={n > 2} onAnswer={(r) => onAnswer(i, r)} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- King of the hill (2 to 6 teams)

export function KingOfTheHill({ teams, decks, onEnd, seconds }: Props & { seconds: number }) {
  const { qs, flash, answer } = useTeamQuestions(decks);
  const { over, finish } = useFinish(onEnd);
  const [king, setKing] = useState<number | null>(null);
  const [points, setPoints] = useState(() => teams.map(() => 0));
  const ref = useRef(points);
  const add = (i: number, k: number) => { ref.current = ref.current.map((x, j) => (j === i ? x + k : x)); setPoints(ref.current); };
  const left = useCountdown(seconds, !over, () => finish({ winners: leaders(ref.current), scores: ref.current, note: "Time up" }));
  useEffect(() => {
    if (king === null || over) return;
    const t = window.setInterval(() => add(king, 1), 1000);
    return () => window.clearInterval(t);
  }, [king, over]); // eslint-disable-line react-hooks/exhaustive-deps
  const onAnswer = (i: number, right: boolean) => {
    if (over) return;
    answer(i, right);
    if (!right) return;
    if (king === i) add(i, 3); else { setKing(i); getSound().effect("reveal"); }
  };
  const n = teams.length;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="relative flex items-center gap-4 rounded-2xl bg-gradient-to-b from-emerald-200 to-lime-50 px-6" style={{ height: "36%" }}>
        <svg viewBox="0 -24 300 184" className="h-full" aria-hidden>
          <path d="M0 160 Q150 -20 300 160 Z" fill="#65a30d" />
          <path d="M150 20 L150 -10" stroke="#334155" strokeWidth={3} />
          <path d="M150 -10 L185 2 L150 14 Z" fill={king === null ? "#e2e8f0" : teams[king]!.color} />
          {king !== null && <g key={king} className="animate-fade-in">
            <circle cx={150} cy={36} r={12} fill="#f2c9a0" stroke="#0f172a" strokeWidth={2} />
            <path d="M138 24 L142 14 L150 22 L158 14 L162 24 Z" fill="#facc15" stroke="#a16207" />
            <rect x={140} y={48} width={20} height={28} rx={5} fill={teams[king]!.color} />
          </g>}
        </svg>
        <div className="min-w-0 flex-1">
          <p className="font-display text-3xl font-black" style={{ color: king === null ? "#475569" : teams[king]!.color }}>{king === null ? "The hill is empty" : `${teams[king]!.name} holds the hill`}</p>
          <p className="mt-1 text-sm text-ink-700">The team on the hill scores 1 point a second. Answer right to knock them off; the king answering right scores +3.</p>
          <div className="mt-2 flex flex-wrap gap-2">{teams.map((t, i) => <span key={i} className={cn("rounded-lg px-2.5 py-1 text-sm font-bold text-white", king === i && "ring-4 ring-amber-400")} style={{ background: t.color }}>{t.name}: {points[i]}</span>)}</div>
        </div>
        <Clock left={left} seconds={seconds} />
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3", padGrid(n))}>
        {teams.map((t, i) => <AnswerPad key={i} team={t} q={qs[i]!} flash={flash[i]} disabled={over} compact={n > 2} onAnswer={(r) => onAnswer(i, r)} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Territory (2 to 4 teams, turns)

export function Territory({ teams, decks, onEnd, rounds }: Props & { rounds: number }) {
  const { over, finish } = useFinish(onEnd);
  const [cells, setCells] = useState(() => startMap(teams.length));
  const [turn, setTurn] = useState(0);
  const [turnsLeft, setTurnsLeft] = useState(rounds * teams.length);
  const [picked, setPicked] = useState<{ cell: number; mode: "claim" | "attack"; got: number } | null>(null);
  const [q, setQ] = useState<BoardQ | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [hint, setHint] = useState<string | null>(null);
  const counts = (c: (number | null)[]) => teams.map((_, t) => c.filter((x) => x === t).length);
  const endTurn = (next: (number | null)[]) => {
    setPicked(null); setQ(null); setFlash(null);
    const leftNow = turnsLeft - 1;
    setTurnsLeft(leftNow);
    if (leftNow <= 0) { const s = counts(next); finish({ winners: leaders(s), scores: s, note: "Most land" }); return; }
    setTurn((t) => (t + 1) % teams.length);
  };
  const pick = (k: number) => {
    if (over || picked) return;
    const mode = regionMove(cells, k, turn, teams.length);
    if (!mode) { setHint(cells[k] === turn ? "That land is already yours." : cells[k] !== null && cells[k] !== undefined ? "You can only attack land next to yours (never a home)." : "Choose free land next to yours."); return; }
    setHint(null); setPicked({ cell: k, mode, got: 0 }); setQ({ ...decks[0]!.next() });
  };
  const onAnswer = (right: boolean) => {
    if (!picked) return;
    getSound().effect(right ? "correct" : "wrong");
    setFlash(right ? "right" : "wrong");
    window.setTimeout(() => {
      if (!right) { endTurn(cells); return; }
      const need = picked.mode === "attack" ? 2 : 1;
      if (picked.got + 1 < need) { setPicked({ ...picked, got: picked.got + 1 }); setQ({ ...decks[0]!.next() }); setFlash(null); return; }
      const next = cells.map((c, k) => (k === picked.cell ? turn : c));
      setCells(next); endTurn(next);
    }, right ? 350 : 800);
  };
  const t = teams[turn]!;
  const homesAt = new Set(startMap(teams.length).flatMap((c, k) => (c === null ? [] : [k])));
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4">
      <div className="flex min-h-0 flex-col">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {teams.map((x, i) => <span key={i} className={cn("rounded-lg px-2.5 py-1 text-sm font-bold text-white", i === turn ? "ring-4 ring-ink-900/30" : "opacity-70")} style={{ background: x.color }}>{x.name}: {counts(cells)[i]}</span>)}
          <span className="ml-auto text-sm font-semibold text-ink-600">{Math.ceil(turnsLeft / teams.length)} round{Math.ceil(turnsLeft / teams.length) === 1 ? "" : "s"} left</span>
        </div>
        <div className="grid min-h-0 flex-1 gap-1.5 rounded-2xl bg-sky-200 p-2" style={{ gridTemplateColumns: `repeat(${MAP.cols}, minmax(0,1fr))`, gridTemplateRows: `repeat(${MAP.rows}, minmax(0,1fr))` }}>
          {cells.map((c, k) => {
            const move = !picked && !over ? regionMove(cells, k, turn, teams.length) : null;
            return (
              <button key={k} type="button" onPointerDown={(e) => { e.preventDefault(); pick(k); }} onClick={(e) => { if (e.detail === 0) pick(k); }}
                aria-label={`Region ${k + 1}, ${c === null ? "free" : teams[c]!.name}${homesAt.has(k) ? " home" : ""}`}
                className={cn("relative grid place-items-center rounded-xl text-lg font-black text-white shadow-sm transition-all select-none touch-none",
                  c === null ? "bg-lime-100 text-lime-800" : "", move === "claim" && "ring-4 ring-white", move === "attack" && "ring-4 ring-rose-500", picked?.cell === k && "scale-95 ring-8 ring-amber-400")}
                style={c !== null ? { background: teams[c]!.color } : undefined}>
                {homesAt.has(k) ? "★" : move === "attack" ? "⚔" : move === "claim" ? "+" : ""}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <p className="font-display text-2xl font-bold" style={{ color: t.color }}>
          {picked ? (picked.mode === "attack" ? `${t.name}: attack! Question ${picked.got + 1} of 2` : `${t.name}: answer to claim it`) : `${t.name}: choose land`}
        </p>
        {hint && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">{hint}</p>}
        {q ? <div className="min-h-0 flex-1"><AnswerPad team={t} q={q} flash={flash} onAnswer={onAnswer} /></div>
          : <div className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed border-ink-200 p-6 text-center text-lg text-ink-500">
              Tap free land next to yours (+) to claim it with one right answer, or attack a neighbour&apos;s land (⚔) with two right answers in a row. Homes (★) can&apos;t be taken. A wrong answer ends the turn.
            </div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Bet and answer (2 to 8 teams, the teacher marks)

export function BetAndAnswer({ teams, decks, onEnd, rounds }: Props & { rounds: number }) {
  const [round, setRound] = useState(1);
  const [phase, setPhase] = useState<"bet" | "question" | "answer">("bet");
  const [points, setPoints] = useState(() => teams.map(() => 100));
  const [bets, setBets] = useState(() => teams.map(() => 20));
  const [marks, setMarks] = useState<(boolean | null)[]>(() => teams.map(() => null));
  const [q, setQ] = useState(() => decks[0]!.next());
  const setBet = (i: number, b: number) => setBets((x) => x.map((v, j) => (j === i ? clampBet(points[i]!, b) : v)));
  const settle = () => {
    const next = points.map((p, i) => settleBet(p, clampBet(p, bets[i]!), marks[i] === true));
    getSound().effect("reveal");
    setPoints(next);
    if (round >= rounds) { getSound().effect("fanfare"); onEnd({ winners: leaders(next), scores: next }); return; }
    setRound(round + 1); setPhase("bet"); setMarks(teams.map(() => null)); setQ(decks[0]!.next());
    setBets(next.map((p) => clampBet(p, Math.min(20, maxBet(p)))));
  };
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
      <div className="flex min-h-0 flex-col rounded-2xl bg-ink-900 p-6 text-white">
        <p className="text-lg font-semibold text-ink-300">Round {round} of {rounds}</p>
        {phase === "bet" ? (
          <div className="my-auto text-center">
            <p className="font-display text-5xl font-black">Place your bets</p>
            <p className="mt-3 text-lg text-ink-300">Each team bets some of its points before seeing the question. A right answer wins the bet; a wrong one loses it.</p>
          </div>
        ) : (<>
          <p className="mt-6 font-display text-4xl font-bold leading-tight md:text-5xl">{q.prompt}</p>
          {q.options && <div className="mt-8 grid grid-cols-2 gap-3">{q.options.map((o, i) => (
            <div key={o} className={cn("rounded-2xl px-5 py-4 font-display text-2xl font-bold", phase === "answer" ? (o === q.answer ? "bg-emerald-500" : "bg-white/5 text-white/40") : "bg-white/10")}><span className="mr-3 text-white/50">{String.fromCharCode(65 + i)}</span>{o}</div>
          ))}</div>}
          {phase === "answer" && !q.options && <p className="mt-8 rounded-2xl bg-emerald-500 px-5 py-4 font-display text-3xl font-bold">Answer: {q.answer}</p>}
        </>)}
        <div className="mt-auto flex flex-wrap gap-3 pt-6">
          {phase === "bet" && <button type="button" className="btn btn-accent btn-lg" onClick={() => { getSound().effect("reveal"); setPhase("question"); }}><Eye className="h-5 w-5" />Bets are in: show the question</button>}
          {phase === "question" && <button type="button" className="btn btn-accent btn-lg" onClick={() => setPhase("answer")}><Eye className="h-5 w-5" />Show the answer</button>}
          {phase === "answer" && <button type="button" className="btn btn-lg bg-white text-ink-900" onClick={settle}>{round >= rounds ? <><Trophy className="h-5 w-5" />Settle and see the winners</> : <><SkipForward className="h-5 w-5" />Settle the bets</>}</button>}
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-2 overflow-auto">
        <p className="text-sm font-semibold text-ink-600">{phase === "bet" ? "Set each team's bet." : phase === "question" ? "Teams write or say their answer." : "Mark each team right or wrong, then settle."}</p>
        {teams.map((t, i) => (
          <div key={i} className="rounded-2xl p-3 text-white" style={{ background: t.color }}>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-display text-xl font-bold">{t.name}</span>
              <span className="font-display text-2xl font-black tabular-nums" aria-label={`${t.name} points`}>{points[i]}</span>
            </div>
            {phase === "bet" ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-bold tabular-nums">Bet {bets[i]}</span>
                {[["−10", bets[i]! - 10], ["+10", bets[i]! + 10], ["Half", Math.floor(maxBet(points[i]!) / 2)], ["All in", maxBet(points[i]!)]].map(([l, v]) => (
                  <button key={String(l)} type="button" className="rounded-lg bg-white/20 px-2.5 py-1 text-sm font-bold active:scale-95" onClick={() => setBet(i, Number(v))}>{l}</button>
                ))}
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <span className="mr-auto text-sm font-bold">Bet {bets[i]}</span>
                {phase === "answer" && <>
                  <button type="button" aria-label={`${t.name} right`} aria-pressed={marks[i] === true} onClick={() => setMarks((m) => m.map((x, j) => (j === i ? true : x)))}
                    className={cn("grid h-10 w-12 place-items-center rounded-xl", marks[i] === true ? "bg-white text-emerald-700" : "bg-white/20")}><Check className="h-6 w-6" strokeWidth={3} /></button>
                  <button type="button" aria-label={`${t.name} wrong`} aria-pressed={marks[i] === false} onClick={() => setMarks((m) => m.map((x, j) => (j === i ? false : x)))}
                    className={cn("grid h-10 w-12 place-items-center rounded-xl", marks[i] === false ? "bg-white text-rose-700" : "bg-white/20")}><X className="h-6 w-6" strokeWidth={3} /></button>
                </>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Bomb defuse (2 to 6 teams, turns)

export function BombDefuse({ teams, decks, onEnd }: Props) {
  const { over, finish } = useFinish(onEnd);
  const [alive, setAlive] = useState(() => teams.map(() => true));
  const [holder, setHolder] = useState(0);
  const [q, setQ] = useState(() => ({ ...decks[0]!.next() }));
  const [flash, setFlash] = useState<Flash>(null);
  const [wires, setWires] = useState(() => teams.map(() => 0));
  const [boom, setBoom] = useState<number | null>(null);
  const [low, setLow] = useState(false);
  const fuse = useRef(fuseSeconds() * 1000);
  const busy = useRef(false);
  const state = useRef({ alive, holder }); state.current = { alive, holder };
  useEffect(() => {
    if (over || boom !== null) return;
    let last = Date.now(), lastTick = 0;
    const t = window.setInterval(() => {
      const now = Date.now(); fuse.current -= now - last; last = now;
      setLow(fuse.current < 8000);
      const gap = fuse.current < 5000 ? 300 : fuse.current < 10000 ? 600 : 1000;
      if (now - lastTick >= gap) { lastTick = now; getSound().effect("tick"); }
      if (fuse.current <= 0) {
        window.clearInterval(t);
        const { alive: a, holder: h } = state.current;
        getSound().effect("timeup");
        setBoom(h);
        const nextAlive = a.map((x, j) => (j === h ? false : x));
        window.setTimeout(() => {
          setAlive(nextAlive); setBoom(null); setFlash(null); busy.current = false;
          if (nextAlive.filter(Boolean).length <= 1) { finish({ winners: nextAlive.flatMap((x, j) => (x ? [j] : [])), note: "Last team standing" }); return; }
          fuse.current = fuseSeconds() * 1000; setLow(false);
          setHolder(nextIn(nextAlive, h)); setQ({ ...decks[0]!.next() });
        }, 1500);
      }
    }, 100);
    return () => window.clearInterval(t);
  }, [over, boom, decks]); // eslint-disable-line react-hooks/exhaustive-deps
  const onAnswer = (right: boolean) => {
    if (over || boom !== null || busy.current) return;
    busy.current = true;
    getSound().effect(right ? "correct" : "wrong");
    setFlash(right ? "right" : "wrong");
    if (!right) fuse.current -= 5000;
    window.setTimeout(() => {
      busy.current = false; setFlash(null);
      if (boom !== null || fuse.current <= 0) return;
      if (right) { setWires((w) => w.map((x, j) => (j === holder ? x + 1 : x))); setHolder(nextIn(state.current.alive, holder)); }
      setQ({ ...decks[0]!.next() });
    }, right ? 250 : 600);
  };
  const t = teams[holder]!;
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-4">
      <div className="flex min-h-0 flex-col items-center justify-center gap-4 rounded-2xl bg-ink-900 p-6 text-white">
        <div className="flex flex-wrap justify-center gap-2">
          {teams.map((x, i) => <span key={i} className={cn("rounded-lg px-2.5 py-1 text-sm font-bold", !alive[i] ? "bg-white/10 text-white/40 line-through" : "text-white", i === holder && alive[i] && "ring-4 ring-amber-400")} style={alive[i] ? { background: x.color } : undefined}>{x.name} ✂{wires[i]}</span>)}
        </div>
        {boom !== null ? <p className="animate-fade-in font-display text-7xl font-black text-orange-400">BOOM!</p> : (
          <svg viewBox="0 0 200 200" className={cn("h-60", low && "animate-shake")} aria-label="The bomb">
            <circle cx={95} cy={115} r={70} fill="#1e293b" stroke="#64748b" strokeWidth={4} />
            <ellipse cx={72} cy={90} rx={16} ry={22} fill="#fff" opacity={0.12} />
            <rect x={120} y={40} width={30} height={22} rx={4} transform="rotate(35 135 51)" fill="#475569" />
            <path d="M150 38 Q170 10 188 22" fill="none" stroke="#a16207" strokeWidth={5} />
            <circle cx={188} cy={22} r={8} fill="#fbbf24" className="animate-pulse2" />
            {["#dc2626", "#2563eb", "#16a34a"].map((c, k) => <path key={c} d={`M60 ${105 + k * 14} Q95 ${95 + k * 14} 130 ${105 + k * 14}`} stroke={c} strokeWidth={5} fill="none" />)}
          </svg>
        )}
        <p className="text-center text-lg text-ink-300">{boom !== null ? `${teams[boom]!.name} is out!` : <>The bomb is with <b style={{ color: t.color }}>{t.name}</b>. Answer right to pass it on. A wrong answer burns 5 seconds off the hidden fuse.</>}</p>
      </div>
      <div className="min-h-0"><AnswerPad team={t} q={q} flash={flash} disabled={over || boom !== null} onAnswer={onAnswer} key={`${holder}-${alive.filter(Boolean).length}`} /></div>
    </div>
  );
}
