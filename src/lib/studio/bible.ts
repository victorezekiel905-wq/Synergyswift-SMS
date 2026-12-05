/**
 * The Bible in the presentation studio: the 66 books, references typed or spoken ("John 3:16",
 * "first Corinthians thirteen verses four to seven", "Psalm twenty three"), checking that a reference
 * exists, and reading verses from the translations shipped with the app (public domain only, files in
 * public/bible; licensed translations are added only with the publisher's licence).
 * Pure functions apart from loadTranslation (which fetches the file once and keeps it).
 */
import { VERSE_COUNTS } from "./bible-counts";

export type Book = { id: number; name: string; short: string; aliases: string[] };

const B: [string, string, string[]][] = [
  ["Genesis", "Gen", ["gen", "ge", "gn"]], ["Exodus", "Exod", ["exo", "ex", "exod"]], ["Leviticus", "Lev", ["lev", "le", "lv"]],
  ["Numbers", "Num", ["num", "nu", "nm", "nb"]], ["Deuteronomy", "Deut", ["deut", "de", "dt", "deu"]], ["Joshua", "Josh", ["josh", "jos", "jsh"]],
  ["Judges", "Judg", ["judg", "jdg", "jg", "jdgs"]], ["Ruth", "Ruth", ["rth", "ru"]], ["1 Samuel", "1 Sam", ["1 sam", "1 sa", "1samuel", "1sam", "1 sm"]],
  ["2 Samuel", "2 Sam", ["2 sam", "2 sa", "2samuel", "2sam", "2 sm"]], ["1 Kings", "1 Kgs", ["1 kgs", "1 ki", "1kings", "1kgs"]], ["2 Kings", "2 Kgs", ["2 kgs", "2 ki", "2kings", "2kgs"]],
  ["1 Chronicles", "1 Chr", ["1 chr", "1 ch", "1 chron", "1chronicles"]], ["2 Chronicles", "2 Chr", ["2 chr", "2 ch", "2 chron", "2chronicles"]], ["Ezra", "Ezra", ["ezr"]],
  ["Nehemiah", "Neh", ["neh", "ne"]], ["Esther", "Esth", ["esth", "est", "es"]], ["Job", "Job", ["jb"]],
  ["Psalms", "Ps", ["psalm", "ps", "psa", "pss", "psm"]], ["Proverbs", "Prov", ["prov", "pro", "prv", "pr", "proverb"]], ["Ecclesiastes", "Eccl", ["eccl", "ecc", "ec", "qoh", "eccles"]],
  ["Song of Solomon", "Song", ["song of songs", "songs of solomon", "song", "sos", "canticles", "so"]], ["Isaiah", "Isa", ["isa", "is"]], ["Jeremiah", "Jer", ["jer", "je", "jr"]],
  ["Lamentations", "Lam", ["lam", "la"]], ["Ezekiel", "Ezek", ["ezek", "eze", "ezk"]], ["Daniel", "Dan", ["dan", "da", "dn"]],
  ["Hosea", "Hos", ["hos", "ho"]], ["Joel", "Joel", ["jl"]], ["Amos", "Amos", ["am"]],
  ["Obadiah", "Obad", ["obad", "ob"]], ["Jonah", "Jonah", ["jnh", "jon"]], ["Micah", "Mic", ["mic", "mc"]],
  ["Nahum", "Nah", ["nah", "na"]], ["Habakkuk", "Hab", ["hab", "hb"]], ["Zephaniah", "Zeph", ["zeph", "zep", "zp"]],
  ["Haggai", "Hag", ["hag", "hg"]], ["Zechariah", "Zech", ["zech", "zec", "zc"]], ["Malachi", "Mal", ["mal", "ml"]],
  ["Matthew", "Matt", ["matt", "mt", "mat"]], ["Mark", "Mark", ["mrk", "mk", "mr"]], ["Luke", "Luke", ["luk", "lk"]],
  ["John", "John", ["jhn", "jn", "joh"]], ["Acts", "Acts", ["act", "ac", "acts of the apostles"]], ["Romans", "Rom", ["rom", "ro", "rm"]],
  ["1 Corinthians", "1 Cor", ["1 cor", "1 co", "1corinthians", "1cor"]], ["2 Corinthians", "2 Cor", ["2 cor", "2 co", "2corinthians", "2cor"]], ["Galatians", "Gal", ["gal", "ga"]],
  ["Ephesians", "Eph", ["eph", "ephes"]], ["Philippians", "Phil", ["phil", "php", "pp"]], ["Colossians", "Col", ["col", "co"]],
  ["1 Thessalonians", "1 Thess", ["1 thess", "1 th", "1 thes", "1thessalonians"]], ["2 Thessalonians", "2 Thess", ["2 thess", "2 th", "2 thes", "2thessalonians"]],
  ["1 Timothy", "1 Tim", ["1 tim", "1 ti", "1timothy"]], ["2 Timothy", "2 Tim", ["2 tim", "2 ti", "2timothy"]], ["Titus", "Titus", ["tit", "ti"]],
  ["Philemon", "Phlm", ["phlm", "phm", "philem"]], ["Hebrews", "Heb", ["heb"]], ["James", "Jas", ["jas", "jm", "jms"]],
  ["1 Peter", "1 Pet", ["1 pet", "1 pe", "1 pt", "1peter"]], ["2 Peter", "2 Pet", ["2 pet", "2 pe", "2 pt", "2peter"]], ["1 John", "1 John", ["1 jn", "1 jhn", "1john"]],
  ["2 John", "2 John", ["2 jn", "2 jhn", "2john"]], ["3 John", "3 John", ["3 jn", "3 jhn", "3john"]], ["Jude", "Jude", ["jud", "jd"]],
  ["Revelation", "Rev", ["rev", "re", "revelations", "the revelation", "apocalypse"]]
];
export const BOOKS: Book[] = B.map(([name, short, aliases], i) => ({ id: i + 1, name, short, aliases }));

