"use client";
import { useEffect, useState } from "react";
import { RichText } from "@/live/components/RichText";
import { ReadAloud } from "@/live/components/ReadAloud";
import { Whiteboard } from "@/live/components/slides/Whiteboard";
import { Textarea } from "@/live/components/ui";
import { useSignedUrl } from "@/live/lib/media";
import { shrinkImage } from "@/lib/image-shrink";
import { createClient } from "@/live/lib/supabase/client";
import type { Item, PublicQuestion, Stroke } from "@/live/lib/types";
import { cn } from "@/live/lib/utils";
import { CodeRunner, type RunResult } from "./CodeRunner";
import { DiagramInput } from "./Diagram";

export type Answer = Record<string, unknown>;

const LETTERS = "ABCDEFGH";

/**
 * Prompt text with "___" rendered as blanks for fill-in questions, a Read aloud
 * button (question and choices), and credit when a classmate wrote the question.
 */
export function Prompt({ q, readAloud }: { q: PublicQuestion; readAloud?: "offer" | "emphasis" }) {
  const img = useSignedUrl(q.media?.media_path);
  const spoken = [q.prompt, ...q.options.map((o, i) => `${LETTERS[i] ?? ""}: ${o.label}`)].join(". ");
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        {q.kind !== "fill_blank" ? <RichText text={q.prompt} className="min-w-0 text-lg font-semibold text-ink-900" /> : <span />}
        {readAloud && <ReadAloud text={spoken} emphasis={readAloud === "emphasis"} />}
      </div>
      {q.config.authored_by && <p className="text-[13px] font-medium text-ink-500">Question written by {q.config.authored_by}</p>}
      {(img || q.media?.url) && <img src={img ?? q.media.url} alt={q.media.alt ?? ""} className="max-h-64 rounded-lg border border-ink-200" />}
    </div>
  );
}

/** Kinds where a student can (or must) explain their thinking alongside the answer. */
const REASONING_KINDS = new Set(["mcq", "multi_select", "true_false", "short", "fill_blank", "ordering", "matching", "categorize"]);
const MIN_REASONING = 15;
export const requiresReasoning = (q: PublicQuestion) =>
  REASONING_KINDS.has(q.kind) && !!(q.config as { require_reasoning?: boolean }).require_reasoning;

type AnswerProps = {
  q: PublicQuestion;
  value: Answer | undefined;
  onChange: (v: Answer) => void;
  disabled?: boolean;
  uploadPrefix?: string;
  reveal?: { correct_option_ids?: string[] };
  /** false: just the answer, without "Explain your reasoning" (quiz games). */
  reasoning?: boolean;
};

/**
 * The answer plus, for reasoning-friendly kinds, "Explain your reasoning" and a
 * confidence rating (critical thinking + metacognition). Required when the teacher
 * asks for it; otherwise optional and worth +5 XP.
 */
