"use client";
/**
 * Planning a presentation ahead of time: its title, kind and date, the running order (words, Bible
 * readings, songs and hymns, pictures, videos, cameras), each item edited in place with notes for the
 * speaker, and every slide shown as it will be projected. Present opens it in the console.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Page, PageHeader, useApi, Loading, Alert, Badge, Field, send } from "@/components/ui";
import { Stage } from "@/components/studio/Stage";
import { TRANSLATIONS, loadTranslation, parseRef, formatRef, type Translation, type TranslationCode } from "@/lib/studio/bible";
import { EMPTY_PROGRAM, SHOW_KINDS, newItemId, type Item, type Theme } from "@/lib/studio/show";
import { itemSlides } from "@/lib/studio/slides";
import { HYMNS, sameTitle, type Hymn } from "@/lib/studio/hymns";
import type { Section } from "@/lib/studio/lyrics";

type Song = { id: string; title: string; sections: Section[] };
type Show = { id: string | null; title: string; kind: string; service_date: string | null; items: Item[]; theme: Theme };

const TYPE_LABEL: Record<Item["type"], string> = { text: "Slide", announcement: "Announcement", bible: "Bible reading", song: "Song", image: "Picture", video: "Video", camera: "Cameras" };
const NO_STREAMS = new Map<string, MediaStream>();
const NEW: Show = { id: null, title: "", kind: "service", service_date: null, items: [], theme: {} };

export default function PlanPage() {
  return <Suspense fallback={<Page><Loading /></Page>}><Plan /></Suspense>;
}

function Plan() {
  const params = useSearchParams();
  const router = useRouter();
  const showId = params.get("show");
  const showApi = useApi<{ show: Show }>(showId ? `/api/studio/shows?id=${showId}` : null);
  const songsApi = useApi<{ songs: Song[] }>("/api/studio/songs");
  const songs = useMemo(() => songsApi.data?.songs ?? [], [songsApi.data]);

  const [show, setShow] = useState<Show>(NEW);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (showApi.data?.show) { setShow(showApi.data.show); setDirty(false); } }, [showApi.data]);
  const edit = (f: (s: Show) => Show) => { setShow(f); setDirty(true); setMsg(null); };
  const setItem = (id: string, patch: Partial<Item>) => edit(s => ({ ...s, items: s.items.map(i => (i.id === id ? ({ ...i, ...patch } as Item) : i)) }));

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Bibles the readings use, loaded once each.
  const [bibles, setBibles] = useState<Partial<Record<TranslationCode, Translation>>>({});
  const needed = useMemo(() => [...new Set(show.items.filter(i => i.type === "bible").map(i => (i as Extract<Item, { type: "bible" }>).translation))], [show.items]);
  useEffect(() => {
    for (const code of needed) if (!bibles[code]) loadTranslation(code).then(t => setBibles(b => ({ ...b, [code]: t })), () => undefined);
  }, [needed]); // eslint-disable-line react-hooks/exhaustive-deps

  const slidesOf = (it: Item) => itemSlides(it, { bible: it.type === "bible" ? bibles[it.translation] ?? null : null, songs });
  const total = show.items.reduce((n, it) => n + (it.type === "camera" ? 1 : slidesOf(it).length), 0);

  function add(it: Item) { edit(s => ({ ...s, items: [...s.items, it] })); setOpen(it.id); }
  function move(i: number, d: -1 | 1) { edit(s => { const a = [...s.items]; const j = i + d; if (j < 0 || j >= a.length) return s; [a[i], a[j]] = [a[j]!, a[i]!]; return { ...s, items: a }; }); }

  async function save(): Promise<string | null> {
    if (!show.title.trim()) { setMsg({ ok: false, text: "Give the presentation a title." }); return null; }
    const noLink = show.items.findIndex(i => (i.type === "image" || i.type === "video") && !/^https:\/\//i.test(i.url));
    if (noLink >= 0) { setOpen(show.items[noLink]!.id); setMsg({ ok: false, text: `Item ${noLink + 1} needs a link starting with https:// (or remove it).` }); return null; }
    setSaving(true);
    const r = await send<{ id: string }>("/api/studio/shows", { action: "save", id: show.id, title: show.title.trim(), kind: show.kind, service_date: show.service_date || null, items: show.items, theme: show.theme });
    setSaving(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error ?? "Could not save." }); return null; }
    setDirty(false);
    setMsg({ ok: true, text: "Saved." });
    if (!show.id) { setShow(s => ({ ...s, id: r.data.id })); router.replace(`/school/studio/plan?show=${r.data.id}`); }
    return r.data.id;
  }

  /** Adds a hymn from the hymn book to the school's songs (if not there yet) and returns it. */
  async function hymnSong(h: Hymn): Promise<Song | null> {
    const have = songs.find(s => sameTitle(s.title, h.title));
    if (have) return have;
    const r = await send<{ songs: Song[] }>("/api/studio/songs", { action: "import", songs: [{ title: h.title, author: h.author, copyright: "Public domain", lyrics: h.lyrics }] });
    if (!r.ok || !r.data.songs[0]) { setMsg({ ok: false, text: r.error ?? "Could not add the hymn." }); return null; }
    songsApi.reload();
    return r.data.songs[0];
  }

  if (showId && showApi.loading && !showApi.data) return <Page><Loading /></Page>;
  if (showId && showApi.error) return <Page><Alert>{showApi.error}</Alert></Page>;
  const theme = show.theme;
  return (
    <Page wide>
      <PageHeader eyebrow="Presentation studio" title={show.id ? "Plan the presentation" : "Plan a new presentation"}
        subtitle="Prepare everything ahead: the order, the words on each slide, readings, songs and hymns. Every slide below is shown as it will be on the projector."
        actions={<>
          <a href="/school/studio" className="btn btn-ghost">All presentations</a>
          <button className="btn btn-outline" disabled={saving || (!dirty && Boolean(show.id))} onClick={save}>{saving ? "Saving…" : dirty || !show.id ? "Save" : "Saved"}</button>
          <button className="btn btn-primary" disabled={saving} onClick={async () => { const id = dirty || !show.id ? await save() : show.id; if (id) window.location.assign(`/school/studio/console?show=${id}`); }}>Present</button>
        </>} />
      {msg ? <div className="mb-4"><Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert></div> : null}

      <section className="card mb-5 grid gap-3 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Field label="Title"><input className="input" value={show.title} onChange={e => edit(s => ({ ...s, title: e.target.value }))} placeholder="e.g. Sunday service, 14 December" maxLength={160} /></Field>
        <Field label="Kind"><select className="input" value={show.kind} onChange={e => edit(s => ({ ...s, kind: e.target.value }))}>{SHOW_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
        <Field label="Date"><input className="input" type="date" value={show.service_date ?? ""} onChange={e => edit(s => ({ ...s, service_date: e.target.value || null }))} /></Field>
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Running order <span className="font-normal text-slate-500">· {show.items.length} item{show.items.length === 1 ? "" : "s"}, {total} slide{total === 1 ? "" : "s"}</span></h2>
        <AddBar onAdd={add} />
      </div>

      {!show.items.length ? <div className="card p-8 text-center text-sm text-slate-500">Nothing planned yet. Add words, a Bible reading, a song or hymn, a picture, a video or the cameras with the buttons above.</div> : (
        <ol className="space-y-3">
          {show.items.map((it, i) => {
            const slides = slidesOf(it);
            const isOpen = open === it.id;
            return (
              <li key={it.id} className="card overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{i + 1}</span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : it.id)}>
                    <span className="block truncate font-medium">{it.title || TYPE_LABEL[it.type]}</span>
                    <span className="text-xs text-slate-500">{TYPE_LABEL[it.type]}{it.type === "bible" ? ` · ${it.ref || "no reference yet"} (${it.translation.toUpperCase()})` : ""} · {it.type === "camera" ? "phone cameras on the day" : `${slides.length} slide${slides.length === 1 ? "" : "s"}`}{it.notes ? " · has notes" : ""}</span>
                  </button>
                  <button className="btn btn-ghost px-2 py-1 text-xs" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                  <button className="btn btn-ghost px-2 py-1 text-xs" disabled={i === show.items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                  <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => edit(s => ({ ...s, items: [...s.items.slice(0, i + 1), { ...it, id: newItemId() }, ...s.items.slice(i + 1)] }))}>Copy</button>
                  <button className="btn btn-ghost px-2 py-1 text-xs text-rose-700" onClick={() => edit(s => ({ ...s, items: s.items.filter(x => x.id !== it.id) }))}>Remove</button>
                  <button className="btn btn-outline px-2 py-1 text-xs" onClick={() => setOpen(isOpen ? null : it.id)}>{isOpen ? "Close" : "Edit"}</button>
                </div>
                {isOpen ? <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3"><ItemEditor it={it} set={p => setItem(it.id, p)} songs={songs} hymnSong={hymnSong} /></div> : null}
                {it.type !== "camera" ? (
                  slides.length ? (
                    <div className="grid grid-cols-2 gap-2 border-t border-slate-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-5">
                      {slides.slice(0, isOpen ? 60 : 5).map((s, j) => (
                        <figure key={j}>
                          <div className="overflow-hidden rounded ring-1 ring-slate-200"><Stage program={{ ...EMPTY_PROGRAM, theme, slide: s }} streams={NO_STREAMS} monitor /></div>
                          <figcaption className="mt-0.5 truncate text-[11px] text-slate-500">{j + 1}. {s.kind === "song" ? s.label : s.kind === "bible" ? s.title : s.kind === "text" ? (s.title || s.body.slice(0, 40)) : s.title || ""}</figcaption>
                        </figure>
                      ))}
                      {!isOpen && slides.length > 5 ? <button className="grid place-items-center rounded border border-dashed border-slate-300 text-xs text-slate-500 hover:bg-white" onClick={() => setOpen(it.id)}>+{slides.length - 5} more</button> : null}
                    </div>
                  ) : <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-700">{it.type === "bible" ? (parseRef(it.ref) ? "Loading the Bible…" : "Enter a reference such as John 3:16-18 (Edit).") : it.type === "song" ? "Choose the song (Edit)." : "No slides yet: add the words (Edit)."}</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </Page>
  );
}

function AddBar({ onAdd }: { onAdd: (it: Item) => void }) {
  const b = "btn btn-outline px-2.5 py-1.5 text-xs";
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className="self-center text-xs text-slate-500">Add:</span>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "text", title: "", body: "" })}>Words</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "bible", title: "Bible reading", ref: "", translation: "kjv" })}>Bible reading</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "song", title: "", songId: "00000000-0000-4000-8000-000000000000" })}>Song or hymn</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "announcement", title: "Announcement", body: "" })}>Announcement</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "image", title: "Picture", url: "" })}>Picture</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "video", title: "Video", url: "" })}>Video</button>
      <button className={b} onClick={() => onAdd({ id: newItemId(), type: "camera", title: "Cameras" })}>Cameras</button>
    </div>
  );
}

