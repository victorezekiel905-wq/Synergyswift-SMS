"use client";
/**
 * The operator's side of the phone cameras: asks the server about once a second for phones that joined
 * and for their connection messages, answers each phone's video offer (WebRTC), and keeps the pictures
 * as MediaStreams. The pictures go phone -> this computer directly; the server only passes the short
 * connection messages. The streams are also put on window.__ssStudio so the output window (opened from
 * here) can show them without sending them anywhere.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Streams } from "./Stage";

export type Camera = { id: string; name: string; status: "waiting" | "approved"; facing: "front" | "back"; quality: "low" | "medium" | "high"; device: string | null;
  joined_at: string; last_seen: string; state: "waiting" | "live" | "lost" | "refused" | "left" };
export type LiveRow = { id: string; title: string; show_id: string | null; code_expires_at: string; max_cameras: number; approval_required: boolean; status: "live" | "ended"; state: any; created_at: string };

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

export function bridge(): { streams: Streams; program?: unknown; school?: unknown } {
  const w = window as any;
  if (!w.__ssStudio) w.__ssStudio = { streams: new Map() };
  return w.__ssStudio;
}

async function post(body: Record<string, unknown>) {
  const r = await fetch("/api/studio/live", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, data: j as any, error: r.ok ? null : ((j as any).error ?? `Request failed (${r.status})`) };
}

export function useCameras(liveId: string | null) {
  const [live, setLive] = useState<LiveRow | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [streams, setStreams] = useState<Streams>(new Map());
  const [links, setLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const after = useRef(0);
  const asked = useRef(false);

  const publish = useCallback(() => {
    const m = new Map<string, MediaStream>();
    for (const [id, pc] of pcs.current) {
      const r = pc.getReceivers().find(x => x.track?.kind === "video" && x.track.readyState === "live");
      if (r?.track) { const s = (pc as any).__stream as MediaStream | undefined; if (s) m.set(id, s); }
    }
    bridge().streams = m;
    setStreams(m);
  }, []);

  const drop = useCallback((cameraId: string) => {
    pcs.current.get(cameraId)?.close();
    pcs.current.delete(cameraId);
    setLinks(l => { const n = { ...l }; delete n[cameraId]; return n; });
    publish();
  }, [publish]);

  const signal = useCallback((cameraId: string, kind: string, body: unknown) => post({ action: "signal", id: liveId, camera_id: cameraId, signal: { kind, body } }), [liveId]);

  const onSignal = useCallback(async (s: { camera_id: string; kind: string; body: any }) => {
    if (s.kind === "offer") {
      pcs.current.get(s.camera_id)?.close();
      const pc = new RTCPeerConnection(ICE);
      pcs.current.set(s.camera_id, pc);
      pc.ontrack = e => { (pc as any).__stream = e.streams[0] ?? new MediaStream([e.track]); publish(); };
      pc.onicecandidate = e => { if (e.candidate) void signal(s.camera_id, "ice", e.candidate.toJSON()); };
      pc.onconnectionstatechange = () => {
        setLinks(l => ({ ...l, [s.camera_id]: pc.connectionState }));
        if (pc.connectionState === "closed" || pc.connectionState === "failed") publish();
      };
      await pc.setRemoteDescription(s.body);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await signal(s.camera_id, "answer", { type: "answer", sdp: answer.sdp });
    } else if (s.kind === "ice") {
      const pc = pcs.current.get(s.camera_id);
      if (pc && s.body?.candidate) await pc.addIceCandidate(s.body).catch(() => undefined);
    } else if (s.kind === "bye") drop(s.camera_id);
  }, [signal, publish, drop]);

  // Ask the server about once a second (and keep going while the output window has the focus).
  useEffect(() => {
    if (!liveId) return;
    let stop = false, t = 0;
    after.current = 0; asked.current = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/studio/live?id=${liveId}&after=${after.current}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (stop) return;
        if (!r.ok) setError(j.error ?? "Could not reach the server.");
        else {
          setError(null);
          setLive(j.live);
          setCameras(j.cameras);
          for (const s of j.signals ?? []) { after.current = Math.max(after.current, s.id); await onSignal(s).catch(() => undefined); }
          // After a reload of this page, phones already let in are asked to connect again.
          if (!asked.current) {
            asked.current = true;
            for (const c of j.cameras as Camera[]) if (c.status === "approved" && !pcs.current.has(c.id)) void post({ action: "command", id: liveId, camera_id: c.id, command: { reconnect: true } });
          }
          // Phones removed elsewhere (or gone) lose their picture here too.
          const ids = new Set((j.cameras as Camera[]).filter(c => c.status === "approved").map(c => c.id));
          for (const id of [...pcs.current.keys()]) if (!ids.has(id)) drop(id);
          if (j.live?.status === "ended") return;
        }
      } catch { if (!stop) setError("Could not reach the server. Check the internet connection."); }
      if (!stop) t = window.setTimeout(tick, document.visibilityState === "hidden" ? 2000 : 1000);
    };
    void tick();
    return () => { stop = true; window.clearTimeout(t); };
  }, [liveId, onSignal, drop]);

  useEffect(() => () => { for (const pc of pcs.current.values()) pc.close(); pcs.current.clear(); bridge().streams = new Map(); }, []);

  const act = useCallback(async (body: Record<string, unknown>) => {
    const r = await post({ id: liveId, ...body });
    if (!r.ok) setError(r.error);
    return r;
  }, [liveId]);

  return {
    live, cameras, streams, links, error, act,
    approve: (id: string) => act({ action: "camera", camera_id: id, status: "approved" }),
    refuse: (id: string) => { drop(id); return act({ action: "camera", camera_id: id, status: "refused" }); },
    remove: (id: string) => { drop(id); return act({ action: "camera", camera_id: id, status: "left" }); },
    command: (id: string, command: Record<string, unknown>) => act({ action: "command", camera_id: id, command }),
    reconnect: (id: string) => { drop(id); return act({ action: "command", camera_id: id, command: { reconnect: true } }); }
  };
}
