/**
 * Photos made smaller in the browser before they are uploaded, for every form on the site at once.
 *
 * A phone photo is often 3–8 MB (4000 px across): on mobile data that is many seconds of upload, and
 * then every time anyone opens it. Drawn again at most 2400 px on the longest side (handwriting,
 * receipts and certificates stay sharp) as a JPEG, it is usually 300–900 KB.
 *
 * Left exactly as they are: PDFs and other files, GIFs (they move), SVGs, small photos (under 600 KB),
 * PNGs with see-through parts (logos), anything the browser cannot open, and any result that would not
 * be clearly smaller. A problem never stops an upload: the original is sent instead.
 */
import { fitSize } from "@/lib/marking/enhance";

export const SHRINK_MAX_SIDE = 2400;
export const SHRINK_MIN_BYTES = 600_000;
const QUALITY = 0.85;

/** Uploads to these keep their own handling (the marking scanner already prepares its photos). */
const KEEP = [/^\/api\/marking\//, /^\/api\/school\/branding/];

/** Whether a file is worth trying to make smaller (exported for tests). */
export function worthShrinking(f: { type: string; size: number }): boolean {
  if (f.size < SHRINK_MIN_BYTES) return false;
  return /^image\/(jpe?g|png|webp|heic|heif|bmp)$/i.test(f.type);
}

/** Whether uploads to this address are left alone (exported for tests). */
export const keepsOriginals = (path: string) => KEEP.some(r => r.test(path));

/** A smaller copy of a photo, or the file itself when that is not possible or not worth it. */
export async function shrinkImage(f: File, max = SHRINK_MAX_SIDE): Promise<File> {
  if (!worthShrinking(f) || typeof document === "undefined" || typeof createImageBitmap !== "function") return f;
  try {
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(f, { imageOrientation: "from-image" } as ImageBitmapOptions); }
    catch { bmp = await createImageBitmap(f); }  // older browsers: no options
    const { w, h } = fitSize(bmp.width, bmp.height, max);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (!g) { bmp.close?.(); return f; }
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    // A PNG with see-through parts would get a black background as a JPEG: keep it.
    if (/png/i.test(f.type) && hasTransparency(g, w, h)) return f;
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", QUALITY));
    if (!blob || blob.size > f.size * 0.85) return f;
    return new File([blob], f.name.replace(/\.[^./\\]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: f.lastModified });
  } catch { return f; }
}

function hasTransparency(g: CanvasRenderingContext2D, w: number, h: number): boolean {
  // A sample of the pixels is enough: see-through parts are areas, not single dots.
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40_000)));
  const d = g.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (d[(y * w + x) * 4 + 3]! < 250) return true;
  return false;
}

/** The same form with its photos made smaller, or null when nothing changed. */
export async function shrinkForm(form: FormData): Promise<FormData | null> {
  const entries: [string, FormDataEntryValue][] = [];
  form.forEach((v, k) => { entries.push([k, v]); });
  if (!entries.some(([, v]) => typeof v !== "string" && worthShrinking(v))) return null;
  const out = new FormData();
  let changed = false;
  for (const [k, v] of entries) {
    if (typeof v === "string") { out.append(k, v); continue; }
    const file = v instanceof File ? v : new File([v], "upload", { type: (v as Blob).type });
    const small = await shrinkImage(file);
    if (small !== file) changed = true;
    out.append(k, small, small.name);
  }
  return changed ? out : null;
}
