/**
 * Songs in the presentation studio: lyrics pasted as plain text become labelled sections
 * (Verse 1, Chorus, Bridge…) and each section becomes one or more projector slides.
 * Pure functions, unit tested.
 */

export type Section = { label: string; lines: string[] };

// Single letters count only with a number ("V1", "C2"), so a lyric line "B" or "C" stays a lyric.
const HEAD = /^\s*[\[(]?\s*(?:(verse|chorus|refrain|pre[-\s]?chorus|bridge|tag|intro|outro|ending|interlude|vamp|coda)\s*\.?\s*(\d{0,2})|(v|c|b)\s*\.?\s*(\d{1,2}))\s*[\])]?\s*:?\s*$/i;
const NAMES: Record<string, string> = { v: "Verse", verse: "Verse", c: "Chorus", ch: "Chorus", chorus: "Chorus", refrain: "Chorus", b: "Bridge", bridge: "Bridge",
  tag: "Tag", intro: "Intro", outro: "Outro", ending: "Ending", interlude: "Interlude", vamp: "Vamp", coda: "Coda" };

function headLabel(line: string): string | null {
  const m = HEAD.exec(line);
  if (!m) return null;
  const word = (m[1] ?? m[3]!).toLowerCase().replace(/[-\s]/g, "");
  const num = m[2] || m[4];
  const name = word.startsWith("pre") ? "Pre-chorus" : NAMES[word] ?? "Verse";
  return num ? `${name} ${Number(num)}` : name;
}

const key = (lines: string[]) => lines.join(" ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Lyrics text to sections. Headings such as "Verse 1", "[Chorus]" or "Bridge:" start a section;
 * otherwise a blank line does. Unlabelled blocks are numbered verses, and a block that appears more
 * than once is the chorus (each repeat is kept, so the order can be followed as sung).
 */
export function splitLyrics(text: string): Section[] {
  const raw = text.replace(/\r\n?/g, "\n").split("\n").map(l => l.replace(/\s+/g, " ").trim());
  const blocks: { label: string | null; lines: string[] }[] = [];
  let cur: { label: string | null; lines: string[] } | null = null;
  for (const line of raw) {
    const h = headLabel(line);
    if (h) { cur = { label: h, lines: [] }; blocks.push(cur); continue; }
    if (!line) { if (cur && cur.lines.length) cur = null; continue; }
    if (!cur) { cur = { label: null, lines: [] }; blocks.push(cur); }
    cur.lines.push(line);
  }
  const kept = blocks.filter(b => b.lines.length);
  const counts = new Map<string, number>();
  for (const b of kept) counts.set(key(b.lines), (counts.get(key(b.lines)) ?? 0) + 1);
  // A heading with no lines under it ("Chorus" again) repeats the last section of that name.
  const byLabel = new Map<string, string[]>();
  for (const b of blocks) if (b.label && b.lines.length) byLabel.set(b.label, b.lines);
  const out: Section[] = [];
  let verse = 0;
  for (const b of blocks) {
    if (!b.lines.length) {
      const again = b.label ? byLabel.get(b.label) : undefined;
      if (again) out.push({ label: b.label!, lines: again });
      continue;
    }
    let label = b.label;
    if (!label) label = (counts.get(key(b.lines)) ?? 0) > 1 ? "Chorus" : `Verse ${++verse}`;
    else if (/^Verse \d+$/.test(label)) verse = Math.max(verse, Number(label.slice(6)));
    out.push({ label, lines: b.lines });
  }
  return out;
}

/** Sections back to text, with their headings (for editing). */
export const joinLyrics = (sections: Section[]) => sections.map(s => `[${s.label}]\n${s.lines.join("\n")}`).join("\n\n");

export type LyricSlide = { label: string; lines: string[] };

/** Each section as slides of at most `perSlide` lines (a long verse is split evenly, never one line alone). */
export function songSlides(sections: Section[], perSlide = 4): LyricSlide[] {
  const out: LyricSlide[] = [];
  for (const s of sections) {
    const n = Math.max(1, Math.ceil(s.lines.length / perSlide));
    const size = Math.ceil(s.lines.length / n);
    for (let i = 0; i < n; i++) {
      const lines = s.lines.slice(i * size, (i + 1) * size);
      if (lines.length) out.push({ label: n > 1 ? `${s.label} (${i + 1}/${n})` : s.label, lines });
    }
  }
  return out;
}

/** The first line of the song (for lists and search). */
export const firstLine = (sections: Section[]) => sections[0]?.lines[0] ?? "";
