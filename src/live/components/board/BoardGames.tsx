"use client";
import { useEffect, useMemo, useState } from "react";
import { Bomb, Boxes, Car, Coins, Flag, Grid3x3, Hand, Map as MapIcon, Maximize, Mic, Minimize, Mountain, PartyPopper, Swords, Target, Volume2, VolumeX, X } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/live/components/ui";
import { createClient } from "@/live/lib/supabase/client";
import { getSound } from "@/live/lib/sound";
import { cn } from "@/live/lib/utils";
import { QuizShow, SquareCapture, TeamRace, TugOfWar, Winners, type Result } from "./Games";
import { BalloonPop, BetAndAnswer, BombDefuse, Boxing, CarRace, KingOfTheHill, PenaltyShootout, Territory, TowerBuild } from "./Games2";
import {
  defaultTeams, fromLesson, listDeck, loadTeamPrefs, mathsDeck, parseTyped, saveTeamPrefs, selfMarking,
  TEAM_COLORS, type BoardQ, type Deck, type MathsLevel, type MathsOp, type QuestionRow, type Team
} from "./questions";

type GameId = "tug" | "arm" | "shootout" | "car" | "boxing" | "race" | "balloon" | "tower" | "hill" | "show" | "bet" | "capture" | "territory" | "bomb";

/** What each game lets the teacher set, with its defaults. */
type Rules = {
  target?: { label: string; options: number[]; def: number };
  time?: { def: number; required?: boolean };
  rounds?: { label: string; options: number[]; def: number };
  /** Seconds per question (quiz show) or per kick (shootout). */
  qTime?: { label: string; def: number };
  /** False: the teacher marks answers, so word answers can be used too. */
  selfMarking?: boolean;
};
type Group = "Two teams, head to head" | "Many teams at once" | "Turns and strategy" | "You run it";

