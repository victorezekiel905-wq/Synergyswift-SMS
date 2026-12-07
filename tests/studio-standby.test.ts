import { describe, it, expect } from "vitest";
import { STANDBY_BUILTINS, builtinOf, standbyOk, studioPictureType } from "../src/lib/studio/standby";
import { EMPTY_PROGRAM, ProgramSchema, showSlide, setPanels } from "../src/lib/studio/show";

const bytes = (s: string, n = 16) => { const b = new Uint8Array(n); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const PIC = "/api/public/branding/11111111-2222-3333-4444-555555555555/studio/picture-0123456789abcdef01234567.gif";

describe("standby screen", () => {
  it("accepts the built-ins, https links and pictures uploaded here, nothing else", () => {
    for (const b of STANDBY_BUILTINS) expect(standbyOk(`builtin:${b.id}`)).toBe(true);
    expect(standbyOk("https://example.com/hall.gif")).toBe(true);
    expect(standbyOk(PIC)).toBe(true);
    expect(standbyOk("builtin:nope")).toBe(false);
    expect(standbyOk("http://example.com/a.png")).toBe(false);
    expect(standbyOk("javascript:alert(1)")).toBe(false);
    expect(standbyOk('https://x.com/a.png") , url("y')).toBe(false);
    expect(standbyOk("/api/public/branding/11111111-2222-3333-4444-555555555555/branding/logo-0123456789abcdef01234567.png")).toBe(false);
    expect(builtinOf("builtin:aurora")).toBe("aurora");
    expect(builtinOf(PIC)).toBe(null);
  });

  it("knows a picture by its first bytes: JPG, PNG, WebP and GIF, not SVG", () => {
    expect(studioPictureType(bytes("GIF89a"))?.ext).toBe("gif");
    expect(studioPictureType(bytes("GIF87a"))?.ext).toBe("gif");
    expect(studioPictureType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))?.ext).toBe("png");
    expect(studioPictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(studioPictureType(bytes("RIFF\0\0\0\0WEBP"))?.ext).toBe("webp");
    expect(studioPictureType(bytes("<svg onload=x>"))).toBe(null);
  });

  it("is saved with what is showing, and showing anything leaves standby", () => {
    const p = { ...EMPTY_PROGRAM, standby: "builtin:stars", holding: true };
    expect(ProgramSchema.safeParse(p).success).toBe(true);
    expect(ProgramSchema.safeParse({ ...p, standby: "builtin:nope" }).success).toBe(false);
    expect(ProgramSchema.safeParse(EMPTY_PROGRAM).success).toBe(true);
    const shown = showSlide(p, { kind: "text", body: "Welcome" });
    expect(shown.holding).toBe(false);
    expect(shown.standby).toBe("builtin:stars");
    expect(showSlide(setPanels(p, 2), { kind: "text", body: "Left" }).holding).toBe(false);
  });
});
