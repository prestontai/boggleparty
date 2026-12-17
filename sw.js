// Poggle Party Offline Service Worker v3 (Airplane / Captive-Portal Proof)
const CACHE_NAME = "poggle-party-pwa-v15";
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
function isSafeAssetResponse(resp, reqUrl) {
  if (!resp || resp.redirected) return false;
  if (resp.type === "opaque") return true; // no-cors CDN responses (only cached on initial install/online fetch)
  if (!resp.ok) return false;
  const ct = (resp.headers.get("content-type") || "").toLowerCase();
  // Reject HTML masquerading as JS/CSS/JSON (classic airplane Wi-Fi captive portal hijack)
  if (ct.includes("text/html")) return false;
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS);
    // Also pre-cache Tailwind CDN so offline reload never loses styling
    await Promise.all(
      CDN_PRECACHE.map(async (url) => {
        try {
          const resp = await fetch(url, { mode: "cors" });
          if (isSafeAssetResponse(resp, url)) {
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
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1. Page navigations (reloads, home-screen launches, GitHub Pages subpath URLs)
  if (event.request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match("./index.html", { ignoreSearch: true })) ||
        (await cache.match("./", { ignoreSearch: true })) ||
        (await cache.match(event.request, { ignoreSearch: true }));

      // Revalidate in background ONLY if response is verified genuine Poggle HTML
      const bgUpdate = fetch("./index.html", { cache: "no-store" })
        .then(async (resp) => {
          if (await isValidAppHtml(resp)) {
            await cache.put("./index.html", resp.clone());
            await cache.put("./", resp.clone());
          }
          return resp;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(bgUpdate);
        return cached;
      }

      const netResp = await bgUpdate;
      if (netResp && (await isValidAppHtml(netResp))) return netResp;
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
      // Background refresh only for safe, non-HTML, non-redirected responses
      event.waitUntil(
        fetch(event.request)
          .then(async (resp) => {
            if (isSafeAssetResponse(resp, url.href)) {
              await cache.put(event.request, resp.clone());
            }
          })
          .catch(() => {})
      );
      return cached;
    }

    try {
      const resp = await fetch(event.request);
      if (isSafeAssetResponse(resp, url.href)) {
        await cache.put(event.request, resp.clone());
      }
      return resp;
    } catch (_) {
      return new Response("", { status: 504 });
    }
  })());
});