/** Rope icon for Tug of war (lucide has none). */
function RopeIcon({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
    <path d="M2 14c4-2 6 2 10 0s6-2 10 0" /><circle cx="5" cy="7" r="2" /><circle cx="19" cy="7" r="2" /><path d="M12 10v8" />
  </svg>;
}

const TIME = (def: number, required = false) => ({ def, required });
const GAMES: { id: GameId; name: string; group: Group; text: string; teams: [number, number]; rules: Rules; icon: (p: { className?: string }) => React.ReactNode }[] = [
  { id: "tug", name: "Tug of war", group: "Two teams, head to head", teams: [2, 2], icon: RopeIcon,
    rules: { target: { label: "Pulls to win", options: [3, 4, 5, 6, 8, 10], def: 6 }, time: TIME(90) },
    text: "Each team has its own questions. Every right answer pulls the rope one step their way." },
  { id: "arm", name: "Arm wrestle", group: "Two teams, head to head", teams: [2, 2], icon: (p) => <Hand {...p} />,
    rules: { target: { label: "Pushes to win", options: [3, 4, 5, 6, 8, 10], def: 6 }, time: TIME(90) },
    text: "Two arms locked on the table. Right answers push them your way; pin the other arm down to win." },
  { id: "shootout", name: "Penalty shootout", group: "Two teams, head to head", teams: [2, 2], icon: (p) => <Target {...p} />,
    rules: { qTime: { label: "Time per kick", def: 10 } },
    text: "The teams take turns to shoot. A right answer scores; a wrong one and the keeper catches it. 5 kicks each, then sudden death." },
  { id: "car", name: "Car race", group: "Many teams at once", teams: [2, 4], icon: (p) => <Car {...p} />,
    rules: { target: { label: "Length of the track", options: [6, 8, 10, 12, 15, 20], def: 10 }, time: TIME(120) },
    text: "Up to 4 cars racing. Every right answer is a burst of speed to overtake; three in a row is a double boost. First across the line wins." },
  { id: "boxing", name: "Boxing match", group: "Two teams, head to head", teams: [2, 2], icon: (p) => <Swords {...p} />,
    rules: { time: TIME(120) },
    text: "Each right answer is a punch; fast answers and combos hit harder. Knock the other team out." },
  { id: "race", name: "Team race", group: "Many teams at once", teams: [2, 6], icon: (p) => <Flag {...p} />,
    rules: { target: { label: "Steps to the finish", options: [5, 8, 10, 12, 15, 20], def: 10 }, time: TIME(120) },
    text: "Up to 6 teams side by side. Every right answer is a step along the track; first to the finish wins." },
  { id: "balloon", name: "Balloon pop", group: "Many teams at once", teams: [2, 6], icon: (p) => <PartyPopper {...p} />,
    rules: { target: { label: "Pumps to pop", options: [5, 6, 8, 10, 12], def: 8 }, time: TIME(90) },
    text: "Every right answer pumps air into your team's balloon. The first balloon to pop wins." },
  { id: "tower", name: "Tower build", group: "Many teams at once", teams: [2, 6], icon: (p) => <Boxes {...p} />,
    rules: { target: { label: "Blocks to the goal", options: [6, 8, 10, 12, 15], def: 10 }, time: TIME(120) },
    text: "Right answers add blocks. A wrong one wobbles the tower; two wrong in a row knock the top block off." },
  { id: "hill", name: "King of the hill", group: "Many teams at once", teams: [2, 6], icon: (p) => <Mountain {...p} />,
    rules: { time: TIME(120, true) },
    text: "The team on the hill scores every second. Answer right to knock them off; most points when time is up wins." },
  { id: "capture", name: "Square capture", group: "Turns and strategy", teams: [2, 4], icon: (p) => <Grid3x3 {...p} />, rules: {},
    text: "Teams take turns to pick a square and answer to win it. A full line wins; a wrong answer passes the turn." },
  { id: "territory", name: "Territory", group: "Turns and strategy", teams: [2, 4], icon: (p) => <MapIcon {...p} />,
    rules: { rounds: { label: "Rounds", options: [4, 5, 6, 8, 10], def: 6 } },
    text: "Claim land next to yours with one right answer, or attack a neighbour's with two in a row. Most land wins." },
  { id: "bomb", name: "Bomb defuse", group: "Turns and strategy", teams: [2, 6], icon: (p) => <Bomb {...p} />, rules: {},
    text: "Answer right to pass the bomb on. Nobody knows when the hidden fuse ends; whoever holds it then is out." },
  { id: "show", name: "Quiz show", group: "You run it", teams: [2, 8], icon: (p) => <Mic {...p} />,
    rules: { rounds: { label: "Questions", options: [5, 10, 15, 20, 30], def: 10 }, qTime: { label: "Time per question", def: 10 }, selfMarking: false },
    text: "One big question for the whole class. Teams answer aloud and you award the points. Works with any question." },
  { id: "bet", name: "Bet and answer", group: "You run it", teams: [2, 8], icon: (p) => <Coins {...p} />,
    rules: { rounds: { label: "Rounds", options: [5, 8, 10, 12, 15], def: 8 }, selfMarking: false },
    text: "Teams bet points before seeing each question; right wins the bet, wrong loses it. Leaders can be caught." }
];
const GROUPS: Group[] = ["Two teams, head to head", "Many teams at once", "Turns and strategy", "You run it"];

type Act = { id: string; title: string; lessons: { title: string } | null; questions: { count: number }[] };
type Source = "maths" | "lesson" | "typed";
type Setup = {
  game: GameId; teams: Team[]; source: Source; ops: MathsOp[]; level: MathsLevel; activity: string; typed: string;
  target: number; seconds: number; rounds: number; qSeconds: number;
};

/** One game on the board, by its id. */
export function PlayGame({ id, teams, decks, target, seconds, rounds, qSeconds, onEnd }: {
  id: GameId; teams: Team[]; decks: Deck[]; target: number; seconds: number; rounds: number; qSeconds: number; onEnd: (r: Result) => void;
}) {
  const two = teams.slice(0, 2), d2 = decks.slice(0, 2);
  switch (id) {
    case "tug": return <TugOfWar teams={two} decks={d2} target={target} seconds={seconds} onEnd={onEnd} />;
    case "arm": return <TugOfWar teams={two} decks={d2} target={target} seconds={seconds} onEnd={onEnd} skin="arm" />;
    case "shootout": return <PenaltyShootout teams={two} decks={d2} seconds={qSeconds} onEnd={onEnd} />;
    case "car": return <CarRace teams={teams.slice(0, 4)} decks={decks.slice(0, 4)} target={target} seconds={seconds} onEnd={onEnd} />;
    case "boxing": return <Boxing teams={two} decks={d2} seconds={seconds} onEnd={onEnd} />;
    case "race": return <TeamRace teams={teams} decks={decks} target={target} seconds={seconds} onEnd={onEnd} />;
    case "balloon": return <BalloonPop teams={teams} decks={decks} target={target} seconds={seconds} onEnd={onEnd} />;
    case "tower": return <TowerBuild teams={teams} decks={decks} target={target} seconds={seconds} onEnd={onEnd} />;
    case "hill": return <KingOfTheHill teams={teams} decks={decks} seconds={seconds || 120} onEnd={onEnd} />;
    case "capture": return <SquareCapture teams={teams.slice(0, 4)} deck={decks[0]!} onEnd={onEnd} />;
    case "territory": return <Territory teams={teams.slice(0, 4)} decks={decks} rounds={rounds} onEnd={onEnd} />;
    case "bomb": return <BombDefuse teams={teams} decks={decks} onEnd={onEnd} />;
    case "show": return <QuizShow teams={teams} deck={decks[0]!} rounds={rounds} seconds={qSeconds} onEnd={onEnd} />;
    case "bet": return <BetAndAnswer teams={teams} decks={decks} rounds={rounds} onEnd={onEnd} />;
  }
}
export type { GameId };

const EXAMPLE = `What is 12 × 3? = 36
Which device is used to print? | Printer | Mouse | Scanner | Speaker
The brain of the computer is the: | CPU | Monitor | Keyboard
How many bits are in a byte? = 8`;

export function BoardGames({ activities }: { activities: Act[] }) {
  const [s, setS] = useState<Setup>({
    game: "tug", teams: defaultTeams(8), source: "maths", ops: ["+", "-"], level: "easy",
    activity: activities[0]?.id ?? "", typed: "", target: 6, seconds: 120, rounds: 10, qSeconds: 20
  });
  const [teamCount, setTeamCount] = useState(2);
  const [pool, setPool] = useState<BoardQ[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [full, setFull] = useState(false);
  const patch = (p: Partial<Setup>) => setS((x) => ({ ...x, ...p }));
  const game = GAMES.find((g) => g.id === s.game)!;

  // The teacher's usual number of teams and their names, remembered on this device.
  useEffect(() => {
    const p = loadTeamPrefs();
    setTeamCount(p.count);
    setS((x) => ({ ...x, teams: defaultTeams(8).map((t, i) => ({ ...t, name: p.names[i]?.trim() || t.name })) }));
  }, []);
  // Fetch the 3D games' code while the teacher sets up, so a game opens at once.
  useEffect(() => {
    // As soon as the page itself has finished loading and the browser is free: early enough to be ready
    // when a game starts, never competing with the page's own files on a slow connection.
    let t = 0;
    const go = () => {
      const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      t = idle ? idle(() => { import("./three/scenes").catch(() => null); }, { timeout: 2000 }) : window.setTimeout(() => { import("./three/scenes").catch(() => null); }, 200);
    };
    if (document.readyState === "complete") go(); else window.addEventListener("load", go, { once: true });
    return () => {
      window.removeEventListener("load", go);
      const cancel = (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (cancel) cancel(t); else window.clearTimeout(t);
    };
  }, []);
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const [lo, hi] = game.teams;
  const n = Math.min(hi, Math.max(lo, teamCount));
  const teams = s.teams.slice(0, n);
  const needsSelfMarking = game.rules.selfMarking !== false;
  /** Choosing a game puts its own rules back to their defaults. */
  const pickGame = (id: GameId) => {
    const r = GAMES.find((g) => g.id === id)!.rules;
    patch({ game: id, ...(r.target ? { target: r.target.def } : {}), ...(r.time ? { seconds: r.time.def } : {}),
      ...(r.rounds ? { rounds: r.rounds.def } : {}), ...(r.qTime ? { qSeconds: r.qTime.def } : {}) });
  };

  async function start() {
    setErr(null);
    let list: BoardQ[] | null = null;
    if (s.source === "lesson") {
      if (!s.activity) { setErr("Choose a quiz, or make one in Lesson slides & activities first."); return; }
      setBusy(true);
      const { data, error } = await createClient().from("questions").select("kind,prompt,question_options(label,is_correct,position)")
        .eq("activity_id", s.activity).order("position");
      setBusy(false);
      if (error) { setErr(error.message); return; }
      list = fromLesson((data ?? []) as QuestionRow[]);
      if (!list.length) { setErr("That quiz has no multiple-choice or true/false questions with one right answer."); return; }
    } else if (s.source === "typed") {
      list = parseTyped(s.typed);
      if (needsSelfMarking) list = list.filter(selfMarking);
      if (!list.length) { setErr(needsSelfMarking ? "Type at least one question with a number answer (= 36) or options (| right | wrong)." : "Type at least one question."); return; }
    } else if (!s.ops.length) { setErr("Choose at least one kind of sum."); return; }
    setPool(list);
    saveTeamPrefs(teamCount, s.teams.map((t) => t.name));
    getSound().enable(); setSoundOn(true);
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); } catch { /* not allowed: play in the window */ }
    setResult(null); setRound((r) => r + 1); setPlaying(true);
  }

  // A fresh deck for each team every round, so each team sees a different order.
  const decks: Deck[] = useMemo(() => {
    void round;
    return Array.from({ length: 8 }, () => pool ? listDeck(pool) : mathsDeck(s.ops, s.level));
  }, [round, pool, s.ops, s.level]);

  const exit = () => {
    setPlaying(false); setResult(null);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  if (playing) {
    const onEnd = (r: Result) => setResult(r);
    return (
      <div className="fixed inset-0 z-[60] flex flex-col bg-white p-4">
        <div className="mb-3 flex items-center gap-3">
          <h1 className="font-display text-2xl font-bold text-ink-900">{game.name}</h1>
          <span className="text-sm text-ink-500">{s.source === "maths" ? `Maths: ${s.ops.join(" ")} (${s.level})` : s.source === "lesson" ? activities.find((a) => a.id === s.activity)?.title : "Your questions"}</span>
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn btn-secondary btn-sm" aria-label={soundOn ? "Sound off" : "Sound on"}
              onClick={() => { const snd = getSound(); if (soundOn) snd.disable(); else snd.enable(); setSoundOn(!soundOn); }}>
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" aria-label={full ? "Leave full screen" : "Full screen"}
              onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => {}); }}>
              {full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setResult(null); setRound((r) => r + 1); }}>Restart</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exit}><X className="h-4 w-4" />Exit</button>
          </div>
        </div>
        <div className="min-h-0 flex-1" key={round}>
          {result ? <Winners teams={teams} result={result} onAgain={() => { setResult(null); setRound((r) => r + 1); }} onSettings={exit} />
            : <PlayGame id={s.game} teams={teams} decks={decks.slice(0, n)} target={s.target} seconds={s.seconds} rounds={s.rounds} qSeconds={s.qSeconds} onEnd={onEnd} />}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <fieldset className="space-y-4">
        <legend className="label mb-2">Game</legend>
        {GROUPS.map((grp) => (
        <div key={grp}>
        <p className="mb-2 text-sm font-semibold text-ink-700">{grp}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label={grp}>
          {GAMES.filter((g) => g.group === grp).map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={s.game === g.id}
              onClick={() => pickGame(g.id)}
              className={cn("rounded-xl border p-4 text-left transition-colors", s.game === g.id ? "border-ink-900 bg-ink-900 text-white" : "border-ink-200 bg-white hover:border-ink-400")}>
              <span className={cn("grid h-9 w-9 place-items-center rounded-lg", s.game === g.id ? "bg-accent-500 text-accent-ink" : "bg-ink-100 text-ink-800")}>{g.icon({ className: "h-5 w-5" })}</span>
              <span className="mt-3 block font-display font-bold">{g.name}</span>
              <span className={cn("mt-1 block text-[13px] leading-snug", s.game === g.id ? "text-ink-300" : "text-ink-600")}>{g.text}</span>
              <span className={cn("mt-2 block text-[12px] font-semibold", s.game === g.id ? "text-accent-300" : "text-ink-500")}>{g.teams[0] === g.teams[1] ? "2 teams" : `${g.teams[0]} to ${g.teams[1]} teams`}</span>
            </button>
          ))}
        </div>
        </div>
        ))}
      </fieldset>

      <Card title="Teams">
        <div className="space-y-4">
          <Field label="Number of teams (your default)" hint={`Saved on this device and used every time, in phone quiz games too. ${lo === hi ? `${game.name} is always 2 teams; the others use your number.` : `${game.name} takes ${lo} to ${hi}.`}`}>
            <Select value={teamCount} onChange={(e) => { const k = Number(e.target.value); setTeamCount(k); saveTeamPrefs(k, s.teams.map((t) => t.name)); }}>
              {[2, 3, 4, 5, 6, 7, 8].map((k) => <option key={k} value={k}>{k} teams{k > hi ? ` (${game.name} uses ${hi})` : ""}</option>)}
            </Select>
          </Field>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {teams.map((t, i) => (
              <label key={i} className="flex items-center gap-2 rounded-xl border border-ink-200 p-2">
                <span className="h-6 w-6 shrink-0 rounded-md" style={{ background: TEAM_COLORS[i] }} aria-hidden />
                <span className="sr-only">Name of team {i + 1}</span>
                <Input value={t.name} maxLength={18} onChange={(e) => patch({ teams: s.teams.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  onBlur={() => saveTeamPrefs(teamCount, s.teams.map((x) => x.name))} />
              </label>
            ))}
          </div>
        </div>
      </Card>

      <Card title="Questions">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Where the questions come from">
            {([["maths", "Maths sums"], ["lesson", "A lesson quiz"], ["typed", "Type my own"]] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={s.source === id} onClick={() => patch({ source: id })}
                className={cn("btn btn-sm", s.source === id ? "btn-primary" : "btn-secondary")}>{label}</button>
            ))}
          </div>
          {s.source === "maths" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset>
                <legend className="label mb-2">Sums</legend>
                <div className="flex gap-2">
                  {(["+", "-", "×", "÷"] as MathsOp[]).map((op) => (
                    <button key={op} type="button" aria-pressed={s.ops.includes(op)}
                      onClick={() => patch({ ops: s.ops.includes(op) ? s.ops.filter((x) => x !== op) : [...s.ops, op] })}
                      className={cn("grid h-11 w-11 place-items-center rounded-xl border font-display text-xl font-bold", s.ops.includes(op) ? "border-ink-900 bg-ink-900 text-white" : "border-ink-200 bg-white")}>{op}</button>
                  ))}
                </div>
              </fieldset>
              <Field label="Level">
                <Select value={s.level} onChange={(e) => patch({ level: e.target.value as MathsLevel })}>
                  <option value="easy">Easy (numbers to 10, tables to 5)</option>
                  <option value="medium">Medium (numbers to 20, tables to 10)</option>
                  <option value="hard">Hard (numbers to 100, tables to 12)</option>
                </Select>
              </Field>
            </div>
          )}
          {s.source === "lesson" && (activities.length ? (
            <Field label="Quiz" hint="Multiple-choice and true/false questions are used.">
              <Select value={s.activity} onChange={(e) => patch({ activity: e.target.value })}>
                {activities.map((a) => <option key={a.id} value={a.id}>{a.title}{a.lessons ? ` (${a.lessons.title})` : ""}, {a.questions[0]?.count ?? 0} questions</option>)}
              </Select>
            </Field>
          ) : <Alert>Make a quiz in Lesson slides &amp; activities first, or use Maths sums or Type my own.</Alert>)}
          {s.source === "typed" && (
            <Field label="One question a line" hint={'"Question = answer" for a number answer typed on the keypad; "Question | right | wrong | wrong" for options to tap (put the right answer first; they are shuffled). Word answers with "=" work in Quiz show.'}>
              <Textarea rows={7} value={s.typed} placeholder={EXAMPLE} onChange={(e) => patch({ typed: e.target.value })} />
            </Field>
          )}
          {s.source === "typed" && !s.typed && <button type="button" className="btn btn-ghost btn-sm" onClick={() => patch({ typed: EXAMPLE })}>Use the example questions</button>}
        </div>
      </Card>

      <Card title="Rules">
        <div className="grid gap-4 sm:grid-cols-3">
          {game.rules.target && (
            <Field label={game.rules.target.label}>
              <Select value={s.target} onChange={(e) => patch({ target: Number(e.target.value) })}>
                {game.rules.target.options.map((k) => <option key={k} value={k}>{k}</option>)}
              </Select>
            </Field>
          )}
          {game.rules.time && (
            <Field label="Time limit" hint={game.rules.time.required ? "The game lasts this long; most points wins." : "When time runs out, the team ahead wins."}>
              <Select value={s.seconds} onChange={(e) => patch({ seconds: Number(e.target.value) })}>
                {!game.rules.time.required && <option value={0}>No time limit</option>}
                {[30, 45, 60, 90, 120, 180, 300].map((k) => <option key={k} value={k}>{k >= 120 ? `${k / 60} minutes` : `${k} seconds`}</option>)}
              </Select>
            </Field>
          )}
          {game.rules.rounds && (
            <Field label={game.rules.rounds.label}><Select value={s.rounds} onChange={(e) => patch({ rounds: Number(e.target.value) })}>{game.rules.rounds.options.map((k) => <option key={k} value={k}>{k}</option>)}</Select></Field>
          )}
          {game.rules.qTime && (
            <Field label={game.rules.qTime.label}><Select value={s.qSeconds} onChange={(e) => patch({ qSeconds: Number(e.target.value) })}>
              <option value={0}>No timer</option>{[5, 8, 10, 15, 20, 30, 45, 60].map((k) => <option key={k} value={k}>{k} seconds</option>)}
            </Select></Field>
          )}
          {s.game === "capture" && <p className="text-sm text-ink-600 sm:col-span-3">{n === 2 ? "A 3 × 3 board: three in a row wins." : "A 4 × 4 board: four in a row wins, or the most squares when the board is full."}</p>}
          {s.game === "bomb" && <p className="text-sm text-ink-600 sm:col-span-3">The fuse is hidden and different every time (20 to 45 seconds). The last team still in wins.</p>}
          {!needsSelfMarking && <p className="text-sm text-ink-600 sm:col-span-3">You mark the answers in this game, so typed questions with word answers work too.</p>}
        </div>
      </Card>

      {err && <Alert tone="error">{err}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" loading={busy} onClick={start}>Start {game.name.toLowerCase()}</Button>
        <p className="text-sm text-ink-600">Opens full screen for the interactive panel. Teams come to the board and tap their answers; no phones needed.</p>
      </div>
    </div>
  );
}
