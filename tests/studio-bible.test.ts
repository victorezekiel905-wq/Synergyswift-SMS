import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findRefs, parseRef, wordsToDigits, formatRef, validRef, passage, passageSlides, search, BOOKS, chaptersIn, versesIn, type Translation } from "../src/lib/studio/bible";

const labels = (s: string) => findRefs(s).map(r => r.label);
const kjv = JSON.parse(readFileSync(join(__dirname, "..", "public", "bible", "kjv.json"), "utf8")) as Translation;

describe("Bible books and counts", () => {
  it("has 66 books with the right chapter and verse counts", () => {
    expect(BOOKS).toHaveLength(66);
    expect(chaptersIn(19)).toBe(150);
    expect(versesIn(19, 119)).toBe(176);
    expect(versesIn(43, 3)).toBe(36);
    expect(chaptersIn(65)).toBe(1);
  });
  it("matches the shipped text", () => {
    expect(kjv.books).toHaveLength(66);
    kjv.books.forEach((b, i) => expect(b.c.length).toBe(chaptersIn(i + 1)));
  });
});

describe("spoken numbers", () => {
  it("turns words into digits", () => {
    expect(wordsToDigits("psalm twenty three")).toBe("psalm 23");
    expect(wordsToDigits("psalm one hundred and nineteen")).toBe("psalm 119");
    expect(wordsToDigits("twenty-one")).toBe("21");
    expect(wordsToDigits("john three sixteen")).toBe("john 3 16");
  });
});

describe("finding references", () => {
  it("reads typed references", () => {
    expect(labels("John 3:16")).toEqual(["John 3:16"]);
    expect(labels("1 Cor 13:4-7")).toEqual(["1 Corinthians 13:4-7"]);
    expect(labels("Psalm 23")).toEqual(["Psalm 23"]);
    expect(labels("Gen 1")).toEqual(["Genesis 1"]);
    expect(labels("Rom. 8:28, then Eph 2:8-9")).toEqual(["Romans 8:28", "Ephesians 2:8-9"]);
  });
  it("reads spoken references", () => {
    expect(labels("turn with me to John chapter three verse sixteen")).toEqual(["John 3:16"]);
    expect(labels("first Corinthians thirteen verses four to seven")).toEqual(["1 Corinthians 13:4-7"]);
    expect(labels("let us read Psalm twenty three")).toEqual(["Psalm 23"]);
    expect(labels("Genesis chapter one")).toEqual(["Genesis 1"]);
    expect(labels("Matthew 5 verses 1 to 12")).toEqual(["Matthew 5:1-12"]);
    expect(labels("second Timothy three sixteen")).toEqual(["2 Timothy 3:16"]);
    expect(labels("the book of James chapter one")).toEqual(["James 1"]);
    expect(labels("Jude 3")).toEqual(["Jude 1:3"]);
  });
  it("rejects references that do not exist", () => {
    expect(labels("John 22:1")).toEqual([]);
    expect(labels("Psalm 151")).toEqual([]);
    expect(labels("John 3:37")).toEqual([]);
    expect(validRef({ book: 43, chapter: 3, verse: 16, verseEnd: 99 })).toBe(false);
  });
  it("ignores everyday words that look like books", () => {
    expect(labels("it is 5 o'clock and I am 3 years old")).toEqual([]);
    expect(labels("give me numbers 3 to 5")).toEqual([]);
    expect(labels("mark 2 people absent; it acts 4 times")).toEqual([]);
    expect(labels("a song 2 times")).toEqual([]);
    expect(labels("Mark 2:17")).toEqual(["Mark 2:17"]);
  });
  it("parses a search box", () => {
    expect(parseRef("jn 3 16")).toBeNull(); // two-letter abbreviation needs a colon
    expect(parseRef("jhn 3:16")).toEqual({ book: 43, chapter: 3, verse: 16, verseEnd: null });
    expect(formatRef({ book: 19, chapter: 23, verse: 1, verseEnd: 6 })).toBe("Psalms 23:1-6");
  });
});

describe("reading the text", () => {
  it("gives passages and slides", () => {
    expect(passage(kjv, { book: 43, chapter: 3, verse: 16, verseEnd: null })[0]!.text).toMatch(/^For God so loved the world/);
    expect(passage(kjv, { book: 19, chapter: 23, verse: null, verseEnd: null })).toHaveLength(6);
    const slides = passageSlides(kjv, { book: 46, chapter: 13, verse: 1, verseEnd: 13 }, 320);
    expect(slides.length).toBeGreaterThan(1);
    expect(slides[0]!.title).toMatch(/^1 Corinthians 13:1/);
    for (const s of slides) expect(s.title).toMatch(/\(KJV\)$/);
  });
  it("searches words", () => {
    const r = search(kjv, "God so loved", 5);
    expect(r.map(x => x.label)).toContain("John 3:16");
  });
});
