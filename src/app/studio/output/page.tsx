"use client";
/**
 * The projector / TV window of the presentation studio. Opened by the operator's console (on the second
 * screen where the browser allows it), it shows exactly what the console sends: no school data is loaded
 * here. Camera pictures come from the console window that opened it (same device, nothing over the
 * internet). Click or press F for full screen.
 */
import { useEffect, useRef, useState } from "react";
import { Stage, type Streams } from "@/components/studio/Stage";
import { EMPTY_PROGRAM, channelName, type OutputMessage, type Program } from "@/lib/studio/show";

type OpenerBridge = { streams: Streams; program?: Program; school?: { name: string; logo: string | null } };

export default function StudioOutput() {
  const [program, setProgram] = useState<Program>(EMPTY_PROGRAM);
  const [school, setSchool] = useState<{ name: string; logo: string | null } | null>(null);
  const [streams, setStreams] = useState<Streams>(new Map());
  const [hint, setHint] = useState(true);
  const [videoKey, setVideoKey] = useState(0);
  const rev = useRef(-1);

  useEffect(() => {
    document.title = "Output · Synergy Swift Studio";
    const key = new URLSearchParams(location.search).get("key") || "local";
    const bridge = (): OpenerBridge | null => { try { return ((window.opener as any)?.__ssStudio as OpenerBridge) ?? null; } catch { return null; } };
    const take = (m: OutputMessage) => {
      if (m.type === "program") {
        if (m.program.rev < rev.current) return;
        rev.current = m.program.rev;
        setProgram(m.program);
        if (m.school) setSchool(m.school);
        const b = bridge();
        if (b) setStreams(new Map(b.streams));
      } else if (m.type === "video") setVideoKey(k => k + 1);
    };
    const ch = "BroadcastChannel" in window ? new BroadcastChannel(channelName(key)) : null;
    if (ch) ch.onmessage = e => take(e.data as OutputMessage);
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data && typeof e.data === "object" && "type" in e.data) take(e.data as OutputMessage); };
    window.addEventListener("message", onMsg);
    // Ask the console for what is showing now (and pick it up directly when opened from it).
    const b = bridge();
    if (b?.program) take({ type: "program", program: b.program, school: b.school });
    ch?.postMessage({ type: "hello" } satisfies OutputMessage);
    // New phones connect while the window is open: refresh the pictures now and then.
    const t = window.setInterval(() => { const x = bridge(); if (x) setStreams(prev => (sameStreams(prev, x.streams) ? prev : new Map(x.streams))); }, 1000);
    const h = window.setTimeout(() => setHint(false), 2000);
    const key2 = (e: KeyboardEvent) => { if (e.key === "f" || e.key === "F") toggleFull(); };
    window.addEventListener("keydown", key2);
    return () => { ch?.close(); window.removeEventListener("message", onMsg); window.removeEventListener("keydown", key2); window.clearInterval(t); window.clearTimeout(h); };
  }, []);

  // The audience sees only what the operator puts on: a black screen until then, and no words of ours.
  const nothing = !program.slide && !program.split && !program.camera && !program.logo && !program.lowerThird && !program.ticker && !program.clear;
  return (
    <div className="fixed inset-0 grid place-items-center bg-black" onDoubleClick={toggleFull} onClick={() => { if (!document.fullscreenElement) toggleFull(); }} style={{ cursor: hint ? "default" : "none" }}>
      {nothing ? null : (
        <div className="w-full" style={{ maxWidth: "calc(100vh * 16 / 9)" }}>
          <Stage program={program} streams={streams} school={school} videoKey={videoKey} />
        </div>
      )}
    </div>
  );
}

function toggleFull() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

function sameStreams(a: Streams, b: Streams) {
  if (a.size !== b.size) return false;
  for (const [k, v] of b) if (a.get(k) !== v) return false;
  return true;
}
