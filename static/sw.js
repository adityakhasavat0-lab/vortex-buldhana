const CACHE_NAME = "vortex-shell-v4";
const MEDIA_CACHE_NAME = "vortex-media-v1";
const SHELL_PATHS = ["/", "/manifest.json", "/icon-192.svg", "/icon-512.svg", "/firebase-auth.bundle.js", "/firebase-realtime.bundle.js"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const path of SHELL_PATHS) {
      const response = await fetch(path, { cache: "reload" });
      if (!response.ok) throw new Error(`Could not cache ${path}: HTTP ${response.status}`);
      await cache.put(path, response);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith("vortex-shell-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/media/")) {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const cached = await cache.match(new Request(url.href));
      if (!cached) return fetch(request);
      const range = request.headers.get("range");
      if (!range) return cached;
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) return cached;
      const blob = await cached.blob();
      const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]));
      const end = match[2] && match[1] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= blob.size) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${blob.size}` }
        });
      }
      const headers = new Headers(cached.headers);
      headers.set("Accept-Ranges", "bytes");
      headers.delete("Content-Encoding");
      headers.set("Content-Length", String(end - start + 1));
      headers.set("Content-Range", `bytes ${start}-${end}/${blob.size}`);
      return new Response(blob.slice(start, end + 1), { status: 206, headers });
    })());
    return;
  }

  if (!SHELL_PATHS.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(url.pathname);
    if (url.pathname !== "/") return cached || fetch(request);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put("/", response.clone());
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