function ItemEditor({ it, set, songs, hymnSong }: { it: Item; set: (p: Partial<Item>) => void; songs: Song[]; hymnSong: (h: Hymn) => Promise<Song | null> }) {
  const notes = (
    <Field label="Notes for the speaker or operator (not shown on the screen)">
      <textarea className="input" rows={2} value={it.notes ?? ""} onChange={e => set({ notes: e.target.value || undefined })} maxLength={4000} />
    </Field>
  );
  if (it.type === "text" || it.type === "announcement") return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="space-y-3">
        <Field label="Title"><input className="input" value={it.title} onChange={e => set({ title: e.target.value })} maxLength={160} /></Field>
        {notes}
      </div>
      <Field label="Words" hint="A line with only --- starts a new slide.">
        <textarea className="input font-mono text-sm" rows={9} value={it.body} onChange={e => set({ body: e.target.value })} maxLength={4000} placeholder={"Welcome to our service\n---\nPlease switch off your phones"} />
      </Field>
    </div>
  );
  if (it.type === "bible") {
    const r = parseRef(it.ref);
    return (
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Reference" hint={it.ref ? (r ? `Reads as ${formatRef(r)}` : "Not recognised: try John 3:16-18 or Psalm 23") : "e.g. John 3:16-18, Psalm 23, 1 Cor 13:4-7"}>
          <input className="input" value={it.ref} onChange={e => { const ref = e.target.value; const p = parseRef(ref); set({ ref, ...(p ? { title: formatRef(p) } : {}) }); }} maxLength={80} />
        </Field>
        <Field label="Bible"><select className="input" value={it.translation} onChange={e => set({ translation: e.target.value as TranslationCode })}>{TRANSLATIONS.map(t => <option key={t.code} value={t.code}>{t.name}</option>)}</select></Field>
        <Field label="Title"><input className="input" value={it.title} onChange={e => set({ title: e.target.value })} maxLength={160} /></Field>
        <div className="md:col-span-3">{notes}</div>
      </div>
    );
  }
  if (it.type === "song") return <SongPicker it={it} set={set} songs={songs} hymnSong={hymnSong} notes={notes} />;
  if (it.type === "image" || it.type === "video") {
    const ok = /^https:\/\//i.test(it.url);
    return (
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={it.type === "image" ? "Picture link" : "Video link (YouTube or a video file)"} hint={it.url && !ok ? "The link must start with https://" : undefined}>
          <input className="input" value={it.url} onChange={e => set({ url: e.target.value.trim() })} placeholder="https://…" />
        </Field>
        <Field label="Title"><input className="input" value={it.title} onChange={e => set({ title: e.target.value })} maxLength={160} /></Field>
        <div className="md:col-span-2">{notes}</div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">On the day, phones join as cameras from the console&apos;s Cameras tab; this item shows them in the order.</p>
      <Field label="Title"><input className="input" value={it.title} onChange={e => set({ title: e.target.value })} maxLength={160} /></Field>
      {notes}
    </div>
  );
}

