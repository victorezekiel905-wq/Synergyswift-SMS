import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireCtx, ROLES, readJson, jsonError } from "@/lib/auth";
import { ProgramSchema } from "@/lib/studio/show";
import { newCameraCode, hashCameraCode, SignalSchema, CommandSchema, cameraState, SIGNAL_TTL_MS } from "@/lib/studio/live-server";

export const dynamic = "force-dynamic";

const LIVE_COLS = "id,title,show_id,code_expires_at,max_cameras,approval_required,status,state,created_at,ended_at";
const CAM_COLS = "id,name,status,facing,quality,device,joined_at,last_seen";

/**
 * Live sessions (staff of the school).
 *  GET                 the sessions running now and the last few that ended.
 *  GET ?id=&after=     one session for the operator's console: its phones, and the messages from
 *                      phones after message number `after` (polled about once a second).
 */
export async function GET(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const tid = ctx.tenant.id;
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  if (!id) {
    const { data } = await ctx.sb.from("studio_live").select("id,title,show_id,status,created_at,ended_at,code_expires_at").eq("tenant_id", tid).order("created_at", { ascending: false }).limit(20);
    return NextResponse.json({ sessions: data ?? [] });
  }
  if (!z.string().uuid().safeParse(id).success) return jsonError("not found", 404);
  const after = Math.max(0, Number(q.get("after")) || 0);
  const [{ data: live }, { data: cams }, { data: signals }] = await Promise.all([
    ctx.sb.from("studio_live").select(LIVE_COLS).eq("tenant_id", tid).eq("id", id).maybeSingle(),
    ctx.sb.from("studio_cameras").select(CAM_COLS).eq("tenant_id", tid).eq("live_id", id).in("status", ["waiting", "approved"]).order("joined_at").limit(20),
    ctx.sb.from("studio_signals").select("id,camera_id,kind,body").eq("tenant_id", tid).eq("live_id", id).eq("to_camera", false).gt("id", after).order("id").limit(200)
  ]);
  if (!live) return jsonError("not found", 404);
  const now = Date.now();
  return NextResponse.json({ live, cameras: (cams ?? []).map((c: any) => ({ ...c, state: cameraState(c, now) })), signals: signals ?? [], now: new Date(now).toISOString() });
}

const minutes = z.number().int().min(5).max(24 * 60).default(180);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), title: z.string().trim().min(1).max(160), show_id: z.string().uuid().nullish(), max_cameras: z.number().int().min(1).max(5).default(5),
    approval_required: z.boolean().default(true), minutes }),
  z.object({ action: z.literal("new_code"), id: z.string().uuid(), minutes }),
  z.object({ action: z.literal("close_code"), id: z.string().uuid() }),
  z.object({ action: z.literal("settings"), id: z.string().uuid(), max_cameras: z.number().int().min(1).max(5).optional(), approval_required: z.boolean().optional() }),
  z.object({ action: z.literal("end"), id: z.string().uuid() }),
  z.object({ action: z.literal("camera"), id: z.string().uuid(), camera_id: z.string().uuid(), status: z.enum(["approved", "refused", "left"]) }),
  z.object({ action: z.literal("state"), id: z.string().uuid(), state: ProgramSchema }),
  z.object({ action: z.literal("signal"), id: z.string().uuid(), camera_id: z.string().uuid(), signal: SignalSchema }),
  z.object({ action: z.literal("command"), id: z.string().uuid(), camera_id: z.string().uuid(), command: CommandSchema })
]);

