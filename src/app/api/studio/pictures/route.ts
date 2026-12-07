import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { requireCtx, ROLES, jsonError } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { studioPictureType } from "@/lib/studio/standby";

export const dynamic = "force-dynamic";

const BUCKET = "school-assets";
const MAX = 8 * 1024 * 1024;
const MAX_COUNT = 60;
const NAME = /^picture-[0-9a-f]{24}\.(png|jpg|webp|gif)$/;

const folder = (tid: string) => `${tid}/studio`;
const address = (tid: string, name: string) => `/api/public/branding/${folder(tid)}/${name}`;

/** The school's own pictures and GIFs for the projector's standby screen (and picture slides). */
export async function GET() {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const tid = ctx.tenant.id;
  const { data, error } = await createServiceClient().storage.from(BUCKET).list(folder(tid), { limit: 200, sortBy: { column: "created_at", order: "desc" } });
  if (error) return jsonError(error.message, 500);
  const pictures = (data ?? []).filter((f: { name: string }) => NAME.test(f.name)).map((f: { name: string }) => ({ name: f.name, url: address(tid, f.name), gif: f.name.endsWith(".gif") }));
  return NextResponse.json({ pictures });
}

export async function POST(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError("choose a picture or GIF");
  if (file.size > MAX) return jsonError("the file is larger than 8 MB; use a smaller one");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const t = studioPictureType(bytes);
  if (!t) return jsonError("use a JPG, PNG, WebP or GIF picture");
  const tid = ctx.tenant.id;
  const svc = createServiceClient();
  const { data: now } = await svc.storage.from(BUCKET).list(folder(tid), { limit: 200 });
  if ((now ?? []).filter((f: { name: string }) => NAME.test(f.name)).length >= MAX_COUNT) return jsonError(`you have ${MAX_COUNT} pictures already; delete some first`);
  // A long random name: the projector shows it without signing in, so it must not be guessable.
  const name = `picture-${randomBytes(12).toString("hex")}.${t.ext}`;
  const { error } = await svc.storage.from(BUCKET).upload(`${folder(tid)}/${name}`, bytes, { contentType: t.type, upsert: false });
  if (error) return jsonError(`the picture couldn't be saved: ${error.message}`, 500);
  return NextResponse.json({ ok: true, picture: { name, url: address(tid, name), gif: t.ext === "gif" } });
}

export async function DELETE(req: NextRequest) {
  const ctx = await requireCtx(ROLES.staff, "studio");
  if (ctx instanceof NextResponse) return ctx;
  const name = req.nextUrl.searchParams.get("name") ?? "";
  if (!NAME.test(name)) return jsonError("no such picture", 404);
  const { error } = await createServiceClient().storage.from(BUCKET).remove([`${folder(ctx.tenant.id)}/${name}`]);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ ok: true });
}
