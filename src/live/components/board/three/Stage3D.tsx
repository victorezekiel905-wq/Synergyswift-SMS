"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/live/lib/utils";
import type { SceneName } from "./scenes";

const KEY = "ss-board-view";

/**
 * A 3D scene for a board game. three.js loads only when a game opens. The flat
 * drawing (`fallback`) stays in the page, hidden while the 3D view shows: it is
 * what shows on a panel without WebGL, or when the teacher switches to 2D.
 */
export function Stage3D({ scene, state, label, fallback, className }: {
  scene: SceneName; state: unknown; label: string; fallback: React.ReactNode; className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [view, setView] = useState<"3d" | "2d" | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let v: "3d" | "2d" = "3d";
    try { if (localStorage.getItem(KEY) === "2d") v = "2d"; } catch { /* storage off */ }
    setView(v);
  }, []);

  useEffect(() => {
    if (view !== "3d") return;
    let stop: (() => void) | null = null, cancelled = false;
    import("./scenes").then((m) => {
      if (cancelled || !host.current) return;
      // Too slow on this panel even at the lowest detail: the flat drawing, remembered here
      // (the teacher can still try "3D view" again).
      const tooSlow = () => {
        try { localStorage.setItem(KEY, "2d"); } catch { /* storage off */ }
        setSlow(true); setView("2d");
      };
      try { stop = m.mount(host.current, scene, () => stateRef.current, tooSlow); setReady(true); }
      catch (e) { console.warn("Board games: the 3D view could not start, showing the flat drawing.", e); setFailed(true); }
    }).catch((e) => { console.warn("Board games: the 3D view could not load.", e); if (!cancelled) setFailed(true); });
    return () => { cancelled = true; stop?.(); setReady(false); };
  }, [scene, view]);

  const three = view === "3d" && !failed;
  const flip = () => {
    const v = view === "3d" ? "2d" : "3d";
    try { localStorage.setItem(KEY, v); } catch { /* storage off */ }
    setFailed(false); setSlow(false); setView(v);
  };
  return (
    <div className={cn("relative w-full", className)}>
      {three && <div ref={host} role="img" aria-label={label} className="absolute inset-0 overflow-hidden rounded-2xl bg-slate-200" />}
      {three && !ready && <div className="absolute inset-0 grid place-items-center text-sm font-semibold text-ink-500">Loading the 3D view…</div>}
      <div aria-hidden={three || undefined} className={three ? "hidden" : "flex h-full w-full flex-col items-center justify-center"}>{fallback}</div>
      {slow && <p className="absolute inset-x-2 bottom-2 z-10 rounded-lg bg-black/55 px-3 py-1.5 text-center text-xs font-semibold text-white">3D was too slow on this panel, so the game shows the flat view.</p>}
      {view && !failed && (
        <button type="button" onClick={flip} className="absolute right-2 top-2 z-10 rounded-lg bg-black/45 px-2.5 py-1 text-xs font-bold text-white backdrop-blur hover:bg-black/60">
          {view === "3d" ? "2D view" : "3D view"}
        </button>
      )}
    </div>
  );
}
