/**
 * The standby screen: what the projector shows when nothing is live (or when the operator presses
 * Standby). Black, the school logo, one of the built-in moving backgrounds, or a picture or GIF the
 * school uploaded (or linked). Pure, shared by the server and the browser.
 */

/** Built-in moving backgrounds (drawn by the browser: no pictures to load, nothing to license). */
export const STANDBY_BUILTINS = [
  { id: "logo", label: "School logo" },
  { id: "aurora", label: "Aurora (moving colours)" },
  { id: "sunrise", label: "Sunrise" },
  { id: "ocean", label: "Ocean" },
  { id: "stars", label: "Night stars" },
  { id: "gold", label: "Gold glow" }
] as const;
export type BuiltinStandby = (typeof STANDBY_BUILTINS)[number]["id"];

/** A standby value: null (black), "builtin:<id>", an https link, or a picture uploaded here. */
export function standbyOk(v: string): boolean {
  if (v.startsWith("builtin:")) return STANDBY_BUILTINS.some(b => `builtin:${b.id}` === v);
  return /^https:\/\/[^\s"'()]+$/i.test(v) || /^\/api\/public\/branding\/[0-9a-f-]{36}\/studio\/picture-[0-9a-f]{24}\.(png|jpg|webp|gif)$/.test(v);
}

export function builtinOf(v: string | null | undefined): BuiltinStandby | null {
  if (!v?.startsWith("builtin:")) return null;
  const id = v.slice(8);
  return STANDBY_BUILTINS.some(b => b.id === id) ? (id as BuiltinStandby) : null;
}

/** JPG, PNG, WebP or GIF, by the file's own first bytes (not its name). SVG is refused: it can carry script. */
export function studioPictureType(b: Uint8Array): { ext: "png" | "jpg" | "webp" | "gif"; type: string } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { ext: "webp", type: "image/webp" };
  if (b.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...b.slice(0, 6)))) return { ext: "gif", type: "image/gif" };
  return null;
}
