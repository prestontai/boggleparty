// Poggle Party Offline Service Worker (Modular PWA + GitHub Pages + Airplane/Captive-Portal Proof)
const CACHE_NAME = "poggle-party-pwa-v83";
const AUDIO_CACHE_NAME = "poggle-party-audio-v1";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./firebase-applet-config.json",
  "./tailwind.css",
  "./styles.css",
  "./data.js",
  "./audio.js",
  "./avatars.js",
  "./qr.js",
  "./engine.js",
  "./storage.js",
  "./live-room.js",
  "./app.js",
  "./multiplayer.js"
];
const CDN_PRECACHE = [];

function isCacheableExternalRequest(url) {
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return true;
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) return true;
  return false;
}

async function isValidAppHtml(resp) {
  if (!resp || !resp.ok || resp.redirected || resp.type !== "basic") return false;
  const ct = (resp.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("text/html")) return false;
  try {
    const text = await resp.clone().text();
    return text.includes("POGGLE") && text.includes("Poggle Party");
  } catch (_) {
    return false;
  }
}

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
          if (isSafeAssetResponse(resp)) await cache.put(url, resp);
        } catch (_) {
          try {
            const resp = await fetch(new Request(url, { mode: "no-cors" }));
            if (resp && resp.type === "opaque") await cache.put(url, resp);
          } catch (_) {}
        }
      })
    );
  })());
});

self.addEventListener("message", (event) => {
  if (event && event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== AUDIO_CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (event.request.cache === "only-if-cached" && event.request.mode !== "same-origin") return;
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Bypass service worker for all non-allowlisted cross-origin APIs (Firestore, Firebase Auth, Google OAuth, Gemini)
  const isSameOrigin = url.origin === self.location.origin;
  if (!isSameOrigin && !isCacheableExternalRequest(url)) return;

  // Always bypass cache for cache-busted asset checks (?v=...) and runtime Firebase config
  if (isSameOrigin && (url.searchParams.has("v") || url.pathname.endsWith("/firebase-applet-config.json"))) {
    return;
  }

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

  if (isSameOrigin && /\/audio\/[a-z0-9_]+\.mp3$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const audioCache = await caches.open(AUDIO_CACHE_NAME);
      const cachedAudio = await audioCache.match(event.request, { ignoreSearch: true });
      if (cachedAudio) return cachedAudio;
      try {
        const resp = await fetch(event.request);
        if (isSafeAssetResponse(resp)) await audioCache.put(event.request, resp.clone());
        return resp;
      } catch (_) {
        return new Response("", { status: 504 });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: false });
    if (cached) {
      // Same-origin versioned app files are cache-first (updated via CACHE_NAME bump or Settings Refresh)
      if (!isSameOrigin) {
        event.waitUntil(
          fetch(event.request)
            .then(async (resp) => {
              if (isSafeAssetResponse(resp)) await cache.put(event.request, resp.clone());
            })
            .catch(() => {})
        );
      }
      return cached;
    }

    try {
      const resp = await fetch(event.request);
      if (isSafeAssetResponse(resp)) await cache.put(event.request, resp.clone());
      return resp;
    } catch (_) {
      return new Response("", { status: 504 });
    }
  })());
});
