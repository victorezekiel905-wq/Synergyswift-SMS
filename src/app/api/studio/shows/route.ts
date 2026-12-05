import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireCtx, ROLES, readJson, jsonError } from "@/lib/auth";
import { ShowSchema } from "@/lib/studio/show";

export const dynamic = "force-dynamic";

/** Presentations and service orders (staff of the school). ?id= for one with its items. */
export async function GET(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    if (!z.string().uuid().safeParse(id).success) return jsonError("not found", 404);
    const { data } = await ctx.sb.from("studio_shows").select("id,title,kind,service_date,items,theme,updated_at").eq("tenant_id", ctx.tenant.id).eq("id", id).maybeSingle();
    return data ? NextResponse.json({ show: data }) : jsonError("not found", 404);
  }
  const { data, error } = await ctx.sb.from("studio_shows").select("id,title,kind,service_date,items,updated_at").eq("tenant_id", ctx.tenant.id).order("updated_at", { ascending: false }).limit(300);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ shows: (data ?? []).map((s: any) => ({ id: s.id, title: s.title, kind: s.kind, service_date: s.service_date, updated_at: s.updated_at, items: Array.isArray(s.items) ? s.items.length : 0 })) });
}

const Body = z.discriminatedUnion("action", [
  ShowSchema.extend({ action: z.literal("save"), id: z.string().uuid().nullish() }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }),
  z.object({ action: z.literal("copy"), id: z.string().uuid() })
]);

export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = parsed.data, tid = ctx.tenant.id;
  if (b.action === "delete") {
    const { error } = await ctx.sb.from("studio_shows").delete().eq("tenant_id", tid).eq("id", b.id);
    return error ? jsonError(error.message) : NextResponse.json({ ok: true });
  }
  if (b.action === "copy") {
    const { data: s } = await ctx.sb.from("studio_shows").select("title,kind,items,theme").eq("tenant_id", tid).eq("id", b.id).maybeSingle();
    if (!s) return jsonError("not found", 404);
    const { data, error } = await ctx.sb.from("studio_shows").insert({ tenant_id: tid, title: `${s.title} (copy)`.slice(0, 160), kind: s.kind, items: s.items, theme: s.theme, created_by: ctx.userId }).select("id").single();
    return error ? jsonError(error.message) : NextResponse.json({ id: data.id }, { status: 201 });
  }
  const row = { title: b.title, kind: b.kind, service_date: b.service_date ?? null, items: b.items, theme: b.theme, updated_at: new Date().toISOString() };
  if (b.id) {
    const { data, error } = await ctx.sb.from("studio_shows").update(row).eq("tenant_id", tid).eq("id", b.id).select("id").maybeSingle();
    if (error) return jsonError(error.message);
    return data ? NextResponse.json({ id: data.id }) : jsonError("not found", 404);
  }
  const { data, error } = await ctx.sb.from("studio_shows").insert({ ...row, tenant_id: tid, created_by: ctx.userId }).select("id").single();
  return error ? jsonError(error.message) : NextResponse.json({ id: data.id }, { status: 201 });
}
