/**
 * Makes a phone photo of a script easier to read before it is marked: dim, grey or washed-out photos
 * (poor light, a cheap camera) get their light levels stretched so faint pen stands out on the paper.
 * The same stretch is applied to red, green and blue, so pen colours (and a teacher's red ticks) stay
 * as they are; nothing is drawn, sharpened or guessed. Pure (works on RGBA pixel data), unit tested.
 */

/** The darkest and lightest levels of the photo, ignoring the extreme 0.5% (specks, glare). */
export function levels(data: Uint8ClampedArray | Uint8Array, step = 4): { lo: number; hi: number } {
  const hist = new Uint32Array(256);
  let n = 0;
  // Every `step`-th pixel is plenty for the levels and keeps big photos fast.
  for (let i = 0; i < data.length; i += 4 * step) {
    hist[(data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114 + 500) / 1000 | 0]!++;
    n++;
  }
  if (!n) return { lo: 0, hi: 255 };
  const cut = Math.max(1, Math.floor(n * 0.005));
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]!; if (acc >= cut) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]!; if (acc >= cut) { hi = v; break; } }
  return { lo, hi };
}

/**
 * Stretches the levels in place when the photo needs it (returns whether it changed anything). A photo
 * that already uses most of the range, or is nearly blank, is left alone.
 */
export function stretchLevels(data: Uint8ClampedArray | Uint8Array): boolean {
  const { lo, hi } = levels(data);
  const span = hi - lo;
  if (span >= 215 || span < 24) return false;
  // Paper goes to near white and ink to near black, never further (no clipping of the pen strokes).
  const target = { lo: 8, hi: 250 };
  const k = (target.hi - target.lo) / span;
  const map = new Uint8Array(256);
  for (let v = 0; v < 256; v++) map[v] = Math.max(0, Math.min(255, Math.round(target.lo + (v - lo) * k)));
  for (let i = 0; i < data.length; i += 4) { data[i] = map[data[i]!]!; data[i + 1] = map[data[i + 1]!]!; data[i + 2] = map[data[i + 2]!]!; }
  return true;
}

/** The size to draw a photo at: the longest side at most `max` pixels, never made bigger. */
export function fitSize(w: number, h: number, max = 2400): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
