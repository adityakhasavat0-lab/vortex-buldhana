const CACHE_NAME = "vortex-shell-v22";
const MEDIA_CACHE_NAME = "vortex-media-v1";
const MAX_CACHED_MEDIA_CHUNK_BYTES = 1024 * 1024;
const MAX_CACHED_MEDIA_CHUNKS = 64;
const SHELL_PATHS = [
  "/",
  "/manifest.json",
  "/icon-192.svg",
  "/icon-512.svg",
  "/aadi-embed.css",
  "/aadi-embed.js",
  "/firebase-auth.bundle.js",
  "/firebase-realtime.bundle.js",
  "/error-console.js",
];

async function cacheMediaChunk(cache, cacheKey, response) {
  const contentLength = Number(response.headers.get("content-length"));
  if (!Number.isSafeInteger(contentLength) || contentLength < 1
      || contentLength > MAX_CACHED_MEDIA_CHUNK_BYTES) return;
  const body = await response.clone().arrayBuffer();
  if (body.byteLength !== contentLength) return;
  const headers = new Headers(response.headers);
  headers.set("X-Vortex-Cached-Status", String(response.status));
  await cache.put(cacheKey, new Response(body, { status: 200, headers }));
  const chunkKeys = (await cache.keys()).filter((key) =>
    new URL(key.url).searchParams.has("__vortex_chunk")
  );
  await Promise.all(chunkKeys.slice(0, Math.max(0, chunkKeys.length - MAX_CACHED_MEDIA_CHUNKS))
    .map((key) => cache.delete(key)));
}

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
    const mediaResult = (async () => {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const range = request.headers.get("range");
      const cachedFullMedia = await cache.match(new Request(url.href));
      if (cachedFullMedia) {
        if (!range) return { response: cachedFullMedia };
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) return { response: cachedFullMedia };
        const blob = await cachedFullMedia.blob();
        const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]));
        const end = match[2] && match[1] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= blob.size) {
          return {
            response: new Response(null, {
              status: 416,
              headers: { "Content-Range": `bytes */${blob.size}` }
            })
          };
        }
        const headers = new Headers(cachedFullMedia.headers);
        headers.set("Accept-Ranges", "bytes");
        headers.delete("Content-Encoding");
        headers.set("Content-Length", String(end - start + 1));
        headers.set("Content-Range", `bytes ${start}-${end}/${blob.size}`);
        return { response: new Response(blob.slice(start, end + 1), { status: 206, headers }) };
      }

      const isCacheableMediaChunk = /\.(?:m4s|ts|aac|vtt|mp4)$/i.test(url.pathname);
      const chunkUrl = new URL(url.href);
      chunkUrl.searchParams.set("__vortex_chunk", range || "full");
      const chunkCacheKey = new Request(chunkUrl.href, {
        headers: range ? { Range: range } : {}
      });
      const cachedChunk = isCacheableMediaChunk ? await cache.match(chunkCacheKey) : null;
      if (cachedChunk) {
        const headers = new Headers(cachedChunk.headers);
        const status = Number(headers.get("X-Vortex-Cached-Status")) || 200;
        headers.delete("X-Vortex-Cached-Status");
        return {
          response: new Response(cachedChunk.body, {
            status,
            statusText: status === 206 ? "Partial Content" : "OK",
            headers
          })
        };
      }

      const response = await fetch(request);
      const cacheControl = response.headers.get("cache-control") || "";
      const shouldCache = isCacheableMediaChunk && !/\b(?:no-store|no-cache)\b/i.test(cacheControl)
        && ((range && response.status === 206) || (!range && response.ok));
      return { response, cache, cacheKey: chunkCacheKey, shouldCache };
    })();
    event.respondWith(mediaResult.then(({ response }) => response));
    event.waitUntil(mediaResult.then(({ response, cache, cacheKey, shouldCache }) =>
      shouldCache ? cacheMediaChunk(cache, cacheKey, response) : undefined
    ).catch((error) => {
      console.error("Could not cache a Vortex media chunk for smoother playback.", error);
    }));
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
