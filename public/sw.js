/*
 * Synergy Swift service worker.
 * - Makes the app installable on phones (Add to Home screen).
 * - Caches static build assets and the icon so the shell loads fast on slow networks.
 * - Never caches API responses or pages: school data is always live and private.
 * - When offline, page navigations show a small offline notice instead of an error.
 * - Shows push notifications (results, sign-in alerts, messages, bus, wallet).
 * - Learning content a student chose to keep offline ("ecf-content-<id>"
 *   caches, filled by the page) opens without a connection.
 */
// v5: earlier versions could keep an error reply (a deploy in progress, the security check's page)
// as if it were a code file, and every page needing that file then failed on that device until its
// data was cleared. The new name makes every device drop the old copies when this version starts.
const CACHE = "educlass-static-v5";
// App pages that must open without a connection. They hold no school data:
// the data is fetched by the page, and the register and the portals' "today"
// views keep their own copy on the device (removed on sign-out).
const PAGES = "educlass-pages-v2";
const BIBLES = "ss-bibles-v1";
const OFFLINE_PAGES = ["/school/attendance", "/student", "/teacher", "/parent"];
// The exam room (/exam/<id>) too: its page holds no data, and the exam in progress is kept on the
// device, so a student who reloads without a connection carries on writing.
const offlinePage = (path) => OFFLINE_PAGES.includes(path) || /^\/g\/[^/]+$/.test(path) || /^\/exam\/[^/]+$/.test(path);
const OFFLINE_HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px}</style></head>
<body><div><h1>You are offline</h1><p>Check your connection and try again. Exam answers you typed are kept on this device and will be sent when you reconnect.</p>
<button onclick="location.reload()" style="padding:10px 18px;border-radius:8px;border:0;background:#2f4f8f;color:#fff;font-weight:600">Try again</button></div></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/icon.svg", "/manifest.webmanifest"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PAGES && k !== BIBLES && !k.startsWith("ecf-content-")).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // never cache data

  // Content packages: always the network; a copy kept for offline use when there is none.
  if (url.pathname.startsWith("/pkg/")) {
    event.respondWith(fetch(req).catch(() => offlinePackageFile(url)));
    return;
  }

  // Bible texts for the presentation studio (public domain, the same for every school): kept on the
  // device after the first use, so the projector still shows scripture when the internet drops.
  if (/^\/bible\/[a-z0-9]+\.json$/.test(url.pathname)) {
    event.respondWith(caches.open(BIBLES).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.status === 200 && /json/i.test(res.headers.get("content-type") || "")) c.put(req, res.clone());
      return res;
    }))));
    return;
  }

  // Immutable build assets: cache first. Only a real file is kept: a reply that is an error, or an
  // HTML page where a script or stylesheet was asked for (the security check, a deploy in progress),
  // is passed on once and never saved, so the next try fetches the real file.
  if (url.pathname.startsWith("/_next/static/") || url.pathname === "/icon.svg") {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const type = res.headers.get("content-type") || "";
      if (res.ok && res.status === 200 && !/text\/html/i.test(type)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })));
    return;
  }

  // Offline-capable pages: network first, then the last copy saved on this device.
  if (req.mode === "navigate" && offlinePage(url.pathname)) {
    event.respondWith(fetch(req).then((res) => {
      // Only the app's own page is kept (never the security check's page, which also comes back as 200).
      if (res.ok && !res.headers.get("cf-mitigated")) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(url.pathname, copy)); }
      return res;
    }).catch(() => caches.match(url.pathname).then((hit) => hit || new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } }))));
    return;
  }

  // Pages: always from the network; offline notice if that fails.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
  }
});

// /pkg/<token>/<path>: the token's middle names the package; kept copies are stored as /__pkg/<package>/<path>.
async function offlinePackageFile(url) {
  try {
    const parts = url.pathname.split("/");
    const body = parts[2].split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const pkg = JSON.parse(atob(body + "===".slice((body.length + 3) % 4))).p;
    const path = parts.slice(3).map(decodeURIComponent).join("/");
    const hit = await caches.match(`/__pkg/${pkg}/${path}`, { cacheName: `ecf-content-${pkg}` });
    if (hit) return hit;
  } catch (e) { /* not a package link */ }
  return new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// Push notifications. The payload is { title, body, url, tag } from the server.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(data.title || "School update", {
    body: data.body || "",
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/" }
  }));
});

// Tapping a notification focuses an open tab or opens the linked page (same site only).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data && event.notification.data.url || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url === target && "focus" in w) return w.focus();
    return self.clients.openWindow(target);
  }));
});
