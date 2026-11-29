"use client";
import { useMemo, useState, useEffect } from "react";
import { ToastProvider } from "@/live/components/ui";
import { BoardGames, PlayGame, type GameId } from "@/live/components/board/BoardGames";
import { QuizShow, SquareCapture, TeamRace, TugOfWar, Winners } from "@/live/components/board/Games";
import { defaultTeams, listDeck, mathsDeck, parseTyped } from "@/live/components/board/questions";

/**
 * The board games with sample questions, for reviewing the design:
 * /design-preview/board?game=<id>&teams=4&secs=120&target=6&rounds=6 (game=end: the winners screen;
 * no game: the setup page). Only available in builds made with NEXT_PUBLIC_DESIGN_PREVIEW=1.
 */
const ICT = parseTyped(`Which device is used to print? | Printer | Mouse | Scanner | Speaker
The brain of the computer is the: | CPU | Monitor | Keyboard | Mouse
Who is the father of the modern computer? | Charles Babbage | Blaise Pascal | John Napier`);

export default function BoardPreview() {
  const [game, setGame] = useState<string | null>(null);
  const [teams, setTeams] = useState(4);
  const [secs, setSecs] = useState(120);
  const [target, setTarget] = useState(0);
  const [rounds, setRounds] = useState(6);
  const [ended, setEnded] = useState<string | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setGame(p.get("game")); setTeams(Number(p.get("teams")) || 4);
    if (p.has("secs")) setSecs(Number(p.get("secs")));
    if (p.has("target")) setTarget(Number(p.get("target")));
    if (p.has("rounds")) setRounds(Number(p.get("rounds")));
  }, []);
  const t = useMemo(() => defaultTeams(8), []);
  const decks = useMemo(() => Array.from({ length: 8 }, (_, i) => (i % 2 ? listDeck(ICT) : mathsDeck(["+", "×"], "medium"))), []);
  if (process.env.NEXT_PUBLIC_DESIGN_PREVIEW !== "1") return <p className="p-8">Not available.</p>;
  // The result is written into the page (data-result) so a test can read how the game ended.
  const end = (r: unknown) => setEnded(JSON.stringify(r));
  return (
    <ToastProvider>
      {!game ? <div className="page max-w-5xl"><BoardGames activities={[]} /></div> : (
        <div className="fixed inset-0 z-[60] flex flex-col bg-white p-4" data-result={ended ?? ""}>
          <div className="min-h-0 flex-1">
            {game === "tug" ? <TugOfWar teams={t.slice(0, 2)} decks={[decks[0]!, decks[1]!]} target={target || 6} seconds={secs} onEnd={end} />
              : game === "race" ? <TeamRace teams={t.slice(0, teams)} decks={decks.slice(0, teams)} target={target || 10} seconds={secs} onEnd={end} />
              : game === "show" ? <QuizShow teams={t.slice(0, teams)} deck={decks[1]!} rounds={target || 10} seconds={secs > 60 ? 20 : secs} onEnd={end} />
              : game === "capture" ? <SquareCapture teams={t.slice(0, teams > 4 ? 4 : teams)} deck={decks[0]!} onEnd={end} />
              : game === "end" ? <Winners teams={t.slice(0, 4)} result={{ winners: [2], scores: [5, 7, 9, 3], note: "Time up" }} onAgain={() => setEnded("again")} onSettings={() => setEnded("settings")} />
              : <PlayGame id={game as GameId} teams={t.slice(0, teams)} decks={decks.slice(0, teams)} target={target || 6} seconds={secs} rounds={rounds} qSeconds={secs > 60 ? 20 : secs} onEnd={end} />}
          </div>
        </div>
      )}
    </ToastProvider>
  );
}
