"use client";
/**
 * The operator's console: the order of service on the left, the slides of the chosen item in the middle
 * with the preview and live monitors, and on the right the Bible, songs, phone cameras, the listening
 * assistant and captions. What is live goes to the output window (projector or TV). Keys: → / Space next
 * slide, ← previous, Enter take preview live, B black, C clear, L logo.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { useApi } from "@/components/ui";
import { Stage, CamVideo, StandbyView } from "@/components/studio/Stage";
import { STANDBY_BUILTINS, standbyOk } from "@/lib/studio/standby";
import { useCameras, bridge, type Camera } from "@/components/studio/useCameras";
import { useListen, speechSupported } from "@/components/studio/useListen";
import { BOOKS, TRANSLATIONS, loadTranslation, parseRef, passage, passageSlides, search, formatRef, type Translation, type TranslationCode, type Ref } from "@/lib/studio/bible";
import { songSlides, type Section } from "@/lib/studio/lyrics";
import { itemSlides } from "@/lib/studio/slides";
import { HYMNS, sameTitle, type Hymn } from "@/lib/studio/hymns";
import { suggest, buildQuoteIndex, toSrt, toText, type QuoteIndex, type Suggestion } from "@/lib/studio/listen";
import { EMPTY_PROGRAM, DEFAULT_THEME, SHOW_KINDS, channelName, newItemId, stepTarget, setPanels, showSlide, clearPanel, PANEL_NAMES, type Item, type Program, type Slide, type Theme, type OutputMessage } from "@/lib/studio/show";

type Song = { id: string; title: string; author: string | null; copyright: string | null; licence_no: string | null; lyrics: string; sections: Section[] };
type Show = { id: string | null; title: string; kind: string; service_date: string | null; items: Item[]; theme: Theme };
type Current = { key: string; label: string; slides: Slide[] };

const btn = "rounded-md px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-40";
const dark = `${btn} bg-white/10 text-white hover:bg-white/20`;
const field = "w-full rounded-md border border-white/10 bg-slate-900 px-2.5 py-1.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-400 focus:outline-none";
const TYPE_LABEL: Record<Item["type"], string> = { text: "Slide", announcement: "Announcement", bible: "Bible", song: "Song", image: "Picture", video: "Video", camera: "Cameras" };

export default function ConsolePage() {
  return <Suspense fallback={<div className="grid min-h-screen place-items-center bg-slate-950 text-slate-300">Opening the studio…</div>}><Console /></Suspense>;
}

function Console() {
  const params = useSearchParams();
  const router = useRouter();
  const showId = params.get("show");
  const liveId = params.get("live");
  const me = useApi<any>("/api/me");
  const school = useMemo(() => ({ name: me.data?.tenant?.name ?? "", logo: me.data?.prefs?.logo_url ?? null }), [me.data]);
  const songsApi = useApi<{ songs: Song[] }>("/api/studio/songs");
  const songs = useMemo(() => songsApi.data?.songs ?? [], [songsApi.data]);
  const showApi = useApi<{ show: Show }>(showId ? `/api/studio/shows?id=${showId}` : null);

  const [show, setShow] = useState<Show>({ id: null, title: "Untitled presentation", kind: "service", service_date: null, items: [], theme: {} });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (showApi.data?.show) { setShow({ ...showApi.data.show, id: showApi.data.show.id }); setDirty(false); } }, [showApi.data]);
  const edit = (f: (s: Show) => Show) => { setShow(f); setDirty(true); };

  // Bible
  const [tcode, setTcode] = useState<TranslationCode>("kjv");
  const [bible, setBible] = useState<Translation | null>(null);
  const [bibleErr, setBibleErr] = useState<string | null>(null);
  useEffect(() => { let on = true; setBibleErr(null); loadTranslation(tcode).then(t => { if (on) setBible(t); }, e => { if (on) setBibleErr((e as Error).message); }); return () => { on = false; }; }, [tcode]);

  // What is on screen
  const [program, setProgram] = useState<Program>(EMPTY_PROGRAM);
  const [preview, setPreview] = useState<Slide | null>(null);
  const [current, setCurrent] = useState<Current | null>(null);
  const [pos, setPos] = useState(-1);
  const theme = useMemo(() => ({ ...show.theme }), [show.theme]);
  const out = useRef<Window | null>(null);
  const chan = useRef<BroadcastChannel | null>(null);
  const key = useMemo(() => liveId ?? showId ?? "local", [liveId, showId]);

  const cams = useCameras(liveId);
  const [code, setCode] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  // Programs carry the show's look; every change goes to the output window at once.
  const put = useCallback((f: (p: Program) => Program) => setProgram(p => { const n = f(p); return { ...n, theme, rev: p.rev + 1 }; }), [theme]);
  useEffect(() => { setProgram(p => ({ ...p, theme, rev: p.rev + 1 })); }, [theme]);
  // The standby screen chosen last time on this computer.
  useEffect(() => {
    try { const v = localStorage.getItem(STANDBY_KEY); if (v && standbyOk(v)) setProgram(p => (p.standby ? p : { ...p, standby: v, rev: p.rev + 1 })); } catch { /* private mode */ }
  }, []);
  useEffect(() => {
    const b = bridge(); b.program = program; b.school = school;
    const m: OutputMessage = { type: "program", program, school };
    chan.current?.postMessage(m);
    try { out.current?.postMessage(m, location.origin); } catch { /* window closed */ }
  }, [program, school]);
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(channelName(key));
    ch.onmessage = e => { if ((e.data as OutputMessage)?.type === "hello") { const b = bridge(); ch.postMessage({ type: "program", program: b.program ?? EMPTY_PROGRAM, school: b.school } as OutputMessage); } };
    chan.current = ch;
    return () => ch.close();
  }, [key]);
  // A live session keeps what is showing on the server, so reopening the console carries on.
  const saveT = useRef(0);
  useEffect(() => {
    if (!liveId || cams.live?.status !== "live") return;
    window.clearTimeout(saveT.current);
    saveT.current = window.setTimeout(() => { void cams.act({ action: "state", state: program }); }, 1200);
  }, [program, liveId]); // eslint-disable-line react-hooks/exhaustive-deps
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !cams.live?.state || !Object.keys(cams.live.state).length) return;
    restored.current = true;
    const s = cams.live.state as Program;
    setProgram(p => ({ ...EMPTY_PROGRAM, ...s, rev: Math.max(p.rev, s.rev ?? 0) + 1 }));
  }, [cams.live]);

  const slidesOf = useCallback((it: Item): Slide[] =>
    itemSlides(it, { bible, songs, cameras: cams.cameras.filter(c => c.status === "approved").map(c => ({ id: c.id, name: c.name })) }), [bible, songs, cams.cameras]);

  const open = (it: Item) => {
    if (it.type === "bible" && it.translation !== tcode) setTcode(it.translation);
    setCurrent({ key: it.id, label: it.title || TYPE_LABEL[it.type], slides: slidesOf(it) });
    setPos(-1);
  };
  // Slides follow changes (Bible loaded, a song edited, a phone joined).
  useEffect(() => {
    setCurrent(c => { if (!c) return c; const it = show.items.find(i => i.id === c.key); return it ? { ...c, slides: slidesOf(it) } : c; });
  }, [slidesOf, show.items]);

  const take = useCallback((s: Slide | null, i?: number) => {
    if (!s) return;
    // On the whole screen, or into the chosen panel of a split screen.
    put(p => showSlide(p, s));
    if (i !== undefined) setPos(i);
  }, [put]);
  // Next and Prev run through the slides, then on into the next (or previous) item of the order.
  const step = useCallback((d: 1 | -1) => {
    const at = current ? show.items.findIndex(x => x.id === current.key) : -1;
    const t = stepTarget({ open: Boolean(current), at, pos, count: current?.slides.length ?? 0, items: show.items.length }, d);
    if (!t) return;
    if (t.move === "slide") {
      take(current!.slides[t.index]!, t.index);
      setPreview(current!.slides[t.index + 1] ?? null);
      return;
    }
    const it = show.items[t.item]!;
    if (it.type === "bible" && it.translation !== tcode) setTcode(it.translation);
    const slides = slidesOf(it);
    setCurrent({ key: it.id, label: it.title || TYPE_LABEL[it.type], slides });
    const j = d > 0 ? 0 : slides.length - 1;
    if (slides[j]) { take(slides[j], j); setPreview(slides[j + 1] ?? null); }
    else { setPos(-1); setPreview(null); } // Still loading (a Bible): press Next again once it shows.
  }, [current, pos, take, show.items, slidesOf, tcode]);

  // Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); step(1); }
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); step(-1); }
      else if (e.key === "Enter") { e.preventDefault(); take(preview); }
      else if (e.key === "b" || e.key === "B") put(p => ({ ...p, black: !p.black }));
      else if (e.key === "c" || e.key === "C") put(p => ({ ...p, clear: !p.clear }));
      else if (e.key === "l" || e.key === "L") put(p => ({ ...p, logo: !p.logo }));
      else if (e.key === "s" || e.key === "S") put(p => ({ ...p, holding: !p.holding }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, take, preview, put]);

  async function openOutput() {
    const url = `/studio/output?key=${encodeURIComponent(key)}`;
    let features = "popup,width=1280,height=720";
    let screens = -1;
    // On a computer with a projector or second screen, put the window there, already full screen, so the
    // audience sees only what is shown (Chrome and Edge ask once for permission to use the screens).
    try {
      const sd = await (window as any).getScreenDetails?.();
      if (sd?.screens) screens = sd.screens.length;
      const other = sd?.screens?.find((s: any) => !s.isPrimary) ?? null;
      if (other) features = `popup,fullscreen,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
    } catch { /* not allowed or not supported: a normal window, dragged to the projector */ }
    out.current = window.open(url, `ss-studio-output-${key}`, features);
    if (!out.current) setMsg("The browser blocked the output window. Allow pop-ups for this site, then try again.");
    else if (screens === 1) {
      // Mirrored or cast over Wi-Fi (an IFB or TV): Extend is not possible, so offer the board's own browser.
      setMsg("Only one screen found: the board or projector is showing a copy of this screen, so the audience would see this console. If it is connected over Wi-Fi (an IFB or smart TV), Extend does not work: use the code below on the board's own browser instead. With a cable, press Windows + P, choose Extend, then open the output window again.");
      void openScreen();
    }
    else if (screens > 1) setMsg("Output is on the projector. If it is not full screen, click it once (or press F there).");
    else setMsg("Drag the output window to the projector, then click it once (or press F) for full screen.");
  }

  // Other screens (an IFP, smart TV or second laptop) that open /screen and type a code: they get every
  // change over the internet, one at a time, the latest first.
  const [screen, setScreen] = useState<{ id: string; code: string } | null>(null);
  const [screenQr, setScreenQr] = useState<string | null>(null);
  const [screenOpen, setScreenOpen] = useState(false);
  const [screenErr, setScreenErr] = useState<string | null>(null);
  const screenKey = `ss-studio-screen:${key}`;
  useEffect(() => {
    try { const s = sessionStorage.getItem(screenKey); setScreen(s ? JSON.parse(s) : null); } catch { setScreen(null); }
  }, [screenKey]);
  useEffect(() => {
    if (!screen) { setScreenQr(null); return; }
    QRCode.toDataURL(`${location.origin}/screen?code=${screen.code}`, { margin: 1, width: 220 }).then(setScreenQr, () => setScreenQr(null));
  }, [screen]);
  const pushing = useRef(false);
  const pending = useRef<{ program: Program; school: typeof school } | null>(null);
  const pushNext = useCallback(async (id: string) => {
    if (pushing.current) return;
    pushing.current = true;
    while (pending.current) {
      const m = pending.current; pending.current = null;
      const r = await fetch("/api/studio/screens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "push", id, program: m.program, school: m.school }) }).catch(() => null);
      if (r && r.status === 410) { setScreen(null); try { sessionStorage.removeItem(screenKey); } catch { /* */ } break; }
      setScreenErr(r && r.ok ? null : "Other screens: could not send the last change. Retrying…");
      if (!r || !r.ok) { if (!pending.current) pending.current = m; await new Promise(res => setTimeout(res, 1500)); }
    }
    pushing.current = false;
  }, [screenKey]);
  useEffect(() => {
    if (!screen) return;
    pending.current = { program, school };
    void pushNext(screen.id);
  }, [program, school, screen, pushNext]);
  async function openScreen() {
    setScreenOpen(true); setScreenErr(null);
    if (screen) return;
    const r = await fetch("/api/studio/screens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "open", title: show.title || "Presentation" }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setScreenErr(j.error ?? "Could not start. Please try again."); return; }
    const s = { id: j.id as string, code: j.code as string };
    setScreen(s);
    try { sessionStorage.setItem(screenKey, JSON.stringify(s)); } catch { /* */ }
  }
  async function newScreenCode() {
    if (!screen) return;
    const r = await fetch("/api/studio/screens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "code", id: screen.id }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setScreenErr(j.error ?? "Could not make a new code."); return; }
    const s = { ...screen, code: j.code as string };
    setScreen(s);
    try { sessionStorage.setItem(screenKey, JSON.stringify(s)); } catch { /* */ }
  }
  async function endScreen() {
    if (!screen || !confirm("Stop showing on the other screens? They go back to the code page.")) return;
    await fetch("/api/studio/screens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "end", id: screen.id }) }).catch(() => null);
    setScreen(null); setScreenOpen(false);
    try { sessionStorage.removeItem(screenKey); } catch { /* */ }
  }

  async function save() {
    setSaving(true); setMsg(null);
    const r = await fetch("/api/studio/shows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save", id: show.id, title: show.title, kind: show.kind, service_date: show.service_date, items: show.items, theme: show.theme }) });
    const j = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) { setMsg(j.error ?? "Could not save."); return; }
    setDirty(false);
    if (!show.id) { setShow(s => ({ ...s, id: j.id })); const q = new URLSearchParams(params.toString()); q.set("show", j.id); router.replace(`/school/studio/console?${q}`); }
    setMsg("Saved.");
  }

  async function startLive(opts: { max: number; approval: boolean }) {
    const r = await fetch("/api/studio/live", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", title: show.title, show_id: show.id, max_cameras: opts.max, approval_required: opts.approval, minutes: 240 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error ?? "Could not start."); return; }
    setCode(j.code);
    const q = new URLSearchParams(params.toString()); q.set("live", j.live.id); router.replace(`/school/studio/console?${q}`);
  }
  async function newCode() {
    const r = await cams.act({ action: "new_code", minutes: 240 });
    if (r.ok) setCode(r.data.code);
  }
  useEffect(() => {
    if (!code) { setQr(null); return; }
    QRCode.toDataURL(`${location.origin}/studio/join?code=${code}`, { margin: 1, width: 220 }).then(setQr, () => setQr(null));
  }, [code]);

  // Right-hand panels
  const [tab, setTab] = useState<"bible" | "songs" | "cameras" | "listen" | "captions" | "standby" | "add">("bible");
  const waiting = cams.cameras.filter(c => c.status === "waiting").length;

  const add = (it: Item) => { edit(s => ({ ...s, items: [...s.items, it] })); setMsg(`Added "${it.title}" to the order.`); };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
        <a href="/school/studio" className="text-xs text-slate-400 hover:text-white">← Studio</a>
        {show.id ? <a href={`/school/studio/plan?show=${show.id}`} className="text-xs text-slate-400 hover:text-white" title="Edit the order and slides on the planning page">Plan</a> : null}
        <input value={show.title} onChange={e => edit(s => ({ ...s, title: e.target.value }))} className="min-w-0 flex-1 bg-transparent text-base font-semibold focus:outline-none" aria-label="Title" />
        <select value={show.kind} onChange={e => edit(s => ({ ...s, kind: e.target.value }))} className="rounded-md bg-white/10 px-2 py-1 text-xs" aria-label="Kind">
          {SHOW_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        <button className={`${btn} ${dirty ? "bg-amber-400 text-black hover:bg-amber-300" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={save} disabled={saving}>{saving ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
        <span className="mx-1 h-5 w-px bg-white/10" />
        <button className={`${btn} bg-brand-600 text-white hover:bg-brand-500`} onClick={openOutput} title="On a projector or screen connected to this computer (extended)">Open output window</button>
        <span className="relative">
          <button className={`${btn} ${screen ? "bg-emerald-500 text-black" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => (screenOpen ? setScreenOpen(false) : void openScreen())}
            title="For a board or TV on Wi-Fi: it opens the presentation in its own browser, no cable or Extend needed">{screen ? `IFB / TV · ${screen.code}` : "IFB / TV over Wi-Fi"}</button>
          {screenOpen ? (
            <div className="absolute left-0 top-full z-30 mt-2 w-80 space-y-3 rounded-lg bg-slate-900 p-4 text-sm shadow-2xl ring-1 ring-white/15">
              <p className="font-semibold">Show on an IFB, smart TV or another computer</p>
              <p className="text-[11px] text-slate-400">No cable or Extend needed. Stop casting this laptop to the board, so the board shows only the slides.</p>
              {screen ? (
                <>
                  <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-300">
                    <li>On that screen open the browser and go to <b className="text-white">{typeof location !== "undefined" ? location.host : ""}/screen</b> (or scan the code).</li>
                    <li>Type this code and tap Connect. It goes full screen.</li>
                  </ol>
                  <div className="flex items-center gap-3">
                    {screenQr ? <img src={screenQr} alt="Scan to show on that screen" className="h-24 w-24 rounded bg-white p-1" /> : null}
                    <p className="font-mono text-3xl font-bold tracking-[0.25em]">{screen.code}</p>
                  </div>
                  <p className="text-[11px] text-slate-400">Everything you put live shows there within about a second. Any number of screens can use the code. Phone cameras show only on this computer&apos;s output window.</p>
                  <div className="flex flex-wrap gap-1">
                    <button className={dark} onClick={() => void newScreenCode()} title="Screens already showing carry on">New code</button>
                    <button className={`${btn} bg-rose-700 text-white hover:bg-rose-600`} onClick={() => void endScreen()}>Stop other screens</button>
                    <button className={`${dark} ml-auto`} onClick={() => setScreenOpen(false)}>Close</button>
                  </div>
                </>
              ) : <p className="text-xs text-slate-300">{screenErr ?? "Making a code…"}</p>}
              {screen && screenErr ? <p className="text-xs text-amber-300">{screenErr}</p> : null}
            </div>
          ) : null}
        </span>
        <button className={`${btn} ${program.holding ? "bg-amber-400 text-black" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => ({ ...p, holding: !p.holding }))} title="S: show the standby screen (what is showing stays ready)">Standby</button>
        <button className={`${btn} ${program.black ? "bg-rose-600 text-white" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => ({ ...p, black: !p.black }))} title="B">Black</button>
        <button className={`${btn} ${program.clear ? "bg-amber-400 text-black" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => ({ ...p, clear: !p.clear }))} title="C">Clear</button>
        <button className={`${btn} ${program.logo ? "bg-emerald-500 text-black" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => ({ ...p, logo: !p.logo }))} title="L" disabled={!school.logo}>Logo</button>
        {msg ? <span className="text-xs text-slate-300" role="status">{msg}</span> : null}
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[230px_minmax(0,1fr)_360px]">
        {/* Order of service */}
        <aside className="flex min-h-0 flex-col border-r border-white/10">
          <div className="flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Order</span><button className="text-brand-300 hover:text-white" onClick={() => setTab("add")}>+ Add</button>
          </div>
          <ol className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {show.items.length === 0 ? <li className="px-2 py-6 text-center text-xs text-slate-500">Nothing yet. Add slides, a Bible reading, songs, pictures, videos or the cameras.</li> : null}
            {show.items.map((it, i) => (
              <li key={it.id} className={`group mb-1 rounded-md ${current?.key === it.id ? "bg-brand-600/30 ring-1 ring-brand-400/60" : "hover:bg-white/5"}`}>
                <button className="w-full px-2 py-1.5 text-left" onClick={() => open(it)}>
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">{i + 1}. {TYPE_LABEL[it.type]}</span>
                  <span className="block truncate text-sm">{it.title || TYPE_LABEL[it.type]}</span>
                </button>
                <div className="hidden gap-1 px-2 pb-1.5 group-hover:flex">
                  <button className="text-[11px] text-slate-400 hover:text-white" disabled={i === 0} onClick={() => edit(s => { const a = [...s.items]; [a[i - 1], a[i]] = [a[i]!, a[i - 1]!]; return { ...s, items: a }; })}>↑</button>
                  <button className="text-[11px] text-slate-400 hover:text-white" disabled={i === show.items.length - 1} onClick={() => edit(s => { const a = [...s.items]; [a[i + 1], a[i]] = [a[i]!, a[i + 1]!]; return { ...s, items: a }; })}>↓</button>
                  <button className="ml-auto text-[11px] text-rose-300 hover:text-rose-100" onClick={() => edit(s => ({ ...s, items: s.items.filter(x => x.id !== it.id) }))}>Remove</button>
                </div>
              </li>
            ))}
          </ol>
        </aside>

        {/* Monitors and slides */}
        <section className="flex min-h-0 flex-col">
          <div className="grid grid-cols-2 gap-3 p-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs"><span className="font-semibold uppercase tracking-wider text-slate-400">Preview</span>
                <button className={`${btn} bg-emerald-500 text-black hover:bg-emerald-400`} disabled={!preview} onClick={() => take(preview, current?.slides.indexOf(preview!) ?? undefined)}>Take live ⏎</button></div>
              {/* What the screen will look like once the preview is taken (into its panel, on a split screen). */}
              <div className="overflow-hidden rounded-md ring-1 ring-white/15"><Stage program={preview ? showSlide(program, preview) : { ...program, slide: null, black: false, clear: false, holding: false, standby: null }} streams={cams.streams} school={school} monitor /></div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs"><span className="font-semibold uppercase tracking-wider text-rose-300">● Live</span>
                <span className="flex gap-1"><button className={dark} onClick={() => step(-1)}>◀ Prev</button><button className={dark} onClick={() => step(1)}>Next ▶</button></span></div>
              <div className="relative overflow-hidden rounded-md ring-2 ring-rose-500/70">
                <Stage program={program} streams={cams.streams} school={school} monitor />
                {/* Split screen: click a panel to send the next slide there. */}
                {program.split ? <div className="absolute inset-0 flex">{program.split.panels.map((_, i) => (
                  <button key={i} type="button" className="h-full flex-1" aria-label={`Send the next slide to the ${PANEL_NAMES[program.split!.panels.length]?.[i]?.toLowerCase() ?? i + 1} panel`}
                    onClick={() => put(p => (p.split ? { ...p, split: { ...p.split, active: i } } : p))} />
                ))}</div> : null}
              </div>
            </div>
          </div>
          {/* Split screen: the screen in 2 or 3 panels, each showing anything. */}
          <div className="flex flex-wrap items-center gap-1 border-t border-white/10 px-3 py-2 text-xs">
            <span className="mr-1 font-semibold uppercase tracking-wider text-slate-400">Screen</span>
            {([1, 2, 3] as const).map(n => {
              const on = (program.split?.panels.length ?? 1) === n;
              return <button key={n} className={`${btn} ${on ? "bg-white text-slate-900" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => setPanels(p, n))}>{n === 1 ? "Whole screen" : `Split in ${n}`}</button>;
            })}
            {program.split ? <>
              <span className="mx-2 h-4 w-px bg-white/15" />
              <span className="text-slate-400">Send to:</span>
              {program.split.panels.map((s, i) => (
                <span key={i} className="inline-flex items-center">
                  <button className={`${btn} rounded-r-none ${program.split!.active === i ? "bg-emerald-400 text-black" : "bg-white/10 text-white hover:bg-white/20"}`}
                    onClick={() => put(p => (p.split ? { ...p, split: { ...p.split, active: i } } : p))}>{PANEL_NAMES[program.split!.panels.length]?.[i]}</button>
                  <button className={`${btn} rounded-l-none bg-white/5 px-1.5 text-slate-300 hover:bg-white/20`} disabled={!s} title="Empty this panel" aria-label={`Empty the ${PANEL_NAMES[program.split!.panels.length]?.[i]?.toLowerCase()} panel`}
                    onClick={() => put(p => clearPanel(p, i))}>✕</button>
                </span>
              ))}
              <span className="ml-1 text-slate-500">Pick a panel (or click it on the Live screen), then show anything: a verse, song, slide, picture, video or camera.</span>
            </> : null}
          </div>
          <div className="flex items-center justify-between border-t border-white/10 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-300">{current ? current.label : "Choose an item from the order, or a Bible passage or song on the right"}</span>
            {current ? <span className="text-slate-500">{current.slides.length} slide{current.slides.length === 1 ? "" : "s"} · click to preview, double-click to show</span> : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {current && !current.slides.length ? <p className="py-6 text-center text-sm text-slate-500">{show.items.find(i => i.id === current.key)?.type === "camera" ? "No phone camera is connected yet: open the Cameras tab." : bibleErr ?? "Loading…"}</p> : null}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
              {current?.slides.map((s, i) => (
                <button key={i} onClick={() => setPreview(s)} onDoubleClick={() => take(s, i)}
                  className={`overflow-hidden rounded-md text-left ring-2 ${pos === i ? "ring-rose-500" : preview === s ? "ring-emerald-400" : "ring-transparent hover:ring-white/30"}`}>
                  <Stage program={{ ...EMPTY_PROGRAM, theme, slide: s }} streams={cams.streams} monitor />
                  <span className="block truncate bg-white/5 px-2 py-1 text-[11px] text-slate-300">{i + 1}. {s.kind === "song" ? s.label : s.kind === "bible" ? s.title : s.title || s.kind}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Tools */}
        <aside className="flex min-h-0 flex-col border-l border-white/10">
          <nav className="flex flex-wrap gap-1 border-b border-white/10 p-2 text-xs" role="tablist">
            {([["bible", "Bible"], ["songs", "Songs"], ["cameras", `Cameras${waiting ? ` (${waiting})` : ""}`], ["listen", "Listen"], ["captions", "Captions & look"], ["standby", "Standby screen"], ["add", "Add"]] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded px-2 py-1 font-semibold ${tab === id ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10"} ${id === "cameras" && waiting ? "animate-pulse" : ""}`}>{label}</button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
            {tab === "bible" ? <BiblePanel bible={bible} tcode={tcode} setTcode={setTcode} error={bibleErr}
              onOpen={(r, label) => { if (!bible) return; setCurrent({ key: `bible:${label}`, label: `${label} (${bible.code.toUpperCase()})`, slides: passageSlides(bible, r).map(s => ({ kind: "bible", title: s.title, body: s.body })) }); setPos(-1); }}
              onAdd={(label) => add({ id: newItemId(), type: "bible", title: label, ref: label, translation: tcode })} /> : null}
            {tab === "songs" ? <SongsPanel songs={songs} loading={songsApi.loading}
              onOpen={s => { setCurrent({ key: `song:${s.id}`, label: s.title, slides: songSlides(s.sections).map(sl => ({ kind: "song", title: s.title, label: sl.label, lines: sl.lines })) }); setPos(-1); }}
              onAdd={s => add({ id: newItemId(), type: "song", title: s.title, songId: s.id })}
              onHymn={async h => {
                const r = await fetch("/api/studio/songs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "import", songs: [{ title: h.title, author: h.author, copyright: "Public domain", lyrics: h.lyrics }] }) });
                setMsg(r.ok ? `"${h.title}" is now in your songs.` : "Could not add the hymn.");
                if (r.ok) songsApi.reload();
              }} /> : null}
            {tab === "cameras" ? <CamerasPanel cams={cams} liveId={liveId} code={code} qr={qr} onStart={startLive} onNewCode={newCode} program={program} put={put}
              onPreview={c => setPreview({ kind: "camera", cameraId: c.id, title: c.name })} onTake={c => take({ kind: "camera", cameraId: c.id, title: c.name })}
              onEnd={async () => { await cams.act({ action: "end" }); setCode(null); const q = new URLSearchParams(params.toString()); q.delete("live"); router.replace(`/school/studio/console?${q}`); }} /> : null}
            {tab === "listen" ? <ListenPanel bible={bible} songs={songs} put={put} program={program}
              onRef={(r, show) => { if (!bible) return; const slides = passageSlides(bible, r).map(s => ({ kind: "bible" as const, title: s.title, body: s.body })); setCurrent({ key: `bible:${formatRef(r)}`, label: formatRef(r), slides }); setPos(-1); if (show) take(slides[0] ?? null, 0); else setPreview(slides[0] ?? null); }}
              onSong={(id, section, show) => { const s = songs.find(x => x.id === id); if (!s) return; const slides = songSlides(s.sections).map(sl => ({ kind: "song" as const, title: s.title, label: sl.label, lines: sl.lines })); const i = Math.max(0, slides.findIndex(x => x.label.startsWith(s.sections[section]?.label ?? "~"))); setCurrent({ key: `song:${s.id}`, label: s.title, slides }); if (show) take(slides[i] ?? null, i); else setPreview(slides[i] ?? null); }} /> : null}
            {tab === "captions" ? <CaptionsPanel program={program} put={put} theme={show.theme} setTheme={t => edit(s => ({ ...s, theme: t }))} /> : null}
            {tab === "standby" ? <StandbyPanel program={program} put={put} school={school} onTake={s => take(s)} onAdd={add} /> : null}
            {tab === "add" ? <AddPanel onAdd={add} /> : null}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Bible */

function BiblePanel({ bible, tcode, setTcode, error, onOpen, onAdd }: { bible: Translation | null; tcode: TranslationCode; setTcode: (c: TranslationCode) => void; error: string | null;
  onOpen: (r: Ref, label: string) => void; onAdd: (label: string) => void }) {
  const [q, setQ] = useState("");
  const [book, setBook] = useState(43);
  const [chapter, setChapter] = useState(3);
  const ref = parseRef(q);
  const hits = useMemo(() => (!ref && bible && q.trim().length > 2 ? search(bible, q, 40) : []), [ref, bible, q]);
  const verses = bible ? passage(bible, { book, chapter, verse: null, verseEnd: null }) : [];
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <select value={tcode} onChange={e => setTcode(e.target.value as TranslationCode)} className={`${field} w-24`} aria-label="Translation">
          {TRANSLATIONS.map(t => <option key={t.code} value={t.code}>{t.short}</option>)}
        </select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="John 3:16, Ps 23, or words" className={field} aria-label="Find a passage"
          onKeyDown={e => { if (e.key === "Enter" && ref) onOpen(ref, formatRef(ref)); }} />
      </div>
      {error ? <p className="text-xs text-rose-300">{error}</p> : !bible ? <p className="text-xs text-slate-400">Loading the Bible (once; then it works offline)…</p> : null}
      {ref ? (
        <div className="rounded-md bg-white/5 p-2">
          <p className="font-semibold">{formatRef(ref)}</p>
          <p className="mt-1 line-clamp-3 text-xs text-slate-300">{bible ? passage(bible, ref).map(v => v.text).join(" ") : ""}</p>
          <div className="mt-2 flex gap-1"><button className={dark} onClick={() => onOpen(ref, formatRef(ref))}>Open slides</button><button className={dark} onClick={() => onAdd(formatRef(ref))}>Add to order</button></div>
        </div>
      ) : null}
      {hits.length ? (
        <ul className="space-y-1">{hits.map(h => (
          <li key={h.label}><button className="w-full rounded-md px-2 py-1.5 text-left hover:bg-white/5" onClick={() => onOpen(h.ref, h.label)}>
            <span className="text-xs font-semibold text-brand-300">{h.label}</span><span className="block line-clamp-2 text-xs text-slate-300">{h.text}</span></button></li>
        ))}</ul>
      ) : null}
      {!q ? (
        <div className="space-y-2">
          <div className="flex gap-2">
            <select value={book} onChange={e => { setBook(Number(e.target.value)); setChapter(1); }} className={field} aria-label="Book">{BOOKS.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <select value={chapter} onChange={e => setChapter(Number(e.target.value))} className={`${field} w-20`} aria-label="Chapter">
              {Array.from({ length: bible?.books[book - 1]?.c.length ?? 1 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            <button className={dark} onClick={() => onOpen({ book, chapter, verse: null, verseEnd: null }, `${BOOKS[book - 1]!.name} ${chapter}`)}>Open</button>
          </div>
          <ol className="space-y-1">{verses.map(v => (
            <li key={v.verse}><button className="w-full rounded px-2 py-1 text-left text-xs leading-relaxed hover:bg-white/5"
              onClick={() => onOpen({ book, chapter, verse: v.verse, verseEnd: null }, formatRef({ book, chapter, verse: v.verse, verseEnd: null }))}><b className="text-brand-300">{v.verse}</b> {v.text}</button></li>
          ))}</ol>
        </div>
      ) : null}
      {bible ? <p className="text-[11px] text-slate-500">{bible.name} ({bible.licence.toLowerCase()}).</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Songs */

function SongsPanel({ songs, loading, onOpen, onAdd, onHymn }: { songs: Song[]; loading: boolean; onOpen: (s: Song) => void; onAdd: (s: Song) => void; onHymn: (h: Hymn) => Promise<void> }) {
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const low = q.toLowerCase();
  const list = songs.filter(s => !low || s.title.toLowerCase().includes(low) || s.lyrics.toLowerCase().includes(low)).slice(0, 100);
  // Hymns from the hymn book that are not in the school's songs yet.
  const hymns = HYMNS.filter(h => !songs.some(s => sameTitle(s.title, h.title)) && (!low || h.title.toLowerCase().includes(low) || h.lyrics.toLowerCase().includes(low)));
  return (
    <div className="space-y-2">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a song by title or words" className={field} aria-label="Find a song" />
      {loading ? <p className="text-xs text-slate-400">Loading songs…</p> : !songs.length ? <p className="text-xs text-slate-400">No songs yet. Add them in Studio → Songs (paste the words; verses and chorus are found for you).</p> : null}
      <ul className="space-y-1">{list.map(s => (
        <li key={s.id} className="rounded-md hover:bg-white/5">
          <button className="w-full px-2 pt-1.5 text-left" onClick={() => onOpen(s)}><span className="font-medium">{s.title}</span><span className="block truncate text-xs text-slate-400">{s.sections[0]?.lines[0] ?? ""}</span></button>
          <div className="flex gap-1 px-2 pb-1.5 pt-1"><button className={dark} onClick={() => onOpen(s)}>Open</button><button className={dark} onClick={() => onAdd(s)}>Add to order</button></div>
        </li>
      ))}</ul>
      {!loading && hymns.length ? <>
        <p className="pt-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Hymn book</p>
        <ul className="space-y-1">{hymns.map(h => (
          <li key={h.title} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-white/5">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.title}</span><span className="block truncate text-xs text-slate-400">{h.author}</span></span>
            <button className={dark} disabled={adding === h.title} onClick={async () => { setAdding(h.title); await onHymn(h); setAdding(null); }}>{adding === h.title ? "Adding…" : "Add"}</button>
          </li>
        ))}</ul>
      </> : null}
      <a href="/school/studio?tab=songs" target="_blank" rel="noreferrer" className="block pt-2 text-xs text-brand-300 hover:text-white">Add or edit songs ↗</a>
    </div>
  );
}

/* ---------------------------------------------------------------- Cameras */

function CamerasPanel({ cams, liveId, code, qr, onStart, onNewCode, onEnd, onPreview, onTake, program, put }: {
  cams: ReturnType<typeof useCameras>; liveId: string | null; code: string | null; qr: string | null; onStart: (o: { max: number; approval: boolean }) => void; onNewCode: () => void; onEnd: () => void;
  onPreview: (c: Camera) => void; onTake: (c: Camera) => void; program: Program; put: (f: (p: Program) => Program) => void;
}) {
  const [max, setMax] = useState(5);
  const [approval, setApproval] = useState(true);
  const [note, setNote] = useState("");
  const [to, setTo] = useState("all");
  const [sent, setSent] = useState<string | null>(null);
  // A message to one camera operator, or to all of them.
  const tell = (text: string, target = to) => {
    const msg = text.trim();
    if (!msg) return;
    const ready = cams.cameras.filter(c => c.status === "approved");
    const list = target === "all" ? ready : ready.filter(c => c.id === target);
    if (!list.length) return;
    for (const c of list) void cams.command(c.id, { message: msg });
    setSent(`Sent to ${target === "all" ? "all phones" : list[0]!.name}: “${msg}”`);
    window.setTimeout(() => setSent(null), 4000);
  };
  if (!liveId) return (
    <div className="space-y-3">
      <p className="text-slate-300">Up to five phones can be cameras. Each person opens <b>{typeof location !== "undefined" ? location.host : ""}/studio/join</b>, types a code and is let in by you. The video comes straight to this computer: best when the phones and this computer share the same Wi-Fi.</p>
      <label className="block text-xs">Cameras at once
        <select value={max} onChange={e => setMax(Number(e.target.value))} className={field}>{[1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={approval} onChange={e => setApproval(e.target.checked)} /> I let each phone in myself (recommended)</label>
      <button className={`${btn} bg-brand-600 text-white hover:bg-brand-500`} onClick={() => onStart({ max, approval })}>Start phone cameras</button>
    </div>
  );
  const live = cams.live;
  const codeOpen = live ? Date.parse(live.code_expires_at) > Date.now() : false;
  return (
    <div className="space-y-3">
      {cams.error ? <p className="text-xs text-rose-300">{cams.error}</p> : null}
      <div className="rounded-md bg-white/5 p-3">
        {code && codeOpen ? (
          <div className="flex items-center gap-3">
            {qr ? <img src={qr} alt="Scan to join as a camera" className="h-24 w-24 rounded bg-white p-1" /> : null}
            <div><p className="text-xs text-slate-400">Camera code</p><p className="font-mono text-3xl font-bold tracking-[0.25em]">{code}</p>
              <p className="text-[11px] text-slate-400">Scan, or open /studio/join</p></div>
          </div>
        ) : <p className="text-xs text-slate-300">{codeOpen ? "The code was shown when the session started. Make a new one to show it again." : "The code is closed: no new phones can join."}</p>}
        <div className="mt-2 flex flex-wrap gap-1">
          <button className={dark} onClick={onNewCode}>New code</button>
          {codeOpen ? <button className={dark} onClick={() => cams.act({ action: "close_code" })}>Close code</button> : null}
          <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={live?.approval_required ?? true} onChange={e => cams.act({ action: "settings", approval_required: e.target.checked })} />Let in by hand</label>
          <button className={`${btn} ml-auto bg-rose-700 text-white hover:bg-rose-600`} onClick={() => { if (confirm("End the live session? All phones are disconnected.")) onEnd(); }}>End session</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 text-xs">
        <span className="text-slate-400">{program.split ? "Split screen is on: show a camera in a panel instead. Camera with slides:" : "Camera with slides:"}</span>
        {(["full", "pip", "split", "lower"] as const).map(l => <button key={l} className={`${btn} ${program.layout === l ? "bg-white text-slate-900" : "bg-white/10 text-white"}`} onClick={() => put(p => ({ ...p, layout: l }))}>{{ full: "Behind", pip: "Corner", split: "Side by side", lower: "Words below" }[l]}</button>)}
        {program.camera ? <button className={`${btn} bg-rose-700 text-white`} onClick={() => put(p => ({ ...p, camera: null }))}>Camera off</button> : null}
      </div>

      {!cams.cameras.length ? <p className="text-xs text-slate-400">No phones yet.</p> : null}
      <ul className="space-y-2">{cams.cameras.map(c => (
        <li key={c.id} className="rounded-md bg-white/5 p-2">
          <div className="flex items-center justify-between">
            <span className="font-medium">{c.name}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${c.state === "live" && cams.links[c.id] === "connected" ? "bg-rose-600" : c.state === "waiting" ? "bg-amber-400 text-black" : c.state === "lost" ? "bg-slate-600" : "bg-slate-700"}`}>
              {c.state === "waiting" ? "wants to join" : c.state === "lost" ? "connection lost" : cams.links[c.id] === "connected" ? "live" : "connecting"}</span>
          </div>
          {c.status === "approved" ? <div className="mt-2 aspect-video overflow-hidden rounded bg-black" style={{ containerType: "size" }}><CamVideo stream={cams.streams.get(c.id)} /></div> : null}
          <div className="mt-2 flex flex-wrap gap-1">
            {c.status === "waiting" ? <><button className={`${btn} bg-emerald-500 text-black`} onClick={() => cams.approve(c.id)}>Let in</button><button className={dark} onClick={() => cams.refuse(c.id)}>Refuse</button></> : (
              <>
                <button className={dark} onClick={() => onPreview(c)}>Preview</button>
                <button className={`${btn} bg-rose-600 text-white`} onClick={() => onTake(c)}>{program.split ? `Show in ${PANEL_NAMES[program.split.panels.length]?.[program.split.active]?.toLowerCase() ?? "the"} panel` : "Full screen live"}</button>
                {!program.split ? <button className={`${btn} ${program.camera === c.id ? "bg-white text-slate-900" : "bg-white/10 text-white"}`} onClick={() => put(p => ({ ...p, camera: p.camera === c.id ? null : c.id }))}>With slides</button> : null}
                <button className={dark} onClick={() => cams.command(c.id, { facing: c.facing === "back" ? "front" : "back" })}>Flip</button>
                <select value={c.quality} onChange={e => cams.command(c.id, { quality: e.target.value })} className="rounded bg-white/10 px-1 text-xs" aria-label="Quality">
                  <option value="low">Low</option><option value="medium">720p</option><option value="high">1080p</option></select>
                <button className={dark} onClick={() => cams.reconnect(c.id)}>Reconnect</button>
                <button className={`${btn} text-rose-300 hover:bg-white/10`} onClick={() => cams.remove(c.id)}>Remove</button>
              </>
            )}
          </div>
        </li>
      ))}</ul>
      {cams.cameras.some(c => c.status === "approved") ? (
        <div className="space-y-1.5 rounded-md bg-white/5 p-2">
          <p className="text-xs font-semibold text-slate-300">Message the camera operators</p>
          <form className="flex flex-wrap gap-1" onSubmit={e => { e.preventDefault(); if (!note.trim()) return; tell(note); setNote(""); }}>
            <select value={cams.cameras.some(c => c.id === to && c.status === "approved") ? to : "all"} onChange={e => setTo(e.target.value)} className="rounded bg-white/10 px-1 text-xs" aria-label="Send to">
              <option value="all">All phones</option>
              {cams.cameras.filter(c => c.status === "approved").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={140} placeholder="Type a message" className={`${field} min-w-0 flex-1`} /><button className={dark}>Send</button>
          </form>
          <div className="flex flex-wrap gap-1">
            {["You are live", "Stand by", "Zoom in", "Zoom out", "Hold steady", "Move left", "Move right", "Turn the phone sideways"].map(q => (
              <button key={q} type="button" className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/20" onClick={() => tell(q, cams.cameras.some(c => c.id === to && c.status === "approved") ? to : "all")}>{q}</button>
            ))}
          </div>
          {sent ? <p className="text-[11px] text-emerald-300">{sent}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Listening assistant */

function ListenPanel({ bible, songs, onRef, onSong, put, program }: { bible: Translation | null; songs: Song[]; onRef: (r: Ref, show: boolean) => void; onSong: (id: string, section: number, show: boolean) => void;
  put: (f: (p: Program) => Program) => void; program: Program }) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [captions, setCaptions] = useState(false);
  const seen = useRef(new Set<string>());
  const ix = useRef<QuoteIndex | null>(null);
  useEffect(() => { ix.current = null; }, [bible]);
  const captionsRef = useRef(captions);
  captionsRef.current = captions;
  const L = useListen(line => {
    if (bible && !ix.current) ix.current = buildQuoteIndex(bible);
    const s = suggest(line, { quotes: ix.current, songs, seen: seen.current });
    if (s.length) setItems(x => [...s, ...x].slice(0, 30));
    if (captionsRef.current) put(p => ({ ...p, ticker: line.text }));
  });
  const supported = speechSupported();
  const download = (kind: "txt" | "srt") => {
    const text = kind === "srt" ? toSrt(L.lines) : toText(L.lines);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `transcript-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${kind}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-slate-400">Listens to the speaker and suggests Bible passages (said or quoted) and songs. Nothing goes on screen until you choose it.
        The browser&apos;s speech service turns speech into text; Synergy Swift does not record or keep it. Tell the speaker the assistant is listening.</p>
      {!supported ? <p className="text-xs text-amber-300">Listening needs Chrome or Edge on a computer.</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {L.on ? <button className={`${btn} bg-rose-600 text-white`} onClick={L.stop}>■ Stop listening</button>
          : <button className={`${btn} bg-emerald-500 text-black`} onClick={L.start} disabled={!supported}>● Start listening</button>}
        <select value={L.lang} onChange={e => L.setLang(e.target.value)} className="rounded bg-white/10 px-1 py-1 text-xs" aria-label="Language" disabled={L.on}>
          <option value="en-NG">English (Nigeria)</option><option value="en-GB">English (UK)</option><option value="en-US">English (US)</option><option value="en-GH">English (Ghana)</option><option value="en-KE">English (Kenya)</option>
        </select>
        {L.on ? <span className="flex items-center gap-1 text-xs text-rose-300"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />Listening</span> : null}
      </div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={captions} onChange={e => { setCaptions(e.target.checked); if (!e.target.checked) put(p => ({ ...p, ticker: null })); }} /> Show what is said as captions on screen</label>
      {L.error ? <p className="text-xs text-rose-300">{L.error}</p> : null}

      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Suggestions</p>
        {!items.length ? <p className="text-xs text-slate-500">None yet.</p> : null}
        <ul className="space-y-1">{items.map(s => (
          <li key={`${s.key}-${s.at}`} className="rounded-md bg-white/5 p-2">
            <p className="font-semibold">{s.label} <span className="text-[10px] font-normal uppercase text-slate-400">{s.kind === "ref" ? "said" : s.kind === "quote" ? `quoted ${s.score}%` : `sung ${s.score}%`}</span></p>
            <p className="line-clamp-2 text-xs italic text-slate-400">“{s.heard}”</p>
            <div className="mt-1 flex gap-1">
              <button className={dark} onClick={() => (s.kind === "song" ? onSong(s.songId, s.section, false) : onRef(s.ref, false))}>Preview</button>
              <button className={`${btn} bg-rose-600 text-white`} onClick={() => (s.kind === "song" ? onSong(s.songId, s.section, true) : onRef(s.ref, true))}>Show now</button>
              <button className={`${btn} text-slate-400 hover:bg-white/10`} onClick={() => setItems(x => x.filter(y => y !== s))}>Dismiss</button>
            </div>
          </li>
        ))}</ul>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Transcript</p>
          <span className="flex gap-1"><button className={dark} disabled={!L.lines.length} onClick={() => download("txt")}>TXT</button><button className={dark} disabled={!L.lines.length} onClick={() => download("srt")}>Subtitles</button><button className={dark} disabled={!L.lines.length} onClick={() => { L.clear(); seen.current.clear(); }}>Clear</button></span></div>
        <div className="max-h-64 space-y-1 overflow-y-auto rounded bg-black/30 p-2 text-xs leading-relaxed text-slate-300">
          {L.lines.slice(-80).map((l, i) => <p key={i}>{l.text}</p>)}
          {L.interim ? <p className="text-slate-500">{L.interim}</p> : null}
          {!L.lines.length && !L.interim ? <p className="text-slate-500">What is said appears here.</p> : null}
        </div>
      </div>
      {program.ticker && !captions ? <button className={dark} onClick={() => put(p => ({ ...p, ticker: null }))}>Remove the message at the bottom</button> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Captions and look */

function CaptionsPanel({ program, put, theme, setTheme }: { program: Program; put: (f: (p: Program) => Program) => void; theme: Theme; setTheme: (t: Theme) => void }) {
  const [name, setName] = useState(program.lowerThird?.name ?? "");
  const [role, setRole] = useState(program.lowerThird?.role ?? "");
  const [ticker, setTicker] = useState(program.ticker ?? "");
  const t = { ...DEFAULT_THEME, ...theme };
  const set = (p: Partial<Theme>) => setTheme({ ...theme, ...p });
  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Name caption</p>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Name (e.g. Pastor A. Bello)" className={field} maxLength={80} />
        <input value={role} onChange={e => setRole(e.target.value)} placeholder="Role or topic (optional)" className={field} maxLength={120} />
        <div className="flex gap-1">
          <button className={`${btn} bg-rose-600 text-white`} disabled={!name.trim()} onClick={() => put(p => ({ ...p, lowerThird: { name: name.trim(), role: role.trim() || undefined } }))}>Show</button>
          <button className={dark} disabled={!program.lowerThird} onClick={() => put(p => ({ ...p, lowerThird: null }))}>Hide</button>
        </div>
      </section>
      <section className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Scrolling message</p>
        <input value={ticker} onChange={e => setTicker(e.target.value)} placeholder="e.g. Welcome to our Founders' Day service" className={field} maxLength={300} />
        <div className="flex gap-1">
          <button className={`${btn} bg-rose-600 text-white`} disabled={!ticker.trim()} onClick={() => put(p => ({ ...p, ticker: ticker.trim() }))}>Show</button>
          <button className={dark} disabled={!program.ticker} onClick={() => put(p => ({ ...p, ticker: null }))}>Hide</button>
        </div>
      </section>
      <section className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Look (saved with the presentation)</p>
        <div className="grid grid-cols-3 gap-2 text-xs">
          <label>Background<input type="color" value={t.background} onChange={e => set({ background: e.target.value })} className="mt-1 h-8 w-full rounded" /></label>
          <label>Words<input type="color" value={t.color} onChange={e => set({ color: e.target.value })} className="mt-1 h-8 w-full rounded" /></label>
          <label>Highlight<input type="color" value={t.accent} onChange={e => set({ accent: e.target.value })} className="mt-1 h-8 w-full rounded" /></label>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label>Font<select value={t.font} onChange={e => set({ font: e.target.value as "sans" | "serif" })} className={field}><option value="sans">Clean</option><option value="serif">Classic</option></select></label>
          <label>Align<select value={t.align} onChange={e => set({ align: e.target.value as "center" | "left" })} className={field}><option value="center">Centre</option><option value="left">Left</option></select></label>
        </div>
        <label className="block text-xs">Background picture link (https, optional)<input value={t.backgroundImage ?? ""} onChange={e => set({ backgroundImage: e.target.value.trim() || null })} placeholder="https://…" className={field} /></label>
        <button className={dark} onClick={() => setTheme({})}>Back to the standard look</button>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- Standby screen */

const STANDBY_KEY = "ss-studio-standby";
type Picture = { name: string; url: string; gif: boolean };

/**
 * What the audience sees when nothing is live (and when Standby is pressed): black, the school logo,
 * a built-in moving background, or one of the school's own pictures or GIFs.
 */
function StandbyPanel({ program, put, school, onTake, onAdd }: {
  program: Program; put: (f: (p: Program) => Program) => void; school: { name: string; logo: string | null } | null;
  onTake: (s: Slide) => void; onAdd: (it: Item) => void;
}) {
  const [pictures, setPictures] = useState<Picture[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const current = program.standby ?? null;

  useEffect(() => {
    let on = true;
    fetch("/api/studio/pictures", { cache: "no-store" }).then(r => r.json().then(j => ({ ok: r.ok, j }))).then(({ ok, j }) => {
      if (!on) return;
      if (ok) setPictures(j.pictures ?? []); else { setPictures([]); setErr(j.error ?? "Could not load your pictures."); }
    }).catch(() => { if (on) { setPictures([]); setErr("Could not load your pictures."); } });
    return () => { on = false; };
  }, []);

  const choose = (v: string | null) => {
    put(p => ({ ...p, standby: v }));
    try { if (v) localStorage.setItem(STANDBY_KEY, v); else localStorage.removeItem(STANDBY_KEY); } catch { /* private mode */ }
  };

  async function upload(files: FileList) {
    setBusy(true); setErr(null);
    for (const f of Array.from(files)) {
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch("/api/studio/pictures", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(`${f.name}: ${j.error ?? "could not upload"}`); continue; }
      setPictures(ps => [j.picture as Picture, ...(ps ?? [])]);
    }
    setBusy(false);
  }

  async function remove(p: Picture) {
    if (!confirm("Delete this picture?")) return;
    const r = await fetch(`/api/studio/pictures?name=${encodeURIComponent(p.name)}`, { method: "DELETE" });
    if (!r.ok) { setErr("Could not delete it."); return; }
    setPictures(ps => (ps ?? []).filter(x => x.name !== p.name));
    if (current === p.url) choose(null);
  }

  const tile = (v: string | null, label: string, key: string, extra?: React.ReactNode) => (
    <div key={key} className={`group relative overflow-hidden rounded-md ring-2 ${current === v ? "ring-emerald-400" : "ring-transparent hover:ring-white/30"}`}>
      <button type="button" className="block w-full text-left" onClick={() => choose(v)} title={`Use ${label}`}>
        <div className="relative aspect-video w-full" style={{ containerType: "size" }}><StandbyView value={v} school={school} theme={program.theme} /></div>
        <p className="truncate bg-black/60 px-1.5 py-0.5 text-[11px]">{current === v ? "✓ " : ""}{label}</p>
      </button>
      {extra}
    </div>
  );

  const linkOk = /^https:\/\/\S+$/i.test(link.trim());
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-300">What the audience sees when nothing is live. Press <b>Standby</b> (or S) at any time to show it; what was showing stays ready.</p>
      <div className="flex gap-1">
        <button className={`${btn} ${program.holding ? "bg-amber-400 text-black" : "bg-white/10 text-white hover:bg-white/20"}`} onClick={() => put(p => ({ ...p, holding: !p.holding }))}>{program.holding ? "Standby is showing: back to live" : "Show standby now"}</button>
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold text-slate-400">Built in</p>
        <div className="grid grid-cols-2 gap-2">
          {tile(null, "Black", "black")}
          {STANDBY_BUILTINS.map(b => tile(`builtin:${b.id}`, b.label, b.id))}
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-400">Your pictures and GIFs</p>
          <label className={`${btn} cursor-pointer bg-brand-600 text-white hover:bg-brand-500 ${busy ? "opacity-50" : ""}`}>
            {busy ? "Uploading…" : "Upload"}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" disabled={busy}
              onChange={e => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }} />
          </label>
        </div>
        {err ? <p className="mb-1 text-xs text-rose-300">{err}</p> : null}
        {pictures === null ? <p className="text-xs text-slate-400">Loading…</p>
          : !pictures.length ? <p className="text-xs text-slate-400">None yet. Upload JPG, PNG, WebP or GIF (up to 8 MB each).</p> : (
            <div className="grid grid-cols-2 gap-2">
              {pictures.map(p => tile(p.url, p.gif ? "GIF" : "Picture", p.name, (
                <div className="absolute right-1 top-1 hidden gap-1 group-hover:flex">
                  <button type="button" className="rounded bg-black/70 px-1.5 text-[10px] text-white hover:bg-black" title="Show it now as a slide" onClick={() => onTake({ kind: "image", url: p.url, title: "Picture" })}>Show</button>
                  <button type="button" className="rounded bg-black/70 px-1.5 text-[10px] text-white hover:bg-black" title="Add it to the order as a picture slide" onClick={() => onAdd({ id: newItemId(), type: "image", title: p.gif ? "GIF" : "Picture", url: p.url })}>+ Order</button>
                  <button type="button" className="rounded bg-rose-700 px-1.5 text-[10px] text-white" title="Delete" onClick={() => void remove(p)}>✕</button>
                </div>
              )))}
            </div>
          )}
      </div>

      <form className="flex gap-1" onSubmit={e => { e.preventDefault(); if (linkOk) { choose(link.trim()); setLink(""); } }}>
        <input value={link} onChange={e => setLink(e.target.value)} placeholder="Or a picture / GIF link (https://…)" className={field} />
        <button className={dark} disabled={!linkOk}>Use</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------- Add items */

function AddPanel({ onAdd }: { onAdd: (it: Item) => void }) {
  const [type, setType] = useState<"text" | "announcement" | "image" | "video" | "camera">("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const okUrl = /^https:\/\//i.test(url.trim());
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const id = newItemId();
    if (type === "text" || type === "announcement") onAdd({ id, type, title: title.trim() || (type === "text" ? "Slide" : "Announcement"), body });
    else if (type === "image" || type === "video") { if (!okUrl) return; onAdd({ id, type, title: title.trim() || (type === "image" ? "Picture" : "Video"), url: url.trim() }); }
    else onAdd({ id, type: "camera", title: title.trim() || "Cameras" });
    setTitle(""); setBody(""); setUrl("");
  }
  return (
    <form className="space-y-2" onSubmit={submit}>
      <p className="text-xs text-slate-400">Bible readings and songs are added from their tabs.</p>
      <select value={type} onChange={e => setType(e.target.value as typeof type)} className={field} aria-label="Kind">
        <option value="text">Words on a slide</option><option value="announcement">Announcement</option><option value="image">Picture (link)</option><option value="video">Video (YouTube or a video link)</option><option value="camera">The phone cameras</option>
      </select>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" className={field} maxLength={160} />
      {type === "text" || type === "announcement" ? <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} placeholder={"The words.\nA line with --- starts a new slide."} className={field} maxLength={4000} /> : null}
      {type === "image" || type === "video" ? <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" className={field} /> : null}
      <button className={`${btn} bg-brand-600 text-white hover:bg-brand-500`} disabled={(type === "image" || type === "video") && !okUrl}>Add to order</button>
    </form>
  );
}
