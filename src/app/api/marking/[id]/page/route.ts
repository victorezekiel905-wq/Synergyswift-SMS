import { NextRequest, NextResponse } from "next/server";
import { requireCtx, ROLES, jsonError } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { BUCKET } from "@/lib/marking/server";

export const dynamic = "force-dynamic";

/** One scanned page of a script (?script=<id>&i=<0-based>), through a short-lived link. Staff of the school only. */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireCtx(ROLES.staff, "marking");
  if (ctx instanceof NextResponse) return ctx;
  const sid = req.nextUrl.searchParams.get("script") ?? "";
  const i = Number(req.nextUrl.searchParams.get("i") ?? 0);
  if (!/^[0-9a-f-]{36}$/i.test(sid) || !Number.isInteger(i) || i < 0) return jsonError("not found", 404);
  const { data: s } = await ctx.sb.from("marking_scripts").select("pages").eq("tenant_id", ctx.tenant.id).eq("batch_id", id).eq("id", sid).maybeSingle();
  const path = s?.pages?.[i];
  if (!path) return jsonError("not found", 404);
  const { data, error } = await createServiceClient().storage.from(BUCKET).createSignedUrl(path, 600);
  if (error || !data?.signedUrl) return jsonError("the page could not be opened", 500);
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "private, no-store" } });
}
