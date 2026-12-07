"use client";
/**
 * One marking batch (a paper for a class):
 *  1. the marking guide: from the exam in the system, or read from the uploaded paper / guide, checked
 *     and edited by the teacher (numbers, key, what earns the marks, marks, "answer any N");
 *  2. the scripts: each student's scanned pages, marked by AI; the teacher opens each one, sees every
 *     question's score, why and what was expected, corrects anything and marks it as checked;
 *  3. the scores to the report card (and the parents), only for checked scripts.
 */
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { Page, PageHeader, useApi, Loading, Alert, Badge, Field, Modal, send, fmtDate } from "@/components/ui";
import { STRICTNESS, maxScore, type Guide, type GuideItem, type ScriptItem } from "@/lib/marking/marking";
import { usePartsFor } from "@/components/marking/parts";
import { fitSize, stretchLevels } from "@/lib/marking/enhance";

type Batch = { id: string; title: string; exam_id: string | null; class_group_id: string | null; subject_id: string | null; term_id: string | null; component_id: string | null;
  strictness: string; guide: Guide; max: number; subject: string | null; class_name: string | null; sent_at: string | null };
type Student = { id: string; name: string; admission_no: string | null };
type Script = { id: string; student_id: string | null; student_name: string | null; pages: number; status: "new" | "marked" | "checked" | "failed";
  result: { items: ScriptItem[]; overall: string; unreadable: string[] } | null; score: number | null; max_score: number | null; error: string | null; marked_at: string | null; updated_at: string };
type Data = { batch: Batch; students: Student[]; scripts: Script[] };

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

export default function MarkingBatchPage(props: { params: Promise<{ id: string }> }) {
  const { id } = use(props.params);
  const { data, error, loading, reload } = useApi<Data>(`/api/marking/${id}`, [id]);
  const [settings, setSettings] = useState(false);
  if (loading && !data) return <Page><Loading /></Page>;
  if (error || !data) return <Page><Alert>{error ?? "Not found."}</Alert></Page>;
  const b = data.batch;
  const hasGuide = b.guide.items.length > 0;
  return (
    <Page wide>
      <PageHeader eyebrow="Script marking" title={b.title}
        subtitle={`${b.subject ?? "No subject set"} · ${b.class_name ?? "No class set"} · ${STRICTNESS.find(s => s.id === b.strictness)?.label ?? b.strictness} · paper total ${fmt(b.max)} marks`}
        actions={<><Link href="/school/marking" className="btn btn-outline">All marking</Link><button className="btn btn-outline" onClick={() => setSettings(true)}>Settings</button></>} />
      <div className="space-y-8">
        <GuideStep batch={b} onSaved={reload} />
        {hasGuide ? <ScriptsStep data={data} reload={reload} /> : null}
        {hasGuide && data.scripts.length ? <SendStep data={data} reload={reload} /> : null}
      </div>
      <SettingsModal open={settings} batch={b} onClose={() => setSettings(false)} onSaved={() => { setSettings(false); reload(); }} />
    </Page>
  );
}

/* ---------------------------------------------------------------- 1. The marking guide */

