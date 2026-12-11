import { isOfflineWorkerRefused, offlineDocumentPaths } from "./offlinePolicy";

/** Single registration boundary for the generated production-only app worker. */
export function registerServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  let inIframe = false;
  try { inIframe = window.self !== window.top; } catch { inIframe = true; }
  const host = window.location.hostname.toLowerCase();
  const bridge = window as Window & { Capacitor?: { isNativePlatform?: () => boolean } };
  const native = !!bridge.Capacitor?.isNativePlatform?.() || window.location.protocol === "capacitor:" || host === "localhost";
  const disabled = new URLSearchParams(window.location.search).get("sw") === "off";
  if (isOfflineWorkerRefused(host, inIframe, import.meta.env.PROD, disabled, native)) {
    // Leave independent messaging workers and their caches untouched.
    void navigator.serviceWorker.getRegistrations().then(async (registrations) => {
      await Promise.all(registrations.filter((registration) => {
        const worker = registration.active || registration.waiting || registration.installing;
        return worker && new URL(worker.scriptURL).pathname === "/sw.js";
      }).map((registration) => registration.unregister()));
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(keys.filter((key) => key.startsWith("naveen-bharat-") || key === "nb-hashed-assets" || (key.startsWith("workbox-") && key.endsWith(window.location.origin + "/"))).map((key) => caches.delete(key)));
      }
    }).catch(() => {});
    return;
  }
  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      // TanStack emits no index.html. Seed the current document after precache
      // activation so its very next cold offline visit has an HTML shell.
      const cache = await caches.open(`workbox-runtime-${registration.scope}`);
      await Promise.all(offlineDocumentPaths(window.location.pathname).map(async (path) => {
        if (!(await cache.match(path))) await cache.add(path).catch(() => {});
      }));
    } catch (err) { console.warn("[sw] offline setup failed", err); }
  };
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", () => { void register(); }, { once: true });
}
