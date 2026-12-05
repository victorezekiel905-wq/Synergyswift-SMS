/**
 * The page each school role opens on. /dashboard sends people here, and sign-in goes straight
 * to it (saving a page load). Teachers and IT admins keep the teaching dashboard.
 */
export function roleHome(role: string | null | undefined): string {
  if (role === "parent") return "/parent";
  if (role === "cashier") return "/school/shop";
  if (role === "student") return "/student";
  if (role === "teacher" || role === "it_admin") return "/dashboard";
  return "/school";
}
