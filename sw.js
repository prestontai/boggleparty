// Poggle Party Offline Service Worker (Firefox + GitHub Pages + Airplane/Captive-Portal Proof)
const CACHE_NAME = "poggle-party-pwa-v17";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json"
];
const CDN_PRECACHE = [
  "https://cdn.tailwindcss.com/3.4.17"
];

// Verify a same-origin HTML response is genuinely Poggle Party and NOT an airplane captive portal
async function isValidAppHtml(resp) {
  if (!resp || !resp.ok || resp.redirected || resp.type !== "basic") return false;
  const ct = (resp.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("text/html")) return false;
  try {
    const text = await resp.clone().text();
    return text.includes("POGGLE") && text.includes("poggle_party");
  } catch (_) {
    return false;
  }
}

// Verify a non-HTML asset wasn't hijacked by a captive portal returning an HTML login page
function isSafeAssetResponse(resp) {
  if (!resp || resp.redirected) return false;
  if (resp.type === "opaque") return true;
  if (!resp.ok) return false;
  const ct = (resp.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("text/html")) return false;
  return true;
}

function fetchWithTimeout(input, init, timeoutMs) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const opts = Object.assign({}, init || {}, controller ? { signal: controller.signal } : {});
  return fetch(input, opts).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache core assets individually so a single redirect never aborts SW install in Firefox
    await Promise.all(
      CORE_ASSETS.map(async (assetUrl) => {
        try {
          const resp = await fetch(assetUrl, { cache: "no-store" });
          if (resp && resp.ok && !resp.redirected) {
            await cache.put(assetUrl, resp);
          }
        } catch (_) {}
      })
    );
    await Promise.all(
      CDN_PRECACHE.map(async (url) => {
        try {
          const resp = await fetch(url, { mode: "cors" });
          if (isSafeAssetResponse(resp)) {
            await cache.put(url, resp);
          }
        } catch (_) {
          try {
            const resp = await fetch(new Request(url, { mode: "no-cors" }));
            if (resp && resp.type === "opaque") await cache.put(url, resp);
          } catch (_) {}
        }
      })
    );
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (event.request.cache === "only-if-cached" && event.request.mode !== "same-origin") return;
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1. Page navigations: Network-First (2.5s timeout + captive-portal check) -> Offline Cache Fallback
  if (event.request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const netResp = await fetchWithTimeout("./index.html", { cache: "no-store" }, 2500);
        if (await isValidAppHtml(netResp)) {
          await cache.put("./index.html", netResp.clone());
          await cache.put("./", netResp.clone());
          return netResp;
        }
      } catch (_) {}

      const cached =
        (await cache.match("./index.html", { ignoreSearch: true })) ||
        (await cache.match("./", { ignoreSearch: true })) ||
        (await cache.match(event.request, { ignoreSearch: true }));
      if (cached) return cached;

      return new Response("Offline — open Poggle Party once while online to cache it.", {
        status: 503,
        headers: { "Content-Type": "text/plain" }
      });
    })());
    return;
  }

  // 2. Static & CDN assets (cache-first, captive-portal protected)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: false });
    if (cached) {
      event.waitUntil(
        fetch(event.request)
          .then(async (resp) => {
            if (isSafeAssetResponse(resp)) {
              await cache.put(event.request, resp.clone());
            }
          })
          .catch(() => {})
      );
      return cached;
    }

    try {
      const resp = await fetch(event.request);
      if (isSafeAssetResponse(resp)) {
        await cache.put(event.request, resp.clone());
      }
      return resp;
    } catch (_) {
      return new Response("", { status: 504 });
    }
  })());
});
