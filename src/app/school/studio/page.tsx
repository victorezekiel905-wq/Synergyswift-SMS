"use client";
/**
 * Presentation studio: the school's presentations and service orders, its song library, and live
 * sessions with phone cameras. Opening a presentation goes to the operator's console.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Page, PageHeader, Tabs, useApi, Loading, Empty, Alert, Badge, Field, Modal, send, fmtDate } from "@/components/ui";
import { splitLyrics, joinLyrics, type Section } from "@/lib/studio/lyrics";
import { SHOW_KINDS } from "@/lib/studio/show";
import { HYMNS, sameTitle, type Hymn } from "@/lib/studio/hymns";

type ShowRow = { id: string; title: string; kind: string; service_date: string | null; updated_at: string; items: number };
type Song = { id: string; title: string; author: string | null; copyright: string | null; licence_no: string | null; lyrics: string; sections: Section[] };
type Session = { id: string; title: string; show_id: string | null; status: string; created_at: string; ended_at: string | null };
type TabId = "shows" | "songs" | "sessions";

export default function StudioPage() {
  return <Suspense fallback={<Page><Loading /></Page>}><Studio /></Suspense>;
}

function Studio() {
  const params = useSearchParams();
  const [tab, setTab] = useState<TabId>((params.get("tab") as TabId) || "shows");
  return (
    <Page>
      <PageHeader eyebrow="Assemblies, worship and events" title="Presentation studio"
        subtitle="Slides, Bible passages, song words, pictures, videos and up to five phone cameras on the projector, run from one screen. A listening assistant suggests the passage the speaker mentions."
        actions={<><a href="/school/studio/plan" className="btn btn-outline">Plan a presentation</a><a href="/school/studio/console" className="btn btn-primary">Open the console</a></>} />
      <Tabs tabs={[{ id: "shows", label: "Presentations" }, { id: "songs", label: "Songs" }, { id: "sessions", label: "Live sessions" }]} value={tab} onChange={setTab} />
      <div className="mt-6">{tab === "shows" ? <Shows /> : tab === "songs" ? <Songs /> : <Sessions />}</div>
    </Page>
  );
}

function Shows() {
  const { data, error, loading, reload } = useApi<{ shows: ShowRow[] }>("/api/studio/shows");
  const [busy, setBusy] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const all = data?.shows ?? [];
  const kind = (k: string) => SHOW_KINDS.find(x => x.id === k)?.label ?? k;
  // Coming up (soonest first), then not dated yet, then past ones (latest first).
  const today = new Date().toISOString().slice(0, 10);
  const groups = [
    { title: "Coming up", list: all.filter(s => s.service_date && s.service_date >= today).sort((a, b) => a.service_date!.localeCompare(b.service_date!)) },
    { title: "No date yet", list: all.filter(s => !s.service_date) },
    { title: "Past", list: all.filter(s => s.service_date && s.service_date < today).sort((a, b) => b.service_date!.localeCompare(a.service_date!)) }
  ].filter(g => g.list.length);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-sm text-slate-600">Plan ahead: the order, the words on each slide, readings, songs and hymns. Then present it from the console.</span>
        <a href="/school/studio/plan" className="btn btn-primary">Plan a new presentation</a>
      </div>
      {!all.length ? <Empty>No presentations yet. Plan one: add words, Bible readings, songs and hymns, pictures and videos, and see every slide before the day.</Empty> : groups.map(g => (
        <section key={g.title}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</h3>
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {g.list.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <a href={`/school/studio/plan?show=${s.id}`} className="font-medium text-slate-900 hover:text-brand-700">{s.title}</a>
                <p className="text-xs text-slate-500">{kind(s.kind)} · {s.items} item{s.items === 1 ? "" : "s"}{s.service_date ? ` · ${fmtDate(s.service_date)}` : ""} · changed {fmtDate(s.updated_at)}</p>
              </div>
              <a href={`/school/studio/plan?show=${s.id}`} className="btn btn-outline">Plan</a>
              <a href={`/school/studio/console?show=${s.id}`} className="btn btn-primary">Present</a>
              <button className="btn btn-ghost" disabled={busy === s.id} onClick={async () => { setBusy(s.id); await send("/api/studio/shows", { action: "copy", id: s.id }); setBusy(null); reload(); }}>Copy</button>
              <button className="btn btn-ghost text-rose-700" disabled={busy === s.id} onClick={async () => { if (!confirm(`Delete "${s.title}"?`)) return; setBusy(s.id); await send("/api/studio/shows", { action: "delete", id: s.id }); setBusy(null); reload(); }}>Delete</button>
            </li>
          ))}
        </ul>
        </section>
      ))}
    </div>
  );
}

/** Public-domain hymns, ready to add to the school's songs (one at a time, or all at once). */
function HymnBook({ have, onAdded }: { have: Song[]; onAdded: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const missing = HYMNS.filter(h => !have.some(s => sameTitle(s.title, h.title)));
  async function add(list: Hymn[], key: string) {
    setBusy(key); setMsg(null);
    const r = await send<{ added: number }>("/api/studio/songs", { action: "import", songs: list.map(h => ({ title: h.title, author: h.author, copyright: "Public domain", lyrics: h.lyrics })) });
    setBusy(null);
    setMsg(r.ok ? { ok: true, text: r.data.added === 1 ? `"${list[0]!.title}" added to your songs.` : `${r.data.added} hymns added to your songs.` } : { ok: false, text: r.error ?? "Could not add." });
    if (r.ok) onAdded();
  }
  return (
    <details className="rounded-lg border border-slate-200 bg-white" open={have.length === 0}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Hymn book <span className="font-normal text-slate-500">· {HYMNS.length} well-loved hymns in the public domain{missing.length < HYMNS.length ? `, ${HYMNS.length - missing.length} already in your songs` : ""}</span></summary>
      <div className="space-y-3 border-t border-slate-100 px-4 py-3">
        {msg ? <Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert> : null}
        {missing.length ? <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => add(missing, "all")}>{busy === "all" ? "Adding…" : `Add all ${missing.length} to my songs`}</button> : <p className="text-sm text-slate-600">Every hymn in the book is in your songs.</p>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {HYMNS.map(h => {
            const got = !missing.includes(h);
            return (
              <li key={h.title} className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2">
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{h.title}</span><span className="block truncate text-xs text-slate-500">{h.author}</span></span>
                {got ? <Badge tone="green">In your songs</Badge> : <button className="btn btn-outline px-2 py-1 text-xs" disabled={Boolean(busy)} onClick={() => add([h], h.title)}>{busy === h.title ? "Adding…" : "Add"}</button>}
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}

const EMPTY_SONG = { id: null as string | null, title: "", author: "", copyright: "", licence_no: "", lyrics: "" };

function Songs() {
  const { data, error, loading, reload } = useApi<{ songs: Song[] }>("/api/studio/songs");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<typeof EMPTY_SONG | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sections = useMemo(() => (editing ? splitLyrics(editing.lyrics) : []), [editing]);
  useEffect(() => { setErr(null); }, [editing?.id]);
  if (loading && !data) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const low = q.toLowerCase();
  const songs = (data?.songs ?? []).filter(s => !low || s.title.toLowerCase().includes(low) || s.lyrics.toLowerCase().includes(low));
  async function save() {
    if (!editing) return;
    setSaving(true); setErr(null);
    const r = await send("/api/studio/songs", { action: "save", ...editing });
    setSaving(false);
    if (!r.ok) { setErr(r.error); return; }
    setEditing(null); reload();
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find by title or words" className="input max-w-sm" aria-label="Find a song" />
        <button className="btn btn-primary ml-auto" onClick={() => setEditing({ ...EMPTY_SONG })}>Add a song</button>
      </div>
      <HymnBook have={data?.songs ?? []} onAdded={reload} />
      <p className="text-xs text-slate-500">Only add songs the school may show: hymns in the public domain, the school&apos;s own songs, or songs covered by the church or school&apos;s worship licence (put its number on the song).</p>
      {!songs.length ? <Empty>{q ? "No song matches." : "No songs yet. Add one: paste the words, and the verses and chorus are found for you."}</Empty> : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {songs.map(s => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{s.title}</p>
                <p className="truncate text-xs text-slate-500">{[s.author, `${s.sections.length} section${s.sections.length === 1 ? "" : "s"}`, s.sections[0]?.lines[0]].filter(Boolean).join(" · ")}</p>
              </div>
              <button className="btn btn-ghost" onClick={() => setEditing({ id: s.id, title: s.title, author: s.author ?? "", copyright: s.copyright ?? "", licence_no: s.licence_no ?? "", lyrics: s.lyrics || joinLyrics(s.sections) })}>Edit</button>
              <button className="btn btn-ghost text-rose-700" onClick={async () => { if (!confirm(`Delete "${s.title}"?`)) return; await send("/api/studio/songs", { action: "delete", id: s.id }); reload(); }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? "Edit song" : "Add a song"} wide>
        {editing ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Field label="Title"><input className="input" value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} maxLength={160} /></Field>
              <Field label="Writer (optional)"><input className="input" value={editing.author} onChange={e => setEditing({ ...editing, author: e.target.value })} maxLength={160} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Copyright (optional)"><input className="input" value={editing.copyright} onChange={e => setEditing({ ...editing, copyright: e.target.value })} maxLength={300} /></Field>
                <Field label="Licence number (optional)"><input className="input" value={editing.licence_no} onChange={e => setEditing({ ...editing, licence_no: e.target.value })} maxLength={60} /></Field>
              </div>
              <Field label="Words" hint="Leave a blank line between verses. Headings like Verse 1, Chorus or [Bridge] are used when given.">
                <textarea className="input font-mono text-sm" rows={14} value={editing.lyrics} onChange={e => setEditing({ ...editing, lyrics: e.target.value })} maxLength={20000} />
              </Field>
              {err ? <Alert>{err}</Alert> : null}
              <div className="flex gap-2"><button className="btn btn-primary" disabled={saving || !editing.title.trim()} onClick={save}>{saving ? "Saving…" : "Save song"}</button><button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button></div>
            </div>
            <div>
              <p className="label">How it will be shown</p>
              <div className="max-h-[32rem] space-y-2 overflow-y-auto rounded-md bg-slate-900 p-3 text-white">
                {!sections.length ? <p className="text-sm text-slate-400">The verses appear here as you type.</p> : null}
                {sections.map((s, i) => <div key={i} className="rounded bg-white/5 p-2"><Badge tone="blue">{s.label}</Badge><p className="mt-1 whitespace-pre-line text-sm">{s.lines.join("\n")}</p></div>)}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Sessions() {
  const { data, error, loading } = useApi<{ sessions: Session[] }>("/api/studio/live");
  if (loading && !data) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const list = data?.sessions ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">A live session lets up to five phones join as cameras with a code. Start one from the console&apos;s Cameras tab. Phones open <b>/studio/join</b> on this site.</p>
      {!list.length ? <Empty>No live sessions yet.</Empty> : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {list.map(s => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1"><p className="font-medium">{s.title}</p><p className="text-xs text-slate-500">Started {fmtDate(s.created_at)}{s.ended_at ? `, ended ${fmtDate(s.ended_at)}` : ""}</p></div>
              {s.status === "live" ? <><Badge tone="red">Live</Badge><a className="btn btn-primary" href={`/school/studio/console?live=${s.id}${s.show_id ? `&show=${s.show_id}` : ""}`}>Return to console</a></> : <Badge>Ended</Badge>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