export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = parsed.data, tid = ctx.tenant.id, sb = ctx.sb;
  const until = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

  if (b.action === "start" || b.action === "new_code") {
    // A new code; tried again in the rare case it matches another session's code that is still open.
    for (let i = 0; i < 5; i++) {
      const code = newCameraCode();
      const res = b.action === "start"
        ? await sb.from("studio_live").insert({ tenant_id: tid, title: b.title, show_id: b.show_id ?? null, max_cameras: b.max_cameras, approval_required: b.approval_required,
            code_hash: hashCameraCode(code), code_expires_at: until(b.minutes), created_by: ctx.userId }).select(LIVE_COLS).single()
        : await sb.from("studio_live").update({ code_hash: hashCameraCode(code), code_expires_at: until(b.minutes) }).eq("tenant_id", tid).eq("id", b.id).eq("status", "live").select(LIVE_COLS).maybeSingle();
      if (res.error && /duplicate|unique/i.test(res.error.message)) continue;
      if (res.error) return jsonError(res.error.message);
      if (!res.data) return jsonError("this live session has ended", 409);
      return NextResponse.json({ live: res.data, code }, { status: b.action === "start" ? 201 : 200 });
    }
    return jsonError("could not make a code; please try again", 503);
  }

  const { data: live } = await sb.from("studio_live").select("id,status").eq("tenant_id", tid).eq("id", b.id).maybeSingle();
  if (!live) return jsonError("not found", 404);

  if (b.action === "end") {
    await sb.from("studio_live").update({ status: "ended", ended_at: new Date().toISOString(), code_expires_at: new Date().toISOString() }).eq("tenant_id", tid).eq("id", b.id);
    await sb.from("studio_cameras").update({ status: "left" }).eq("tenant_id", tid).eq("live_id", b.id).in("status", ["waiting", "approved"]);
    await sb.from("studio_signals").delete().eq("tenant_id", tid).eq("live_id", b.id);
    return NextResponse.json({ ok: true });
  }
  if (live.status !== "live") return jsonError("this live session has ended", 409);

  if (b.action === "close_code") {
    await sb.from("studio_live").update({ code_expires_at: new Date().toISOString() }).eq("tenant_id", tid).eq("id", b.id);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "settings") {
    const patch: Record<string, unknown> = {};
    if (b.max_cameras !== undefined) patch.max_cameras = b.max_cameras;
    if (b.approval_required !== undefined) patch.approval_required = b.approval_required;
    const { error } = await sb.from("studio_live").update(patch).eq("tenant_id", tid).eq("id", b.id);
    return error ? jsonError(error.message) : NextResponse.json({ ok: true });
  }
  if (b.action === "state") {
    const { error } = await sb.from("studio_live").update({ state: b.state }).eq("tenant_id", tid).eq("id", b.id);
    return error ? jsonError(error.message) : NextResponse.json({ ok: true });
  }

  const { data: cam } = await sb.from("studio_cameras").select("id,status").eq("tenant_id", tid).eq("live_id", b.id).eq("id", b.camera_id).maybeSingle();
  if (!cam) return jsonError("that phone is not in this session", 404);

  if (b.action === "camera") {
    if (b.status === "approved") {
      const { count } = await sb.from("studio_cameras").select("id", { count: "exact", head: true }).eq("tenant_id", tid).eq("live_id", b.id).eq("status", "approved");
      const { data: l } = await sb.from("studio_live").select("max_cameras").eq("id", b.id).single();
      if (cam.status !== "approved" && (count ?? 0) >= (l?.max_cameras ?? 5)) return jsonError(`only ${l?.max_cameras ?? 5} cameras can be live at once; remove one first`, 409);
    }
    const { error } = await sb.from("studio_cameras").update({ status: b.status }).eq("tenant_id", tid).eq("id", b.camera_id);
    if (error) return jsonError(error.message);
    if (b.status !== "approved") await sb.from("studio_signals").insert({ tenant_id: tid, live_id: b.id, camera_id: b.camera_id, to_camera: true, kind: "bye", body: { reason: b.status } });
    return NextResponse.json({ ok: true });
  }
  if (cam.status !== "approved") return jsonError("that phone is not approved", 409);
  const msg = b.action === "signal" ? { kind: b.signal.kind, body: b.signal.body } : { kind: "command" as const, body: b.command };
  const { error } = await sb.from("studio_signals").insert({ tenant_id: tid, live_id: b.id, camera_id: b.camera_id, to_camera: true, ...msg });
  if (error) return jsonError(error.message);
  if (b.action === "command" && (b.command.facing || b.command.quality)) {
    await sb.from("studio_cameras").update({ ...(b.command.facing ? { facing: b.command.facing } : {}), ...(b.command.quality ? { quality: b.command.quality } : {}) }).eq("tenant_id", tid).eq("id", b.camera_id);
  }
  // Old messages are cleared as the session goes on.
  await sb.from("studio_signals").delete().eq("tenant_id", tid).eq("live_id", b.id).lt("created_at", new Date(Date.now() - SIGNAL_TTL_MS).toISOString());
  return NextResponse.json({ ok: true });
}
