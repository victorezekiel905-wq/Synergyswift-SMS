/**
 * The listening assistant: turns what the speaker says (a live transcript) into suggestions for the
 * operator. Bible references said aloud ("turn to John chapter three verse sixteen"), verses quoted
 * without a reference, and lines of songs in the library. Nothing goes on the projector until the
 * operator chooses it. Also writes the transcript as text or subtitles (SRT). Pure, unit tested.
 */
import { findRefs, formatRef, type Ref, type Translation } from "./bible";
import type { Section } from "./lyrics";

export type Line = { at: number; text: string };

export type Suggestion =
  | { kind: "ref"; key: string; label: string; ref: Ref; heard: string; at: number }
  | { kind: "quote"; key: string; label: string; ref: Ref; heard: string; text: string; at: number; score: number }
  | { kind: "song"; key: string; label: string; songId: string; section: number; heard: string; at: number; score: number };

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(w => w.length > 1);
const STOP = new Set(["the", "and", "of", "to", "in", "that", "he", "it", "is", "for", "unto", "be", "his", "a", "i", "was", "with", "as", "not", "they", "them", "shall", "him", "you", "my", "me", "we", "on", "all", "but", "this", "have", "are", "so", "by", "will", "from", "your", "thy", "thou", "thee", "ye", "our", "us", "at", "or", "an", "there", "what", "which", "when", "who", "if", "do", "no"]);
const keywords = (s: string) => words(s).filter(w => !STOP.has(w));

/** References said in a piece of transcript. */
export function refSuggestions(line: Line): Suggestion[] {
  return findRefs(line.text).map(r => {
    const ref = { book: r.book, chapter: r.chapter, verse: r.verse, verseEnd: r.verseEnd };
    return { kind: "ref" as const, key: `ref:${formatRef(ref)}`, label: formatRef(ref), ref, heard: line.text, at: line.at };
  });
}

/** Word index of a translation for finding quoted verses quickly (built once, ~30k verses). */
export type QuoteIndex = { t: Translation; byWord: Map<string, number[]>; refs: Ref[] };
export function buildQuoteIndex(t: Translation): QuoteIndex {
  const byWord = new Map<string, number[]>();
  const refs: Ref[] = [];
  t.books.forEach((b, bi) => b.c.forEach((ch, ci) => ch.forEach((text, vi) => {
    if (!text) return;
    const n = refs.push({ book: bi + 1, chapter: ci + 1, verse: vi + 1, verseEnd: null }) - 1;
    for (const w of new Set(keywords(text))) { let a = byWord.get(w); if (!a) byWord.set(w, a = []); a.push(n); }
  })));
  return { t, byWord, refs };
}

/**
 * A verse the speaker seems to be quoting: at least `minWords` uncommon words of the line all in one
 * verse, and most of the line's words in it. Rare words count more, so "for God so loved the world"
 * finds John 3:16 and not every verse with "God" in it.
 */
export function quoteSuggestion(ix: QuoteIndex, line: Line, minWords = 4): Suggestion | null {
  const kw = [...new Set(keywords(line.text))];
  if (kw.length < minWords) return null;
  const total = ix.refs.length;
  const score = new Map<number, number>();
  for (const w of kw) {
    const list = ix.byWord.get(w);
    if (!list || list.length > total / 8) continue; // too common to tell verses apart
    const weight = Math.log(total / list.length);
    for (const n of list) score.set(n, (score.get(n) ?? 0) + weight);
  }
  let best = -1, bestScore = 0;
  for (const [n, s] of score) if (s > bestScore) { best = n; bestScore = s; }
  if (best < 0) return null;
  const ref = ix.refs[best]!;
  const verse = ix.t.books[ref.book - 1]!.c[ref.chapter - 1]![ref.verse! - 1]!;
  const inVerse = new Set(keywords(verse));
  const hits = kw.filter(w => inVerse.has(w)).length;
  if (hits < minWords || hits / kw.length < 0.6) return null;
  const label = formatRef(ref);
  return { kind: "quote", key: `ref:${label}`, label, ref, heard: line.text, text: verse, at: line.at, score: Math.round((hits / kw.length) * 100) };
}

/** A song line being sung or read: most of a line's words match a section of a song in the library. */
export function songSuggestion(songs: { id: string; title: string; sections: Section[] }[], line: Line, minWords = 3): Suggestion | null {
  const heard = keywords(line.text);
  if (heard.length < minWords) return null;
  const set = new Set(heard);
  let best: Suggestion | null = null;
  for (const s of songs) s.sections.forEach((sec, i) => {
    const sw = new Set(keywords(sec.lines.join(" ")));
    const hits = [...set].filter(w => sw.has(w)).length;
    const score = Math.round((hits / set.size) * 100);
    if (hits >= minWords && score >= 70 && (!best || score > (best as { score: number }).score)) {
      best = { kind: "song", key: `song:${s.id}:${i}`, label: `${s.title}: ${sec.label}`, songId: s.id, section: i, heard: line.text, at: line.at, score };
    }
  });
  return best;
}

/** Everything one line of transcript suggests, best first, without repeating a key already suggested. */
export function suggest(line: Line, opts: { quotes?: QuoteIndex | null; songs?: { id: string; title: string; sections: Section[] }[]; seen?: Set<string> } = {}): Suggestion[] {
  const out: Suggestion[] = [...refSuggestions(line)];
  if (!out.length && opts.quotes) { const q = quoteSuggestion(opts.quotes, line); if (q) out.push(q); }
  if (opts.songs?.length) { const s = songSuggestion(opts.songs, line); if (s) out.push(s); }
  const seen = opts.seen;
  return seen ? out.filter(s => (seen.has(s.key) ? false : (seen.add(s.key), true))) : out;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const stamp = (ms: number) => { const s = Math.max(0, ms); return `${pad(Math.floor(s / 3600000))}:${pad(Math.floor(s / 60000) % 60)}:${pad(Math.floor(s / 1000) % 60)},${pad(Math.floor(s % 1000), 3)}`; };

/** Subtitles: each line from when it was said until the next one (at most 6 seconds). Times from `start`. */
export function toSrt(lines: Line[], start = lines[0]?.at ?? 0): string {
  return lines.map((l, i) => {
    const from = l.at - start, next = lines[i + 1] ? lines[i + 1]!.at - start : from + 4000;
    return `${i + 1}\n${stamp(from)} --> ${stamp(Math.min(next, from + 6000))}\n${l.text}\n`;
  }).join("\n");
}

/** Plain text with the time of each line. */
export function toText(lines: Line[], timeZone?: string): string {
  return lines.map(l => `[${new Date(l.at).toLocaleTimeString("en-GB", { timeZone, hour12: false })}] ${l.text}`).join("\n");
}
