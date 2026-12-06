import { describe, it, expect } from "vitest";
import { HYMNS, sameTitle } from "../src/lib/studio/hymns";
import { splitLyrics, songSlides } from "../src/lib/studio/lyrics";
import { itemSlides } from "../src/lib/studio/slides";

describe("hymn book", () => {
  it("has unique titles and every hymn becomes verses (and a chorus where it has one)", () => {
    expect(new Set(HYMNS.map(h => h.title.toLowerCase())).size).toBe(HYMNS.length);
    expect(HYMNS.length).toBeGreaterThanOrEqual(20);
    for (const h of HYMNS) {
      const sections = splitLyrics(h.lyrics);
      expect(sections.length, h.title).toBeGreaterThanOrEqual(3);
      expect(sections.some(s => s.label === "Verse 1"), h.title).toBe(true);
      for (const s of sections) expect(s.lines.length, `${h.title}: ${s.label}`).toBeGreaterThan(0);
      expect(songSlides(sections).length, h.title).toBeGreaterThanOrEqual(sections.length);
    }
  });

  it("sings the chorus after each verse, as written with a bare Chorus heading", () => {
    const labels = splitLyrics(HYMNS.find(h => h.title === "Blessed Assurance")!.lyrics).map(s => s.label);
    expect(labels).toEqual(["Verse 1", "Chorus", "Verse 2", "Chorus", "Verse 3", "Chorus"]);
  });

  it("matches titles already in the school's songs whatever the case or punctuation", () => {
    expect(sameTitle("All Hail the Power of Jesus' Name", "all hail the power of jesus name")).toBe(true);
    expect(sameTitle("Amazing Grace", "Amazing Grace (my tune)")).toBe(false);
  });
});

describe("an item's slides (console and planner alike)", () => {
  const songs = [{ id: "s1", title: "Amazing Grace", sections: splitLyrics(HYMNS[0]!.lyrics) }];
  it("splits words at --- lines and keeps the title on the first slide", () => {
    const s = itemSlides({ id: "a", type: "text", title: "Welcome", body: "Good morning\n---\nPhones off, please" }, { bible: null, songs });
    expect(s).toEqual([{ kind: "text", title: "Welcome", body: "Good morning" }, { kind: "text", title: undefined, body: "Phones off, please" }]);
  });
  it("a song is its sections; an unknown song or an unloaded Bible has no slides yet", () => {
    expect(itemSlides({ id: "b", type: "song", title: "Amazing Grace", songId: "s1" }, { bible: null, songs }).length).toBe(5);
    expect(itemSlides({ id: "c", type: "song", title: "?", songId: "nope" }, { bible: null, songs })).toEqual([]);
    expect(itemSlides({ id: "d", type: "bible", title: "John 3:16", ref: "John 3:16", translation: "kjv" }, { bible: null, songs })).toEqual([]);
  });
  it("cameras are the phones let in, one slide each", () => {
    expect(itemSlides({ id: "e", type: "camera", title: "Cameras" }, { bible: null, songs, cameras: [{ id: "c1", name: "Stage left" }] }))
      .toEqual([{ kind: "camera", cameraId: "c1", title: "Stage left" }]);
  });
});
