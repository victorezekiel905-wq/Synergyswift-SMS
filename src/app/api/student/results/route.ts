import { NextResponse } from "next/server";
import { requireCtx, jsonError } from "@/lib/auth";
import { reportKindOf, termName } from "@/lib/report-kind";
import { createServiceClient } from "@/lib/supabase/service";
import { publishedCards } from "@/lib/results-cache";
import { jsonWithEtag } from "@/lib/http-json";

/**
 * The signed-in student's published report cards. Their own record is found with their own permissions;
 * the cards come from the school's shared results list (read once on results day), filtered to that record.
 */
export async function GET() {
  const ctx = await requireCtx(["student"], "results");
  if (ctx instanceof NextResponse) return ctx;
  const { data: me } = await ctx.sb.from("students").select("id").eq("tenant_id", ctx.tenant.id).eq("user_id", ctx.userId).maybeSingle();
  if (!me) return jsonError("your login is not linked to a student record", 404);
  let cards;
  try { cards = await publishedCards(createServiceClient(), ctx.tenant.id, [me.id]); }
  catch (e) { return jsonError((e as Error).message); }
  return jsonWithEtag(cards.map(r => ({
    id: r.id, kind: reportKindOf(r.kind, { kind: r.data_kind ?? undefined }), term: termName(r.term_label), class_name: r.class_name, average: r.average,
    position: r.show_position ? r.position : null, class_size: r.class_size,
    published_at: r.published_at, access_token: r.access_token
  })));
}