function GuideStep({ batch, onSaved }: { batch: Batch; onSaved: () => void }) {
  const [guide, setGuide] = useState<Guide>(batch.guide);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(!batch.guide.items.length);
  useEffect(() => { setGuide(batch.guide); setDirty(false); }, [batch.guide]);
  const total = maxScore(guide);
  const obj = guide.items.filter(i => i.section === "objective");
  const th = guide.items.filter(i => i.section === "theory");

  const edit = (i: number, patch: Partial<GuideItem>) => { setGuide(g => ({ ...g, items: g.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) })); setDirty(true); };
  const add = (section: "objective" | "theory") => {
    setGuide(g => {
      const nums = g.items.filter(x => x.section === section).map(x => parseInt(x.n, 10)).filter(Number.isFinite);
      const n = String((nums.length ? Math.max(...nums) : 0) + 1);
      return { ...g, items: [...g.items, { n, section, question: "", answer: "", marks: section === "objective" ? 1 : 10 }] };
    });
    setDirty(true);
  };
  const remove = (i: number) => { setGuide(g => ({ ...g, items: g.items.filter((_, j) => j !== i) })); setDirty(true); };

  // Two questions with the same number in the same section would be marked as one: say so before saving.
  const dupes = useMemo(() => {
    const seen = new Set<string>(), d = new Set<string>();
    for (const x of guide.items) { const k = `${x.section}:${x.n.trim().toLowerCase()}`; if (seen.has(k)) d.add(`${x.section === "objective" ? "Objective" : "Theory"} ${x.n}`); seen.add(k); }
    return [...d];
  }, [guide.items]);

  async function save() {
    if (dupes.length) { setErr(`Each question needs its own number: ${dupes.join(", ")} appear more than once.`); return; }
    if (guide.items.some(x => !x.n.trim())) { setErr("Every question needs a number."); return; }
    setBusy("save"); setErr(null); setOk(null);
    const r = await send(`/api/marking/${batch.id}`, { guide: { ...guide, items: guide.items.map(x => ({ ...x, n: x.n.trim(), marks: Number(x.marks) || 0 })) } }, "PATCH");
    setBusy(null);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    setDirty(false); setOk(`Guide saved. Marked scripts were re-added: objective answers re-marked by the key; theory marks kept (use “Mark again” on a script to re-mark its theory with the new guide).${batch.sent_at ? " Scores were sent before: send them again so the report card has the new totals." : ""}`); onSaved();
  }
  async function readGuide() {
    setBusy("read"); setErr(null); setOk(null);
    const fd = new FormData();
    for (const f of files) fd.append("file", await shrink(f));
    if (text.trim()) fd.append("text", text);
    const r = await fetch(`/api/marking/${batch.id}/guide`, { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(null);
    if (!r || !r.ok) { setErr((j as any).error ?? "The connection was cut while reading. A long guide can take a minute or two: refresh the page shortly to see whether it was read, or try again."); return; }
    setGuide((j as any).guide); setDirty(false); setFiles([]); setText("");
    setOk("Read. Check every number, answer and mark below (and fix anything), then save if you change it."); onSaved();
  }
  async function fromExam() {
    setBusy("exam"); setErr(null);
    const r = await send<{ guide: Guide }>(`/api/marking/${batch.id}/guide`, { from: "exam" });
    setBusy(null);
    if (!r.ok) { setErr(r.error ?? "Could not load it."); return; }
    setGuide(r.data.guide); setDirty(false); setOk("Loaded from the exam."); onSaved();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">1. Marking guide <span className="text-sm font-normal text-slate-500">({obj.length} objective, {th.length} theory · total {fmt(total)} marks)</span></h2>
        <div className="flex gap-2">
          {batch.exam_id ? <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => { if (!dirty || confirm("Replace your changes with the exam's guide?")) void fromExam(); }}>{busy === "exam" ? "Loading…" : "Reload from the exam"}</button> : null}
          <button className="btn btn-outline btn-sm" onClick={() => setOpen(o => !o)}>{open ? "Hide upload" : "Upload paper / guide"}</button>
        </div>
      </div>

      {open ? (
        <div className="mt-4 space-y-3 rounded-lg bg-slate-50 p-4">
          <p className="text-sm text-slate-600">Upload the <b>marking guide</b> (and the <b>question paper</b> if the guide has only answers): Word, PDF or photos. Or paste it. The questions, objective key, theory points and marks are read out for you to check.</p>
          <input type="file" multiple accept=".docx,.pdf,.txt,image/*" onChange={e => setFiles(Array.from(e.target.files ?? []))} className="block text-sm" />
          {files.length ? <p className="text-xs text-slate-500">{files.map(f => f.name).join(", ")}</p> : null}
          <textarea className="input min-h-28" value={text} onChange={e => setText(e.target.value)} placeholder={"Or paste the guide, e.g.\nOBJECTIVE\n1. B  2. C  3. A …\nTHEORY\n1a. Define photosynthesis (2 marks): the process by which green plants make food…"} />
          <button className="btn btn-primary" disabled={busy === "read" || (!files.length && !text.trim())} onClick={() => void readGuide()}>
            {busy === "read" ? "Reading… (up to a minute)" : guide.items.length ? "Read and replace the guide" : "Read the guide"}</button>
        </div>
      ) : null}

      {err ? <div className="mt-3"><Alert>{err}</Alert></div> : null}
      {ok ? <div className="mt-3"><Alert tone="green">{ok}</Alert></div> : null}

      {guide.items.length ? (
        <div className="mt-4 space-y-4">
          <GuideTable title="Objective" hint="The key: a letter (e.g. B or B. Abuja), True/False, or a word or number (several right answers with “or”)." items={guide.items} section="objective" edit={edit} remove={remove} />
          <button className="btn btn-ghost btn-sm" onClick={() => add("objective")}>+ Objective question</button>
          <GuideTable title="Theory" hint="What earns the marks. The AI gives credit for the same ideas in the student's own words." items={guide.items} section="theory" edit={edit} remove={remove} />
          <button className="btn btn-ghost btn-sm" onClick={() => add("theory")}>+ Theory question</button>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Theory: answer how many?" hint="For “answer any 4”: type 4 and tick the compulsory questions. Each script then counts its best answers. Empty: all count.">
              <input className="input" type="number" min={1} max={50} value={guide.theory_best ?? ""} onChange={e => { setGuide(g => ({ ...g, theory_best: e.target.value ? Math.max(1, Math.min(50, Math.floor(Number(e.target.value)))) : null })); setDirty(true); }} />
            </Field>
            <Field label="Notes for the marker (optional)" hint="e.g. Accept British or American spelling; units must be shown for full marks.">
              <textarea className="input" value={guide.notes} maxLength={4000} onChange={e => { setGuide(g => ({ ...g, notes: e.target.value })); setDirty(true); }} />
            </Field>
          </div>
          <div className="flex items-center gap-3">
            <button className="btn btn-primary" disabled={!dirty || busy === "save"} onClick={() => void save()}>{busy === "save" ? "Saving…" : dirty ? "Save the guide" : "Saved"}</button>
            <span className="text-sm text-slate-600">Paper total: <b>{fmt(total)}</b> marks</span>
          </div>
        </div>
      ) : !open ? <p className="mt-3 text-sm text-slate-500">No guide yet.</p> : null}
    </section>
  );
}

