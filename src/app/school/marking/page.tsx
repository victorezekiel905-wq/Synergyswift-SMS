"use client";
/**
 * Script marking: pen-and-paper scripts marked by AI against the marking guide. Each batch is one paper
 * for one class: the guide (from an exam in the system, or the uploaded question paper / marking guide),
 * then each student's scanned script, checked by the teacher, then the scores to the report card.
 */
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Page, PageHeader, useApi, Loading, Empty, Alert, Badge, Field, Modal, send, fmtDate } from "@/components/ui";
import { STRICTNESS } from "@/lib/marking/marking";
import { usePartsFor } from "@/components/marking/parts";

type BatchRow = { id: string; title: string; exam_id: string | null; class_name: string | null; subject: string | null; strictness: string;
  created_at: string; sent_at: string | null; scripts: number; marked: number; checked: number };

export default function MarkingPage() {
  const { data, error, loading, reload } = useApi<{ batches: BatchRow[] }>("/api/marking");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  async function remove(b: BatchRow) {
    if (!confirm(`Delete "${b.title}" and its ${b.scripts} scanned script(s)? Scores already sent to report cards stay there.`)) return;
    setBusy(b.id);
    const r = await send(`/api/marking/${b.id}`, undefined, "DELETE");
    setBusy(null);
    if (r.ok) reload(); else alert(r.error ?? "Could not delete.");
  }
  return (
    <Page>
      <PageHeader eyebrow="Pen-and-paper exams and tests" title="Script marking"
        subtitle="Upload the marking guide, then scan the scripts with your phone (several at once). Each script gets its score and a comment, with every question's mark, why, and what the student should have written. Objective and theory, marked fairly, even when answers are out of order. Choosing a class is optional."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}>New marking</button>} />
      {loading && !data ? <Loading /> : error ? <Alert>{error}</Alert> : !data?.batches.length ? (
        <Empty>No marking yet. Choose <b>New marking</b>, upload the marking guide, and start scanning.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Paper</th><th className="px-4 py-2">Class</th><th className="px-4 py-2">Scripts</th><th className="px-4 py-2">Checked</th><th className="px-4 py-2">Report card</th><th className="px-4 py-2" /></tr>
            </thead>
            <tbody>
              {data.batches.map(b => (
                <tr key={b.id} className="border-t border-slate-100">
                  <td className="px-4 py-2"><Link href={`/school/marking/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.title}</Link>
                    <div className="text-xs text-slate-500">{b.subject ?? "No subject"} · {fmtDate(b.created_at)}{b.exam_id ? " · from an exam in the system" : ""}</div></td>
                  <td className="px-4 py-2">{b.class_name ?? "—"}</td>
                  <td className="px-4 py-2">{b.marked} marked of {b.scripts}</td>
                  <td className="px-4 py-2">{b.checked ? <Badge tone={b.checked === b.scripts ? "green" : "amber"}>{b.checked} of {b.scripts}</Badge> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-2">{b.sent_at ? <Badge tone="green">Sent {fmtDate(b.sent_at)}</Badge> : <span className="text-slate-400">Not yet</span>}</td>
                  <td className="px-4 py-2 text-right">
                    <Link href={`/school/marking/${b.id}`} className="btn btn-outline btn-sm">Open</Link>{" "}
                    <button className="btn btn-ghost btn-sm text-rose-600" disabled={busy === b.id} onClick={() => void remove(b)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <NewBatch open={open} onClose={() => setOpen(false)} />
    </Page>
  );
}

function NewBatch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { data: structure } = useApi<{ class_groups: { id: string; name: string }[]; subjects: { id: string; name: string }[] }>(open ? "/api/school/structure" : null, [open]);
  const { data: sessions } = useApi<{ id: string; name: string; terms: { id: string; name: string }[] }[]>(open ? "/api/school/academic" : null, [open]);
  const { data: exams } = useApi<{ id: string; title: string; class_groups: { name: string } | null; subjects: { name: string } | null }[]>(open ? "/api/exams" : null, [open]);
  const [f, setF] = useState({ title: "", exam_id: "", class_group_id: "", subject_id: "", term_id: "", component_id: "", strictness: "lenient" });
  const { data: parts } = usePartsFor(f.class_group_id, f.subject_id);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v || null]));
    const title = f.title.trim() || (exams ?? []).find(x => x.id === f.exam_id)?.title || `Marking ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
    const r = await send<{ id: string }>("/api/marking", { ...body, title });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not create it."); return; }
    router.push(`/school/marking/${r.data.id}`);
  }
  return (
    <Modal open={open} onClose={onClose} title="New marking">
      <form onSubmit={create} className="space-y-3">
        {Array.isArray(exams) && exams.length ? (
          <Field label="Is the paper set as an exam in Synergy Swift?" hint="Its questions, objective key and theory guides become the marking guide. Otherwise you upload the paper and guide next.">
            <select className="input" value={f.exam_id} onChange={e => set("exam_id", e.target.value)}>
              <option value="">No: paper only (I will upload the question paper and marking guide)</option>
              {exams.map(x => <option key={x.id} value={x.id}>{x.title}{x.subjects?.name ? ` · ${x.subjects.name}` : ""}{x.class_groups?.name ? ` · ${x.class_groups.name}` : ""}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Title (optional)"><input className="input" value={f.title} onChange={e => set("title", e.target.value)} placeholder="e.g. JSS2 Basic Science test" maxLength={160} /></Field>
        <details className="rounded-lg border border-slate-200 p-3" open={!!f.exam_id}>
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Class and report card (optional)</summary>
        <p className="mt-1 text-xs text-slate-500">Leave these out to just mark scripts. With a class, each scanned script is matched to the student by the name written on it, and the scores can go to the report card.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Class" hint="Its students are listed, and scripts matched to them by name"><select className="input" value={f.class_group_id} onChange={e => set("class_group_id", e.target.value)}>
            <option value="">{f.exam_id ? "As on the exam" : "Choose…"}</option>{(structure?.class_groups ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field label="Subject"><select className="input" value={f.subject_id} onChange={e => set("subject_id", e.target.value)}>
            <option value="">{f.exam_id ? "As on the exam" : "Choose…"}</option>{(structure?.subjects ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field label="Term (for the report card)"><select className="input" value={f.term_id} onChange={e => set("term_id", e.target.value)}>
            <option value="">{f.exam_id ? "As on the exam" : "Choose later"}</option>{(sessions ?? []).flatMap(se => se.terms.map(t => <option key={t.id} value={t.id}>{t.name} {se.name}</option>))}</select></Field>
          <Field label="Counts as (report-card part)"><select className="input" value={f.component_id} onChange={e => set("component_id", e.target.value)}>
            <option value="">{f.exam_id ? "As on the exam" : "Choose later"}</option>{parts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        </div>
        </details>
        <Field label="How strictly to mark theory">
          <div className="space-y-1">{STRICTNESS.map(s => (
            <label key={s.id} className="flex items-start gap-2 text-sm"><input type="radio" name="strict" checked={f.strictness === s.id} onChange={() => set("strictness", s.id)} className="mt-1" />
              <span><b>{s.label}</b> <span className="text-slate-500">{s.hint}</span></span></label>
          ))}</div>
        </Field>
        {err ? <Alert>{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create"}</button></div>
      </form>
    </Modal>
  );
}
