// Client boot side effects carried over from the source main.tsx (browser only).
// Naveen Bharat - Entry Point

// Install this synchronously before Eruda, CrashShield, Sentry, React, or
// pdf.js can load. pdf.js/React-PDF intentionally abort in-flight workers when
// the user closes a PDF or when we switch from streaming → byte fallback; on
// Android WebView/Firefox that lifecycle cancellation surfaces as an
// `unhandledrejection` (`AbortError: The operation was aborted.`). It is not a
// crash and must never reach Eruda/Sentry or trigger reload logic.
const NB_EXPECTED_ABORT_RE = /AbortError|AbortException|aborted a request|operation was aborted|worker was terminated|\baborted\b/i;
try {
  window.addEventListener(
    "unhandledrejection",
    (event) => {
      const reason = event.reason as { name?: string; message?: string } | string | null | undefined;
      const name = typeof reason === "object" && reason ? reason.name || "" : "";
      const message = typeof reason === "object" && reason ? reason.message || "" : String(reason || "");
      if (NB_EXPECTED_ABORT_RE.test(`${name} ${message}`)) {
        event.preventDefault();
      }
    },
    { capture: true },
  );
} catch { /* noop */ }

// ── Lovable-preview iframe noise suppression ───────────────────────
// The Lovable preview harness posts window messages (e.g. SET_SAFE_AREA)
// that our app doesn't handle, which the harness then logs as
// `console.warn("Unknown message type: <TYPE>")`. Only observed inside
// the Lovable preview iframe — never in prod APK / web build. Mute the
// exact string so Sentry breadcrumb triage stays clean.
// See: mem://index.md — signal-only, do not broaden.
try {
  if (typeof window !== "undefined") {
    const PREVIEW_NOISE_RE = /^Unknown message type:\s*(SET_SAFE_AREA|SET_KEYBOARD|SET_STATUS_BAR)\b/;
    for (const method of ["warn", "log", "info", "error"] as const) {
      const orig = (console[method] as (...a: unknown[]) => void).bind(console);
       
      console[method] = (...args: unknown[]) => {
        try {
          const first = typeof args[0] === "string" ? (args[0] as string) : "";
          if (PREVIEW_NOISE_RE.test(first)) return;
        } catch { /* fall through */ }
        orig(...args);
      };
    }
  }
} catch { /* noop */ }

// NOTE: the in-app Eruda devtool (admin panel + VITE_ENABLE_ERUDA QA flag)
// was removed on purpose. Debugging now goes through the `?debug=1` overlay,
// Sentry, and `adb logcat`. Do not re-add — it shipped a devtool bundle into
// the production APK and double-wrapped console.*.







import "@fontsource/libre-baskerville/400.css";
import "@fontsource/libre-baskerville/700.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import { initNativeDebug } from "@/lib/nativeDebug";

initNativeDebug();
import("@/lib/crashShield").then((m) => m.initCrashShield()).catch(() => {});

// Defer ALL non-critical boot work until the browser is idle. This frees the
// main thread for React's first paint, eliminating the cold-start white screen.
type IdleCb = (cb: () => void) => void;
const idle: IdleCb =
  typeof (window as unknown as { requestIdleCallback?: IdleCb }).requestIdleCallback === "function"
    ? (window as unknown as { requestIdleCallback: IdleCb }).requestIdleCallback
    : (cb) => setTimeout(cb, 0);

// (Removed __nb_sentry_listeners_installed — no listeners are registered here
// anymore; nativeDebug owns the single capture-phase source.)



idle(() => {
  // Sentry wrapper + SDK stay fully outside the app shell. The wrapper then
  // dynamically imports @sentry/react only in prod with a DSN.
  //
  // OBS fix (LTP3 HIGH): the previous window.error / unhandledrejection
  // listeners registered here were REDUNDANT. `nativeDebug.initNativeDebug()`
  // already installs capture-phase listeners that filter noise and re-emit
  // real errors through `console.error`, which the Sentry
  // `installConsoleErrorForwarder` (invoked from `initSentry`) forwards to
  // Sentry. Registering them again in the bubble phase caused every real
  // error to be reported to Sentry twice. Removed — single-source pipeline
  // is: window event → nativeDebug (capture) → console.error → Sentry.
  import("@/lib/sentry").then((m) => { void m.initSentry(); }).catch(() => {});
  import("@/lib/androidImmersive").then((m) => m.installImmersiveAutoToggle()).catch(() => {});
  // Capgo OTA updater removed — paid SaaS not used. Updates ship via Play Store APK.
  import("@/lib/registerSW").then((m) => m.registerServiceWorker()).catch(() => {});
  import("@/lib/native/security").then((m) => m.checkDeviceIntegrity()).catch(() => {});
  // Web Vitals + long-task logger (skill #6 — perf observability).
  import("@/lib/perf/webVitals").then((m) => m.initWebVitals()).catch(() => {});
  // Ask the OS to mark our storage as persistent so downloaded PDFs aren't
  // silently evicted under memory pressure. Risk accepted by product owner —
  // manual cleanup UI lives in StorageManagerSheet.
  import("@/lib/persistentStorage").then((m) => void m.requestPersistentStorage()).catch(() => {});
  // NOTE: keyboard inset tracker (--nb-keyboard-h) is initialised inside
  // initNativeChrome() in App.tsx — do NOT register it again here or
  // listeners fire twice on every keyboard event.
  // Screen protection baseline: force FLAG_SECURE OFF at boot so students
  // can screenshot everywhere EXCEPT LessonView (the only opt-in surface).
  // Without this, any residual native flag from a warm start would trap
  // students on Profile/Courses/Books/Downloads. Admin bypass is unchanged.
  import("@/hooks/useScreenProtection").then((m) => m.bootstrapScreenProtection()).catch(() => {});
});

