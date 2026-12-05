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
        actions={<a href="/school/studio/console" className="btn btn-primary">Open the console</a>} />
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
  const shows = data?.shows ?? [];
  const kind = (k: string) => SHOW_KINDS.find(x => x.id === k)?.label ?? k;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><a href="/school/studio/console" className="btn btn-secondary">New presentation</a></div>
      {!shows.length ? <Empty>No presentations yet. Open the console, add slides, Bible readings and songs, then save.</Empty> : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {shows.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <a href={`/school/studio/console?show=${s.id}`} className="font-medium text-slate-900 hover:text-brand-700">{s.title}</a>
                <p className="text-xs text-slate-500">{kind(s.kind)} · {s.items} item{s.items === 1 ? "" : "s"}{s.service_date ? ` · ${fmtDate(s.service_date)}` : ""} · changed {fmtDate(s.updated_at)}</p>
              </div>
              <a href={`/school/studio/console?show=${s.id}`} className="btn btn-primary">Present</a>
              <button className="btn btn-ghost" disabled={busy === s.id} onClick={async () => { setBusy(s.id); await send("/api/studio/shows", { action: "copy", id: s.id }); setBusy(null); reload(); }}>Copy</button>
              <button className="btn btn-ghost text-rose-700" disabled={busy === s.id} onClick={async () => { if (!confirm(`Delete "${s.title}"?`)) return; setBusy(s.id); await send("/api/studio/shows", { action: "delete", id: s.id }); setBusy(null); reload(); }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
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
