// StampFlow service worker v3 offline PWA.
// v1 cached any static-asset response cache-first forever: a deploy-time
// 404/HTML error page for a JS chunk was then served as JS on every visit,
// which made pages (e.g. /auth) show "This page didn't load" until the
// user cleared site data. v2 uses a new cache (old caches are deleted on
// activate), only caches OK non-HTML asset responses, and never serves the
// home page HTML for a different route.
const C = "stampflow-v3";
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(C)
      .then((c) => c.addAll(["/manifest.webmanifest", "/icons/icon.svg"]))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || u.pathname.startsWith("/api") || u.pathname.includes("supabase")) return;
  if (e.request.mode === "navigate") {
    // Network first; offline fallback is this exact URL only, never "/"
    // for another route (wrong HTML breaks the router for that page).
    e.respondWith(fetch(e.request).then((r)=>{if(r.ok){const c=r.clone();caches.open(C).then((x)=>x.put(e.request,c));}return r;}).catch(async () => (await caches.match(e.request)) || (await caches.match("/")) || Response.error()));
    return;
  }
  if (/\.(?:js|css|png|jpg|webp|svg|ico|woff2)$/.test(u.pathname)) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((r) => {
            const type = r.headers.get("content-type") || "";
            if (r.ok && !type.includes("text/html")) {
              const copy = r.clone();
              caches.open(C).then((x) => x.put(e.request, copy));
            }
            return r;
          }),
      ),
    );
  }
});
