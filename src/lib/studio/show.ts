/**
 * Presentations in the studio: the items of a show (slides, Bible readings, songs, pictures,
 * videos, cameras), what is on the projector (the "program"), and the messages between the
 * operator's console and the output window. Shared by the server (checking what is saved) and
 * the browser. Pure.
 */
import { z } from "zod";
import { standbyOk } from "./standby";

const id = z.string().min(1).max(40);
const text = (n: number) => z.string().max(n);
const url = z.string().max(2000).refine(u => /^https:\/\//i.test(u) || u.startsWith("/"), "links must start with https://");

export const ItemSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("text"), title: text(160), body: text(4000).default(""), notes: text(4000).optional() }),
  z.object({ id, type: z.literal("bible"), title: text(160), ref: text(80), translation: z.enum(["kjv", "bsb", "asv"]).default("kjv"), notes: text(4000).optional() }),
  z.object({ id, type: z.literal("song"), title: text(160), songId: z.string().uuid(), notes: text(4000).optional() }),
  z.object({ id, type: z.literal("image"), title: text(160), url, notes: text(4000).optional() }),
  z.object({ id, type: z.literal("video"), title: text(160), url, notes: text(4000).optional() }),
  z.object({ id, type: z.literal("camera"), title: text(160), notes: text(4000).optional() }),
  z.object({ id, type: z.literal("announcement"), title: text(160), body: text(4000).default(""), notes: text(4000).optional() })
]);
export type Item = z.infer<typeof ItemSchema>;
export type ItemType = Item["type"];

