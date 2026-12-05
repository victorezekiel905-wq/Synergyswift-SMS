import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJson, jsonError } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp } from "@/lib/net";
import { isCameraCodeShape, hashCameraCode, newCameraToken, hashCameraToken, isTokenShape, SignalSchema, MAX_WRONG_CODES, CAMERA_STALE_MS } from "@/lib/studio/live-server";

export const dynamic = "force-dynamic";

const WRONG = "That code isn't right or has expired. Check the code on the operator's screen.";
const GONE = { status: "ended", error: "This live session has ended." };

/**
 * A phone joining a live session as a camera. Not signed in: the phone types the session's code and
 * a name, and gets a secret token that only reaches its own camera in that one session.
 *  join    { code, name, device? }        -> { token, camera_id, status, title, school }
 *  poll    { token, after }               -> { status, facing, quality, signals }   (about once a second)
 *  signal  { token, signal }              video connection messages for the operator
 *  leave   { token }
 * Wrong codes are counted per network (10 in 15 minutes), so codes cannot be guessed.
 */
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join"), code: z.string().max(20), name: z.string().trim().min(1).max(60), device: z.string().max(200).nullish() }),
  z.object({ action: z.literal("poll"), token: z.string().max(64), after: z.number().int().min(0).default(0) }),
  z.object({ action: z.literal("signal"), token: z.string().max(64), signal: SignalSchema }),
  z.object({ action: z.literal("leave"), token: z.string().max(64) })
]);

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("That request was not understood.");
  const b = parsed.data;
  const svc = createServiceClient();
  const now = new Date();

  if (b.action === "join") {
    const ip = clientIp(req.headers) ?? "unknown";
    const { count } = await svc.from("studio_tries").select("id", { count: "exact", head: true }).eq("ip", ip).gte("at", new Date(now.getTime() - 15 * 60_000).toISOString());
    if ((count ?? 0) >= MAX_WRONG_CODES) return jsonError("Too many wrong codes. Please wait 15 minutes and try again.", 429);
    const miss = async () => { await svc.from("studio_tries").insert({ ip }); return jsonError(WRONG, 404); };
    if (!isCameraCodeShape(b.code)) return miss();
    const { data: live } = await svc.from("studio_live").select("id,tenant_id,title,max_cameras,approval_required,status,code_expires_at")
      .eq("code_hash", hashCameraCode(b.code)).eq("status", "live").gt("code_expires_at", now.toISOString()).maybeSingle();
    if (!live) return miss();
    const { data: tenant } = await svc.from("tenants").select("name,status,modules").eq("id", live.tenant_id).maybeSingle();
    if (!tenant || tenant.status !== "active" || tenant.modules?.studio === false) return miss();
    // Phones not heard from for a while do not take a place.
    const fresh = new Date(now.getTime() - 4 * CAMERA_STALE_MS).toISOString();
    const { count: taken } = await svc.from("studio_cameras").select("id", { count: "exact", head: true }).eq("live_id", live.id).in("status", ["waiting", "approved"]).gt("last_seen", fresh);
    // With approval on, a few more may wait than can be live, so the operator can choose.
    const room = live.approval_required ? live.max_cameras + 3 : live.max_cameras;
    if ((taken ?? 0) >= room) return jsonError(`This session already has ${live.max_cameras} camera${live.max_cameras === 1 ? "" : "s"}. Ask the operator to remove one.`, 409);
    const token = newCameraToken();
    const { data: cam, error } = await svc.from("studio_cameras").insert({ tenant_id: live.tenant_id, live_id: live.id, name: b.name, token_hash: hashCameraToken(token),
      status: live.approval_required ? "waiting" : "approved", device: b.device ?? null }).select("id,status,facing,quality").single();
    if (error) return jsonError("Could not join just now. Please try again.", 500);
    return NextResponse.json({ token, camera_id: cam.id, status: cam.status, facing: cam.facing, quality: cam.quality, title: live.title, school: tenant.name }, { status: 201 });
  }

  if (!isTokenShape(b.token)) return jsonError("This phone is no longer in the session. Join again with the code.", 401);
  const { data: cam } = await svc.from("studio_cameras").select("id,tenant_id,live_id,status,facing,quality,studio_live(status,title)").eq("token_hash", hashCameraToken(b.token)).maybeSingle();
  if (!cam) return jsonError("This phone is no longer in the session. Join again with the code.", 401);
  const live = (Array.isArray(cam.studio_live) ? cam.studio_live[0] : cam.studio_live) as { status: string; title: string } | null;
  if (!live || live.status !== "live") return NextResponse.json(GONE);

  if (b.action === "poll") {
    if (cam.status === "waiting" || cam.status === "approved") await svc.from("studio_cameras").update({ last_seen: now.toISOString() }).eq("id", cam.id);
    const { data: signals } = await svc.from("studio_signals").select("id,kind,body").eq("camera_id", cam.id).eq("to_camera", true).gt("id", b.after).order("id").limit(100);
    return NextResponse.json({ status: cam.status, facing: cam.facing, quality: cam.quality, title: live.title, signals: signals ?? [] });
  }
  if (b.action === "leave") {
    await svc.from("studio_cameras").update({ status: "left" }).eq("id", cam.id).in("status", ["waiting", "approved"]);
    await svc.from("studio_signals").insert({ tenant_id: cam.tenant_id, live_id: cam.live_id, camera_id: cam.id, to_camera: false, kind: "bye", body: {} });
    return NextResponse.json({ ok: true });
  }
  if (cam.status !== "approved") return jsonError("The operator has not let this phone in yet.", 409);
  const { error } = await svc.from("studio_signals").insert({ tenant_id: cam.tenant_id, live_id: cam.live_id, camera_id: cam.id, to_camera: false, kind: b.signal.kind, body: b.signal.body });
  return error ? jsonError("Could not send just now.", 500) : NextResponse.json({ ok: true });
}
