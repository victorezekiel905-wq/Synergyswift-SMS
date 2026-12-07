"use client";
/**
 * Another screen for the presentation studio: an interactive flat panel (IFP), smart TV, second laptop
 * or overflow room opens this page in its own browser, types the code from the operator's console, and
 * shows what the console puts live, over the internet. No sign-in; nothing else of the school is shown.
 * Tap or press F for full screen. Phone cameras show only on the output window of the console's computer.
 */
import { useEffect, useRef, useState } from "react";
import { Stage } from "@/components/studio/Stage";
import { EMPTY_PROGRAM, type Program } from "@/lib/studio/show";

const KEY = "ss-studio-screen-key";
const NO_STREAMS = new Map<string, MediaStream>();

export default function ScreenPage() {
  const [key, setKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [program, setProgram] = useState<Program>(EMPTY_PROGRAM);
  const [school, setSchool] = useState<{ name: string; logo: string | null } | null>(null);
  const [offline, setOffline] = useState(false);
  const [cursor, setCursor] = useState(true);
  const rev = useRef(-1);

  useEffect(() => {
    document.title = "Screen · Synergy Swift Studio";
    try { const k = localStorage.getItem(KEY); if (k) setKey(k); } catch { /* private mode */ }
    const c = new URLSearchParams(location.search).get("code");
    if (c) setCode(c.toUpperCase());
    setReady(true);
  }, []);

  // Ask for what is showing about twice a second.
  useEffect(() => {
    if (!key) return;
    let stop = false, t = 0, fails = 0;
    rev.current = -1;
    const tick = async () => {
      try {
        const r = await fetch("/api/studio/screen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "poll", key, rev: rev.current }), cache: "no-store" });
        const j = await r.json();
        if (stop) return;
        fails = 0; setOffline(false);
        if (j.status !== "open") { try { localStorage.removeItem(KEY); } catch { /* */ } setKey(null); setProgram(EMPTY_PROGRAM); setErr("The presentation has ended. Type a new code to show the next one."); return; }
        if (typeof j.rev === "number" && j.rev !== rev.current && j.program) {
          rev.current = j.rev;
          setProgram({ ...EMPTY_PROGRAM, ...(j.program as Program) });
          if (j.school && typeof j.school === "object" && "name" in j.school) setSchool(j.school);
        }
      } catch { if (!stop && ++fails > 5) setOffline(true); }
      if (!stop) t = window.setTimeout(tick, document.visibilityState === "hidden" ? 3000 : 500);
    };
    void tick();
    return () => { stop = true; window.clearTimeout(t); };
  }, [key]);

  // The pointer hides after a moment so the audience does not see it.
  useEffect(() => {
    if (!key) return;
    let t = window.setTimeout(() => setCursor(false), 2000);
    const move = () => { setCursor(true); window.clearTimeout(t); t = window.setTimeout(() => setCursor(false), 2000); };
    const keyF = (e: KeyboardEvent) => { if (e.key === "f" || e.key === "F") toggleFull(); };
    window.addEventListener("mousemove", move); window.addEventListener("keydown", keyF);
    return () => { window.clearTimeout(t); window.removeEventListener("mousemove", move); window.removeEventListener("keydown", keyF); };
  }, [key]);

  async function pair(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const r = await fetch("/api/studio/screen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "pair", code }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setErr((j as any).error ?? "Could not connect. Check the internet connection."); return; }
    try { localStorage.setItem(KEY, (j as any).key); } catch { /* */ }
    setKey((j as any).key);
    // Full screen straight away (the tap on Connect allows it).
    if (!isFull()) goFull();
  }

  if (!ready) return <div className="fixed inset-0 bg-black" />;

  if (!key) return (
    <div className="fixed inset-0 grid place-items-center bg-slate-950 p-6 text-white">
      <form onSubmit={pair} className="w-full max-w-md space-y-5 text-center">
        <h1 className="text-3xl font-bold">Show the presentation here</h1>
        <p className="text-slate-300">On the operator&apos;s console choose <b>IFB / TV over Wi-Fi</b>, then type the code it shows.</p>
        <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="CODE" autoFocus
          className="w-full rounded-xl bg-white/10 px-4 py-4 text-center font-mono text-5xl font-bold tracking-[0.3em] placeholder:text-white/20 focus:outline-none focus:ring-2 focus:ring-brand-400" aria-label="Code" />
        <button disabled={busy || code.length !== 6} className="w-full rounded-xl bg-brand-600 py-4 text-2xl font-semibold disabled:opacity-40">{busy ? "Connecting…" : "Connect"}</button>
        {err ? <p className="text-rose-300">{err}</p> : null}
      </form>
    </div>
  );

  return (
    <div className="fixed inset-0 grid place-items-center bg-black" style={{ cursor: cursor ? "default" : "none" }}
      onClick={() => { if (!isFull()) goFull(); }} onDoubleClick={toggleFull}>
      <div className="w-full" style={{ maxWidth: "calc(100vh * 16 / 9)" }}>
        <Stage program={program} streams={NO_STREAMS} school={school} />
      </div>
      {/* Only after several failed tries, small, in a corner: the audience should not see our words. */}
      {offline ? <div className="pointer-events-none fixed bottom-2 right-2 h-2 w-2 rounded-full bg-rose-500" title="Reconnecting" /> : null}
    </div>
  );
}

// Board and TV browsers may have only the older webkit full screen, or none (then the board's own
// full-screen or kiosk button is used): never let a missing one stop the page.
const isFull = () => Boolean(document.fullscreenElement ?? (document as any).webkitFullscreenElement);
function goFull() {
  const el = document.documentElement as any;
  try { const p = (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el); p?.catch?.(() => undefined); } catch { /* not allowed */ }
}
function toggleFull() {
  if (!isFull()) { goFull(); return; }
  const d = document as any;
  try { const p = (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d); p?.catch?.(() => undefined); } catch { /* */ }
}