function SongPicker({ it, set, songs, hymnSong, notes }: { it: Extract<Item, { type: "song" }>; set: (p: Partial<Item>) => void; songs: Song[]; hymnSong: (h: Hymn) => Promise<Song | null>; notes: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const low = q.trim().toLowerCase();
  const chosen = songs.find(s => s.id === it.songId);
  const mine = songs.filter(s => !low || s.title.toLowerCase().includes(low) || s.sections.some(x => x.lines.join(" ").toLowerCase().includes(low))).slice(0, 30);
  const hymns = HYMNS.filter(h => !songs.some(s => sameTitle(s.title, h.title)) && (!low || h.title.toLowerCase().includes(low) || h.lyrics.toLowerCase().includes(low))).slice(0, 30);
  return (
    <div className="space-y-3">
      <p className="text-sm">{chosen ? <>Song: <b>{chosen.title}</b></> : <span className="text-amber-700">Choose a song or hymn below.</span>}</p>
      <input className="input max-w-md" value={q} onChange={e => setQ(e.target.value)} placeholder="Find by title or words" aria-label="Find a song or hymn" />
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Your songs</p>
          {!mine.length ? <p className="text-sm text-slate-500">{songs.length ? "No match." : "No songs yet."}</p> : (
            <ul className="max-h-60 space-y-1 overflow-y-auto">{mine.map(s => (
              <li key={s.id}><button className={`w-full rounded-md px-2 py-1.5 text-left text-sm ${s.id === it.songId ? "bg-brand-50 font-semibold text-brand-800" : "hover:bg-white"}`} onClick={() => set({ songId: s.id, title: s.title })}>
                {s.title}<span className="block truncate text-xs font-normal text-slate-500">{s.sections[0]?.lines[0] ?? ""}</span></button></li>
            ))}</ul>
          )}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Hymn book</p>
          {!hymns.length ? <p className="text-sm text-slate-500">{low ? "No match." : "Every hymn is already in your songs."}</p> : (
            <ul className="max-h-60 space-y-1 overflow-y-auto">{hymns.map(h => (
              <li key={h.title}><button className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-white" disabled={Boolean(busy)}
                onClick={async () => { setBusy(h.title); const s = await hymnSong(h); setBusy(null); if (s) set({ songId: s.id, title: s.title }); }}>
                {busy === h.title ? "Adding…" : h.title}<span className="block truncate text-xs text-slate-500">{h.author}</span></button></li>
            ))}</ul>
          )}
        </div>
      </div>
      {notes}
      <p className="text-xs text-slate-500"><Badge tone="slate">Tip</Badge> Change a song&apos;s words or the order of its verses in Studio → Songs.</p>
    </div>
  );
}
