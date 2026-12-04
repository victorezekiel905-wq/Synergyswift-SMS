import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint, etagMatches, jsonWithEtag } from "@/lib/http-json";
import { batchable, BATCHABLE, MAX_BATCH } from "@/lib/batch-paths";

describe("fingerprints (ETag): unchanged answers are not sent again", () => {
  it("the same answer has the same fingerprint, a different one a different fingerprint", () => {
    expect(fingerprint('{"a":1}')).toBe(fingerprint('{"a":1}'));
    expect(fingerprint('{"a":1}')).not.toBe(fingerprint('{"a":2}'));
  });
  it("matches the browser's If-None-Match, weak or strong, in a list", () => {
    expect(etagMatches('W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('W/"x", W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('W/"x"', 'W/"abc"')).toBe(false);
    expect(etagMatches(null, 'W/"abc"')).toBe(false);
  });
  it("answers 304 with no body when the browser already has it", async () => {
    const first = await jsonWithEtag({ list: [1, 2, 3] }, { ifNoneMatch: null });
    expect(first.status).toBe(200);
    const tag = first.headers.get("etag")!;
    expect(await first.json()).toEqual({ list: [1, 2, 3] });
    const again = await jsonWithEtag({ list: [1, 2, 3] }, { ifNoneMatch: tag });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    const changed = await jsonWithEtag({ list: [1, 2, 3, 4] }, { ifNoneMatch: tag });
    expect(changed.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
  });
});

describe("which reads may travel in a batch", () => {
  it("only the listed read routes", () => {
    expect(batchable("/api/me")).toBe(true);
    expect(batchable("/api/timetable?class_group_id=x")).toBe(true);
    expect(batchable("/api/fees")).toBe(false);
    expect(batchable("https://evil.example/api/me")).toBe(false);
    expect(batchable("/api/batch")).toBe(false);
    expect(BATCHABLE.length).toBeLessThan(40);
    expect(MAX_BATCH).toBeGreaterThan(1);
  });
});

describe("the browser batches reads that start together", () => {
  let calls: { url: string; headers: Record<string, string> }[] = [];
  let batchWorks = true;
  beforeEach(async () => {
    calls = [];
    batchWorks = true;
    vi.resetModules();
    (globalThis as any).window = globalThis;
    (globalThis as any).location = { href: "https://school.example/school", origin: "https://school.example" };
    globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
      const url = String(input);
      calls.push({ url, headers: { ...(init.headers ?? {}) } });
      if (url.startsWith("/api/batch")) {
        if (!batchWorks) return new Response("<html>security check</html>", { status: 403, headers: { "content-type": "text/html" } });
        const rs = new URL(url, "https://x").searchParams.getAll("r");
        return new Response(JSON.stringify({ results: rs.map(r => ({ status: r.includes("missing") ? 404 : 200, body: { for: r } })) }), { headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ alone: url }), { headers: { "content-type": "application/json" } });
    }) as any;
  });
  afterEach(() => { delete (globalThis as any).__ssWrites; });

  it("three reads at once make one request, and each gets its own answer", async () => {
    const { apiGet } = await import("@/lib/api-client");
    const [a, b, c] = await Promise.all([apiGet("/api/me"), apiGet("/api/notices/mine"), apiGet("/api/timetable?teacher_id=me")]);
    expect(calls.length).toBe(1);
    expect(calls[0]!.url.startsWith("/api/batch?")).toBe(true);
    expect(await a.json()).toEqual({ for: "/api/me" });
    expect(await b.json()).toEqual({ for: "/api/notices/mine" });
    expect(await c.json()).toEqual({ for: "/api/timetable?teacher_id=me" });
  });

  it("each answer keeps its own status", async () => {
    const { apiGet } = await import("@/lib/api-client");
    const [ok, missing] = await Promise.all([apiGet("/api/me"), apiGet("/api/events?missing=1")]);
    expect(ok.status).toBe(200);
    expect(missing.status).toBe(404);
  });

  it("the same address asked twice is fetched once, and both callers get it", async () => {
    const { apiGet } = await import("@/lib/api-client");
    const [x, y] = await Promise.all([apiGet("/api/me"), apiGet("/api/me")]);
    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toBe("/api/me");
    expect(await x.json()).toEqual(await y.json());
  });

  it("reads that cannot be batched go on their own", async () => {
    const { apiGet } = await import("@/lib/api-client");
    await Promise.all([apiGet("/api/fees"), apiGet("/api/me")]);
    expect(calls.map(c => c.url).sort()).toEqual(["/api/fees", "/api/me"]);
  });

  it("if the batch fails (the security check's page), each read is sent on its own", async () => {
    batchWorks = false;
    const { apiGet } = await import("@/lib/api-client");
    const [a, b] = await Promise.all([apiGet("/api/me"), apiGet("/api/notices/mine")]);
    expect(await a.json()).toEqual({ alone: "/api/me" });
    expect(await b.json()).toEqual({ alone: "/api/notices/mine" });
  });

  it("after a save, reads ask for fresh data for a few seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { apiGet, installWriteTracker } = await import("@/lib/api-client");
    installWriteTracker();
    await window.fetch("/api/fees", { method: "POST", body: "{}" });
    await apiGet("/api/fees");
    expect(calls.at(-1)!.headers["x-ss-fresh"]).toBe("1");
    vi.setSystemTime(Date.now() + 11_000);
    await apiGet("/api/fees");
    expect(calls.at(-1)!.headers["x-ss-fresh"]).toBeUndefined();
    vi.useRealTimers();
  });

  it("reading does not count as a save", async () => {
    const { apiGet, installWriteTracker } = await import("@/lib/api-client");
    installWriteTracker();
    await window.fetch("/api/fees");
    await apiGet("/api/fees");
    expect(calls.at(-1)!.headers["x-ss-fresh"]).toBeUndefined();
  });
});
