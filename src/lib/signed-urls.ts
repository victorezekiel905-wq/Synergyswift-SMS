/**
 * Short-lived links for many files of one storage bucket in a single request, keyed by path.
 * (Signing them one at a time costs a round trip per photo.) Paths that could not be signed are
 * left out of the map.
 */
export async function signPaths(svc: any, bucket: string, paths: (string | null | undefined)[], seconds: number): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => typeof p === "string" && p !== ""))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const { data } = await svc.storage.from(bucket).createSignedUrls(unique, seconds);
  for (const d of (data ?? []) as { path: string | null; signedUrl: string | null; error: string | null }[]) {
    if (d.path && d.signedUrl && !d.error) out.set(d.path, d.signedUrl);
  }
  return out;
}
