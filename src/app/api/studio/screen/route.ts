import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJson, jsonError } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp } from "@/lib/net";
import { isCameraCodeShape, hashCameraCode, isTokenShape, MAX_WRONG_CODES } from "@/lib/studio/live-server";

export const dynamic = "force-dynamic";

const WRONG = "That code isn't right or has ended. Check the code on the operator's screen.";

/**
 * A screen (IFP, smart TV, second laptop) showing what the console puts live. Not signed in:
 *  pair  { code }        -> { key, title, school }   the key is kept on the screen, so a reload carries on
 *  poll  { key, rev }    -> { status, rev, program? }  (about twice a second; the program only when it changed)
 * Wrong codes are counted per network (10 in 15 minutes), like the camera codes.
 */
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pair"), code: z.string().max(20) }),
  z.object({ action: z.literal("poll"), key: z.string().max(64), rev: z.number().int().min(-1).default(-1) })
]);

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("That request was not understood.");
  const b = parsed.data;
  const svc = createServiceClient();
  const now = new Date().toISOString();

  if (b.action === "pair") {
    const ip = clientIp(req.headers) ?? "unknown";
    const { count } = await svc.from("studio_tries").select("id", { count: "exact", head: true }).eq("ip", ip).gte("at", new Date(Date.now() - 15 * 60_000).toISOString());
    if ((count ?? 0) >= MAX_WRONG_CODES) return jsonError("Too many wrong codes. Please wait 15 minutes and try again.", 429);
    const miss = async () => { await svc.from("studio_tries").insert({ ip }); return jsonError(WRONG, 404); };
    if (!isCameraCodeShape(b.code)) return miss();
    const { data: s } = await svc.from("studio_screens").select("id,tenant_id,title,view_key,school").eq("code_hash", hashCameraCode(`screen:${b.code.toUpperCase().replace(/[^A-Z0-9]/g, "")}`))
      .eq("status", "open").gt("expires_at", now).maybeSingle();
    if (!s) return miss();
    const { data: t } = await svc.from("tenants").select("name,status,modules").eq("id", s.tenant_id).maybeSingle();
    if (!t || t.status !== "active" || t.modules?.studio === false) return miss();
    return NextResponse.json({ key: s.view_key, title: s.title, school: t.name });
  }

  if (!isTokenShape(b.key)) return NextResponse.json({ status: "ended" });
  const { data: s } = await svc.from("studio_screens").select("id,status,rev,expires_at").eq("view_key", b.key).maybeSingle();
  if (!s || s.status !== "open" || s.expires_at < now) return NextResponse.json({ status: "ended" });
  const rev = Number(s.rev);
  if (rev === b.rev) return NextResponse.json({ status: "open", rev }, { headers: { "Cache-Control": "no-store" } });
  const { data: full } = await svc.from("studio_screens").select("program,school").eq("id", s.id).maybeSingle();
  return NextResponse.json({ status: "open", rev, program: full?.program ?? {}, school: full?.school ?? null }, { headers: { "Cache-Control": "no-store" } });
}