export const ThemeSchema = z.object({
  background: z.string().regex(/^#[0-9a-f]{6}$/i).default("#0b1220"),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#ffffff"),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).default("#f5c542"),
  font: z.enum(["sans", "serif"]).default("sans"),
  size: z.number().min(0.6).max(1.6).default(1),
  align: z.enum(["center", "left"]).default("center"),
  backgroundImage: url.nullish()
}).partial();
export type Theme = z.infer<typeof ThemeSchema>;

export const DEFAULT_THEME: Required<Omit<Theme, "backgroundImage">> & { backgroundImage: string | null } = {
  background: "#0b1220", color: "#ffffff", accent: "#f5c542", font: "sans", size: 1, align: "center", backgroundImage: null
};

export const SHOW_KINDS = [
  { id: "service", label: "Service / worship" }, { id: "assembly", label: "Assembly" }, { id: "event", label: "Event / ceremony" },
  { id: "lesson", label: "Lesson / talk" }, { id: "other", label: "Other" }
] as const;

export const ShowSchema = z.object({
  title: z.string().trim().min(1).max(160),
  kind: z.enum(["service", "assembly", "event", "lesson", "other"]).default("service"),
  service_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  items: z.array(ItemSchema).max(300).default([]),
  theme: ThemeSchema.default({})
});

/** One thing on the projector. */
export type Slide =
  | { kind: "text"; title?: string; body: string; small?: string }
  | { kind: "bible"; title: string; body: string }
  | { kind: "song"; title: string; label: string; lines: string[] }
  | { kind: "image"; url: string; title?: string }
  | { kind: "video"; url: string; title?: string }
  | { kind: "camera"; cameraId: string; title?: string };

export type LowerThird = { name: string; role?: string };

/**
 * Split screen: the screen in 2 or 3 panels side by side, each showing anything (a verse, song
 * words, a slide, a picture, a video or a camera). `active` is the panel the next slide goes to.
 */
export type Split = { panels: (Slide | null)[]; active: number };

/** Everything the output window shows. */
export type Program = {
  slide: Slide | null;
  /** Black screen (the slide stays ready). */
  black: boolean;
  /** Only the background or the school logo. */
  clear: boolean;
  logo: boolean;
  lowerThird: LowerThird | null;
  /** A camera shown behind or beside the slide. */
  camera: string | null;
  layout: "full" | "pip" | "split" | "lower";
  /** Scrolling message along the bottom. */
  ticker: string | null;
  /** Split screen, or null for one thing on the whole screen. */
  split?: Split | null;
  /** What shows when nothing is live: null for black, "builtin:<id>" or a picture's address. */
  standby?: string | null;
  /** Show the standby screen now (what was showing stays ready). */
  holding?: boolean;
  theme: Theme;
  /** Increases on every change, so a late message never replaces a newer one. */
  rev: number;
};

export const EMPTY_PROGRAM: Program = { slide: null, black: false, clear: false, logo: false, lowerThird: null, camera: null, layout: "full", ticker: null, split: null, theme: {}, rev: 0 };

const SlideSchema: z.ZodType<Slide> = z.union([
  z.object({ kind: z.literal("text"), title: text(160).optional(), body: text(4000), small: text(300).optional() }),
  z.object({ kind: z.literal("bible"), title: text(160), body: text(6000) }),
  z.object({ kind: z.literal("song"), title: text(160), label: text(60), lines: z.array(text(300)).max(20) }),
  z.object({ kind: z.literal("image"), url, title: text(160).optional() }),
  z.object({ kind: z.literal("video"), url, title: text(160).optional() }),
  z.object({ kind: z.literal("camera"), cameraId: z.string().uuid(), title: text(160).optional() })
]);

/** What the console saves to the server (so a reload or a second laptop carries on). */
export const ProgramSchema = z.object({
  slide: SlideSchema.nullable(), black: z.boolean(), clear: z.boolean(), logo: z.boolean(),
  lowerThird: z.object({ name: text(80), role: text(120).optional() }).nullable(),
  camera: z.string().uuid().nullable(), layout: z.enum(["full", "pip", "split", "lower"]),
  ticker: text(300).nullable(), theme: ThemeSchema, rev: z.number().int().min(0),
  split: z.object({ panels: z.array(SlideSchema.nullable()).min(2).max(3), active: z.number().int().min(0).max(2) })
    .refine(s => s.active < s.panels.length, "active panel out of range").nullish(),
  standby: z.string().max(2000).refine(standbyOk, "choose a standby picture from the list or an https:// link").nullish(),
  holding: z.boolean().optional()
});

/** Changes the number of panels: 1 is the whole screen. What is showing stays on screen. */
export function setPanels(p: Program, count: 1 | 2 | 3): Program {
  if (count === 1) {
    const s = p.split;
    return { ...p, split: null, slide: s ? (s.panels[s.active] ?? s.panels.find(Boolean) ?? p.slide) : p.slide };
  }
  const old = p.split?.panels ?? [p.slide];
  const panels = Array.from({ length: count }, (_, i) => old[i] ?? null);
  // The next slide goes to the first empty panel (or the last one when all are full).
  const empty = panels.findIndex(x => !x);
  return { ...p, split: { panels, active: empty < 0 ? count - 1 : empty } };
}

/** Puts a slide on screen: into the chosen panel when the screen is split, else on the whole screen. */
export function showSlide(p: Program, slide: Slide): Program {
  if (!p.split) return { ...p, slide, black: false, clear: false, holding: false };
  const panels = p.split.panels.map((x, i) => (i === p.split!.active ? slide : x));
  return { ...p, split: { ...p.split, panels }, black: false, clear: false, holding: false };
}

/** Empties one panel of the split screen. */
export function clearPanel(p: Program, i: number): Program {
  if (!p.split) return p;
  return { ...p, split: { ...p.split, panels: p.split.panels.map((x, j) => (j === i ? null : x)) } };
}

export const PANEL_NAMES: Record<number, string[]> = { 2: ["Left", "Right"], 3: ["Left", "Middle", "Right"] };

/** Messages from the console to the output window (BroadcastChannel and postMessage). */
export type OutputMessage =
  | { type: "program"; program: Program; school?: { name: string; logo: string | null } }
  | { type: "hello" }
  | { type: "video"; action: "play" | "pause" | "restart" };

export const channelName = (key: string) => `ss-studio-${key}`;

/**
 * Where Next (d = 1) or Prev (d = -1) goes: the next slide of the open item, or past its last
 * (first) slide into the next (previous) item of the order. With nothing open, Next starts the
 * order. `at` is the open item's place in the order, -1 when it is not in the order (a passage or
 * song opened from the side panel); `pos` is the slide on screen, -1 for none yet.
 */
export function stepTarget(o: { open: boolean; at: number; pos: number; count: number; items: number }, d: 1 | -1):
  { move: "slide"; index: number } | { move: "item"; item: number } | null {
  if (!o.open) return d > 0 && o.items > 0 ? { move: "item", item: 0 } : null;
  const i = o.pos + d;
  if (o.count > 0 && i >= 0 && i < o.count) return { move: "slide", index: i };
  if (o.at < 0) return null;
  const t = o.at + d;
  return t >= 0 && t < o.items ? { move: "item", item: t } : null;
}

/** A short random id for a new item. */
export const newItemId = () => Math.random().toString(36).slice(2, 10);

/** YouTube links become embeddable; other https links are played as files. */
export function videoEmbed(u: string): { kind: "youtube"; src: string } | { kind: "file"; src: string } {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(u);
  if (m) return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0&modestbranding=1` };
  return { kind: "file", src: u };
}
