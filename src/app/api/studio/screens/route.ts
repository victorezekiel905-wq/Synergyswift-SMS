import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireCtx, ROLES, jsonError, readJson } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { ProgramSchema } from "@/lib/studio/show";
import { newCameraCode, hashCameraCode, newCameraToken } from "@/lib/studio/live-server";

export const dynamic = "force-dynamic";

const MISSING = "Other screens are not set up yet. Run the SQL file \"Synergy Swift - Studio other screens (run this).sql\" in Supabase, then try again.";
const missing = (m?: string) => Boolean(m && /studio_screens/.test(m) && /does not exist|schema cache|not find/i.test(m));

/**
 * The operator's side of "show on another screen": an IFP, smart TV or second laptop that opens
 * /screen and types a code, then shows what the console puts live (over the internet).
 *  open  { title }                       -> { id, code }
 *  push  { id, program, school }         what is showing now (only newer changes are kept)
 *  code  { id }                          -> { code }   a new code (the old one stops working; paired screens carry on)
 *  end   { id }                          paired screens go black and stop
 */
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), title: z.string().trim().min(1).max(160).default("Presentation") }),
  z.object({ action: z.literal("push"), id: z.string().uuid(), program: ProgramSchema, school: z.object({ name: z.string().max(200), logo: z.string().max(2000).nullable() }).nullish() }),
  z.object({ action: z.literal("code"), id: z.string().uuid() }),
  z.object({ action: z.literal("end"), id: z.string().uuid() })
]);

export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "That request was not understood.");
  const b = parsed.data;
  const tid = ctx.tenant.id;
  const svc = createServiceClient();
  const now = new Date();

  if (b.action === "open") {
    for (let i = 0; i < 4; i++) {
      const code = newCameraCode();
      const { data, error } = await svc.from("studio_screens").insert({
        tenant_id: tid, title: b.title, code_hash: hashCameraCode(`screen:${code}`), view_key: newCameraToken(), created_by: ctx.userId,
        expires_at: new Date(now.getTime() + 24 * 3600_000).toISOString()
      }).select("id").single();
      if (!error) return NextResponse.json({ id: data.id, code }, { status: 201 });
      if (missing(error.message)) return jsonError(MISSING, 503);
      if (!/duplicate|unique/i.test(error.message)) return jsonError(error.message, 500);
    }
    return jsonError("Could not make a code just now. Please try again.", 500);
  }

  const { data: row, error: readErr } = await svc.from("studio_screens").select("id,status,rev").eq("tenant_id", tid).eq("id", b.id).maybeSingle();
  if (readErr) return missing(readErr.message) ? jsonError(MISSING, 503) : jsonError(readErr.message, 500);
  if (!row) return jsonError("That screen session was not found.", 404);
  if (row.status !== "open") return jsonError("That screen session has ended. Open a new one.", 410);

  if (b.action === "push") {
    // The console sends one change at a time (the latest), so each push is newer than the one before.
    // The server counts its own revisions: a reloaded console starts counting again from 0.
    const { error } = await svc.from("studio_screens").update({ program: b.program, school: b.school ?? {}, rev: Number(row.rev) + 1, updated_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 24 * 3600_000).toISOString() }).eq("id", b.id);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "code") {
    const code = newCameraCode();
    const { error } = await svc.from("studio_screens").update({ code_hash: hashCameraCode(`screen:${code}`) }).eq("id", b.id);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ code });
  }
  await svc.from("studio_screens").update({ status: "ended", updated_at: now.toISOString() }).eq("id", b.id);
  return NextResponse.json({ ok: true });
}
