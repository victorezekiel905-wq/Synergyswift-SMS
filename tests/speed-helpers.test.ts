import { describe, it, expect } from "vitest";
import { roleHome } from "@/lib/role-home";
import { signPaths } from "@/lib/signed-urls";

describe("roleHome", () => {
  it("sends each role to the page /dashboard would", () => {
    expect(roleHome("parent")).toBe("/parent");
    expect(roleHome("cashier")).toBe("/school/shop");
    expect(roleHome("student")).toBe("/student");
    expect(roleHome("teacher")).toBe("/dashboard");
    expect(roleHome("it_admin")).toBe("/dashboard");
    expect(roleHome("school_admin")).toBe("/school");
    expect(roleHome("bursar")).toBe("/school");
    expect(roleHome(null)).toBe("/school");
  });
});

describe("signPaths", () => {
  const fake = (calls: string[][]) => ({
    storage: { from: (bucket: string) => ({
      createSignedUrls: async (paths: string[], s: number) => {
        calls.push(paths);
        return { data: paths.map(p => p === "bad" ? { path: p, signedUrl: null, error: "not found" } : { path: p, signedUrl: `https://x/${bucket}/${p}?t=${s}`, error: null }) };
      }
    }) }
  });

  it("signs every path in one request, once each, and leaves out failures", async () => {
    const calls: string[][] = [];
    const m = await signPaths(fake(calls), "class-story", ["a.jpg", "b.jpg", "a.jpg", "bad", null, ""], 3600);
    expect(calls).toEqual([["a.jpg", "b.jpg", "bad"]]);
    expect(m.get("a.jpg")).toBe("https://x/class-story/a.jpg?t=3600");
    expect(m.has("bad")).toBe(false);
    expect(m.size).toBe(2);
  });

  it("makes no request when there is nothing to sign", async () => {
    const calls: string[][] = [];
    expect((await signPaths(fake(calls), "class-story", [], 60)).size).toBe(0);
    expect(calls).toEqual([]);
  });
});