export function QuestionInput(props: AnswerProps) {
  const { q, value, onChange, disabled } = props;
  const v = value ?? {};
  const reasoning = (v.reasoning as string | undefined) ?? "";
  const confidence = v.confidence as number | undefined;
  const extra = { ...(reasoning ? { reasoning } : {}), ...(confidence ? { confidence } : {}) };
  // Answer widgets replace the whole response; keep the student's reasoning and confidence.
  const widget = <AnswerWidget {...props} onChange={(next) => onChange({ ...next, ...extra })} />;
  if (!REASONING_KINDS.has(q.kind) || props.reasoning === false) return widget;
  const required = requiresReasoning(q);
  const set = (p: Answer) => onChange({ ...v, ...p });
  return (
    <div className="space-y-4">
      {widget}
      <div className={cn("space-y-3 rounded-xl border p-4", required ? "border-brand-200 bg-brand-50/50" : "border-ink-200 bg-ink-50")}>
        <label className="block">
          <span className="label">{required ? "Explain your reasoning (required)" : "Explain your reasoning (optional, +5 XP)"}</span>
          <Textarea rows={3} maxLength={2000} disabled={disabled} value={reasoning}
            placeholder="Why is this your answer? What evidence or steps led you there?"
            onChange={(e) => set({ reasoning: e.target.value })} />
          {required && reasoning.trim().length > 0 && reasoning.trim().length < MIN_REASONING && (
            <span className="hint block">Write at least a full sentence.</span>
          )}
        </label>
        <fieldset>
          <legend className="label">How sure are you?</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {[["1", "Guessing"], ["2", "Unsure"], ["3", "Fairly sure"], ["4", "Sure"], ["5", "Certain"]].map(([n, label]) => (
              <button key={n} type="button" role="radio" aria-checked={confidence === Number(n)} disabled={disabled}
                onClick={() => set({ confidence: Number(n) })}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium",
                  confidence === Number(n) ? "border-brand-600 bg-brand-600 text-white" : "border-ink-300 bg-white text-ink-700 hover:border-brand-400")}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </div>
  );
}

/**
 * Answer widget for every question kind. `value` is the JSON response the
 * server grades (see app.grade_response in migration 0610).
 */
function AnswerWidget({ q, value, onChange, disabled, uploadPrefix, reveal }: AnswerProps) {
  const v = value ?? {};
  switch (q.kind) {
    case "mcq":
    case "true_false":
    case "poll":
      return (
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Choices">
          {q.options.map((o, i) => {
            const selected = v.option_id === o.id;
            const correct = reveal?.correct_option_ids?.includes(o.id);
            return (
              <button key={o.id} type="button" role="radio" aria-checked={selected} disabled={disabled}
                onClick={() => onChange({ option_id: o.id })}
                className={cn("flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition",
                  selected ? "border-brand-600 bg-brand-50" : "border-ink-200 bg-white hover:border-brand-300",
                  reveal && correct && "border-emerald-500 bg-emerald-50",
                  reveal && selected && !correct && "border-rose-400 bg-rose-50")}>
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold", selected ? "bg-brand-600 text-white" : "bg-ink-100 text-ink-600")}>{LETTERS[i]}</span>
                <span>{o.label}</span>
              </button>
            );
          })}
        </div>
      );
    case "multi_select": {
      const set = new Set((v.option_ids as string[] | undefined) ?? []);
      return (
        <div className="space-y-2">
          <p className="text-xs text-ink-500">Select all that apply.</p>
          {q.options.map((o) => (
            <label key={o.id} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-sm",
              set.has(o.id) ? "border-brand-600 bg-brand-50" : "border-ink-200 bg-white",
              reveal?.correct_option_ids?.includes(o.id) && "border-emerald-500")}>
              <input type="checkbox" disabled={disabled} checked={set.has(o.id)} onChange={(e) => {
                const next = new Set(set);
                if (e.target.checked) next.add(o.id); else next.delete(o.id);
                onChange({ option_ids: Array.from(next) });
              }} />
              {o.label}
            </label>
          ))}
        </div>
      );
    }
    case "fill_blank": {
      const parts = q.prompt.split(/_{3,}/);
      const blanks = (v.blanks as string[] | undefined) ?? [];
      return (
        <p className="text-lg leading-loose text-ink-900">
          {parts.map((part, i) => (
            <span key={i}>
              {part}
              {i < parts.length - 1 && (
                <input aria-label={`Blank ${i + 1}`} disabled={disabled} value={blanks[i] ?? ""} className="input mx-1 inline-block w-36 py-1"
                  onChange={(e) => { const next = [...blanks]; next[i] = e.target.value; onChange({ blanks: next }); }} />
              )}
            </span>
          ))}
        </p>
      );
    }
    case "matching": {
      const pairs = (v.pairs as Record<string, string> | undefined) ?? {};
      return (
        <div className="space-y-2">
          {(q.config.left ?? []).map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-ink-200 bg-white p-2">
              <span className="min-w-[8rem] flex-1 font-medium">{l.label}</span>
              <span aria-hidden>→</span>
              <select className="input w-auto min-w-[10rem]" disabled={disabled} value={pairs[l.id] ?? ""} aria-label={`Match for ${l.label}`}
                onChange={(e) => onChange({ pairs: { ...pairs, [l.id]: e.target.value } })}>
                <option value="">Choose…</option>
                {(q.config.right ?? []).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      );
    }
    case "ordering":
      return <OrderingInput items={q.config.items ?? []} order={v.order as string[] | undefined} disabled={disabled} onChange={(order) => onChange({ order })} />;
    case "categorize":
      return <CategorizeInput items={q.config.items ?? []} categories={q.config.categories ?? []}
        placements={(v.placements as Record<string, string> | undefined) ?? {}} disabled={disabled} onChange={(placements) => onChange({ placements })} />;
    case "open":
    case "short":
      return (
        <div>
          <Textarea rows={q.kind === "short" ? 3 : 6} disabled={disabled} maxLength={q.config.max_chars ?? 5000}
            value={(v.text as string) ?? ""} onChange={(e) => onChange({ text: e.target.value })} aria-label="Your answer" placeholder="Type your answer…" />
          <p className="hint text-right">{((v.text as string) ?? "").length}/{q.config.max_chars ?? 5000}</p>
        </div>
      );
    case "word_cloud":
      return (
        <div>
          <input className="input h-12 text-lg" disabled={disabled} maxLength={60} value={(v.text as string) ?? ""} aria-label="Your words"
            onChange={(e) => onChange({ text: e.target.value })} placeholder="Up to three words" />
          <p className="hint">Up to three words. Your class sees everyone's words as a cloud.</p>
        </div>
      );
    case "label_diagram":
      return <DiagramInput config={q.config} placements={(v.placements as Record<string, string> | undefined) ?? {}} disabled={disabled} onChange={(placements) => onChange({ placements })} />;
    case "draw":
      return <Whiteboard strokes={(v.strokes as Stroke[]) ?? []} editable={!disabled} onChange={(strokes) => onChange({ strokes })} />;
    case "file":
      return <FileAnswer value={v} onChange={onChange} disabled={disabled} prefix={uploadPrefix} />;
    case "code":
      return (
        <CodeRunner language={q.config.language ?? "javascript"} value={(v.source as string) ?? q.config.starter ?? ""} readOnly={disabled}
          tests={q.config.tests} onChange={(source) => onChange({ ...v, source, language: q.config.language ?? "javascript" })}
          onResult={(r: RunResult) => onChange({ ...v, source: (v.source as string) ?? q.config.starter ?? "", language: q.config.language ?? "javascript", run: { error: r.error, tests: r.tests } })} />
      );
    default:
      return null;
  }
}

/** Is the response complete enough to submit? */
export function isAnswered(q: PublicQuestion, v: Answer | undefined, opts?: { reasoning?: boolean }): boolean {
  if (!v) return false;
  if (opts?.reasoning !== false && requiresReasoning(q) && ((v.reasoning as string | undefined) ?? "").trim().length < MIN_REASONING) return false;
  switch (q.kind) {
    case "mcq": case "true_false": case "poll": return !!v.option_id;
    case "multi_select": return ((v.option_ids as string[]) ?? []).length > 0;
    case "fill_blank": return ((v.blanks as string[]) ?? []).some((b) => b?.trim());
    case "matching": return Object.values((v.pairs as Record<string, string>) ?? {}).some(Boolean);
    case "ordering": return ((v.order as string[]) ?? []).length > 0;
    case "categorize": case "label_diagram": return Object.values((v.placements as Record<string, string>) ?? {}).some(Boolean);
    case "word_cloud": return !!(v.text as string)?.trim();
    case "open": case "short": return !!(v.text as string)?.trim();
    case "draw": return ((v.strokes as unknown[]) ?? []).length > 0;
    case "file": return !!v.path;
    case "code": return !!(v.source as string)?.trim();
    default: return false;
  }
}

function OrderingInput({ items, order, onChange, disabled }: { items: Item[]; order?: string[]; onChange: (o: string[]) => void; disabled?: boolean }) {
  const ids = order && order.length === items.length ? order : items.map((i) => i.id);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const [drag, setDrag] = useState<number | null>(null);
  // Only a move, or "This order is my answer", answers the question: just looking at it doesn't,
  // so a skipped question isn't marked with the shuffled order.
  const answered = Boolean(order && order.length === items.length);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length) return;
    const next = [...ids];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x!);
    onChange(next);
  };
  return (
    <ol className="space-y-2">
      {ids.map((id, i) => (
        <li key={id} draggable={!disabled} onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (drag !== null) move(drag, i); setDrag(null); }}
          className="flex items-center gap-3 rounded-lg border border-ink-200 bg-white px-3 py-2">
          <span className="w-6 text-center font-bold text-ink-500">{i + 1}</span>
          <span className="flex-1 cursor-grab">{byId[id]?.label}</span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={disabled || i === 0} onClick={() => move(i, i - 1)} aria-label="Move up">↑</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={disabled || i === ids.length - 1} onClick={() => move(i, i + 1)} aria-label="Move down">↓</button>
        </li>
      ))}
      {!disabled && !answered && items.length > 1 && (
        <li className="list-none pt-1">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange(ids)}>This order is my answer</button>
        </li>
      )}
    </ol>
  );
}

