const CACHE_NAME = "savanex-school-manager-v4";
const APP_SHELL = ["./", "./manifest.webmanifest", "./kcs.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("savanex-school-manager-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  const scope = new URL(self.registration.scope);
  // Release metadata must always come from the network, including in an installed PWA.
  if (requestUrl.origin !== scope.origin || !requestUrl.pathname.startsWith(scope.pathname)
    || requestUrl.pathname.startsWith("/api/")
    || /\/(?:app-version\.json|kcs-update\.js|sw\.js)$/.test(requestUrl.pathname)
    || event.request.cache === "no-store"
    || event.request.headers.has("authorization")
    || ["ticket","token","resetToken"].some(key => requestUrl.searchParams.has(key))) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && response.type === "basic" && !/private|no-store/i.test(response.headers.get("cache-control") || "")) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {}));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || (event.request.mode === "navigate" ? caches.match("./") : Response.error())))
  );
});
