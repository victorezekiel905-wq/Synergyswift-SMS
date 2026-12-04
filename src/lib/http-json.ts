/**
 * JSON answers with a fingerprint (ETag). When the browser already holds the same answer it says so
 * (If-None-Match) and gets "304 Not Modified" with no body: on a slow connection, reopening a page whose
 * data has not changed costs a few hundred bytes instead of the whole list.
 *
 * "private, no-cache": only this person's browser keeps it, and it always asks first (never a stale page).
 */
import { NextResponse } from "next/server";

/** FNV-1a: a fast 32-bit fingerprint of the text (not for security; only to tell answers apart). */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + "-" + text.length.toString(36);
}

export function etagMatches(ifNoneMatch: string | null | undefined, tag: string): boolean {
  if (!ifNoneMatch) return false;
  const bare = tag.replace(/^W\//, "");
  return ifNoneMatch.split(",").some(t => { const x = t.trim(); return x === "*" || x.replace(/^W\//, "") === bare; });
}

/** A JSON response with an ETag, or 304 when the browser's copy is the same. */
export async function jsonWithEtag(body: unknown, init: { status?: number; ifNoneMatch?: string | null } = {}): Promise<NextResponse> {
  const status = init.status ?? 200;
  const text = JSON.stringify(body);
  const tag = `W/"${fingerprint(text)}"`;
  const headers = { ETag: tag, "Cache-Control": "private, no-cache" };
  let inm = init.ifNoneMatch;
  if (inm === undefined) {
    try { const { headers: h } = await import("next/headers"); inm = (await h()).get("if-none-match"); } catch { inm = null; }
  }
  if (status === 200 && etagMatches(inm, tag)) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(text, { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}