/**
 * Sorting items into groups. On a phone: tap an item, then tap its group (drag and drop
 * does not work on touch screens). With a mouse, items can also be dragged. × takes one back.
 */
function CategorizeInput({ items, categories, placements, onChange, disabled }: {
  items: Item[]; categories: Item[]; placements: Record<string, string>; onChange: (p: Record<string, string>) => void; disabled?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const unplaced = items.filter((i) => !placements[i.id]);
  const place = (itemId: string, cat: string) => { onChange({ ...placements, [itemId]: cat }); setPicked(null); };
  const unplace = (itemId: string) => { const next = { ...placements }; delete next[itemId]; onChange(next); };
  const chip = (it: Item, placed: boolean) => (
    <span key={it.id} draggable={!disabled} onDragStart={(e) => { e.dataTransfer.setData("text/plain", it.id); setPicked(it.id); }}
      className={cn("inline-flex items-center gap-1 rounded-lg border bg-white text-sm shadow-sm",
        picked === it.id ? "border-brand-600 ring-2 ring-brand-600/30" : "border-ink-200")}>
      <button type="button" disabled={disabled} aria-pressed={picked === it.id} onClick={() => setPicked(picked === it.id ? null : it.id)}
        className="px-2.5 py-1.5 font-medium">{it.label}</button>
      {placed && !disabled && <button type="button" onClick={() => unplace(it.id)} aria-label={`Take ${it.label} out`} className="pr-2 text-ink-400 hover:text-ink-700">×</button>}
    </span>
  );
  return (
    <div className="space-y-3">
      <p className="hint">{picked ? `Now tap the group for “${items.find((i) => i.id === picked)?.label}”.` : "Tap an item, then tap its group."}</p>
      <div className="flex min-h-[3rem] flex-wrap gap-2 rounded-lg bg-ink-100 p-2">{unplaced.length ? unplaced.map((it) => chip(it, false)) : <span className="text-xs text-ink-500">All items placed.</span>}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        {categories.map((c) => (
          <div key={c.id} role="button" tabIndex={picked ? 0 : -1} aria-label={`Put the chosen item in ${c.label}`}
            onClick={() => { if (picked && !disabled) place(picked, c.id); }}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && picked && !disabled) { e.preventDefault(); place(picked, c.id); } }}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const id = e.dataTransfer.getData("text/plain") || picked; if (id && !disabled) place(id, c.id); }}
            className={cn("min-h-[6rem] rounded-xl border-2 border-dashed p-2 transition-colors", picked ? "cursor-pointer border-brand-500 bg-brand-50" : "border-brand-200 bg-brand-50/50")}>
            <p className="mb-2 text-[13px] font-semibold text-ink-700">{c.label}</p>
            <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>{items.filter((i) => placements[i.id] === c.id).map((it) => chip(it, true))}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A photo or document as the answer: a clear button, not the browser's bare file box. */
function FileAnswer({ value, onChange, disabled, prefix }: { value: Answer; onChange: (v: Answer) => void; disabled?: boolean; prefix?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const off = disabled || busy || !prefix;
  return (
    <div className="space-y-2">
      <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-ink-300 bg-white p-4 hover:border-brand-500", off && "pointer-events-none opacity-60")}>
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xl text-brand-700">+</span>
        <span className="min-w-0">
          <span className="block font-semibold text-ink-900">{busy ? "Uploading…" : value.name ? "Change the file" : "Add a photo or file"}</span>
          <span className="block truncate text-sm text-ink-500">{value.name ? `Attached: ${String(value.name)}` : "Take a photo of your work, or choose a file (up to 50 MB)."}</span>
        </span>
        <input type="file" className="sr-only" aria-label="Attach your file" accept="image/*,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt" disabled={off} onChange={async (e) => {
          const picked = e.target.files?.[0];
          if (!picked || !prefix) return;
          if (picked.size > 50 * 1024 * 1024) { setErr("Files must be under 50 MB."); return; }
          setBusy(true); setErr(null);
          const file = await shrinkImage(picked);
          const path = `${prefix}/${crypto.randomUUID()}-${file.name.replace(/[^A-Za-z0-9._-]+/g, "_")}`;
          const { error } = await createClient().storage.from("live-submissions").upload(path, file);
          setBusy(false);
          if (error) setErr(error.message); else onChange({ path, name: file.name, bytes: file.size });
        }} />
      </label>
      {err && <p className="text-xs text-rose-600">{err}</p>}
    </div>
  );
}
