import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// sharedFetch runs in the browser: give it a window and a fetch that counts calls.
let calls = 0;
let reply: () => Promise<Response> = async () => new Response(JSON.stringify({ n: calls }), { status: 200 });
beforeEach(() => {
  calls = 0;
  reply = async () => new Response(JSON.stringify({ n: calls }), { status: 200 });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
  (globalThis as { window?: unknown }).window = globalThis;
  globalThis.fetch = vi.fn(async () => { calls++; return reply(); }) as typeof fetch;
});
afterEach(() => { vi.useRealTimers(); });

const load = async () => {
  vi.resetModules();
  return import("@/components/ui");
};
// A read waits a few milliseconds for others to join its batch (lib/api-client.ts): let the clock past that.
const settle = async <T,>(p: Promise<T>) => { await vi.advanceTimersByTimeAsync(20); return p; };
const body = async (p: Promise<Response>) => (await (await settle(p)).json()) as { n: number };

describe("sharedFetch: one 'who am I' request for every page", () => {
  it("pages asking within 30 seconds share one request", async () => {
    const { sharedFetch } = await load();
    const [a, b] = await Promise.all([body(sharedFetch("/api/me")), body(sharedFetch("/api/me"))]);
    vi.setSystemTime(Date.now() + 20_000);
    const c = await body(sharedFetch("/api/me"));
    expect(calls).toBe(1);
    expect([a.n, b.n, c.n]).toEqual([1, 1, 1]);
  });

  it("an older answer is given at once while a fresh one loads behind it", async () => {
    const { sharedFetch } = await load();
    await body(sharedFetch("/api/me"));
    vi.setSystemTime(Date.now() + 45_000);
    const now = await body(sharedFetch("/api/me"));
    expect(now.n).toBe(1); // no waiting: the last answer
    expect(calls).toBe(2); // and one fresh request went out
    await vi.runAllTimersAsync();
    const next = await body(sharedFetch("/api/me"));
    expect(next.n).toBe(2); // the next page gets the fresh answer
    expect(calls).toBe(2);
  });

  it("never serves an answer older than 10 minutes", async () => {
    const { sharedFetch } = await load();
    await body(sharedFetch("/api/me"));
    vi.setSystemTime(Date.now() + 11 * 60_000);
    const late = await body(sharedFetch("/api/me"));
    expect(late.n).toBe(2);
  });

  it("an error reply is never reused as the stale answer", async () => {
    const { sharedFetch } = await load();
    reply = async () => new Response("{}", { status: 503 });
    expect((await settle(sharedFetch("/api/me"))).status).toBe(503);
    vi.setSystemTime(Date.now() + 45_000);
    reply = async () => new Response(JSON.stringify({ n: calls }), { status: 200 });
    const r = await settle(sharedFetch("/api/me"));
    expect(r.status).toBe(200);
  });

  it("a forced check (ttl 0) always asks the server", async () => {
    const { sharedFetch } = await load();
    await body(sharedFetch("/api/me"));
    await body(sharedFetch("/api/me", 0));
    expect(calls).toBe(2);
  });

  it("signing out forgets the saved answer", async () => {
    const { sharedFetch, clearApiCache } = await load();
    await body(sharedFetch("/api/me"));
    clearApiCache();
    await body(sharedFetch("/api/me"));
    expect(calls).toBe(2);
  });
});
