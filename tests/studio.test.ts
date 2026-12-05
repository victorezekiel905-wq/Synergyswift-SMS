import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitLyrics, songSlides, joinLyrics } from "../src/lib/studio/lyrics";
import { suggest, buildQuoteIndex, quoteSuggestion, songSuggestion, toSrt } from "../src/lib/studio/listen";
import { ItemSchema, ProgramSchema, EMPTY_PROGRAM, videoEmbed, ShowSchema, stepTarget } from "../src/lib/studio/show";
import { newCameraCode, isCameraCodeShape, hashCameraCode, newCameraToken, isTokenShape, hashCameraToken, cameraState, SignalSchema, CommandSchema } from "../src/lib/studio/live-server";
import type { Translation } from "../src/lib/studio/bible";

const kjv = JSON.parse(readFileSync(join(__dirname, "..", "public", "bible", "kjv.json"), "utf8")) as Translation;

describe("song words", () => {
  it("finds verses and the repeated chorus", () => {
    const s = splitLyrics("Amazing grace how sweet the sound\nThat saved a wretch like me\n\nPraise Him praise Him\nAll ye little children\n\nI once was lost but now am found\nWas blind but now I see\n\nPraise Him praise Him\nAll ye little children");
    expect(s.map(x => x.label)).toEqual(["Verse 1", "Chorus", "Verse 2", "Chorus"]);
  });
  it("uses headings when given, and repeats a heading with no words", () => {
    const s = splitLyrics("[Verse 1]\nA\nB\n\nChorus:\nC\nD\n\nVerse 2\nE\n\n[Chorus]\n\nBridge\nF");
    expect(s.map(x => x.label)).toEqual(["Verse 1", "Chorus", "Verse 2", "Chorus", "Bridge"]);
    expect(s[3]!.lines).toEqual(["C", "D"]);
    expect(splitLyrics(joinLyrics(s)).map(x => x.label)).toEqual(["Verse 1", "Chorus", "Verse 2", "Chorus", "Bridge"]);
  });
  it("splits long sections evenly into slides", () => {
    const slides = songSlides([{ label: "Verse 1", lines: ["1", "2", "3", "4", "5", "6"] }], 4);
    expect(slides.map(s => s.lines.length)).toEqual([3, 3]);
    expect(slides[0]!.label).toBe("Verse 1 (1/2)");
  });
});

describe("listening assistant", () => {
  const ix = buildQuoteIndex(kjv);
  it("suggests a reference that was said", () => {
    const s = suggest({ at: 0, text: "please turn with me to Romans chapter eight verse twenty eight" });
    expect(s.map(x => x.label)).toEqual(["Romans 8:28"]);
  });
  it("recognises a quoted verse without a reference", () => {
    const q = quoteSuggestion(ix, { at: 0, text: "for God so loved the world that he gave his only begotten son" });
    expect(q?.label).toBe("John 3:16");
    expect(quoteSuggestion(ix, { at: 0, text: "good morning everyone and welcome to assembly" })).toBeNull();
  });
  it("recognises a song being sung", () => {
    const songs = [{ id: "s1", title: "Amazing Grace", sections: splitLyrics("Amazing grace how sweet the sound\nThat saved a wretch like me\n\nI once was lost but now am found") }];
    const s = songSuggestion(songs, { at: 0, text: "amazing grace how sweet the sound that saved a wretch" });
    expect(s?.label).toBe("Amazing Grace: Verse 1");
  });
  it("does not repeat a suggestion", () => {
    const seen = new Set<string>();
    expect(suggest({ at: 0, text: "John 3:16" }, { seen })).toHaveLength(1);
    expect(suggest({ at: 1, text: "again John 3:16" }, { seen })).toHaveLength(0);
  });
  it("writes subtitles", () => {
    expect(toSrt([{ at: 1000, text: "Hello" }, { at: 3500, text: "World" }])).toBe("1\n00:00:00,000 --> 00:00:02,500\nHello\n\n2\n00:00:02,500 --> 00:00:06,500\nWorld\n");
  });
});

