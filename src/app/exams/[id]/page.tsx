"use client";
import { Fragment, useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import { useApi, send, Page, PageHeader, Tabs, Alert, Empty, Modal, Field, Badge, statusTone, fmtTime, fmtDate, Loading } from "@/components/ui";
import QuestionEditor, { blankQuestion, TYPE_LABELS, TYPE_GROUPS, type EditorQuestion, type QType } from "@/components/exams/QuestionEditor";
import QuestionView from "@/components/exams/QuestionView";
import { EXAM_TOOLS, TOOL_PRESETS, examTools } from "@/lib/exams/tools";
import BankBrowser, { DIFFICULTIES, BLOOMS, EXAM_BODIES } from "@/components/exams/BankBrowser";
import PaperImport from "@/components/exams/PaperImport";
import AttachAnswers from "@/components/exams/AttachAnswers";

type Exam = {
  id: string; title: string; instructions: string | null; status: string; duration_minutes: number; opens_at: string | null; closes_at: string | null;
  access_code: string; class_group_id: string | null; subject_id: string | null; term_id: string | null; component_id: string | null; results_released: boolean; results_to_parents?: boolean; results_sent_at?: string | null;
  settings: Record<string, any>;
};
type Question = EditorQuestion & { id: string; position: number; topic?: string | null; difficulty?: string | null; bloom?: string | null; bank_question_id?: string | null };
type Tab = "questions" | "settings" | "monitor" | "marking" | "analysis";

export default function ExamWorkspace(props: { params: Promise<{ id: string }> }) {
  const params = use(props.params);
  const { data, error, reload } = useApi<{ exam: Exam; questions: Question[] }>(`/api/exams/${params.id}`);
  const [tab, setTab] = useState<Tab>("questions");
  if (error) return <Page><Alert>{error}</Alert></Page>;
  if (!data) return <Page><Loading /></Page>;
  const { exam, questions } = data;
  const total = questions.reduce((a, q) => a + Number(q.points), 0);
  return (
    <Page wide>
      <Link href="/exams" className="text-sm text-brand-700 hover:underline">← Exams</Link>
      <PageHeader title={exam.title} subtitle={`${questions.length} questions · ${total} marks · ${exam.duration_minutes} minutes · code ${exam.access_code}`}
        actions={<><Badge tone={statusTone(exam.status)}>{exam.status}</Badge>{exam.results_released && <Badge tone="violet">results released</Badge>}</>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "questions", label: "Questions" }, { id: "settings", label: "Settings & publish" }, { id: "monitor", label: "Live monitor" }, { id: "marking", label: "Marking & results" }, { id: "analysis", label: "Item analysis" }]} />
      {tab === "questions" && <Questions exam={exam} questions={questions} reload={reload} />}
      {tab === "settings" && <Settings exam={exam} questions={questions} reload={reload} />}
      {tab === "monitor" && <Monitor examId={exam.id} />}
      {tab === "marking" && <Marking exam={exam} reload={reload} />}
      {tab === "analysis" && <Analysis examId={exam.id} />}
    </Page>
  );
}

