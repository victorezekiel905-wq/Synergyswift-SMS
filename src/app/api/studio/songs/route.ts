import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireCtx, ROLES, readJson, jsonError } from "@/lib/auth";
import { splitLyrics } from "@/lib/studio/lyrics";

export const dynamic = "force-dynamic";

/** The school's song library (staff). Sections are included: the console needs them to project and to recognise songs. */
export async function GET() {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.sb.from("studio_songs").select("id,title,author,copyright,licence_no,lyrics,sections,updated_at").eq("tenant_id", ctx.tenant.id).order("title").limit(2000);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ songs: data ?? [] });
}

const Song = z.object({
  title: z.string().trim().min(1).max(160),
  author: z.string().trim().max(160).nullish(),
  copyright: z.string().trim().max(300).nullish(),
  licence_no: z.string().trim().max(60).nullish(),
  lyrics: z.string().max(20000)
});
const Body = z.discriminatedUnion("action", [
  Song.extend({ action: z.literal("save"), id: z.string().uuid().nullish() }),
  z.object({ action: z.literal("import"), songs: z.array(Song).min(1).max(200) }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() })
]);

const row = (s: z.infer<typeof Song>) => ({ title: s.title, author: s.author || null, copyright: s.copyright || null, licence_no: s.licence_no || null, lyrics: s.lyrics, sections: splitLyrics(s.lyrics), updated_at: new Date().toISOString() });

export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = parsed.data, tid = ctx.tenant.id;
  if (b.action === "delete") {
    const { error } = await ctx.sb.from("studio_songs").delete().eq("tenant_id", tid).eq("id", b.id);
    return error ? jsonError(error.message) : NextResponse.json({ ok: true });
  }
  if (b.action === "import") {
    const { data, error } = await ctx.sb.from("studio_songs").insert(b.songs.map(s => ({ ...row(s), tenant_id: tid, created_by: ctx.userId }))).select("id,title,sections");
    return error ? jsonError(error.message) : NextResponse.json({ added: data?.length ?? 0, songs: data ?? [] }, { status: 201 });
  }
  if (b.id) {
    const { data, error } = await ctx.sb.from("studio_songs").update(row(b)).eq("tenant_id", tid).eq("id", b.id).select("id,sections").maybeSingle();
    if (error) return jsonError(error.message);
    return data ? NextResponse.json(data) : jsonError("not found", 404);
  }
  const { data, error } = await ctx.sb.from("studio_songs").insert({ ...row(b), tenant_id: tid, created_by: ctx.userId }).select("id,sections").single();
  return error ? jsonError(error.message) : NextResponse.json(data, { status: 201 });
}
