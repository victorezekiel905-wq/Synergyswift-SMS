"use client";
/**
 * Listening with the browser's speech recognition (Chrome and Edge; the browser's own speech service
 * turns the sound into text). Runs only while the operator has it switched on, restarts by itself
 * after the pauses the browser makes, and gives back finished lines with the time they were said.
 * Nothing is recorded or saved by Synergy Swift.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Line } from "@/lib/studio/listen";

export const speechSupported = () => typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

export function useListen(onLine: (l: Line) => void) {
  const [on, setOn] = useState(false);
  const [interim, setInterim] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState("en-NG");
  const rec = useRef<any>(null);
  const want = useRef(false);
  const cb = useRef(onLine);
  cb.current = onLine;

  const start = useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setError("Listening needs Chrome or Edge on a computer."); return; }
    setError(null);
    want.current = true;
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = lang;
    r.maxAlternatives = 1;
    r.onresult = (e: any) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = String(res[0]?.transcript ?? "").trim();
        if (!text) continue;
        if (res.isFinal) {
          const line = { at: Date.now(), text };
          setLines(ls => [...ls.slice(-1999), line]);
          cb.current(line);
        } else partial += `${text} `;
      }
      setInterim(partial.trim());
    };
    r.onerror = (e: any) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { want.current = false; setOn(false); setError("The microphone is blocked. Allow it for this site in the browser, then try again."); }
      else if (e.error === "network") setError("Listening needs the internet (the browser's speech service). Trying again…");
      else if (e.error === "audio-capture") { want.current = false; setOn(false); setError("No microphone was found on this computer."); }
    };
    // The browser stops after a pause or about a minute: start again while it is meant to be on.
    r.onend = () => { if (want.current) { try { r.start(); } catch { window.setTimeout(() => { if (want.current) try { r.start(); } catch { /* gave up */ } }, 500); } } else setOn(false); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setError("Could not start listening."); }
  }, [lang]);

  const stop = useCallback(() => { want.current = false; try { rec.current?.stop(); } catch { /* already stopped */ } setOn(false); setInterim(""); }, []);

  useEffect(() => () => { want.current = false; try { rec.current?.abort(); } catch { /* none */ } }, []);

  return { on, start, stop, interim, lines, clear: () => setLines([]), error, lang, setLang };
}