/** Chapters in a book, and verses in a chapter (0 when out of range). */
export const chaptersIn = (book: number) => VERSE_COUNTS[book - 1]?.length ?? 0;
export const versesIn = (book: number, chapter: number) => VERSE_COUNTS[book - 1]?.[chapter - 1] ?? 0;

// ---------------------------------------------------------------- words to numbers (speech)

const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINAL: Record<string, string> = { first: "1", second: "2", third: "3", "1st": "1", "2nd": "2", "3rd": "3", i: "1", ii: "2", iii: "3" };

/**
 * Spoken numbers to digits: "twenty three" -> "23", "one hundred and nineteen" -> "119", "twenty-one" -> "21".
 * Leaves every other word alone.
 */
export function wordsToDigits(text: string): string {
  const words = text.toLowerCase().replace(/([a-z])-(?=[a-z])/g, "$1 ").replace(/\s*-\s*/g, " - ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i]!.replace(/[^a-z0-9:]/g, "");
    if (!(w in UNITS) && !(w in TENS) && w !== "hundred") { out.push(words[i]!); i++; continue; }
    let n = 0, cur = 0, used = 0;
    while (i < words.length) {
      const x = words[i]!.replace(/[^a-z]/g, "");
      if (x in UNITS && (used === 0 || cur % 10 === 0 || cur >= 100)) { cur += UNITS[x]!; }
      else if (x in TENS && (used === 0 || cur >= 100)) { cur += TENS[x]!; }
      else if (x === "hundred" && used > 0) { cur = (cur || 1) * 100; }
      else if (x === "and" && cur >= 100 && i + 1 < words.length && (words[i + 1]!.replace(/[^a-z]/g, "") in UNITS || words[i + 1]!.replace(/[^a-z]/g, "") in TENS)) { /* "one hundred and nineteen" */ }
      else break;
      used++; i++;
      // "three sixteen": two separate numbers (a unit after a unit ends the first).
      const next = words[i]?.replace(/[^a-z]/g, "") ?? "";
      if (cur < 100 && cur % 10 !== 0 && cur >= 1 && (next in UNITS || next in TENS)) break;
      if (cur >= 10 && cur < 20 && (next in UNITS || next in TENS)) break;
    }
    n += cur;
    out.push(String(n));
  }
  return out.join(" ");
}

// ---------------------------------------------------------------- references

export type Ref = { book: number; chapter: number; verse: number | null; verseEnd: number | null };

/** "John 3:16", "1 Corinthians 13:4-7", "Psalm 23", "Genesis 1". */
export function formatRef(r: Ref): string {
  const b = BOOKS[r.book - 1]!.name;
  const book = r.book === 19 && r.verse === null ? "Psalm" : b;
  if (r.verse === null) return `${book} ${r.chapter}`;
  return `${book} ${r.chapter}:${r.verse}${r.verseEnd && r.verseEnd !== r.verse ? `-${r.verseEnd}` : ""}`;
}

