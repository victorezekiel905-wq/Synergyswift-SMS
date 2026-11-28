"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Delete } from "lucide-react";
import { cn } from "@/live/lib/utils";
import { isRight, type BoardQ, type Team } from "./questions";

/**
 * One team's corner of the board: its question, then a number keypad or the options to tap.
 * Pointer-down (not click) so two teams pressing at the same moment on a touch panel both count.
 * A wrong answer locks the pad for a moment, so guessing every option is never faster than thinking.
 */
export function AnswerPad({ team, q, onAnswer, disabled, compact, flash }: {
  team: Team; q: BoardQ; onAnswer: (right: boolean) => void; disabled?: boolean; compact?: boolean;
  /** Shown briefly after an answer. */
  flash?: "right" | "wrong" | null;
}) {
  // The digits live in a ref too: quick taps (digit then ✓ before a re-render) must check what was typed.
  const [typed, setTypedState] = useState("");
  const typedRef = useRef("");
  const setTyped = (fn: (t: string) => string) => { typedRef.current = fn(typedRef.current); setTypedState(typedRef.current); };
  const answered = useRef(false);
  useEffect(() => { typedRef.current = ""; setTypedState(""); answered.current = false; }, [q]);
  const off = disabled || Boolean(flash);
  // Touch and mouse act on pointer-down; Enter/Space (a click with no pointer, detail 0) act on click.
  const press = (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); if (!off && !answered.current) fn(); },
    onClick: (e: React.MouseEvent) => { if (e.detail === 0 && !off && !answered.current) fn(); }
  });
  // One answer per question, even if a second tap lands before the pad locks.
  const submit = (given: string) => { if (!given.trim() || answered.current) return; answered.current = true; onAnswer(isRight(q, given)); };
  const key = "grid h-full min-h-0 place-items-center rounded-xl bg-white font-display font-bold text-ink-900 shadow-sm ring-1 ring-ink-200 active:scale-95 active:bg-ink-100 select-none touch-none";

  return (
    <div className={cn("flex h-full min-h-0 flex-col rounded-2xl p-3 transition-colors",
      flash === "right" ? "bg-emerald-100" : flash === "wrong" ? "bg-rose-100 animate-shake" : "bg-ink-50")}
      style={{ boxShadow: `inset 0 0 0 3px ${team.color}` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate rounded-lg px-2.5 py-1 text-sm font-bold text-white" style={{ background: team.color }}>{team.name}</span>
        {flash && <span className={cn("text-sm font-bold", flash === "right" ? "text-emerald-700" : "text-rose-700")}>{flash === "right" ? "Correct!" : "Try the next one"}</span>}
      </div>
      <p className={cn("my-2 text-center font-display font-bold leading-tight text-ink-900", compact ? "text-xl" : "text-3xl", q.prompt.length > 60 && "text-lg")}>{q.prompt}</p>

      {q.options ? (
        <div className={cn("grid min-h-0 flex-1 gap-2", q.options.length > 2 ? "grid-cols-2" : "grid-cols-1")}>
          {q.options.map((o) => (
            <button key={o} type="button" disabled={off} {...press(() => submit(o))}
              className={cn(key, "px-2 text-center leading-tight", compact ? "text-base" : "text-xl")}>{o}</button>
          ))}
        </div>
      ) : (
        <>
          <div className={cn("mb-2 rounded-xl bg-white text-center font-display font-bold tabular-nums text-ink-900 ring-1 ring-ink-200", compact ? "py-1 text-2xl" : "py-2 text-4xl")} aria-live="polite">{typed || " "}</div>
          <div className={cn("grid min-h-0 flex-1 grid-cols-3 gap-2", compact ? "text-xl" : "text-3xl")}>
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <button key={d} type="button" disabled={off} className={key} {...press(() => setTyped((t) => (t + d).slice(0, 6)))}>{d}</button>
            ))}
            <button type="button" disabled={off} aria-label="Delete" className={cn(key, "text-rose-700")} {...press(() => setTyped((t) => t.slice(0, -1)))}><Delete className="h-6 w-6" /></button>
            <button type="button" disabled={off} className={key} {...press(() => setTyped((t) => (t + "0").slice(0, 6)))}>0</button>
            <button type="button" disabled={off} aria-label="Check answer" className={cn(key, "text-white ring-0")} style={{ background: team.color }}
              {...press(() => submit(typedRef.current))}><Check className="h-7 w-7" strokeWidth={3} /></button>
          </div>
        </>
      )}
    </div>
  );
}
