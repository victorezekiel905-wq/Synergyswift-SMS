import { NextRequest, NextResponse } from "next/server";
import { GET as me } from "../me/route";
import { GET as noticesMine } from "../notices/mine/route";
import { GET as myAccess } from "../staff/my-access/route";
import { GET as examsMine } from "../exam-planner/mine/route";
import { GET as studentExams } from "../student/exams/route";
import { GET as studentResults } from "../student/results/route";
import { GET as studentToday } from "../student/today/route";
import { GET as teacherToday } from "../teacher/today/route";
import { GET as parentOverview } from "../parent/overview/route";
import { GET as timetable } from "../timetable/route";
import { GET as academic } from "../school/academic/route";
import { GET as structure } from "../school/structure/route";
import { GET as settings } from "../school/settings/route";
import { GET as dashboard } from "../school/dashboard/route";
import { GET as events } from "../events/route";
import { GET as overview } from "../school/overview/route";
import { GET as calendar } from "../calendar/route";
import { GET as kpis } from "../school/kpis/route";
import { BATCHABLE, MAX_BATCH } from "@/lib/batch-paths";

export const dynamic = "force-dynamic";

type Handler = (req: NextRequest) => Promise<Response>;
/**
 * The reads a page makes when it opens, in one round trip: GET /api/batch?r=/api/me&r=/api/notices/mine…
 *
 * On a slow connection each request costs a round trip (often 300 ms or more); a page that opens with
 * five requests waits for five. Here they travel together and the server answers them side by side.
 *
 * Only the read routes listed here can be reached, and each runs exactly as if it had been called on
 * its own, inside this same request: the same sign-in cookies, the same address for the school's network
 * rules, the same permission checks. Each answer keeps its own status, so one failure does not hide the
 * others.
 */
const ROUTES: Record<(typeof BATCHABLE)[number], Handler> = {
  "/api/me": me as Handler,
  "/api/notices/mine": noticesMine as Handler,
  "/api/staff/my-access": myAccess as Handler,
  "/api/exam-planner/mine": examsMine as Handler,
  "/api/student/exams": studentExams as Handler,
  "/api/student/results": studentResults as Handler,
  "/api/student/today": studentToday as Handler,
  "/api/teacher/today": teacherToday as Handler,
  "/api/parent/overview": parentOverview as Handler,
  "/api/timetable": timetable as Handler,
  "/api/school/academic": academic as Handler,
  "/api/school/structure": structure as Handler,
  "/api/school/settings": settings as Handler,
  "/api/school/dashboard": dashboard as Handler,
  "/api/events": events as Handler,
  "/api/school/overview": overview as Handler,
  "/api/calendar": calendar as Handler,
  "/api/school/kpis": kpis as Handler
};

export async function GET(req: NextRequest) {
  const asked = new URL(req.url).searchParams.getAll("r");
  if (!asked.length || asked.length > MAX_BATCH) return NextResponse.json({ error: `between 1 and ${MAX_BATCH} requests` }, { status: 400 });
  // The sub-requests carry this request's headers, except the conditional one (each answer is whole).
  const headers = new Headers(req.headers);
  headers.delete("if-none-match");
  const parts = await Promise.all(asked.map(async (path): Promise<string> => {
    let url: URL;
    try { url = new URL(path, req.url); } catch { return item(400, JSON.stringify({ error: "bad path" })); }
    const handler = path.startsWith("/api/") && url.origin === new URL(req.url).origin ? ROUTES[url.pathname as keyof typeof ROUTES] : undefined;
    if (!handler) return item(404, JSON.stringify({ error: "not available in a batch" }));
    try {
      const res = await handler(new NextRequest(url, { headers }));
      const text = res.status === 204 || res.status === 304 ? "" : await res.text();
      const json = /json/.test(res.headers.get("content-type") ?? "");
      return item(res.status, text === "" ? "null" : json ? text : JSON.stringify(text));
    } catch (e) {
      return item(500, JSON.stringify({ error: (e as Error).message || "error" }));
    }
  }));
  // The answers are already JSON: joined as they are, not parsed and written out again.
  return new NextResponse(`{"results":[${parts.join(",")}]}`, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" }
  });
}

const item = (status: number, body: string) => `{"status":${status},"body":${body}}`;