/* ---------- Questions ---------- */
function Questions({ exam, questions, reload }: { exam: Exam; questions: Question[]; reload: () => void }) {
  const [editing, setEditing] = useState<EditorQuestion | null>(null);
  const [preview, setPreview] = useState<Question | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [bank, setBank] = useState(false);
  const [importing, setImporting] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const locked = exam.status !== "draft";
  async function toBank(ids: string[]) {
    const r = await send<{ saved: number }>(`/api/exams/${exam.id}/bank`, { action: "to_bank", question_ids: ids });
    setMsg(r.ok ? `Saved ${r.data.saved} question${r.data.saved === 1 ? "" : "s"} to the question bank.` : r.error);
  }
  async function save(q: EditorQuestion) {
    const r = await send<{ changed?: number; pushed_scores_outdated?: boolean }>(`/api/exams/${exam.id}`, q);
    if (!r.ok) return r.error;
    // A corrected key re-marks the scripts already handed in; say so, and what to do about report cards.
    if (r.data?.changed) setMsg(`Saved. ${r.data.changed} student score${r.data.changed === 1 ? " was" : "s were"} re-marked with the new answer.${r.data.pushed_scores_outdated ? " Use \"Release and push to report cards\" under Marking again to update the score sheet." : ""}`);
    setEditing(null); reload(); return null;
  }
  async function remove(q: Question) {
    if (!confirm("Delete this question?")) return;
    const r = await fetch(`/api/exams/${exam.id}/questions/${q.id}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(j.error ?? "failed");
    reload();
  }
  async function move(i: number, d: number) {
    const order = questions.map(q => q.id);
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    await send(`/api/exams/${exam.id}`, { order }, "PUT");
    reload();
  }
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_280px]">
      <div className="space-y-3">
        {locked && <Alert tone="amber">This exam is {exam.status}. You can still fix typos, but adding or removing questions after students start is blocked.</Alert>}
        {msg && <Alert tone={msg.startsWith("Saved") || msg.startsWith("Added") ? "green" : "red"}>{msg}</Alert>}
        {!questions.length && <Empty>No questions yet. Pick a question type on the right, or add questions from the bank.</Empty>}
        {questions.map((q, i) => (
          <div key={q.id} className="card p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
              <Badge>{TYPE_LABELS[q.type]}</Badge>
              {q.section && <Badge tone="violet">{q.section}</Badge>}
              {q.topic && <Badge tone="blue">{q.topic}</Badge>}
              {q.difficulty && <Badge>{q.difficulty}</Badge>}
              <span className="text-sm text-slate-500">{q.points} marks</span>
              <div className="ml-auto flex gap-1">
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setPreview(q)}>Preview</button>
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(q)}>Edit</button>
                {!q.bank_question_id && <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => toBank([q.id])}>To bank</button>}
                <button className="btn btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => remove(q)}>Delete</button>
              </div>
            </div>
            <p className="line-clamp-3 whitespace-pre-wrap text-sm">{q.prompt}</p>
          </div>
        ))}
      </div>
      <aside className="card h-fit p-4">
        <button className="btn btn-primary mb-2 w-full" disabled={locked} onClick={() => setBank(true)}>Add from question bank</button>
        <button className="btn btn-outline mb-2 w-full" disabled={locked} onClick={() => setImporting(true)}>Paste or import questions</button>
        {/* Answers can be attached at any time: after publishing, handed-in scripts are marked again. */}
        <button className="btn btn-outline mb-2 w-full" disabled={!questions.length} onClick={() => setAttaching(true)}>Paste or upload the answers</button>
        {questions.some(q => !q.bank_question_id) && <button className="btn btn-ghost mb-3 w-full text-xs" onClick={() => toBank(questions.filter(q => !q.bank_question_id).map(q => q.id))}>Save all new questions to the bank</button>}
        <p className="mb-2 text-sm font-semibold">Or write a new question</p>
        <div className="space-y-3">
          {TYPE_GROUPS.map(g => (
            <div key={g.label}>
              <p className="mb-1 text-[11px] font-medium text-slate-500">{g.label}</p>
              <div className="grid gap-1">
                {g.types.map(t => (
                  <button key={t} className="btn btn-ghost justify-start border border-slate-200 text-left text-xs" onClick={() => setEditing(blankQuestion(t))}>{TYPE_LABELS[t]}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </aside>
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? "Edit question" : "New question"} wide>
        {editing && <QuestionEditor key={editing.id ?? editing.type} initial={editing} onSave={save} onCancel={() => setEditing(null)} />}
      </Modal>
      <Modal open={importing} onClose={() => setImporting(false)} title="Paste or import questions" wide>
        {importing && <PaperImport examId={exam.id} onDone={(added, unfinished) => { setImporting(false); setMsg(`Added ${added} question${added === 1 ? "" : "s"}.${unfinished ? ` ${unfinished} still need an answer or a picture: look for them before publishing.` : ""}`); reload(); }} />}
      </Modal>
      <Modal open={attaching} onClose={() => setAttaching(false)} title="Paste or upload the answers" wide>
        {attaching && <AttachAnswers examId={exam.id} onDone={text => { setAttaching(false); setMsg(text); reload(); }} />}
      </Modal>
      <Modal open={bank} onClose={() => setBank(false)} title="Add from the question bank" wide>
        {bank && <AddFromBank exam={exam} onDone={(text) => { setBank(false); setMsg(text); reload(); }} />}
      </Modal>
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title="Student preview" wide>
        {preview && <PreviewQuestion q={preview} />}
      </Modal>
    </div>
  );
}

function AddFromBank({ exam, onDone }: { exam: Exam; onDone: (msg: string) => void }) {
  const { data: structure } = useApi<{ subjects: { id: string; name: string }[] }>("/api/school/structure");
  const [mode, setMode] = useState<"pick" | "random">("pick");
  const [section, setSection] = useState("");
  const [r, setR] = useState({ topic: "", difficulty: "", bloom: "", exam_body: "", exam_year: "", count: "10", per_student: "" });
  const [err, setErr] = useState<string | null>(null);
  const subjects = structure?.subjects ?? [];
  async function random() {
    setErr(null);
    const res = await send<{ added: number; requested: number }>(`/api/exams/${exam.id}/bank`, {
      action: "random", count: Number(r.count), section: section || null, per_student: r.per_student ? Number(r.per_student) : null,
      filters: { subject_id: exam.subject_id || null, topic: r.topic || null, difficulty: r.difficulty || null, bloom: r.bloom || null, exam_body: r.exam_body || null, exam_year: r.exam_year ? Number(r.exam_year) : null }
    });
    if (!res.ok) return setErr(res.error);
    onDone(`Added ${res.data.added} of ${res.data.requested} questions from the bank.${r.per_student && section ? ` Each student gets ${r.per_student} of them.` : ""}`);
  }
  return (
    <div className="space-y-3">
      <Tabs value={mode} onChange={setMode} tabs={[{ id: "pick", label: "Choose questions" }, { id: "random", label: "Random selection" }]} />
      <Field label="Put them in section (optional)" hint="Sections group questions on the paper. A section can also be a pool that gives each student a different random set.">
        <input className="input max-w-xs" value={section} onChange={e => setSection(e.target.value)} placeholder="Section A" />
      </Field>
      {mode === "pick" ? (
        <BankBrowser mode="pick" subjects={subjects} initialFilters={{ subject_id: exam.subject_id ?? "" }}
          onPick={async ids => {
            const res = await send<{ added: number }>(`/api/exams/${exam.id}/bank`, { action: "add", question_ids: ids, section: section || null });
            if (!res.ok) return res.error;
            onDone(`Added ${res.data.added} questions from the bank.`); return null;
          }} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Picks questions at random from the bank{exam.subject_id ? " for this exam\u2019s subject" : ""}. Questions already in the exam are skipped.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Topic"><input className="input" value={r.topic} onChange={e => setR({ ...r, topic: e.target.value })} /></Field>
            <Field label="Difficulty"><select className="input" value={r.difficulty} onChange={e => setR({ ...r, difficulty: e.target.value })}><option value="">Any</option>{DIFFICULTIES.map(d => <option key={d}>{d}</option>)}</select></Field>
            <Field label="Bloom's level"><select className="input" value={r.bloom} onChange={e => setR({ ...r, bloom: e.target.value })}><option value="">Any</option>{BLOOMS.map(d => <option key={d}>{d}</option>)}</select></Field>
            <Field label="Past questions from"><select className="input" value={r.exam_body} onChange={e => setR({ ...r, exam_body: e.target.value })}><option value="">Any source</option>{EXAM_BODIES.map(d => <option key={d}>{d}</option>)}</select></Field>
            <Field label="Year"><input className="input" type="number" value={r.exam_year} onChange={e => setR({ ...r, exam_year: e.target.value })} /></Field>
            <Field label="How many to add"><input className="input" type="number" min={1} max={500} value={r.count} onChange={e => setR({ ...r, count: e.target.value })} /></Field>
          </div>
          <Field label="Each student answers (optional)" hint="Fill this in to make the section a pool: add 40, let each student answer 20, and neighbours get different papers. Needs a section name.">
            <input className="input max-w-[140px]" type="number" min={1} value={r.per_student} onChange={e => setR({ ...r, per_student: e.target.value })} />
          </Field>
          {err && <Alert>{err}</Alert>}
          <div className="flex justify-end"><button className="btn btn-primary" disabled={Boolean(r.per_student) && !section} onClick={random}>Add random questions</button></div>
        </div>
      )}
    </div>
  );
}

function PreviewQuestion({ q }: { q: Question }) {
  const [v, setV] = useState<any>(null);
  let data = q.data;
  if (q.type === "fill_blanks") { let i = 0; data = { text: String(q.data.text ?? "").replace(/\[\[[^\]]*\]\]/g, () => `[[${++i}]]`) }; }
  return <QuestionView q={{ id: q.id, type: q.type, prompt: q.prompt, points: q.points, media_url: q.media_url ?? null, section: q.section ?? null, data }} value={v} onChange={setV} />;
}

/* ---------- Tools ---------- */
function ToolsSettings({ s, setS }: { s: Record<string, any>; setS: (k: string, v: unknown) => void }) {
  const on = new Set<string>(examTools(s));
  const set = (list: Iterable<string>) => setS("tools", [...list]);
  const groups = [...new Set(EXAM_TOOLS.map(t => t.group))];
  return (
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Tools students can use</h2>
        <p className="text-sm text-slate-600">Pick a subject to switch on the usual tools, then add or remove any. Students open them from the Tools button in the exam.</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {TOOL_PRESETS.map(p => <button key={p.id} type="button" className="btn btn-ghost border border-slate-200 px-2.5 py-1 text-xs" onClick={() => set(p.tools)}>{p.label}</button>)}
        <button type="button" className="btn btn-ghost px-2.5 py-1 text-xs text-rose-700" onClick={() => set([])}>No tools</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(g => (
          <div key={g}>
            <p className="mb-1 text-xs font-medium text-slate-500">{g}</p>
            <div className="space-y-1.5">
              {EXAM_TOOLS.filter(t => t.group === g).map(t => (
                <label key={t.id} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={on.has(t.id)} onChange={ev => { const n = new Set(on); ev.target.checked ? n.add(t.id) : n.delete(t.id); set(n); }} />
                  <span><span className="font-medium">{t.label}</span><span className="block text-xs text-slate-500">{t.hint}</span></span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      {on.has("reference_sheet") && (
        <Field label="Reference sheet text" hint="Shown to students in the Tools menu: data tables, a key, a case study or formulae of your own.">
          <textarea className="input h-32" maxLength={20000} value={s.reference_text ?? ""} onChange={ev => setS("reference_text", ev.target.value)} />
        </Field>
      )}
    </section>
  );
}

/* ---------- Settings ---------- */
function toLocal(v: string | null) {
  if (!v) return "";
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Settings({ exam, questions, reload }: { exam: Exam; questions: Question[]; reload: () => void }) {
  const { data: structure } = useApi<{ class_groups: { id: string; name: string }[]; subjects: { id: string; name: string }[] }>("/api/school/structure");
  const { data: sessions } = useApi<{ id: string; name: string; terms: { id: string; name: string }[] }[]>("/api/school/academic");
  const { data: schemes } = useApi<{ id: string; name: string; grading_components: { id: string; name: string }[] }[]>("/api/school/grading");
  const [e, setE] = useState<Exam>(exam);
  const { data: subjectParts } = useApi<{ subject: string; class_name: string; own_parts: { id: string; name: string }[] | null }>(
    e.class_group_id && e.subject_id ? `/api/results/subject-parts?class_group_id=${e.class_group_id}&subject_id=${e.subject_id}` : null, [e.class_group_id, e.subject_id]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setE(exam), [exam]);
  const s = e.settings ?? {};
  const setS = (k: string, v: unknown) => setE({ ...e, settings: { ...s, [k]: v } });

  async function save(extra: Record<string, unknown> = {}, ok = "Saved.") {
    const r = await send(`/api/exams/${exam.id}`, {
      title: e.title, instructions: e.instructions, duration_minutes: Number(e.duration_minutes),
      class_group_id: e.class_group_id || null, subject_id: e.subject_id || null, term_id: e.term_id || null, component_id: e.component_id || null,
      opens_at: e.opens_at ? new Date(e.opens_at).toISOString() : null, closes_at: e.closes_at ? new Date(e.closes_at).toISOString() : null,
      settings: {
        shuffle_questions: Boolean(s.shuffle_questions), shuffle_options: s.shuffle_options !== false, require_fullscreen: s.require_fullscreen !== false,
        block_copy_paste: s.block_copy_paste !== false, violation_limit: Number(s.violation_limit ?? 3), show_score_after_submit: Boolean(s.show_score_after_submit),
        allow_review: Boolean(s.allow_review), require_seb: Boolean(s.require_seb), allow_spellcheck: Boolean(s.allow_spellcheck),
        tools: examTools(s), allow_calculator: examTools(s).some(t => t === "calc_basic" || t === "calc_scientific"), reference_text: String(s.reference_text ?? ""),
        seb_browser_keys: (s.seb_browser_keys ?? []).filter(Boolean), seb_config_keys: (s.seb_config_keys ?? []).filter(Boolean), quit_password: s.quit_password ?? "",
        allowed_ips: (s.allowed_ips ?? []).map((x: string) => x.trim()).filter(Boolean),
        webcam_snapshots: Boolean(s.webcam_snapshots), snapshot_interval_sec: Number(s.snapshot_interval_sec ?? 60),
        draw: Object.fromEntries(Object.entries((s.draw ?? {}) as Record<string, number | null>).filter(([k, v]) => v !== null && v !== undefined && sections.has(k)))
      },
      ...extra
    }, "PATCH");
    setMsg({ ok: r.ok, text: r.ok ? ok : r.error ?? "failed" });
    if (r.ok) reload();
  }
  const sections = new Map<string, number>();
  for (const q of questions) if (q.section) sections.set(q.section, (sections.get(q.section) ?? 0) + 1);
  const cfgUrl = typeof window !== "undefined" ? `${window.location.origin}/api/exams/${exam.id}/seb` : "";
  // The short way in: students type the code at /exam (the exam's own link works too).
  const studentUrl = typeof window !== "undefined" ? `${window.location.host}/exam` : "synergyswift.com/exam";
  // The chosen subject's own parts in the chosen class (set by its teacher) come first, then the school's grading systems.
  const ownParts = (subjectParts?.own_parts ?? []).map(c => ({ id: c.id, name: `${subjectParts?.subject} (${subjectParts?.class_name}): ${c.name}` }));
  const comps = [...ownParts, ...(schemes ?? []).flatMap(sc => sc.grading_components.map(c => ({ id: c.id, name: `${sc.name}: ${c.name}` })))];
  const check = (k: string, label: string, dflt = false) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s[k] === undefined ? dflt : Boolean(s[k])} onChange={ev => setS(k, ev.target.checked)} /> {label}</label>
  );

  return (
    <div className="space-y-5">
      {msg && <Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert>}
      <section className="card grid gap-3 p-5 md:grid-cols-3">
        <div className="md:col-span-2"><Field label="Title"><input className="input" value={e.title} onChange={ev => setE({ ...e, title: ev.target.value })} /></Field></div>
        <Field label="Duration (minutes)"><input className="input" type="number" min={1} value={e.duration_minutes} onChange={ev => setE({ ...e, duration_minutes: Number(ev.target.value) })} /></Field>
        <div className="md:col-span-3"><Field label="Instructions shown before starting"><textarea className="input h-24" value={e.instructions ?? ""} onChange={ev => setE({ ...e, instructions: ev.target.value })} /></Field></div>
        <Field label="Opens"><input className="input" type="datetime-local" value={toLocal(e.opens_at)} onChange={ev => setE({ ...e, opens_at: ev.target.value || null })} /></Field>
        <Field label="Closes" hint="Late starters get only the time left before this."><input className="input" type="datetime-local" value={toLocal(e.closes_at)} onChange={ev => setE({ ...e, closes_at: ev.target.value || null })} /></Field>
        <Field label="Class"><select className="input" value={e.class_group_id ?? ""} onChange={ev => setE({ ...e, class_group_id: ev.target.value })}><option value="">Whole school (every class)</option>{(structure?.class_groups ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
      </section>

      <section className="card grid gap-3 p-5 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">Integrity</h2>
        {check("require_fullscreen", "Require full screen (leaving counts as a violation)", true)}
        {check("block_copy_paste", "Block copy, paste and right-click", true)}
        {check("shuffle_questions", "Shuffle question order per student")}
        {check("shuffle_options", "Shuffle answer options per student", true)}
        {check("allow_spellcheck", "Allow browser spell-check")}
        <Field label="Lock the exam after this many violations" hint="A locked student waits for you to unlock them in the live monitor.">
          <input className="input max-w-[120px]" type="number" min={1} max={50} value={s.violation_limit ?? 3} onChange={ev => setS("violation_limit", Number(ev.target.value))} />
        </Field>
      </section>

      <ToolsSettings s={s} setS={setS} />

      {sections.size > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Question pools</h2>
          <p className="text-sm text-slate-600">Give each student a random selection from a section so neighbours get different papers. Leave blank to give everyone every question in the section.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[...sections].map(([name, total]) => (
              <label key={name} className="flex items-center gap-2 text-sm">
                <span className="min-w-[120px] font-medium">{name}</span> each student gets
                <input className="input w-20" type="number" min={1} max={total} value={s.draw?.[name] ?? ""} aria-label={`Questions per student from ${name}`}
                  onChange={ev => setS("draw", { ...(s.draw ?? {}), [name]: ev.target.value ? Math.min(total, Number(ev.target.value)) : null })} />
                of {total}
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Network and camera</h2>
        <Field label="Only allow these networks (one per line)" hint="Leave empty to allow any network. Enter the school's public IP address or a range such as 41.58.0.0/16. Students elsewhere cannot start, save or submit.">
          <textarea className="input h-20 font-mono text-xs" value={(s.allowed_ips ?? []).join("\n")} onChange={ev => setS("allowed_ips", ev.target.value.split("\n"))} />
        </Field>
        <button type="button" className="btn btn-ghost text-xs" onClick={async () => {
          const r = await fetch("/api/net/ip").then(x => x.json()).catch(() => null);
          if (r?.ip) setS("allowed_ips", [...new Set([...(s.allowed_ips ?? []).filter((x: string) => x.trim()), r.ip])]);
        }}>+ Allow the network I am on now</button>
        {check("webcam_snapshots", "Take webcam photos during the exam (students are told and must agree before starting)")}
        {s.webcam_snapshots && (
          <Field label="Photo every (seconds)" hint="Photos appear in the live monitor and are deleted after 30 days.">
            <input className="input max-w-[120px]" type="number" min={15} max={600} value={s.snapshot_interval_sec ?? 60} onChange={ev => setS("snapshot_interval_sec", Number(ev.target.value))} />
          </Field>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Safe Exam Browser lock</h2>
            <p className="text-sm text-slate-600">{s.require_seb ? "Locked: students can only open this exam in Safe Exam Browser, which blocks other apps, websites and screenshots." : "Unlocked: students can sit this exam in a normal browser, with the integrity checks above."}</p>
          </div>
          <button type="button" role="switch" aria-checked={Boolean(s.require_seb)} onClick={() => setS("require_seb", !s.require_seb)}
            className={"relative inline-flex h-8 w-[118px] shrink-0 items-center rounded-full border text-xs font-semibold transition-colors " + (s.require_seb ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-slate-100 text-slate-700")}>
            <span className={"absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all " + (s.require_seb ? "left-[88px]" : "left-1")} />
            <span className={s.require_seb ? "pl-3" : "pl-9"}>{s.require_seb ? "Locked" : "Unlocked"}</span>
          </button>
        </div>
        <p className="text-xs text-slate-500">Remember to press Save. You can unlock an exam later, for example for a student who has no SEB-ready computer.</p>
        {s.require_seb && (
          <div className="space-y-3 rounded-lg bg-slate-50 p-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-slate-700">
              <li>Download the configuration: <a className="font-medium text-brand-700 underline" href={`/api/exams/${exam.id}/seb`}>exam.seb</a> (students can also open <span className="font-mono text-xs">{cfgUrl.replace(/^http/, "seb")}</span>).</li>
              <li>Open it in the SEB Config Tool, copy the <b>Config Key</b> and paste it below. This makes the check cryptographic.</li>
              <li>Without a key the server falls back to detecting the SEB browser signature, which is weaker.</li>
            </ol>
            <Field label="Config Keys (one per line)"><textarea className="input h-16 font-mono text-xs" value={(s.seb_config_keys ?? []).join("\n")} onChange={ev => setS("seb_config_keys", ev.target.value.split("\n").map(x => x.trim()))} /></Field>
            <Field label="Browser Exam Keys (optional, one per line)"><textarea className="input h-16 font-mono text-xs" value={(s.seb_browser_keys ?? []).join("\n")} onChange={ev => setS("seb_browser_keys", ev.target.value.split("\n").map(x => x.trim()))} /></Field>
            <Field label="Quit password (for invigilators)"><input className="input max-w-xs" value={s.quit_password ?? ""} onChange={ev => setS("quit_password", ev.target.value)} /></Field>
          </div>
        )}
      </section>

      <section className="card grid gap-3 p-5 md:grid-cols-3">
        <h2 className="font-semibold md:col-span-3">Results</h2>
        {check("show_score_after_submit", "Show the score right after submitting (when fully auto-marked)")}
        {check("allow_review", "Let students review marks per question after release")}
        <div />
        <Field label="Subject"><select className="input" value={e.subject_id ?? ""} onChange={ev => setE({ ...e, subject_id: ev.target.value })}><option value="">—</option>{(structure?.subjects ?? []).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
        <Field label="Term (for report cards)"><select className="input" value={e.term_id ?? ""} onChange={ev => setE({ ...e, term_id: ev.target.value })}><option value="">—</option>{(sessions ?? []).flatMap(se => se.terms.map(t => <option key={t.id} value={t.id}>{t.name} {se.name}</option>))}</select></Field>
        <Field label="Counts as component"><select className="input" value={e.component_id ?? ""} onChange={ev => setE({ ...e, component_id: ev.target.value })}><option value="">—</option>{comps.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary" onClick={() => save()}>Save settings</button>
        {exam.status === "draft" && <button className="btn btn-success" onClick={() => save({ status: "published" }, "Published. Students can now start with the exam code.")}>Publish exam</button>}
        {exam.status === "published" && <button className="btn btn-danger" onClick={() => confirm("Close the exam? Students still writing will be submitted when their time ends.") && save({ status: "closed" }, "Exam closed.")}>Close exam</button>}
        {exam.status !== "draft" && <button className="btn btn-ghost" onClick={() => save({ status: "draft" }, "Back to draft.")}>Unpublish</button>}
        <button className="btn btn-ghost" onClick={() => save({ regenerate_code: true }, "New exam code generated.")}>New exam code</button>
        <span className="text-sm text-slate-500">Students go to <span className="font-mono">{studentUrl}</span> and enter code <b className="font-mono">{exam.access_code}</b></span>
      </div>
    </div>
  );
}

/* ---------- Monitor ---------- */
type Attempt = {
  id: string; name: string; admission_no: string | null; status: string; started_at: string; deadline_at: string; submitted_at: string | null; last_seen_at: string;
  violations: number; seb_verified: boolean; extra_minutes: number; answered: number; total_questions: number; total_score: number | null; max_score: number | null;
  pending_manual: number; answers: Record<string, any>; marks: Record<string, { points: number | null; max: number; auto: boolean; feedback?: string }>;
  events: { kind: string; at: string; meta: Record<string, unknown> }[];
  snapshots?: { at: string; url: string }[]; question_order?: string[];
};

function Monitor({ examId }: { examId: string }) {
  const { data, reload } = useApi<{ attempts: Attempt[] }>(`/api/exams/${examId}/attempts`);
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => { reload(); setNow(Date.now()); }, 5000); return () => clearInterval(t); }, [reload]);
  async function act(attempt_id: string, action: string, extra: Record<string, unknown> = {}) {
    await send(`/api/exams/${examId}/attempts`, { action, attempt_id, ...extra }, "PATCH");
    reload();
  }
  const list = data?.attempts ?? [];
  const counts = { writing: list.filter(a => a.status === "in_progress").length, locked: list.filter(a => a.status === "locked").length, done: list.filter(a => ["submitted", "graded"].includes(a.status)).length };
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <Badge tone="amber">{counts.writing} writing</Badge><Badge tone="red">{counts.locked} locked</Badge><Badge tone="green">{counts.done} submitted</Badge>
        <span className="text-xs text-slate-500">Refreshes every 5 seconds.</span>
      </div>
      {!list.length ? <Empty>Nobody has started yet.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-[13px] text-slate-500"><tr><th className="p-2">Student</th><th className="p-2">Status</th><th className="p-2">Progress</th><th className="p-2">Time left</th><th className="p-2">Violations</th><th className="p-2">Last seen</th><th className="p-2" /></tr></thead>
            <tbody>
              {list.map(a => {
                const left = Math.max(0, new Date(a.deadline_at).getTime() - now);
                const stale = a.status === "in_progress" && now - new Date(a.last_seen_at).getTime() > 60_000;
                return (
                  <Fragment key={a.id}>
                    <tr className={"border-t border-slate-100 " + (a.status === "locked" ? "bg-rose-50" : "")}>
                      <td className="p-2"><button className="font-medium text-brand-700 hover:underline" onClick={() => setOpen(open === a.id ? null : a.id)}>{a.name}</button><div className="text-xs text-slate-400">{a.admission_no}{a.seb_verified ? " · SEB ✓" : ""}</div></td>
                      <td className="p-2"><Badge tone={statusTone(a.status)}>{a.status.replace("_", " ")}</Badge></td>
                      <td className="p-2 tabular-nums">{a.answered}/{a.total_questions}</td>
                      <td className="p-2 tabular-nums">{["in_progress", "locked"].includes(a.status) ? `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}` : "—"}</td>
                      <td className={"p-2 tabular-nums " + (a.violations ? "font-semibold text-rose-600" : "")}>{a.violations}</td>
                      <td className={"p-2 text-xs " + (stale ? "text-amber-600" : "text-slate-500")}>{fmtTime(a.last_seen_at)}{stale ? " (offline?)" : ""}</td>
                      <td className="whitespace-nowrap p-2 text-right">
                        {a.status === "locked" && <button className="btn btn-primary px-2 py-1 text-xs" onClick={() => act(a.id, "unlock")}>Unlock</button>}
                        {["in_progress", "locked"].includes(a.status) && <>
                          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => act(a.id, "extend", { minutes: 10 })}>+10 min</button>
                          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => confirm(`Submit ${a.name}'s exam now?`) && act(a.id, "force_submit")}>Submit</button>
                        </>}
                        {["submitted", "graded"].includes(a.status) && <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => { const m = prompt("Reopen for how many minutes?", "10"); if (m) act(a.id, "reopen", { minutes: Number(m) }); }}>Reopen</button>}
                        <button className="btn btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => confirm(`Delete ${a.name}'s attempt so they can start again? Their answers are lost.`) && act(a.id, "reset")}>Reset</button>
                      </td>
                    </tr>
                    {open === a.id && (
                      <tr><td colSpan={7} className="bg-slate-50 p-3">
                        {(a.snapshots ?? []).length > 0 && (
                          <div className="mb-3">
                            <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Camera</p>
                            <div className="flex flex-wrap gap-2">
                              {a.snapshots!.map(s => (
                                <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="block text-center text-[10px] text-slate-500">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={s.url} alt={`Camera photo at ${fmtTime(s.at)}`} className="h-20 w-28 rounded border border-slate-200 object-cover" loading="lazy" />
                                  {fmtTime(s.at)}
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                        <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Activity</p>
                        <ul className="grid gap-x-6 text-xs sm:grid-cols-2">
                          {a.events.map((ev, i) => <li key={i} className={["blur", "visibility_hidden", "fullscreen_exit", "copy", "paste", "devtools", "context_menu", "print", "locked", "multiple_screens", "camera_off", "no_face", "multiple_faces"].includes(ev.kind) ? "text-rose-600" : "text-slate-600"}>{fmtTime(ev.at)} · {ev.kind.replace(/_/g, " ")}</li>)}
                        </ul>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------- Marking ---------- */
function Marking({ exam, reload: reloadExam }: { exam: Exam; reload: () => void }) {
  const { data, reload } = useApi<{ attempts: Attempt[]; questions: Question[] }>(`/api/exams/${exam.id}/attempts`);
  const [sel, setSel] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, { points: string; feedback: string }>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // AI marking help (14q): a suggested mark, feedback and the reasons, per question. The teacher decides.
  const [hints, setHints] = useState<Record<string, { busy?: boolean; reasons?: string[]; error?: string }>>({});
  const attempt = data?.attempts.find(a => a.id === sel);
  async function suggest(qid: string) {
    if (!attempt) return;
    setHints(h => ({ ...h, [qid]: { busy: true } }));
    const r = await send<{ points: number; max: number; feedback: string; reasons: string[] }>("/api/ai/draft", { kind: "essay_mark", exam_id: exam.id, attempt_id: attempt.id, question_id: qid });
    if (!r.ok) return setHints(h => ({ ...h, [qid]: { error: r.error ?? "Please try again." } }));
    setMarks(m => ({ ...m, [qid]: { points: String(r.data.points), feedback: r.data.feedback } }));
    setHints(h => ({ ...h, [qid]: { reasons: r.data.reasons } }));
  }
  // AI marking of whole scripts: every written answer still waiting for a mark gets a mark and a comment
  // to the student, against the question's marking guide. Marks a teacher gave are never touched, and
  // nothing reaches students until the teacher releases results.
  const [aiRun, setAiRun] = useState<{ done: number; total: number; marked: number; failed: number; stop?: boolean } | null>(null);
  const stopRef = useRef(false);
  const WRITTEN = ["essay", "short_answer", "math"];
  const waiting = (a: Attempt) => (data?.questions ?? []).filter(q => WRITTEN.includes(q.type) && (!a.question_order?.length || a.question_order.includes(q.id)) && a.marks?.[q.id]?.points === null);
  async function aiMark(targets: Attempt[]) {
    const jobs = targets.flatMap(a => waiting(a).map(q => ({ a, q })));
    if (!jobs.length) return setMsg({ ok: true, text: "Every written answer already has a mark." });
    stopRef.current = false;
    let done = 0, marked = 0, failed = 0;
    setAiRun({ done, total: jobs.length, marked, failed });
    const byAttempt = new Map<string, Record<string, { points: number; feedback: string }>>();
    const saveOne = async (attemptId: string) => {
      const m = byAttempt.get(attemptId);
      if (!m || !Object.keys(m).length) return;
      const r = await send(`/api/exams/${exam.id}/attempts`, { action: "grade", attempt_id: attemptId, marks: m }, "PATCH", { quiet: true });
      if (r.ok) marked += Object.keys(m).length; else failed += Object.keys(m).length;
      byAttempt.delete(attemptId);
    };
    // Two at a time, one script after another, so the AI service is not flooded.
    for (const a of targets) {
      const mine = jobs.filter(j => j.a.id === a.id);
      for (let i = 0; i < mine.length && !stopRef.current; i += 2) {
        await Promise.all(mine.slice(i, i + 2).map(async ({ q }) => {
          const r = await send<{ points: number; feedback: string }>("/api/ai/draft", { kind: "essay_mark", exam_id: exam.id, attempt_id: a.id, question_id: q.id }, "POST", { quiet: true });
          if (r.ok) byAttempt.set(a.id, { ...(byAttempt.get(a.id) ?? {}), [q.id]: { points: r.data.points, feedback: r.data.feedback } });
          else failed++;
          done++;
          setAiRun({ done, total: jobs.length, marked, failed });
        }));
      }
      await saveOne(a.id);
      setAiRun({ done, total: jobs.length, marked, failed });
      if (stopRef.current) break;
    }
    setAiRun(null);
    setMsg({ ok: failed === 0, text: `AI marked ${marked} answer${marked === 1 ? "" : "s"} with comments${failed ? `; ${failed} could not be marked (try again)` : ""}${stopRef.current ? " before you stopped it" : ""}. Check them, change any you disagree with, then release the results.` });
    reload();
  }

  useEffect(() => {
    if (!attempt) return;
    setMarks(Object.fromEntries(Object.entries(attempt.marks ?? {}).map(([k, m]) => [k, { points: m.points === null ? "" : String(m.points), feedback: m.feedback ?? "" }])));
    setHints({});
  }, [sel, attempt?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveMarks() {
    if (!attempt || !data) return;
    const changed: Record<string, { points: number; feedback?: string }> = {};
    for (const q of data.questions) {
      const m = marks[q.id]; const orig = attempt.marks?.[q.id];
      if (!m || m.points === "") continue;
      if (orig && String(orig.points) === m.points && (orig.feedback ?? "") === m.feedback) continue;
      changed[q.id] = { points: Number(m.points), feedback: m.feedback || undefined };
    }
    const r = await send(`/api/exams/${exam.id}/attempts`, { action: "grade", attempt_id: attempt.id, marks: changed }, "PATCH");
    setMsg({ ok: r.ok, text: r.ok ? `Saved. Total ${r.data.total_score}${r.data.pending ? `, ${r.data.pending} questions still to mark` : ""}.` : r.error ?? "failed" });
    reload();
  }
  // Send results: to the students' dashboards, their parents, the report card's score sheet, with a message.
  const [sendTo, setSendTo] = useState({ parents: Boolean(exam.results_to_parents), report: false, notify: true });
  const [sending, setSending] = useState(false);
  async function release() {
    const where = ["students' dashboards", sendTo.parents && "parents", sendTo.report && "the report card score sheet"].filter(Boolean).join(", ");
    if (!confirm(`Send this exam's results to ${where}${sendTo.notify ? ", with a message to each" : ""}?${exam.results_sent_at && sendTo.notify ? "\n\nResults were already sent with a message before: they will get another." : ""}`)) return;
    setSending(true);
    const r = await send<{ pushed: number; still_running: number; pending_manual: number; messages: { students: number; parents: number } }>(`/api/exams/${exam.id}/release`,
      { release: true, to_parents: sendTo.parents, push_to_results: sendTo.report, notify: sendTo.notify });
    setSending(false);
    const sent = r.ok ? r.data.messages.students + r.data.messages.parents : 0;
    setMsg({ ok: r.ok, text: r.ok
      ? [`Results sent to students' dashboards${sendTo.parents ? " and parents" : ""}.`,
        sendTo.report ? `${r.data.pushed} score${r.data.pushed === 1 ? "" : "s"} put on the report card score sheet.` : "",
        sendTo.notify ? `${sent} message${sent === 1 ? "" : "s"} sent (${r.data.messages.students} to students, ${r.data.messages.parents} to parents).` : "",
        r.data.pending_manual ? `${r.data.pending_manual} script${r.data.pending_manual === 1 ? " still needs" : "s still need"} marking: send again once they are marked.` : "",
        r.data.still_running ? `${r.data.still_running} student${r.data.still_running === 1 ? " is" : "s are"} still writing.` : ""].filter(Boolean).join(" ")
      : r.error ?? "failed" });
    if (r.ok) { reload(); reloadExam(); }
  }
  async function remarkAll() {
    const r = await send<{ remarked: number; changed: number; pushed_scores_outdated: boolean }>(`/api/exams/${exam.id}/attempts`, { action: "remark_all" }, "PATCH");
    setMsg({ ok: r.ok, text: r.ok
      ? `Marked ${r.data.remarked} script${r.data.remarked === 1 ? "" : "s"} again: ${r.data.changed ? `${r.data.changed} score${r.data.changed === 1 ? "" : "s"} changed.` : "no score changed."}${r.data.changed && r.data.pushed_scores_outdated ? " Send the results again with \"Report card\" ticked to update the score sheet." : ""}`
      : r.error ?? "failed" });
    if (r.ok) reload();
  }
  const list = (data?.attempts ?? []).filter(a => ["submitted", "graded"].includes(a.status));
  return (
    <div>
      <section className="card mb-4 p-4" aria-label="Send results">
        <h3 className="text-sm font-semibold">Send results</h3>
        <p className="mt-0.5 text-xs text-slate-500">When marking is done. Once sent, each student and their parents see the score (for example 34 / 40 and 85%). Only marked scripts are sent; send again after marking the rest.</p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked disabled /> Students&apos; dashboards</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sendTo.parents} onChange={e => setSendTo({ ...sendTo, parents: e.target.checked })} /> Parents (message them too)</label>
          <label className="flex items-center gap-2" title="Each score, scaled to the result part chosen in Settings (for example CA1 out of 20), goes on the term score sheet the report card is made from.">
            <input type="checkbox" checked={sendTo.report} onChange={e => setSendTo({ ...sendTo, report: e.target.checked })} /> Report card (term score sheet)</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sendTo.notify} onChange={e => setSendTo({ ...sendTo, notify: e.target.checked })} /> Send a message{sendTo.parents ? " to students and parents" : " to students"}</label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" disabled={sending} onClick={release}>{sending ? "Sending…" : exam.results_released ? "Send results again" : "Send results"}</button>
          {exam.results_released && <span className="text-xs text-slate-500">Students and their parents can see the results.{exam.results_sent_at ? ` Last sent with a message ${fmtDate(exam.results_sent_at)}.` : ""}</span>}
        </div>
      </section>
      <div className="mb-4 flex flex-wrap gap-2">
        <button className="btn btn-outline" title="Marks every handed-in script again with the current answers. Your own marks are kept." onClick={() => confirm("Mark every handed-in script again with the current answer key? Marks you gave by hand are kept.") && remarkAll()}>Re-mark all scripts</button>
        <button className="btn btn-outline" disabled={Boolean(aiRun) || !list.some(a => waiting(a).length)} title="A mark and a comment for every written answer still to be marked, against each question's marking guide. Your own marks are kept."
          onClick={() => confirm(`Mark every unmarked theory answer with AI (${list.reduce((n, a) => n + waiting(a).length, 0)} answers)? Each gets a mark and a comment. Your own marks are kept, and students see nothing until you release the results.`) && aiMark(list)}>Mark all theory with AI</button>
        <a className="btn btn-ghost ml-auto" href={`/api/exams/${exam.id}/attempts?format=csv`}>Download marks (CSV)</a>
      </div>
      {aiRun && (
        <div className="mb-3 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm" role="status">
          <div className="flex items-center justify-between gap-3"><span>AI marking: {aiRun.done} of {aiRun.total} answers{aiRun.failed ? ` · ${aiRun.failed} failed` : ""}</span>
            <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => { stopRef.current = true; }}>Stop</button></div>
          <div className="mt-2 h-2 overflow-hidden rounded bg-white"><div className="h-full bg-brand-600 transition-all" style={{ width: `${Math.round((aiRun.done / Math.max(1, aiRun.total)) * 100)}%` }} /></div>
        </div>
      )}
      {msg && <div className="mb-3"><Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert></div>}
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <ul className="card h-fit divide-y divide-slate-100 text-sm">
          {list.map(a => (
            <li key={a.id}><button onClick={() => setSel(a.id)} className={"flex w-full items-center justify-between p-3 text-left " + (sel === a.id ? "bg-brand-50" : "hover:bg-slate-50")}>
              <span>{a.name}</span>
              <span className="text-xs">{a.pending_manual ? <Badge tone="amber">{a.pending_manual} to mark</Badge> : <span className="tabular-nums">{a.total_score}/{a.max_score}</span>}</span>
            </button></li>
          ))}
          {!list.length && <li className="p-3 text-slate-500">No submissions yet.</li>}
        </ul>
        {attempt && data ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">{attempt.name}</h3>
              <span className="flex items-center gap-3">
                {waiting(attempt).length > 0 && <button className="btn btn-outline px-3 py-1 text-xs" disabled={Boolean(aiRun)} onClick={() => aiMark([attempt])}>Mark this script with AI ({waiting(attempt).length})</button>}
                <span className="text-lg font-bold tabular-nums">{attempt.total_score ?? "—"} / {attempt.max_score}</span>
              </span></div>
            {data.questions.filter(q => !attempt.question_order?.length || attempt.question_order.includes(q.id)).map((q, i) => {
              const m = attempt.marks?.[q.id];
              let pubData = q.data;
              if (q.type === "fill_blanks") { let k = 0; pubData = { text: String(q.data.text ?? "").replace(/\[\[[^\]]*\]\]/g, () => `[[${++k}]]`) }; }
              const ans = attempt.answers?.[q.id];
              return (
                <div key={q.id} className="card p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs"><b>Q{i + 1}</b><Badge>{TYPE_LABELS[q.type]}</Badge>{m?.auto === false && <Badge tone="violet">teacher mark</Badge>}</div>
                  {q.type === "file_upload"
                    ? <p className="text-sm">{q.prompt}<br />{ans?.path ? <a className="text-brand-700 underline" href={`/api/exams/${exam.id}/file?path=${encodeURIComponent(ans.path)}`} target="_blank" rel="noreferrer">Open {ans.name}</a> : <i>No file</i>}</p>
                    : <QuestionView q={{ id: q.id, type: q.type, prompt: q.prompt, points: q.points, media_url: q.media_url ?? null, section: null, data: pubData }} value={ans} onChange={() => {}} disabled
                        audioUrl={q.type === "audio_response" && ans?.path ? `/api/exams/${exam.id}/file?path=${encodeURIComponent(ans.path)}` : null} />}
                  {(q.answer?.rubric || q.answer?.reference) && <p className="mt-2 whitespace-pre-wrap rounded bg-amber-50 p-2 text-xs text-amber-900"><b>Marking guide:</b> {q.answer.rubric || q.answer.reference}</p>}
                  <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                    <Field label={`Points (max ${q.points})`}><input className={"input w-24 " + (m?.points === null ? "border-amber-400 bg-amber-50" : "")} type="number" min={0} max={q.points} step="any"
                      value={marks[q.id]?.points ?? ""} onChange={e => setMarks({ ...marks, [q.id]: { points: e.target.value, feedback: marks[q.id]?.feedback ?? "" } })} /></Field>
                    <div className="min-w-[240px] flex-1"><Field label="Feedback"><input className="input" value={marks[q.id]?.feedback ?? ""} onChange={e => setMarks({ ...marks, [q.id]: { points: marks[q.id]?.points ?? "", feedback: e.target.value } })} /></Field></div>
                    {["essay", "short_answer", "math"].includes(q.type) && m?.auto === false && (
                      <button type="button" className="btn btn-outline" disabled={hints[q.id]?.busy} onClick={() => suggest(q.id)}>{hints[q.id]?.busy ? "Reading the answer…" : "Suggest a mark"}</button>
                    )}
                  </div>
                  {hints[q.id]?.error && <p className="mt-2 text-xs text-rose-700">{hints[q.id]!.error}</p>}
                  {hints[q.id]?.reasons && (
                    <div className="mt-2 rounded-md bg-slate-50 p-2.5 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">Why this mark (AI suggestion; check it and change it if you disagree)</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">{hints[q.id]!.reasons!.map((x, k) => <li key={k}>{x}</li>)}</ul>
                    </div>
                  )}
                </div>
              );
            })}
            <button className="btn btn-primary" onClick={saveMarks}>Save marks</button>
          </div>
        ) : <Empty>Select a submission to mark.</Empty>}
      </div>
    </div>
  );
}

/* ---------- Item analysis ---------- */
type ItemStats = {
  question_id: string; position: number; type: string; topic: string | null; bloom: string | null; n: number; p: number | null; discrimination: number | null; point_biserial: number | null;
  distractors: { option_id: string; text: string; correct: boolean; count: number; upper: number; lower: number }[] | null;
  common_wrong: { answer: string; count: number }[] | null; flags: string[];
};
type AnalysisData = {
  students: number; mean: number | null; median: number | null; sd: number | null; highest: number | null; lowest: number | null;
  reliability: number | null; reliability_note: string | null; items: ItemStats[];
  by_topic: { topic: string; items: number; p: number }[]; by_bloom: { bloom: string; items: number; p: number }[];
  distribution: { band: string; count: number }[]; questions: { id: string; prompt: string; type: string; points: number }[];
};

function Analysis({ examId }: { examId: string }) {
  const { data, error } = useApi<AnalysisData>(`/api/exams/${examId}/analysis`);
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Loading />;
  if (!data.students) return <Empty>Item analysis appears once students have submitted.</Empty>;
  const prompt = new Map(data.questions.map(q => [q.id, q.prompt]));
  const maxBand = Math.max(1, ...data.distribution.map(d => d.count));
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  const tone = (it: ItemStats) => it.flags.some(f => f.startsWith("negative")) ? "red" : it.flags.length ? "amber" : "green";
  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[["Students", data.students], ["Average", data.mean === null ? "—" : `${data.mean}%`], ["Median", data.median === null ? "—" : `${data.median}%`],
          ["Spread (SD)", data.sd ?? "—"], ["Highest / lowest", `${data.highest ?? "—"} / ${data.lowest ?? "—"}`],
          ["Reliability (α)", data.reliability ?? "—"]].map(([k, v]) => (
          <div key={String(k)} className="card p-3"><p className="text-xs text-slate-500">{k}</p><p className="text-xl font-bold tabular-nums">{v}</p></div>
        ))}
      </section>
      {data.reliability_note && <p className="text-xs text-slate-500">Reliability: {data.reliability_note}</p>}
      {data.reliability !== null && <p className="text-xs text-slate-500">Reliability above 0.7 is good for a class test and above 0.8 for a final exam.</p>}

      <section className="grid gap-5 lg:grid-cols-3">
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">Score distribution (%)</h3>
          <ul className="space-y-1 text-xs">
            {data.distribution.map(d => (
              <li key={d.band} className="flex items-center gap-2"><span className="w-14 tabular-nums">{d.band}</span>
                <span className="h-3 rounded bg-brand-500" style={{ width: `${(d.count / maxBand) * 100}%`, minWidth: d.count ? 4 : 0 }} /><span className="tabular-nums">{d.count}</span></li>
            ))}
          </ul>
        </div>
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">By topic (average score)</h3>
          {!data.by_topic.length ? <p className="text-xs text-slate-500">Tag questions with topics in the question bank to see this.</p> : (
            <ul className="space-y-1 text-xs">{data.by_topic.map(t => <li key={t.topic} className="flex justify-between gap-2"><span>{t.topic} <span className="text-slate-400">({t.items})</span></span><b className={"tabular-nums " + (t.p < 0.5 ? "text-rose-600" : "")}>{pct(t.p)}</b></li>)}</ul>
          )}
        </div>
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">By Bloom&apos;s level</h3>
          {!data.by_bloom.length ? <p className="text-xs text-slate-500">Tag questions with Bloom&apos;s levels to see this.</p> : (
            <ul className="space-y-1 text-xs">{data.by_bloom.map(t => <li key={t.bloom} className="flex justify-between gap-2"><span className="capitalize">{t.bloom} <span className="text-slate-400">({t.items})</span></span><b className="tabular-nums">{pct(t.p)}</b></li>)}</ul>
          )}
        </div>
      </section>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[13px] text-slate-500"><tr>
            <th className="p-2">Q</th><th className="p-2">Question</th><th className="p-2 text-center" title="Share of marks earned">Difficulty</th>
            <th className="p-2 text-center" title="Top 27% minus bottom 27%">Discrimination</th><th className="p-2 text-center">Point-biserial</th><th className="p-2 text-center">Answered</th><th className="p-2">Notes</th>
          </tr></thead>
          <tbody>
            {data.items.map(it => (
              <Fragment key={it.question_id}>
                <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setOpen(open === it.question_id ? null : it.question_id)}>
                  <td className="p-2 font-semibold">{it.position}</td>
                  <td className="max-w-md p-2"><span className="line-clamp-2">{prompt.get(it.question_id)}</span>{it.topic && <span className="text-xs text-slate-400">{it.topic}</span>}</td>
                  <td className="p-2 text-center tabular-nums">{pct(it.p)}</td>
                  <td className={"p-2 text-center tabular-nums " + ((it.discrimination ?? 1) < 0 ? "font-semibold text-rose-600" : (it.discrimination ?? 1) < 0.2 ? "text-amber-600" : "")}>{it.discrimination ?? "—"}</td>
                  <td className="p-2 text-center tabular-nums">{it.point_biserial ?? "—"}</td>
                  <td className="p-2 text-center tabular-nums">{it.n}</td>
                  <td className="p-2">{it.flags.length ? <Badge tone={tone(it)}>{it.flags[0]}{it.flags.length > 1 ? ` +${it.flags.length - 1}` : ""}</Badge> : <Badge tone="green">fine</Badge>}</td>
                </tr>
                {open === it.question_id && (
                  <tr><td colSpan={7} className="bg-slate-50 p-3 text-xs">
                    {it.flags.length > 0 && <ul className="mb-2 list-disc pl-5 text-amber-800">{it.flags.map(f => <li key={f}>{f}</li>)}</ul>}
                    {it.distractors && (
                      <table className="w-full max-w-xl">
                        <thead className="text-left text-slate-500"><tr><th className="p-1">Option</th><th className="p-1 text-center">Chosen</th><th className="p-1 text-center">Top group</th><th className="p-1 text-center">Bottom group</th></tr></thead>
                        <tbody>{it.distractors.map(d => (
                          <tr key={d.option_id || "none"} className={d.correct ? "font-semibold text-emerald-700" : ""}><td className="p-1">{d.text}{d.correct ? " ✓" : ""}</td><td className="p-1 text-center">{d.count}</td><td className="p-1 text-center">{d.upper}</td><td className="p-1 text-center">{d.lower}</td></tr>
                        ))}</tbody>
                      </table>
                    )}
                    {it.common_wrong && (it.common_wrong.length ? <p><b>Common wrong answers:</b> {it.common_wrong.map(w => `"${w.answer}" (${w.count})`).join(", ")}</p> : <p className="text-slate-500">No wrong answers.</p>)}
                    {!it.distractors && !it.common_wrong && !it.flags.length && <p className="text-slate-500">Nothing unusual.</p>}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Difficulty is the share of marks students earned on the question (30–90% is a healthy range). Discrimination compares the top and bottom 27% of the class: above 0.3 is good, below 0.2 is weak, and a negative value usually means the answer key is wrong or the question is ambiguous.</p>
    </div>
  );
}
