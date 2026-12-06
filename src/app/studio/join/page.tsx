"use client";
/**
 * A phone as a live camera. The person opens synergyswift.com/studio/join, checks the picture (front or
 * back camera, quality), types the code on the operator's screen and a name, and waits to be let in.
 * The picture goes straight to the operator's computer (WebRTC, best on the same Wi-Fi); this page only
 * exchanges the small connection messages with the server. No sign-in, nothing saved on the phone
 * except this session's token (so a reload rejoins).
 */
import { useCallback, useEffect, useRef, useState } from "react";

type Quality = "low" | "medium" | "high";
type Facing = "front" | "back";
type Status = "setup" | "waiting" | "approved" | "refused" | "ended" | "left";
type Sig = { id: number; kind: string; body: any };

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
const SIZE: Record<Quality, { width: number; height: number; frameRate: number }> = {
  low: { width: 640, height: 360, frameRate: 24 }, medium: { width: 1280, height: 720, frameRate: 30 }, high: { width: 1920, height: 1080, frameRate: 30 }
};
const KEY = "ss-studio-camera";

async function call(body: Record<string, unknown>) {
  const r = await fetch("/api/studio/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: j as any };
}

export default function StudioJoin() {
  const [facing, setFacing] = useState<Facing>("back");
  const [quality, setQuality] = useState<Quality>("medium");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("setup");
  const [conn, setConn] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const token = useRef<string | null>(null);
  const after = useRef(0);
  const statusRef = useRef<Status>("setup");
  statusRef.current = status;
  const settings = useRef({ facing, quality });
  settings.current = { facing, quality };

  useEffect(() => { document.title = "Join as a camera · Synergy Swift Studio"; }, []);

  // The camera starts only when asked (Turn on camera, or Join): opening the page asks nothing.
  const [camOn, setCamOn] = useState(false);
  const camKey = useRef("");

  /** Starts (or switches) the phone's camera and shows it. True when it is on. */
  const openCamera = useCallback(async (f: Facing, q: Quality): Promise<boolean> => {
    setErr(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErr(!window.isSecureContext ? "The camera only works on a secure (https) link." : "This browser cannot use the camera. Try Chrome or Safari on the phone.");
      return false;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: f === "back" ? { ideal: "environment" } : "user", width: { ideal: SIZE[q].width }, height: { ideal: SIZE[q].height }, frameRate: { ideal: SIZE[q].frameRate } } });
      const old = stream.current;
      stream.current = s;
      if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined); }
      const track = s.getVideoTracks()[0]!;
      const sender = pc.current?.getSenders().find(x => x.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      old?.getTracks().forEach(t => t.stop());
      camKey.current = `${f}|${q}`;
      return true;
    } catch (e) {
      const n = (e as Error).name;
      setErr(n === "NotAllowedError" ? "The camera is blocked. Allow the camera for this site in the browser settings, then try again."
        : n === "NotFoundError" || n === "OverconstrainedError" ? "No camera was found on this device. Open this page on a phone."
        : !window.isSecureContext ? "The camera only works on a secure (https) link." : "Could not open the camera on this phone.");
      return false;
    }
  }, []);

  // Switching camera or quality once it is on.
  useEffect(() => {
    if (camOn && camKey.current !== `${facing}|${quality}`) void openCamera(facing, quality);
  }, [camOn, facing, quality, openCamera]);
  async function turnOn() { if (await openCamera(facing, quality)) setCamOn(true); }
  const turnOnRef = useRef(turnOn);
  turnOnRef.current = turnOn;

  // Keep the screen on while it is a camera.
  useEffect(() => {
    if (status !== "approved" && status !== "waiting") return;
    let lock: any = null;
    const get = () => (navigator as any).wakeLock?.request("screen").then((l: any) => { lock = l; }).catch(() => undefined);
    void get();
    const back = () => { if (document.visibilityState === "visible") void get(); };
    document.addEventListener("visibilitychange", back);
    return () => { document.removeEventListener("visibilitychange", back); lock?.release?.().catch?.(() => undefined); };
  }, [status]);

  const send = (kind: string, body: unknown) => call({ action: "signal", token: token.current, signal: { kind, body } });

  /** Sends the picture to the operator (a fresh connection each time). */
  const connect = useCallback(async () => {
    // The camera may still be starting (just after a reload): wait for it so the picture is sent.
    if (!stream.current) await openCamera(settings.current.facing, settings.current.quality);
    pc.current?.close();
    const p = new RTCPeerConnection(ICE);
    pc.current = p;
    const s = stream.current;
    if (s) for (const t of s.getVideoTracks()) p.addTrack(t, s);
    p.onicecandidate = e => { if (e.candidate) void send("ice", e.candidate.toJSON()); };
    p.onconnectionstatechange = () => {
      setConn(p.connectionState);
      if (p.connectionState === "failed" && pc.current === p && statusRef.current === "approved") window.setTimeout(() => { if (pc.current === p) void connect(); }, 2500);
    };
    // Higher quality is limited so a busy Wi-Fi does not freeze the picture.
    const offer = await p.createOffer();
    await p.setLocalDescription(offer);
    await send("offer", { type: "offer", sdp: offer.sdp });
    const max = settings.current.quality === "high" ? 4_000_000 : settings.current.quality === "medium" ? 1_800_000 : 600_000;
    for (const sender of p.getSenders()) {
      const prm = sender.getParameters();
      if (!prm.encodings?.length) prm.encodings = [{}];
      prm.encodings[0]!.maxBitrate = max;
      await sender.setParameters(prm).catch(() => undefined);
    }
  }, [openCamera]);

  const handle = useCallback(async (s: Sig) => {
    const p = pc.current;
    if (s.kind === "answer" && p && p.signalingState === "have-local-offer") await p.setRemoteDescription(s.body).catch(() => undefined);
    else if (s.kind === "ice" && p && s.body?.candidate) await p.addIceCandidate(s.body).catch(() => undefined);
    else if (s.kind === "bye") {
      p?.close(); pc.current = null; setConn("");
      if (s.body?.reason === "refused") setStatus("refused");
      else if (s.body?.reason === "left") setStatus("left");
    } else if (s.kind === "command") {
      const c = s.body ?? {};
      if (c.facing === "front" || c.facing === "back") setFacing(c.facing);
      if (c.quality === "low" || c.quality === "medium" || c.quality === "high") setQuality(c.quality);
      if (typeof c.torch === "boolean") { const t = stream.current?.getVideoTracks()[0] as any; t?.applyConstraints?.({ advanced: [{ torch: c.torch }] }).catch(() => undefined); }
      if (typeof c.message === "string" && c.message) setNote(c.message);
      if (c.reconnect) void connect();
    }
  }, [connect]);

  // Talk to the server: about once a second while connecting, every 2 seconds once the picture flows.
  useEffect(() => {
    if (status !== "waiting" && status !== "approved") return;
    let stop = false, t = 0;
    const tick = async () => {
      if (stop || !token.current) return;
      const r = await call({ action: "poll", token: token.current, after: after.current }).catch(() => null);
      if (stop) return;
      if (r?.status === 401) { sessionStorage.removeItem(KEY); setStatus("ended"); return; }
      if (r?.ok) {
        const d = r.data;
        if (d.status === "ended") { setStatus("ended"); pc.current?.close(); sessionStorage.removeItem(KEY); return; }
        if (d.title) setTitle(d.title);
        for (const s of (d.signals ?? []) as Sig[]) { after.current = Math.max(after.current, s.id); await handle(s); }
        if (d.status === "approved" && statusRef.current !== "approved") { setStatus("approved"); void connect(); }
        else if (d.status === "refused" || d.status === "left") { setStatus(d.status); pc.current?.close(); sessionStorage.removeItem(KEY); return; }
      }
      t = window.setTimeout(tick, pc.current?.connectionState === "connected" ? 2000 : 1000);
    };
    void tick();
    return () => { stop = true; window.clearTimeout(t); };
  }, [status, handle, connect]);

  // A reload carries on in the same session.
  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEY) || "null");
      // Back in a session after a reload: the camera goes straight back on.
      if (kept?.token) { token.current = kept.token; setName(kept.name ?? ""); setTitle(kept.title ?? ""); setStatus("waiting"); void turnOnRef.current(); }
    } catch { /* nothing kept */ }
    const q = new URLSearchParams(location.search).get("code");
    if (q) setCode(q.toUpperCase());
    return () => { pc.current?.close(); stream.current?.getTracks().forEach(t => t.stop()); };
  }, []);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    // The camera first: there is no point joining without a picture.
    if (!camOn) { const ok = await openCamera(facing, quality); if (!ok) { setBusy(false); return; } setCamOn(true); }
    const r = await call({ action: "join", code, name, device: navigator.userAgent.slice(0, 200) }).catch(() => null);
    setBusy(false);
    if (!r) { setErr("Could not reach the server. Check the internet connection."); return; }
    if (!r.ok) { setErr(r.data.error ?? "Could not join."); return; }
    token.current = r.data.token; after.current = 0;
    setTitle(r.data.title);
    sessionStorage.setItem(KEY, JSON.stringify({ token: r.data.token, name, title: r.data.title }));
    setStatus(r.data.status === "approved" ? "waiting" : "waiting"); // the first poll moves it on
  }

  async function leave() {
    if (token.current) await call({ action: "leave", token: token.current }).catch(() => null);
    pc.current?.close(); pc.current = null;
    sessionStorage.removeItem(KEY);
    token.current = null; setStatus("setup"); setConn("");
  }

  const live = status === "approved" && conn === "connected";
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className="mx-auto flex max-w-md flex-col gap-4 p-4">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">Synergy Swift Studio</p>
            <h1 className="text-lg font-semibold">{status === "setup" ? "Join as a camera" : title || "Live session"}</h1>
          </div>
          {status !== "setup" ? <span className={`rounded-full px-3 py-1 text-xs font-semibold ${live ? "bg-rose-600" : status === "approved" ? "bg-amber-500 text-black" : "bg-slate-700"}`}>
            {live ? "● LIVE" : status === "approved" ? "Connecting…" : status === "waiting" ? "Waiting" : status === "refused" ? "Not let in" : status === "ended" ? "Ended" : "Removed"}
          </span> : null}
        </header>

        <div className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
          <video ref={video} autoPlay playsInline muted className={`aspect-video w-full object-cover ${facing === "front" ? "-scale-x-100" : ""}`} />
          {live ? <div className="absolute left-2 top-2 rounded bg-rose-600 px-2 py-0.5 text-xs font-bold">ON AIR</div> : null}
          {!camOn ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
              <button type="button" onClick={() => void turnOn()} className="rounded-lg bg-white/15 px-4 py-2.5 text-sm font-semibold hover:bg-white/25">Turn on camera</button>
              <p className="text-xs text-slate-400">Or just join: the camera turns on then. The phone asks first.</p>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="rounded-lg bg-white/10 px-3 py-2.5 text-sm font-medium hover:bg-white/15" onClick={() => setFacing(f => (f === "back" ? "front" : "back"))}>
            ⟲ {facing === "back" ? "Back camera" : "Front camera"}
          </button>
          <select value={quality} onChange={e => setQuality(e.target.value as Quality)} className="rounded-lg bg-white/10 px-3 py-2.5 text-sm" aria-label="Picture quality">
            <option value="low">Low (weak Wi-Fi)</option><option value="medium">Medium (720p)</option><option value="high">High (1080p)</option>
          </select>
        </div>

        {note ? <div className="rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-black">Operator: {note} <button className="ml-2 underline" onClick={() => setNote(null)}>OK</button></div> : null}
        {err ? <div role="alert" className="rounded-lg bg-rose-600/20 px-3 py-2 text-sm text-rose-100 ring-1 ring-rose-500/40">{err}</div> : null}

        {status === "setup" ? (
          <form onSubmit={join} className="flex flex-col gap-3 rounded-xl bg-white/5 p-4 ring-1 ring-white/10">
            <label className="text-sm">Code on the operator&apos;s screen
              <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={12} autoCapitalize="characters" autoComplete="off" required
                className="mt-1 w-full rounded-lg bg-white px-3 py-3 text-center font-mono text-2xl tracking-[0.3em] text-slate-900" placeholder="ABC123" />
            </label>
            <label className="text-sm">Your name or camera position
              <input value={name} onChange={e => setName(e.target.value)} maxLength={60} required className="mt-1 w-full rounded-lg bg-white px-3 py-2.5 text-slate-900" placeholder="e.g. Tolu, stage left" />
            </label>
            <button disabled={busy} className="rounded-lg bg-brand-600 px-4 py-3 font-semibold hover:bg-brand-700 disabled:opacity-60">{busy ? "Joining…" : "Join as a camera"}</button>
            <p className="text-xs leading-relaxed text-slate-400">Your picture goes only to the operator&apos;s computer, and only after they let you in. Sound is not sent. Use the same Wi-Fi as the operator for the best picture. Keep this page open; the screen stays on.</p>
          </form>
        ) : status === "waiting" ? (
          <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300 ring-1 ring-white/10">Waiting for the operator to let you in. Point the camera where it is needed.</p>
        ) : status === "approved" ? (
          <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300 ring-1 ring-white/10">{live ? "You are connected. Hold the phone steady, in landscape." : "Connecting to the operator… If this takes long, join the same Wi-Fi as the operator."}</p>
        ) : (
          <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300 ring-1 ring-white/10">{status === "refused" ? "The operator did not let this phone in." : status === "left" ? "The operator removed this camera." : "This live session has ended."} Thank you.</p>
        )}
        {status !== "setup" ? <button onClick={leave} className="rounded-lg bg-white/10 px-4 py-2.5 text-sm hover:bg-white/15">{status === "waiting" || status === "approved" ? "Leave" : "Join another session"}</button> : null}
      </div>
    </main>
  );
}
