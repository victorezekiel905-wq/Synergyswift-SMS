/**
 * How the browser asks the server for data (used by useApi and sharedFetch in components/ui.tsx).
 *
 * 1. Batching. Reads that a page starts at the same moment (within a few milliseconds) and that the
 *    server allows in a batch (lib/batch-paths.ts) travel together as one request to /api/batch: one round
 *    trip instead of five on a slow connection. If the batch cannot be used (an old server, the security
 *    check's page) each read is sent on its own, as before.
 * 2. Fresh after a save. For a few seconds after this browser saves anything, reads carry "x-ss-fresh: 1"
 *    and the server skips its shared memory for them: the person who changed something sees the change at
 *    once, whichever server answers.
 */
import { batchable, MAX_BATCH } from "@/lib/batch-paths";
import { keepsOriginals, shrinkForm } from "@/lib/image-shrink";

const FRESH_MS = 10_000;
/** How long the first read waits for others to join its batch. */
export const BATCH_WINDOW_MS = 8;

let lastWriteAt = 0;
const writeListeners = new Set<() => void>();

/** Something was saved from this browser. */
export function noteWrite() {
  lastWriteAt = Date.now();
  writeListeners.forEach(f => { try { f(); } catch { /* a listener's problem is not the save's */ } });
}
/** Called after every save (to forget answers kept in the page's memory). */
export function onWrite(f: () => void) { writeListeners.add(f); return () => writeListeners.delete(f); }
/** The header that asks the server for fresh data, for a few seconds after a save. */
export function freshHeader(): Record<string, string> { return Date.now() - lastWriteAt < FRESH_MS ? { "x-ss-fresh": "1" } : {}; }

/**
 * Notices every save to this site's API, whichever part of the app sends it (installed once), and makes
 * the photos in any upload form smaller first (lib/image-shrink.ts).
 */
export function installWriteTracker() {
  if (typeof window === "undefined" || (window as { __ssWrites?: boolean }).__ssWrites) return;
  (window as { __ssWrites?: boolean }).__ssWrites = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    let path: string | null = null;
    try {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const u = new URL(raw, window.location.href);
        if (u.origin === window.location.origin && u.pathname.startsWith("/api/")) {
          path = u.pathname;
          if (path !== "/api/vitals" && path !== "/api/errors") noteWrite();
        }
      }
    } catch { /* never stop a request because it could not be looked at */ }
    if (path && init?.body instanceof FormData && !keepsOriginals(path)) {
      const body = init.body;
      return shrinkForm(body).catch(() => null).then(small => original(input, small ? { ...init, body: small } : init));
    }
    return original(input, init);
  };
}

type Waiter = { url: string; resolve: (r: Response) => void; reject: (e: unknown) => void };
let queue: Waiter[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/** A read, joined to a batch when it can be. Each caller gets its own Response. */
export function apiGet(url: string, init: { signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<Response> {
  const headers = { ...freshHeader(), ...(init.headers ?? {}) };
  // Conditional reads ("has it changed?") go on their own: the answer may be a bodiless 304.
  if (!batchable(url) || headers["if-none-match"]) return fetch(url, { cache: "no-store", signal: init.signal, headers });
  return new Promise<Response>((resolve, reject) => {
    queue.push({ url, resolve, reject });
    if (!timer) timer = setTimeout(flush, BATCH_WINDOW_MS);
  });
}

const alone = (url: string) => fetch(url, { cache: "no-store", headers: freshHeader() });
const toResponse = (status: number, body: unknown) =>
  new Response(status === 204 || status === 304 ? null : JSON.stringify(body), { status: status === 304 ? 200 : status, headers: { "content-type": "application/json" } });

async function flush() {
  const waiting = queue;
  queue = [];
  timer = null;
  const urls = [...new Set(waiting.map(w => w.url))];
  const give = (url: string, r: Promise<Response>) => {
    for (const w of waiting) if (w.url === url) r.then(x => w.resolve(x.clone()), w.reject);
  };
  if (urls.length === 1) { give(urls[0]!, alone(urls[0]!)); return; }
  for (let i = 0; i < urls.length; i += MAX_BATCH) {
    const chunk = urls.slice(i, i + MAX_BATCH);
    const ctl = new AbortController();
    const stop = setTimeout(() => ctl.abort(), 40_000);
    try {
      const r = await fetch("/api/batch?" + chunk.map(u => "r=" + encodeURIComponent(u)).join("&"), { cache: "no-store", headers: freshHeader(), signal: ctl.signal });
      if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "")) throw new Error("no batch");
      const j = await r.json() as { results?: { status: number; body: unknown }[] };
      if (!Array.isArray(j.results) || j.results.length !== chunk.length) throw new Error("bad batch");
      chunk.forEach((u, k) => { const res = j.results![k]!; give(u, Promise.resolve(toResponse(res.status, res.body))); });
    } catch {
      // The batch could not be used: each read on its own, exactly as without batching.
      for (const u of chunk) give(u, alone(u));
    } finally { clearTimeout(stop); }
  }
}