function GuideTable({ title, hint, items, section, edit, remove }: { title: string; hint: string; items: GuideItem[]; section: "objective" | "theory";
  edit: (i: number, p: Partial<GuideItem>) => void; remove: (i: number) => void }) {
  const rows = items.map((x, i) => ({ x, i })).filter(r => r.x.section === section);
  if (!rows.length) return null;
  const theory = section === "theory";
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-2 text-xs text-slate-500">{hint}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="w-16 py-1">No.</th><th className="py-1">Question</th><th className="py-1">{theory ? "Marking guide" : "Answer"}</th><th className="w-20 py-1">Marks</th>{theory ? <th className="w-24 py-1">Compulsory</th> : null}<th /></tr></thead>
          <tbody>{rows.map(({ x, i }) => (
            <tr key={i} className="border-t border-slate-100 align-top">
              <td className="py-1 pr-2"><input className="input" value={x.n} maxLength={12} onChange={e => edit(i, { n: e.target.value })} aria-label="Number" /></td>
              <td className="py-1 pr-2"><textarea className="input min-h-10 text-xs" value={x.question} maxLength={2000} onChange={e => edit(i, { question: e.target.value })} aria-label="Question" placeholder="(helps match shuffled answers)" /></td>
              <td className="py-1 pr-2">{theory
                ? <textarea className="input min-h-16 text-xs" value={x.answer} maxLength={8000} onChange={e => edit(i, { answer: e.target.value })} aria-label="Marking guide" />
                : <input className={`input ${x.answer.trim() ? "" : "border-amber-400"}`} value={x.answer} maxLength={300} onChange={e => edit(i, { answer: e.target.value })} aria-label="Answer" placeholder="e.g. B" />}</td>
              <td className="py-1 pr-2"><input className="input" type="number" min={0} max={100} step={0.5} value={x.marks} onChange={e => edit(i, { marks: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} aria-label="Marks" /></td>
              {theory ? <td className="py-1 pr-2 text-center"><input type="checkbox" checked={Boolean(x.compulsory)} onChange={e => edit(i, { compulsory: e.target.checked || undefined })} aria-label="Compulsory" /></td> : null}
              <td className="py-1"><button className="btn btn-ghost btn-sm text-rose-600" onClick={() => remove(i)} aria-label="Remove">✕</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 2. The scripts */

/**
 * A photo from any phone camera made ready to mark: the right way up (as the phone held it), no bigger
 * than 2400 px on its longest side (quick to upload, handwriting still sharp), and with dim or washed-out
 * light levels stretched so faint pen shows clearly. PDFs, and anything the browser cannot open, are
 * sent as they are.
 */
async function shrink(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.type === "image/gif") return f;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const ow = bmp.width;
    const { w, h } = fitSize(ow, bmp.height);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const img = g.getImageData(0, 0, w, h);
    const changed = stretchLevels(img.data);
    if (changed) g.putImageData(img, 0, 0);
    // Small, clear photos that needed nothing go as they are.
    if (!changed && w === ow && f.size < 2_500_000 && f.type === "image/jpeg") return f;
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.9));
    return blob ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

type Job = { key: string; label: string; files: File[]; state: "waiting" | "marking" | "done" | "failed"; scriptId?: string; error?: string };

/**
 * Scanning without choosing students: photos from the phone camera (one after another) or several picked at
 * once, then marked together, three at a time. Each photo is one student's script, or all of them are the pages
 * of one script. The name written on each script names it (and links it to the class's student when clear).
 */
function QuickScan({ batch, students, scripts, reload, openScript }: { batch: Batch; students: Student[]; scripts: Script[]; reload: () => void; openScript: (id: string) => void }) {
  const [tray, setTray] = useState<{ id: number; file: File; url: string }[]>([]);
  const [oneStudent, setOneStudent] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const counter = useRef(0);
  const running = jobs.some(j => j.state === "waiting" || j.state === "marking");

  function add(list: FileList | null) {
    if (!list?.length) return;
    setErr(null);
    const room = 40 - tray.length;
    if (list.length > room) setErr("Up to 40 photos at a time: mark these, then scan more.");
    const more = Array.from(list).slice(0, Math.max(0, room)).map(f => ({ id: ++counter.current, file: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : "" }));
    setTray(t => [...t, ...more]);
  }
  function drop(id: number) {
    setTray(t => { const x = t.find(y => y.id === id); if (x?.url) URL.revokeObjectURL(x.url); return t.filter(y => y.id !== id); });
  }
  const patch = (key: string, p: Partial<Job>) => setJobs(js => js.map(j => (j.key === key ? { ...j, ...p } : j)));

  async function run(job: Job) {
    patch(job.key, { state: "marking" });
    const fd = new FormData();
    fd.append("label", job.label);
    for (const f of job.files) fd.append("file", await shrink(f));
    const r = await fetch(`/api/marking/${batch.id}/scripts`, { method: "POST", body: fd }).catch(() => null);
    const j: any = r ? await r.json().catch(() => null) : null;
    if (r?.ok && j?.script?.id) patch(job.key, j.error ? { state: "failed", scriptId: j.script.id, error: `Not marked: ${j.error}` } : { state: "done", scriptId: j.script.id });
    else if ((!r || r.status >= 500) && !j?.error) patch(job.key, { state: "failed", error: "The connection was cut. It may still be marking: look for it in the list below in a minute; if it is not there, scan it again." });
    else patch(job.key, { state: "failed", error: j?.error ?? "Could not upload. Check the internet connection and try again." });
    reload();
  }

  async function start() {
    if (!tray.length) return;
    if (oneStudent && tray.length > 16) { setErr("One script can have up to 16 pages."); return; }
    setErr(null);
    const time = new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const groups = oneStudent ? [tray.map(t => t.file)] : tray.map(t => [t.file]);
    const base = jobs.length;
    const fresh: Job[] = groups.map((files, i) => ({ key: `${Date.now()}-${i}`, label: `Scan ${base + i + 1} (${time})`, files, state: "waiting" }));
    tray.forEach(t => { if (t.url) URL.revokeObjectURL(t.url); });
    setTray([]);
    setJobs(js => [...js, ...fresh]);
    let next = 0;
    const worker = async () => { while (next < fresh.length) await run(fresh[next++]); };
    await Promise.all([worker(), worker(), worker()]);
  }

  const nameOf = (s: Script | undefined, job: Job) =>
    s ? (students.find(st => st.id === s.student_id)?.name ?? s.student_name ?? job.label) : job.label;

  return (
    <div className="mt-4 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-4">
      <h3 className="font-semibold">Scan scripts</h3>
      <p className="mt-1 text-sm text-slate-600">Take a photo of each script with your phone (flat, in good light, the whole page in view), or pick several photos at once, then press <b>Mark</b>. Each one gets its score and a comment. The student&apos;s name is read from the paper.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="btn btn-primary cursor-pointer">📷 Take photo
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => { add(e.target.files); e.target.value = ""; }} />
        </label>
        <label className="btn btn-outline cursor-pointer">Choose photos / PDF
          <input type="file" multiple accept="image/*,application/pdf" className="sr-only" onChange={e => { add(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      <div className="mt-3 space-y-1 text-sm">
        <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={!oneStudent} onChange={() => setOneStudent(false)} />
          <span><b>Each photo is a different student&apos;s script</b> <span className="text-slate-500">(one page each; e.g. 5 photos = 5 students)</span></span></label>
        <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={oneStudent} onChange={() => setOneStudent(true)} />
          <span><b>These photos are the pages of one student&apos;s script</b> <span className="text-slate-500">(in order; then scan the next student)</span></span></label>
      </div>
      {tray.length ? (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            {tray.map((t, i) => (
              <div key={t.id} className="relative h-24 w-20 overflow-hidden rounded border border-slate-300 bg-white">
                {t.url ? <img src={t.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center p-1 text-center text-xs">{t.file.name}</div>}
                <span className="absolute left-0 top-0 bg-black/60 px-1 text-xs text-white">{i + 1}</span>
                <button className="absolute right-0 top-0 bg-white/90 px-1 text-xs text-rose-600" onClick={() => drop(t.id)} aria-label={`Remove photo ${i + 1}`}>✕</button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" onClick={() => void start()}>
              {oneStudent ? `Mark as one script (${tray.length} page${tray.length === 1 ? "" : "s"})` : `Mark ${tray.length} script${tray.length === 1 ? "" : "s"}`}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => { tray.forEach(t => { if (t.url) URL.revokeObjectURL(t.url); }); setTray([]); }}>Clear</button>
          </div>
        </div>
      ) : null}
      {err ? <div className="mt-2"><Alert>{err}</Alert></div> : null}
      {jobs.length ? (
        <div className="mt-4 space-y-2">
          <div className="text-sm font-medium text-slate-700">{running ? "Marking… you can keep scanning." : "Marked:"}</div>
          {[...jobs].reverse().map(job => {
            const s = scripts.find(x => x.id === job.scriptId);
            const marked = s && (s.status === "marked" || s.status === "checked");
            return (
              <div key={job.key} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{nameOf(s, job)}{s && !s.student_id && students.length ? <span className="ml-2 text-xs font-normal text-amber-700">not matched to a student yet</span> : null}</div>
                  {job.state === "waiting" ? <div className="text-sm text-slate-500">Waiting…</div>
                    : job.state === "marking" ? <div className="text-sm text-brand-700">Marking… (up to a minute)</div>
                    : marked ? <>
                      <div className="text-sm"><b className="text-base">{fmt(s.score)}</b> / {fmt(s.max_score)} <span className="text-xs text-slate-500">({s.max_score ? Math.round((Number(s.score) / Number(s.max_score)) * 100) : 0}%)</span></div>
                      {s.result?.overall ? <div className="mt-1 text-sm text-slate-600">{s.result.overall}</div> : null}
                    </>
                    : <div className="text-sm text-rose-600">{job.error ?? s?.error ?? "Not marked."}</div>}
                </div>
                {marked ? <button className="btn btn-outline btn-sm" onClick={() => openScript(s.id)}>Each question’s marks</button> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function ScriptsStep({ data, reload }: { data: Data; reload: () => void }) {
  const { batch, students, scripts } = data;
  const [working, setWorking] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [extra, setExtra] = useState("");
  const [filter, setFilter] = useState<"all" | "todo" | "check" | "done">("all");
  const byStudent = new Map(scripts.filter(s => s.student_id).map(s => [s.student_id!, s]));
  const others = scripts.filter(s => !s.student_id || !students.some(st => st.id === s.student_id));

  async function upload(key: string, target: { student_id?: string; student_name?: string; script_id?: string }, list: FileList | null) {
    if (!list?.length) return;
    setWorking(w => ({ ...w, [key]: "Uploading…" })); setErrs(e => { const n = { ...e }; delete n[key]; return n; });
    const fd = new FormData();
    for (const [k, v] of Object.entries(target)) if (v) fd.append(k, v);
    for (const f of Array.from(list)) fd.append("file", await shrink(f));
    setWorking(w => ({ ...w, [key]: "Marking… (up to a minute)" }));
    const r = await fetch(`/api/marking/${batch.id}/scripts`, { method: "POST", body: fd }).catch(() => null);
    const j: any = r ? await r.json().catch(() => null) : null;
    // A slow connection can be cut off while the server is still marking: keep checking for the result.
    if ((!r || r.status >= 500) && !j?.error && (target.student_id || target.script_id)) {
      setWorking(w => ({ ...w, [key]: "Still marking… (the connection was slow; checking for the result)" }));
      const done = await waitForScript(target);
      setWorking(w => { const n = { ...w }; delete n[key]; return n; });
      if (!done) setErrs(e => ({ ...e, [key]: "The result has not come back yet. Refresh the page in a minute; if it shows “Not marked”, use “Mark again”." }));
      reload();
      return;
    }
    setWorking(w => { const n = { ...w }; delete n[key]; return n; });
    if (!r || !r.ok) setErrs(e => ({ ...e, [key]: j?.error ?? "Could not upload. Check the internet connection and try again." }));
    else if (j?.error) setErrs(e => ({ ...e, [key]: `Uploaded, but not marked: ${j.error} Use “Mark again”.` }));
    reload();
  }
  /** Checks every 5 seconds (for up to 4 minutes) until the script is marked or has failed. */
  async function waitForScript(target: { student_id?: string; script_id?: string }) {
    for (let i = 0; i < 48; i++) {
      await new Promise(res => setTimeout(res, 5000));
      const d: Data | null = await fetch(`/api/marking/${batch.id}`, { cache: "no-store" }).then(x => (x.ok ? x.json() : null)).catch(() => null);
      const s = d?.scripts.find(x => (target.script_id ? x.id === target.script_id : x.student_id === target.student_id));
      if (s && s.status !== "new") return true;
    }
    return false;
  }
  async function remark(key: string, s: Script) {
    setWorking(w => ({ ...w, [key]: "Marking… (up to a minute)" })); setErrs(e => { const n = { ...e }; delete n[key]; return n; });
    const r = await send<{ error?: string }>(`/api/marking/${batch.id}/scripts`, { action: "remark", script_id: s.id });
    setWorking(w => { const n = { ...w }; delete n[key]; return n; });
    if (!r.ok) setErrs(e => ({ ...e, [key]: r.error ?? "Could not mark it." }));
    else if (r.data?.error) setErrs(e => ({ ...e, [key]: r.data.error! }));
    reload();
  }

  const stateOf = (s: Script | undefined) => !s ? "todo" : s.status === "checked" ? "done" : s.status === "marked" ? "check" : "todo";
  const shown = students.filter(st => filter === "all" || stateOf(byStudent.get(st.id)) === filter);
  const count = { todo: students.filter(st => stateOf(byStudent.get(st.id)) === "todo").length, check: scripts.filter(s => s.status === "marked").length, done: scripts.filter(s => s.status === "checked").length };
  const opened = scripts.find(s => s.id === openId) ?? null;

  const row = (key: string, name: string, sub: string | null, s: Script | undefined, target: { student_id?: string; student_name?: string; script_id?: string }) => (
    <tr key={key} className="border-t border-slate-100">
      <td className="px-3 py-2"><div className="font-medium">{name}</div>{sub ? <div className="text-xs text-slate-500">{sub}</div> : null}</td>
      <td className="px-3 py-2">{working[key] ? <span className="text-sm text-brand-700">{working[key]}</span>
        : !s ? <span className="text-slate-400">Not scanned</span>
        : s.status === "failed" ? <Badge tone="red">Not marked</Badge>
        : s.status === "new" ? <Badge tone="slate">Waiting</Badge>
        : <span><b>{fmt(s.score)}</b> / {fmt(s.max_score)} <span className="text-xs text-slate-500">({s.max_score ? Math.round((Number(s.score) / Number(s.max_score)) * 100) : 0}%)</span> {s.status === "checked" ? <Badge tone="green">Checked</Badge> : <Badge tone="amber">To check</Badge>}</span>}
        {s?.result?.overall && (s.status === "marked" || s.status === "checked") && !working[key] ? <div className="mt-1 max-w-xl text-xs text-slate-500">{s.result.overall}</div> : null}
        {errs[key] || (s?.status === "failed" && s.error) ?<div className="mt-1 text-xs text-rose-600">{errs[key] ?? s?.error}</div> : null}
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        {s && (s.status === "marked" || s.status === "checked") ? <button className="btn btn-primary btn-sm" onClick={() => setOpenId(s.id)}>{s.status === "checked" ? "View" : "Check"}</button> : null}{" "}
        {s && s.pages > 0 && (s.status === "failed" || s.status === "new") ? <button className="btn btn-outline btn-sm" disabled={!!working[key]} onClick={() => void remark(key, s)}>Mark again</button> : null}{" "}
        <label className={`btn btn-outline btn-sm cursor-pointer ${working[key] ? "pointer-events-none opacity-50" : ""}`} title="Photos of every page (or one PDF). On a phone this opens the camera.">
          {s ? "Rescan" : "Scan / upload"}
          <input type="file" multiple accept="image/*,application/pdf" className="sr-only" onChange={e => { const fl = e.target.files; void upload(key, s ? { script_id: s.id } : target, fl); e.target.value = ""; }} />
        </label>
      </td>
    </tr>
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">2. Scripts</h2>
        <div className="flex flex-wrap gap-1 text-sm">
          {([["all", `All (${students.length + others.length})`], ["todo", `Not marked (${count.todo})`], ["check", `To check (${count.check})`], ["done", `Checked (${count.done})`]] as const).map(([k, l]) => (
            <button key={k} className={`btn btn-sm ${filter === k ? "btn-primary" : "btn-outline"}`} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>
      <QuickScan batch={batch} students={students} scripts={scripts} reload={reload} openScript={setOpenId} />
      <p className="mt-4 text-sm text-slate-600">All scripts{students.length ? " (or scan a particular student's script from their row)" : ""}. Open a marked script to see each question&apos;s mark, why, and what was expected, and correct anything.</p>
      {!students.length && batch.class_group_id ? <p className="mt-1 text-sm text-amber-700">No students in this class.</p> : null}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>
            {shown.map(st => row(st.id, st.name, st.admission_no, byStudent.get(st.id), { student_id: st.id }))}
            {filter === "all" ? others.map(s => row(s.id, s.student_name || "Unnamed script", s.student_id ? "No longer in this class" : "Not linked to a student (link it when checking)", s, { script_id: s.id })) : null}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <input className="input max-w-xs" value={extra} onChange={e => setExtra(e.target.value)} placeholder="A student not in the list: their name" maxLength={160} />
        <label className={`btn btn-outline btn-sm cursor-pointer ${!extra.trim() ? "pointer-events-none opacity-50" : ""}`}>Scan / upload
          <input type="file" multiple accept="image/*,application/pdf" className="sr-only" disabled={!extra.trim()} onChange={e => { const fl = e.target.files; void upload(`new:${extra}`, { student_name: extra.trim() }, fl).then(() => setExtra("")); e.target.value = ""; }} />
        </label>
        {working[`new:${extra}`] ? <span className="text-sm text-brand-700">{working[`new:${extra}`]}</span> : null}
        {errs[`new:${extra}`] ? <span className="text-xs text-rose-600">{errs[`new:${extra}`]}</span> : null}
      </div>
      {opened ? <ScriptModal batch={batch} script={opened} students={students} scripts={scripts} onClose={() => setOpenId(null)}
        onSaved={(next) => { reload(); if (next) setOpenId(next); else setOpenId(null); }} /> : null}
    </section>
  );
}

/* ---------------------------------------------------------------- checking one script */

function ScriptModal({ batch, script, students, scripts, onClose, onSaved }: { batch: Batch; script: Script; students: Student[]; scripts: Script[];
  onClose: () => void; onSaved: (nextId: string | null) => void }) {
  const [items, setItems] = useState<ScriptItem[]>(script.result?.items ?? []);
  const [overall, setOverall] = useState(script.result?.overall ?? "");
  const [studentId, setStudentId] = useState(script.student_id ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const touched = useRef(new Set<string>());
  // Only when this script itself changes (another script finishing in the background must not wipe unsaved changes).
  useEffect(() => {
    setItems(script.result?.items ?? []); setOverall(script.result?.overall ?? ""); setStudentId(script.student_id ?? "");
    touched.current.clear(); setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script.id, script.updated_at]);
  useEffect(() => { setPage(0); }, [script.id]);
  const name = students.find(s => s.id === script.student_id)?.name ?? script.student_name ?? "Script";
  const keyOf = (i: ScriptItem) => `${i.section}:${i.n}`;
  const guideOf = (i: ScriptItem) => batch.guide.items.find(g => g.section === i.section && g.n === i.n);
  const set = (k: string, patch: Partial<ScriptItem>) => { touched.current.add(k); setItems(xs => xs.map(x => (keyOf(x) === k ? { ...x, ...patch } : x))); };
  // The total as it will be saved (objective re-marked on the server by the key; theory as entered).
  const preview = items.filter(i => !i.not_counted).reduce((s, i) => s + (Number(i.score) || 0), 0);
  const unchecked = scripts.filter(s => s.status === "marked" && s.id !== script.id);

  async function save(checked: boolean) {
    setBusy(checked ? "check" : "save"); setErr(null);
    // Objective: only the (corrected) answer; the server marks it by the key and writes the reason.
    const edits = items.map(i => i.section === "objective"
      ? { n: i.n, section: i.section, student_answer: (i.student_answer ?? "").slice(0, 1500) }
      : { n: i.n, section: i.section, score: Number(i.score) || 0, why: (i.why ?? "").slice(0, 600), should_have: (i.should_have ?? "").slice(0, 1200) });
    const body: Record<string, unknown> = { action: "save", script_id: script.id, checked, overall: overall.slice(0, 1200), items: edits };
    if (studentId !== (script.student_id ?? "")) body.student_id = studentId || null;
    const r = await send(`/api/marking/${batch.id}/scripts`, body);
    setBusy(null);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    onSaved(checked ? unchecked[0]?.id ?? null : script.id);
  }
  async function remarkNow() {
    if (!confirm("Mark this script again from its pages? Your changes to its marks are replaced.")) return;
    setBusy("remark"); setErr(null);
    const r = await send<{ error?: string }>(`/api/marking/${batch.id}/scripts`, { action: "remark", script_id: script.id });
    setBusy(null);
    if (!r.ok) { setErr(r.error ?? "Could not mark it."); return; }
    if (r.data?.error) { setErr(r.data.error); return; }
    onSaved(script.id);
  }
  async function del() {
    if (!confirm("Delete this script and its scanned pages?")) return;
    const r = await send(`/api/marking/${batch.id}/scripts?script_id=${script.id}`, undefined, "DELETE");
    if (!r.ok) { setErr(r.error ?? "Could not delete."); return; }
    onSaved(null);
  }

  return (
    <Modal open onClose={onClose} title={`${name}: ${fmt(script.score)} / ${fmt(script.max_score)}`} wide>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          {script.pages ? (
            <>
              <div className="mb-2 flex flex-wrap gap-1">{Array.from({ length: script.pages }, (_, i) => (
                <button key={i} className={`btn btn-sm ${page === i ? "btn-primary" : "btn-outline"}`} onClick={() => setPage(i)}>Page {i + 1}</button>))}</div>
              <a href={`/api/marking/${batch.id}/page?script=${script.id}&i=${page}`} target="_blank" rel="noreferrer" title="Open full size">
                <object data={`/api/marking/${batch.id}/page?script=${script.id}&i=${page}`} className="h-[70vh] w-full rounded border border-slate-200 bg-slate-50" aria-label={`Page ${page + 1}`}>
                  <img src={`/api/marking/${batch.id}/page?script=${script.id}&i=${page}`} alt={`Page ${page + 1}`} className="w-full rounded border border-slate-200" />
                </object>
              </a>
            </>
          ) : <p className="text-sm text-slate-500">No pages.</p>}
          {!script.student_id || !students.some(s => s.id === script.student_id) ? (
            <Field label="Student" hint={script.student_name ? `Written on the script: ${script.student_name}` : undefined}>
              <select className="input" value={studentId} onChange={e => setStudentId(e.target.value)}>
                <option value="">Not linked (scores are not sent)</option>
                {students.filter(s => s.id === studentId || !scripts.some(x => x.student_id === s.id)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          ) : null}
        </div>
        <div className="space-y-3">
          {script.result?.unreadable?.length ? <Alert tone="amber">Not clearly readable: {script.result.unreadable.join(", ")}. Check these against the page.</Alert> : null}
          <div className="max-h-[62vh] overflow-y-auto pr-1">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Q</th><th className="py-1">Answer and marks</th><th className="w-28 py-1">Score</th></tr></thead>
              <tbody>{items.map(i => {
                const k = keyOf(i), g = guideOf(i);
                const wrong = i.score < i.max;
                return (
                  <tr key={k} className={`border-t border-slate-100 align-top ${i.not_counted ? "opacity-50" : ""}`}>
                    <td className="py-2 pr-2 font-semibold whitespace-nowrap">{i.section === "objective" ? "Obj" : "Th"} {i.n}</td>
                    <td className="py-2 pr-2">
                      {i.section === "objective" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500">Student:</span>
                          <input className="input w-20 py-0.5" value={i.student_answer} maxLength={200} onChange={e => set(k, { student_answer: e.target.value })} aria-label="Student's answer" />
                          <span className="text-xs text-slate-500">Key: <b>{g?.answer || "—"}</b></span>
                          {touched.current.has(k) ? <span className="text-xs text-slate-400">(re-marked on save)</span> : null}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="whitespace-pre-line text-xs text-slate-700"><span className="text-slate-500">Student wrote:</span> {i.found ? i.student_answer || "(see the page)" : <i>Not attempted</i>}</p>
                          <textarea className="input min-h-10 text-xs" value={i.why} maxLength={600} onChange={e => set(k, { why: e.target.value })} aria-label="Why" />
                          {wrong ? <textarea className="input min-h-10 text-xs" value={i.should_have} maxLength={1200} onChange={e => set(k, { should_have: e.target.value })} aria-label="What they should have written" placeholder="What they should have written" /> : null}
                          {i.not_counted ? <p className="text-xs text-amber-700">Not counted: only the best {batch.guide.theory_best} theory answers count.</p> : null}
                        </div>
                      )}
                      {i.section === "objective" && wrong && i.why ? <p className="mt-1 text-xs text-slate-500">{i.why}</p> : null}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {i.section === "theory"
                        ? <span className="flex items-center gap-1"><input className="input w-16 py-0.5" type="number" min={0} max={i.max} step={0.5} value={i.score} onChange={e => set(k, { score: Math.max(0, Math.min(i.max, Number(e.target.value) || 0)) })} aria-label="Score" /> / {fmt(i.max)}</span>
                        : <span className={i.score > 0 ? "text-emerald-700" : "text-rose-600"}>{fmt(i.score)} / {fmt(i.max)}</span>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <Field label="Comment for the student"><textarea className="input" value={overall} maxLength={1200} onChange={e => setOverall(e.target.value)} /></Field>
          {err ? <Alert>{err}</Alert> : null}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm">Total now about <b>{fmt(preview)}</b> / {fmt(script.max_score)}<span className="text-xs text-slate-500"> (worked out exactly on save)</span></span>
            <button className="btn btn-ghost btn-sm text-rose-600" onClick={() => void del()}>Delete</button>
            <button className="btn btn-outline btn-sm" disabled={!!busy || !script.pages} title="Mark this script again from its pages with the current guide (your changes to it are replaced)" onClick={() => void remarkNow()}>{busy === "remark" ? "Marking…" : "Mark again"}</button>
            <button className="btn btn-outline" disabled={!!busy} onClick={() => void save(false)}>{busy === "save" ? "Saving…" : "Save"}</button>
            <button className="btn btn-success" disabled={!!busy} onClick={() => void save(true)}>{busy === "check" ? "Saving…" : unchecked.length ? "Checked: next script" : "Checked"}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- 3. Send */

function SendStep({ data, reload }: { data: Data; reload: () => void }) {
  const { batch, scripts, students } = data;
  const [toResults, setToResults] = useState(true);
  const [toParents, setToParents] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const checked = scripts.filter(s => s.status === "checked");
  const linked = checked.filter(s => s.student_id);
  const nameOf = (s: Script) => students.find(x => x.id === s.student_id)?.name ?? s.student_name ?? "Unnamed";
  const ready = batch.class_group_id && batch.subject_id && batch.term_id && batch.component_id;

  async function go() {
    if (!confirm(`Send ${linked.length} checked score(s)${toResults ? " to the report card" : ""}${toParents ? " and tell the parents" : ""}?`)) return;
    setBusy(true); setMsg(null);
    const r = await send<{ pushed: number; parents: number; not_checked: number; no_student: number }>(`/api/marking/${batch.id}/send`, { to_results: toResults, to_parents: toParents });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error ?? "Could not send." }); return; }
    const d = r.data;
    setMsg({ ok: true, text: `Sent: ${d.pushed} score(s) to the report card${toParents ? `, ${d.parents} message(s) to parents` : ""}.${d.not_checked ? ` ${d.not_checked} script(s) not checked yet were left out.` : ""}${d.no_student ? ` ${d.no_student} checked script(s) not linked to a student were left out.` : ""}` });
    reload();
  }
  function csv() {
    const rows = [["Student", "Score", "Out of", "Percent", "Status", ...batch.guide.items.map(g => `${g.section === "objective" ? "Obj" : "Th"} ${g.n}`)]];
    for (const s of scripts) {
      const by = new Map((s.result?.items ?? []).map(i => [`${i.section}:${i.n}`, i]));
      rows.push([nameOf(s), fmt(s.score), fmt(s.max_score), s.max_score ? String(Math.round((Number(s.score) / Number(s.max_score)) * 100)) : "", s.status,
        ...batch.guide.items.map(g => { const i = by.get(`${g.section}:${g.n}`); return i ? (i.not_counted ? `(${fmt(i.score)})` : fmt(i.score)) : ""; })]);
    }
    const text = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" }));
    a.download = `${batch.title.replace(/[^\w -]+/g, "").slice(0, 60) || "marking"} - scores.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-semibold">3. Send the scores</h2>
      <p className="mt-1 text-sm text-slate-600">{checked.length} of {scripts.length} script(s) checked. Only checked scripts linked to a student are sent. Each score goes in as its share of the report-card part (e.g. 34/50 into an exam part out of 60 = 40.8).</p>
      {!ready ? <div className="mt-3"><Alert tone="amber">To send to the report card, set the class, subject, term and report-card part in <b>Settings</b>.</Alert></div> : null}
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={toResults} onChange={e => setToResults(e.target.checked)} /> Report card (term score sheet)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={toParents} onChange={e => setToParents(e.target.checked)} /> Tell the parents (score and percentage)</label>
      </div>
      {msg ? <div className="mt-3"><Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert></div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy || !linked.length || (!toResults && !toParents) || (toResults && !ready)} onClick={() => void go()}>{busy ? "Sending…" : `Send ${linked.length} score(s)`}</button>
        <button className="btn btn-outline" onClick={csv}>Download scores (Excel / CSV)</button>
        {batch.sent_at ? <span className="self-center text-xs text-slate-500">Last sent {fmtDate(batch.sent_at, true)}</span> : null}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- settings */

function SettingsModal({ open, batch, onClose, onSaved }: { open: boolean; batch: Batch; onClose: () => void; onSaved: () => void }) {
  const { data: structure } = useApi<{ class_groups: { id: string; name: string }[]; subjects: { id: string; name: string }[] }>(open ? "/api/school/structure" : null, [open]);
  const { data: sessions } = useApi<{ id: string; name: string; terms: { id: string; name: string }[] }[]>(open ? "/api/school/academic" : null, [open]);
  const [f, setF] = useState({ title: batch.title, class_group_id: batch.class_group_id ?? "", subject_id: batch.subject_id ?? "", term_id: batch.term_id ?? "", component_id: batch.component_id ?? "", strictness: batch.strictness });
  useEffect(() => { if (open) setF({ title: batch.title, class_group_id: batch.class_group_id ?? "", subject_id: batch.subject_id ?? "", term_id: batch.term_id ?? "", component_id: batch.component_id ?? "", strictness: batch.strictness }); }, [open, batch]);
  const { data: parts } = usePartsFor(f.class_group_id, f.subject_id);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const r = await send(`/api/marking/${batch.id}`, { title: f.title.trim(), strictness: f.strictness, class_group_id: f.class_group_id || null, subject_id: f.subject_id || null, term_id: f.term_id || null, component_id: f.component_id || null }, "PATCH");
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    onSaved();
  }
  return (
    <Modal open={open} onClose={onClose} title="Settings">
      <form onSubmit={save} className="space-y-3">
        <Field label="Title"><input className="input" value={f.title} onChange={e => set("title", e.target.value)} required maxLength={160} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Class"><select className="input" value={f.class_group_id} onChange={e => set("class_group_id", e.target.value)}><option value="">—</option>{(structure?.class_groups ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field label="Subject"><select className="input" value={f.subject_id} onChange={e => set("subject_id", e.target.value)}><option value="">—</option>{(structure?.subjects ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field label="Term (for the report card)"><select className="input" value={f.term_id} onChange={e => set("term_id", e.target.value)}><option value="">—</option>{(sessions ?? []).flatMap(se => se.terms.map(t => <option key={t.id} value={t.id}>{t.name} {se.name}</option>))}</select></Field>
          <Field label="Counts as (report-card part)"><select className="input" value={f.component_id} onChange={e => set("component_id", e.target.value)}><option value="">—</option>{parts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        </div>
        <Field label="How strictly to mark theory" hint="Applies to scripts marked from now on (use “Rescan” or “Mark again” to re-mark one).">
          <select className="input" value={f.strictness} onChange={e => set("strictness", e.target.value)}>{STRICTNESS.map(s => <option key={s.id} value={s.id}>{s.label}: {s.hint}</option>)}</select>
        </Field>
        {err ? <Alert>{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
      </form>
    </Modal>
  );
}

