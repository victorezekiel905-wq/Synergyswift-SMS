/**
 * An item of the running order as projector slides: words split at "---" lines, a Bible passage
 * (once its translation is loaded), a song's sections, a picture or video, or the phone cameras.
 * Shared by the console and the planner, so a plan shows exactly the slides that will be projected.
 */
import { parseRef, passageSlides, type Translation } from "./bible";
import { songSlides, type Section } from "./lyrics";
import type { Item, Slide } from "./show";

export type SlideSources = {
  bible: Translation | null;
  songs: { id: string; title: string; sections: Section[] }[];
  cameras?: { id: string; name: string }[];
};

export function itemSlides(it: Item, src: SlideSources): Slide[] {
  if (it.type === "text" || it.type === "announcement") {
    const parts = (it.body || "").split(/\n\s*---+\s*\n/).map(s => s.trim());
    return parts.length > 1 || parts[0] ? parts.map((body, i) => ({ kind: "text" as const, title: i === 0 ? it.title : undefined, body })) : [{ kind: "text", title: it.title, body: "" }];
  }
  if (it.type === "bible") {
    const r = parseRef(it.ref);
    if (!r || !src.bible || src.bible.code !== it.translation) return [];
    return passageSlides(src.bible, r).map(s => ({ kind: "bible" as const, title: s.title, body: s.body }));
  }
  if (it.type === "song") {
    const s = src.songs.find(x => x.id === it.songId);
    return s ? songSlides(s.sections).map(sl => ({ kind: "song" as const, title: s.title, label: sl.label, lines: sl.lines })) : [];
  }
  if (it.type === "image" || it.type === "video") return [{ kind: it.type, url: it.url, title: it.title }];
  return (src.cameras ?? []).map(c => ({ kind: "camera" as const, cameraId: c.id, title: c.name }));
}
