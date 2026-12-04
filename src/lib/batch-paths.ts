/**
 * The read routes that may travel together in one request (/api/batch). The browser batches only these;
 * the server answers only these. Keep the two in step: the server's list is typed against this one.
 */
export const BATCHABLE = [
  "/api/me", "/api/notices/mine", "/api/staff/my-access", "/api/exam-planner/mine",
  "/api/student/exams", "/api/student/results", "/api/student/today", "/api/teacher/today", "/api/parent/overview",
  "/api/timetable", "/api/school/academic", "/api/school/structure", "/api/school/settings", "/api/school/dashboard",
  "/api/events", "/api/school/overview", "/api/calendar", "/api/school/kpis"
] as const;

/** The most requests one batch may carry. */
export const MAX_BATCH = 12;

const SET = new Set<string>(BATCHABLE);
/** Whether a same-site address (path and query) may be batched. */
export function batchable(url: string): boolean {
  if (!url.startsWith("/api/")) return false;
  const path = url.split("?")[0]!;
  return SET.has(path);
}
