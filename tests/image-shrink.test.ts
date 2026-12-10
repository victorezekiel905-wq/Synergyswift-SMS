import { describe, it, expect, vi, afterEach } from "vitest";
import { worthShrinking, keepsOriginals, shrinkForm, shrinkImage, SHRINK_MIN_BYTES } from "@/lib/image-shrink";

describe("photos made smaller before upload", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("only tries big photos of kinds a browser can redraw", () => {
    const big = SHRINK_MIN_BYTES + 1;
    expect(worthShrinking({ type: "image/jpeg", size: big })).toBe(true);
    expect(worthShrinking({ type: "image/png", size: big })).toBe(true);
    expect(worthShrinking({ type: "image/heic", size: big })).toBe(true);
    expect(worthShrinking({ type: "image/jpeg", size: SHRINK_MIN_BYTES - 1 })).toBe(false);
    for (const type of ["image/gif", "image/svg+xml", "application/pdf", "video/mp4", ""]) expect(worthShrinking({ type, size: 9e6 })).toBe(false);
  });

  it("leaves the marking scanner and school logos alone", () => {
    expect(keepsOriginals("/api/marking/abc/scripts")).toBe(true);
    expect(keepsOriginals("/api/school/branding")).toBe(true);
    expect(keepsOriginals("/api/homework/submission")).toBe(false);
  });

  it("sends the form untouched when it has nothing to shrink, or the browser cannot", async () => {
    const f = new FormData();
    f.append("note", "hello");
    f.append("doc", new File([new Uint8Array(10)], "a.pdf", { type: "application/pdf" }));
    expect(await shrinkForm(f)).toBeNull();
    // A big photo where no canvas exists (as on an old browser): the original goes.
    const photo = new File([new Uint8Array(SHRINK_MIN_BYTES + 10)], "p.jpg", { type: "image/jpeg" });
    expect(await shrinkImage(photo)).toBe(photo);
    const g = new FormData(); g.append("photo", photo); g.append("name", "x");
    expect(await shrinkForm(g)).toBeNull();
  });

  it("swaps in the smaller photo and keeps every other field in order", async () => {
    const small = new Blob([new Uint8Array(1000)], { type: "image/jpeg" });
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close() {} })));
    const ctx = { drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(4).fill(255) }) };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, toBlob: (cb: (b: Blob) => void) => cb(small) }) });
    const photo = new File([new Uint8Array(SHRINK_MIN_BYTES + 10)], "IMG_1.HEIC", { type: "image/heic" });
    const f = new FormData(); f.append("title", "Trip"); f.append("photo", photo); f.append("x", "1");
    const out = await shrinkForm(f);
    expect(out).not.toBeNull();
    const fields: [string, FormDataEntryValue][] = [];
    out!.forEach((v, k) => fields.push([k, v]));
    expect(fields.map(([k]) => k)).toEqual(["title", "photo", "x"]);
    const sent = fields[1]![1] as File;
    expect(sent.name).toBe("IMG_1.jpg");
    expect(sent.type).toBe("image/jpeg");
    expect(sent.size).toBe(1000);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2400, 1800);
  });

  it("keeps a see-through PNG (a logo would turn black) and a result that is not smaller", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 3000, height: 3000, close() {} })));
    const see = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(3000 * 3000 * 4) }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => see, toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array(5)])) }) });
    const png = new File([new Uint8Array(SHRINK_MIN_BYTES + 10)], "logo.png", { type: "image/png" });
    expect(await shrinkImage(png)).toBe(png);
    const opaque = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4).fill(255) }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => opaque, toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array(SHRINK_MIN_BYTES)])) }) });
    const jpg = new File([new Uint8Array(SHRINK_MIN_BYTES + 10)], "p.jpg", { type: "image/jpeg" });
    expect(await shrinkImage(jpg)).toBe(jpg);
  });
});
