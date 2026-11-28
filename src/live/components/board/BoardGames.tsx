"use client";
import { useEffect, useMemo, useState } from "react";
import { Flag, Grid3x3, Maximize, Mic, Minimize, Volume2, VolumeX, X } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/live/components/ui";
import { createClient } from "@/live/lib/supabase/client";
import { getSound } from "@/live/lib/sound";
import { cn } from "@/live/lib/utils";
import { QuizShow, SquareCapture, TeamRace, TugOfWar, Winners, type Result } from "./Games";
import {
  defaultTeams, fromLesson, listDeck, loadTeamPrefs, mathsDeck, parseTyped, saveTeamPrefs, selfMarking,
  TEAM_COLORS, type BoardQ, type Deck, type MathsLevel, type MathsOp, type QuestionRow, type Team
} from "./questions";

type GameId = "tug" | "race" | "show" | "capture";

/** Rope icon for Tug of war (lucide has none). */
function RopeIcon({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
    <path d="M2 14c4-2 6 2 10 0s6-2 10 0" /><circle cx="5" cy="7" r="2" /><circle cx="19" cy="7" r="2" /><path d="M12 10v8" />
  </svg>;
}

const GAMES: { id: GameId; name: string; text: string; teams: [number, number]; icon: (p: { className?: string }) => React.ReactNode }[] = [
  { id: "tug", name: "Tug of war", teams: [2, 2], icon: RopeIcon,
    text: "Two teams at the board, each with its own questions. Every right answer pulls the rope one step their way." },
  { id: "race", name: "Team race", teams: [2, 6], icon: (p) => <Flag {...p} />,
    text: "Up to 6 teams side by side. Every right answer is a step along the track; first to the finish wins." },
  { id: "show", name: "Quiz show", teams: [2, 8], icon: (p) => <Mic {...p} />,
    text: "One big question for the whole class. Teams answer aloud and you award the points. Works with any question." },
  { id: "capture", name: "Square capture", teams: [2, 4], icon: (p) => <Grid3x3 {...p} />,
    text: "Teams take turns to pick a square and answer to win it. A full line wins; a wrong answer passes the turn." }
];

type Act = { id: string; title: string; lessons: { title: string } | null; questions: { count: number }[] };
type Source = "maths" | "lesson" | "typed";
type Setup = {
  game: GameId; teams: Team[]; source: Source; ops: MathsOp[]; level: MathsLevel; activity: string; typed: string;
  target: number; seconds: number; rounds: number; qSeconds: number;
};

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
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const [lo, hi] = game.teams;
  const n = Math.min(hi, Math.max(lo, teamCount));
  const teams = s.teams.slice(0, n);
  const needsSelfMarking = s.game !== "show";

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
            : s.game === "tug" ? <TugOfWar teams={teams} decks={decks.slice(0, 2)} target={s.target} seconds={s.seconds} onEnd={onEnd} />
            : s.game === "race" ? <TeamRace teams={teams} decks={decks.slice(0, n)} target={s.target} seconds={s.seconds} onEnd={onEnd} />
            : s.game === "show" ? <QuizShow teams={teams} deck={decks[0]!} rounds={s.rounds} seconds={s.qSeconds} onEnd={onEnd} />
            : <SquareCapture teams={teams} deck={decks[0]!} onEnd={onEnd} />}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="label mb-2">Game</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Game">
          {GAMES.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={s.game === g.id}
              onClick={() => patch({ game: g.id, target: g.id === "tug" ? 6 : 10 })}
              className={cn("rounded-xl border p-4 text-left transition-colors", s.game === g.id ? "border-ink-900 bg-ink-900 text-white" : "border-ink-200 bg-white hover:border-ink-400")}>
              <span className={cn("grid h-9 w-9 place-items-center rounded-lg", s.game === g.id ? "bg-accent-500 text-accent-ink" : "bg-ink-100 text-ink-800")}>{g.icon({ className: "h-5 w-5" })}</span>
              <span className="mt-3 block font-display font-bold">{g.name}</span>
              <span className={cn("mt-1 block text-[13px] leading-snug", s.game === g.id ? "text-ink-300" : "text-ink-600")}>{g.text}</span>
              <span className={cn("mt-2 block text-[12px] font-semibold", s.game === g.id ? "text-accent-300" : "text-ink-500")}>{g.teams[0] === g.teams[1] ? "2 teams" : `${g.teams[0]} to ${g.teams[1]} teams`}</span>
            </button>
          ))}
        </div>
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
          {(s.game === "tug" || s.game === "race") && <>
            <Field label={s.game === "tug" ? "Pulls to win" : "Steps to the finish"}>
              <Select value={s.target} onChange={(e) => patch({ target: Number(e.target.value) })}>
                {(s.game === "tug" ? [3, 4, 5, 6, 8, 10] : [5, 8, 10, 12, 15, 20]).map((k) => <option key={k} value={k}>{k}</option>)}
              </Select>
            </Field>
            <Field label="Time limit" hint="When time runs out, the team ahead wins.">
              <Select value={s.seconds} onChange={(e) => patch({ seconds: Number(e.target.value) })}>
                <option value={0}>No time limit</option>
                {[60, 90, 120, 180, 300].map((k) => <option key={k} value={k}>{k >= 120 ? `${k / 60} minutes` : `${k} seconds`}</option>)}
              </Select>
            </Field>
          </>}
          {s.game === "show" && <>
            <Field label="Questions"><Select value={s.rounds} onChange={(e) => patch({ rounds: Number(e.target.value) })}>{[5, 10, 15, 20, 30].map((k) => <option key={k} value={k}>{k}</option>)}</Select></Field>
            <Field label="Time per question"><Select value={s.qSeconds} onChange={(e) => patch({ qSeconds: Number(e.target.value) })}>
              <option value={0}>No timer</option>{[10, 15, 20, 30, 45, 60].map((k) => <option key={k} value={k}>{k} seconds</option>)}
            </Select></Field>
          </>}
          {s.game === "capture" && <p className="text-sm text-ink-600 sm:col-span-3">{n === 2 ? "A 3 × 3 board: three in a row wins." : "A 4 × 4 board: four in a row wins, or the most squares when the board is full."}</p>}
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