describe("presentations", () => {
  it("checks items and links", () => {
    expect(ItemSchema.safeParse({ id: "a", type: "image", title: "x", url: "javascript:alert(1)" }).success).toBe(false);
    expect(ItemSchema.safeParse({ id: "a", type: "image", title: "x", url: "https://example.com/a.png" }).success).toBe(true);
    expect(ShowSchema.safeParse({ title: "T", items: [{ id: "b", type: "bible", title: "J", ref: "John 3:16", translation: "niv" }] }).success).toBe(false);
    expect(ProgramSchema.safeParse(EMPTY_PROGRAM).success).toBe(true);
  });
  it("embeds YouTube without tracking cookies", () => {
    expect(videoEmbed("https://youtu.be/dQw4w9WgXcQ")).toEqual({ kind: "youtube", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1" });
    expect(videoEmbed("https://cdn.example.com/a.mp4").kind).toBe("file");
  });
});

describe("Next and Prev in the console", () => {
  const o = (x: Partial<{ open: boolean; at: number; pos: number; count: number; items: number }>) => ({ open: true, at: 0, pos: 0, count: 3, items: 3, ...x });
  it("moves through the open item's slides", () => {
    expect(stepTarget(o({ pos: -1 }), 1)).toEqual({ move: "slide", index: 0 });
    expect(stepTarget(o({ pos: 1 }), 1)).toEqual({ move: "slide", index: 2 });
    expect(stepTarget(o({ pos: 1 }), -1)).toEqual({ move: "slide", index: 0 });
  });
  it("goes on into the next or previous item at either end", () => {
    expect(stepTarget(o({ pos: 2 }), 1)).toEqual({ move: "item", item: 1 });
    expect(stepTarget(o({ at: 1, pos: 0 }), -1)).toEqual({ move: "item", item: 0 });
    expect(stepTarget(o({ count: 0, pos: -1 }), 1)).toEqual({ move: "item", item: 1 });
  });
  it("starts the order when nothing is open, and stops at the ends", () => {
    expect(stepTarget(o({ open: false }), 1)).toEqual({ move: "item", item: 0 });
    expect(stepTarget(o({ open: false }), -1)).toBeNull();
    expect(stepTarget(o({ open: false, items: 0 }), 1)).toBeNull();
    expect(stepTarget(o({ at: 2, pos: 2 }), 1)).toBeNull();
    expect(stepTarget(o({ at: 0, pos: 0 }), -1)).toBeNull();
    expect(stepTarget(o({ at: -1, pos: 2 }), 1)).toBeNull();
  });
});

describe("camera codes and tokens", () => {
  it("makes codes without look-alike characters", () => {
    for (let i = 0; i < 200; i++) { const c = newCameraCode(); expect(c).toMatch(/^[A-HJKMNP-Z2-9]{6}$/); expect(isCameraCodeShape(c)).toBe(true); }
    expect(hashCameraCode("abc-234")).toBe(hashCameraCode("ABC234"));
    expect(isCameraCodeShape("ABCD0O")).toBe(false);
  });
  it("makes long secret tokens kept only as hashes", () => {
    const t = newCameraToken();
    expect(isTokenShape(t)).toBe(true);
    expect(isTokenShape("short")).toBe(false);
    expect(hashCameraToken(t)).not.toContain(t);
    expect(newCameraToken()).not.toBe(t);
  });
  it("checks what phones and operators send", () => {
    expect(SignalSchema.safeParse({ kind: "offer", body: { type: "offer", sdp: "x".repeat(20000) } }).success).toBe(false);
    expect(SignalSchema.safeParse({ kind: "command", body: {} }).success).toBe(false); // phones cannot send commands
    expect(CommandSchema.safeParse({ quality: "high" }).success).toBe(true);
    expect(CommandSchema.safeParse({ run: "x" }).success).toBe(false);
  });
  it("shows a silent phone as lost", () => {
    const now = Date.parse("2026-01-01T10:00:30Z");
    expect(cameraState({ status: "approved", last_seen: "2026-01-01T10:00:25Z" }, now)).toBe("live");
    expect(cameraState({ status: "approved", last_seen: "2026-01-01T10:00:00Z" }, now)).toBe("lost");
    expect(cameraState({ status: "waiting", last_seen: "2026-01-01T10:00:29Z" }, now)).toBe("waiting");
  });
});