/** Whether a reference exists (book, chapter and verses in range). */
export function validRef(r: Ref): boolean {
  if (r.book < 1 || r.book > 66) return false;
  if (r.chapter < 1 || r.chapter > chaptersIn(r.book)) return false;
  const max = versesIn(r.book, r.chapter);
  if (r.verse !== null && (r.verse < 1 || r.verse > max)) return false;
  if (r.verseEnd !== null && (r.verse === null || r.verseEnd < r.verse || r.verseEnd > max)) return false;
  return true;
}

// Every way of naming a book, longest first (so "1 John" is matched before "John", "Song of Songs" before "Song").
const NAMES: { re: string; book: number }[] = (() => {
  const all: { name: string; book: number }[] = [];
  for (const b of BOOKS) for (const n of [b.name, b.short, ...b.aliases]) all.push({ name: n.toLowerCase(), book: b.id });
  // Numbered books: "first corinthians", "1st corinthians", "i corinthians" (normalised to "1 corinthians" before matching).
  const seen = new Set<string>();
  return all.filter(x => { const k = x.name.replace(/\s+/g, " "); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.name.length - a.name.length)
    .map(x => ({ re: x.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"), book: x.book }));
})();
// (No lookbehind: older iPhones cannot load a file that has one. The character before the name is matched instead.)
const NAME_RE = new RegExp(`(^|[^a-z])(${NAMES.map(n => n.re).join("|")})(?![a-z])`, "gi");
const bookOf = (matched: string): number | null => {
  const m = matched.toLowerCase().replace(/\s+/g, " ").trim();
  for (const n of NAMES) if (new RegExp(`^${n.re}$`, "i").test(m)) return n.book;
  return null;
};

/** Text normalised for finding references: numbers as digits, "first John" as "1 John". */
function normalise(text: string): string {
  let t = wordsToDigits(text.replace(/[–—]/g, "-"));
  t = t.replace(/\b(first|second|third|1st|2nd|3rd)\s+(?=[a-z])/gi, (m, w: string) => `${ORDINAL[w.toLowerCase()]} `);
  t = t.replace(/\b(iii|ii|i)\s+(?=(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john)\b)/gi, (m, w: string) => `${ORDINAL[w.toLowerCase()]} `);
  return t;
}

/** Book names that are also everyday English words. */
const EVERYDAY = new Set(["job", "numbers", "judges", "song", "mark", "acts", "act", "james", "titus", "jude", "amos", "joel", "ruth"]);

// After a book name: "3:16", "3 16", "3 v 16", "chapter 3 verse 16", "3 verses 16 to 18", "3:16-18", "chapter 1".
const AFTER = /^[\s,.]*(?:chapter\s*|ch\.?\s*|chap\.?\s*)?(\d{1,3})(?:\s*(?::|\.|,)?\s*(?:verses?|vs?\.?|v\.?)?\s*(\d{1,3})(?:\s*(?:-|to|through|thru|and)\s*(?:verse\s*)?(\d{1,3}))?)?/i;

/**
 * Every Bible reference in a piece of text or a transcript, in order, valid ones only.
 * "turn with me to John chapter three verse sixteen" -> John 3:16.
 */
export function findRefs(text: string): (Ref & { label: string; at: number })[] {
  const t = normalise(text);
  const found: (Ref & { label: string; at: number })[] = [];
  NAME_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NAME_RE.exec(t))) {
    const name = m[2]!, start = m.index + m[1]!.length;
    // Start the next search at the name's end, so its last letter can begin nothing and a following name is still seen.
    NAME_RE.lastIndex = start + name.length;
    const book = bookOf(name);
    if (!book) continue;
    const rest = t.slice(start + name.length);
    const a = AFTER.exec(rest);
    if (!a) continue;
    const chapter = Number(a[1]);
    let verse = a[2] ? Number(a[2]) : null, verseEnd = a[3] ? Number(a[3]) : null;
    // One-chapter books: "Jude 3" means verse 3.
    if (chaptersIn(book) === 1 && verse === null && chapter > 1) { verse = chapter; }
    const r: Ref = { book, chapter: chaptersIn(book) === 1 && verse !== null && !a[2] ? 1 : chapter, verse, verseEnd };
    if (verseEnd !== null && verse !== null && verseEnd < verse) r.verseEnd = null;
    if (!validRef(r)) continue;
    // Short abbreviations ("is", "am", "so", "co") are everyday words: only count them before a chapter:verse.
    if (name.length <= 2 && !/^\s*\d+\s*[:.]\s*\d+/.test(rest)) continue;
    // Books named like everyday words ("give me numbers 3 to 5", "Mark 2 people", "acts 4") need a verse
    // or the word "chapter", unless the speaker said "the book of".
    if (EVERYDAY.has(name.toLowerCase()) && verse === null && !/chapter|ch\b|chap/i.test(a[0]) && !/book of\s*$/i.test(t.slice(Math.max(0, start - 12), start))) continue;
    found.push({ ...r, label: formatRef(r), at: start });
    NAME_RE.lastIndex = start + name.length + a[0].length;
  }
  return found;
}

/** One reference typed in a search box, or null. */
export function parseRef(text: string): Ref | null {
  const r = findRefs(text)[0];
  return r ? { book: r.book, chapter: r.chapter, verse: r.verse, verseEnd: r.verseEnd } : null;
}

// ---------------------------------------------------------------- translations

export type Translation = { code: string; name: string; year: number; licence: string; books: { n: string; c: string[][] }[] };
export const TRANSLATIONS = [
  { code: "kjv", name: "King James Version", short: "KJV" },
  { code: "bsb", name: "Berean Standard Bible", short: "BSB" },
  { code: "asv", name: "American Standard Version", short: "ASV" }
] as const;
export type TranslationCode = (typeof TRANSLATIONS)[number]["code"];

const loaded = new Map<string, Promise<Translation>>();
/** A translation's text (about 1.2 MB the first time; then from memory, and from the device when offline). */
export function loadTranslation(code: TranslationCode): Promise<Translation> {
  let p = loaded.get(code);
  if (!p) {
    p = fetch(`/bible/${code}.json`).then(r => { if (!r.ok) throw new Error("Could not load the Bible text."); return r.json() as Promise<Translation>; });
    p.catch(() => loaded.delete(code));
    loaded.set(code, p);
  }
  return p;
}

export type Verse = { verse: number; text: string };
/** The verses of a reference (a whole chapter when no verse is given). Verses a translation leaves out are marked. */
export function passage(t: Translation, r: Ref): Verse[] {
  const ch = t.books[r.book - 1]?.c[r.chapter - 1];
  if (!ch) return [];
  const from = r.verse ?? 1, to = r.verseEnd ?? r.verse ?? ch.length;
  const out: Verse[] = [];
  for (let v = from; v <= Math.min(to, ch.length); v++) out.push({ verse: v, text: ch[v - 1] || "(This verse is not in this translation.)" });
  return out;
}

/** Verses containing all the words searched for (case-insensitive), at most `limit`. */
export function search(t: Translation, query: string, limit = 50): { ref: Ref; label: string; text: string }[] {
  const words = query.toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9']/g, "")).filter(w => w.length > 1);
  if (!words.length) return [];
  const out: { ref: Ref; label: string; text: string }[] = [];
  t.books.forEach((b, bi) => b.c.forEach((ch, ci) => ch.forEach((text, vi) => {
    if (out.length >= limit || !text) return;
    const low = text.toLowerCase();
    if (words.every(w => low.includes(w))) {
      const ref = { book: bi + 1, chapter: ci + 1, verse: vi + 1, verseEnd: null };
      out.push({ ref, label: formatRef(ref), text });
    }
  })));
  return out;
}

/**
 * A passage as projector slides: at most `maxChars` of text per slide, never splitting a verse,
 * each slide titled with its own reference.
 */
export function passageSlides(t: Translation, r: Ref, maxChars = 320): { title: string; body: string }[] {
  const verses = passage(t, r);
  const slides: { title: string; body: string }[] = [];
  let cur: Verse[] = [];
  const flush = () => {
    if (!cur.length) return;
    const ref: Ref = { book: r.book, chapter: r.chapter, verse: cur[0]!.verse, verseEnd: cur.length > 1 ? cur[cur.length - 1]!.verse : null };
    slides.push({ title: `${formatRef(ref)} (${t.code.toUpperCase()})`, body: cur.map(v => (cur.length > 1 ? `${v.verse} ` : "") + v.text).join(" ") });
    cur = [];
  };
  for (const v of verses) {
    const len = cur.reduce((n, x) => n + x.text.length, 0);
    if (cur.length && len + v.text.length > maxChars) flush();
    cur.push(v);
  }
  flush();
  return slides;
}
