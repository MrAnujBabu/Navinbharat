// App shell (providers + global widgets) carried over from the source App.tsx.
// Client-only: loaded lazily from src/routes/__root.tsx.
import { useState, useEffect, Suspense } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { isNativeShellAtBoot, shouldWaitForNativeHome } from "@/lib/native/homeBootstrap";
import ErrorBoundary from "@/components/ErrorBoundary";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ExitHint } from "@/components/ExitHint";
import { LazyTooltipProvider as TooltipProvider } from "@/components/LazyTooltipProvider";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useLocation } from "@/lib/router-compat";
import type { ReactNode } from "react";
import "@/app/boot";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { BatchProvider } from "@/contexts/BatchContext";
import { ConfirmDialogProvider } from "@/components/admin/ConfirmDialog";
import { NavigationHistoryProvider } from "@/contexts/NavigationHistoryContext";
import { useAndroidBackButton } from "@/hooks/useAndroidBackButton";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import { useEdgeSwipeToOpenSidebar } from "@/hooks/useEdgeSwipeSidebar";
import { useResumeRecovery } from "@/hooks/useResumeRecovery";
import { useEnrollmentRecovery } from "@/hooks/useEnrollmentRecovery";
import { SafeAreaDebugOverlay } from "@/components/debug/SafeAreaDebugOverlay";
import { useDeepLinks } from "@/hooks/useDeepLinks";
import { usePushNav } from "@/hooks/usePushNav";
import useHashScroll from "@/hooks/useHashScroll";
import ScrollToTop from "@/components/ScrollToTop";
import ForceUpdateGate from "@/components/ForceUpdateGate";
import SplashHider from "@/components/SplashHider";
import OfflineBanner from "@/components/common/OfflineBanner";

import RouteTransitions from "@/components/RouteTransitions";
import GlobalBottomNav from "@/components/Layout/GlobalBottomNav";
import EdgeSwipeIndicator from "@/components/Layout/EdgeSwipeIndicator";
import { applyStatusBarForTheme, initNativeChrome } from "@/lib/nativeChrome";
import { hydrateQueryCache, startQueryPersister } from "@/lib/perf/queryPersister";

// Dev perf overlay — strictly opt-in via localStorage.nb_perf="1".
// It is NOT auto-enabled on dev builds: the Lovable preview is a dev build,
// and the fixed panel used to sit on top of the mobile bottom navigation.
const perfOverlayEnabled = (() => {
  try {
    return localStorage.getItem("nb_perf") === "1";
  } catch {
    return false;
  }
})();

const PerfOverlay = perfOverlayEnabled
  ? lazyWithRetry(() => import("@/components/dev/PerfOverlay"))
  : null;

import PaymentResume from "@/hooks/usePaymentResume";
const NotFound = lazyWithRetry(() => import("@/screens/NotFound"));
// Lazy-load ChatWidget (not needed at first paint)
const ChatWidget = lazyWithRetry(() => import("@/components/chat/ChatWidget"));
import { isPathAllowed as isChatWidgetPathAllowed } from "@/components/chat/chatWidgetRoutes";

// Back button handler for Android/Capacitor
const BackButtonHandler = () => {
  useAndroidBackButton();
  useSwipeBack();
  useEdgeSwipeToOpenSidebar();
  useDeepLinks();
  usePushNav();
  useResumeRecovery();
  useEnrollmentRecovery();
  useHashScroll();
  return null;
};
// Persist + hydrate the TanStack Query cache so cold-start UI can render
// meaningful content before the network responds. Web + native parity.
// Also installs the offline mutation queue runner so writes queued while
// offline drain automatically on the next `online` event (was never wired
// before — queue filled but never auto-drained).
/** Query-key roots that genuinely change while the app is backgrounded:
 *  the signed-in user's own state and anything progress/purchase related.
 *  Catalog-ish keys (hero_banners, landing_courses, landing_testimonials,
 *  site_settings, subscription-plans, app_config, platform_stats) are
 *  deliberately absent — they have their own staleTime and refetching them on
 *  every resume is pure waste. */
const RESUME_STALE_KEYS = new Set([
  "profile",
  "course",
  "course-bundle",
  "course-lessons",
  "course-lesson-stats",
  "courses-catalog",
  "my-course-detail",
  "user-subscription",
  "notification-bell",
  "student-notes",
  "study-materials",
]);
/** A quick background/foreground bounce must be a no-op. */
const RESUME_INVALIDATE_MIN_MS = 60_000;
let lastResumeInvalidateAt = 0;

const QueryCacheBoot = () => {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let stopMQ: (() => void) | undefined;
    void hydrateQueryCache(queryClient).finally(() => {
      stop = startQueryPersister(queryClient);
      // Lazy-load to keep the mutation queue out of the critical boot path.
      void import("@/lib/offline/mutationQueue").then((m) => {
        stopMQ = m.installMutationQueueRunner();
      }).catch(() => { /* offline queue is best-effort */ });
    });
    // When useResumeRecovery fires `app:resumed`, refresh the data that can
    // actually go stale while the app was backgrounded. A keyless
    // `invalidateQueries()` here refetched the ENTIRE cache — including the
    // near-static landing/catalog content — on every foreground bounce, which
    // is a request storm on exam-week traffic. Scope it, throttle it, and only
    // refetch queries that are currently mounted.
    const onResumed = () => {
      const now = Date.now();
      if (now - lastResumeInvalidateAt < RESUME_INVALIDATE_MIN_MS) return;
      lastResumeInvalidateAt = now;
      void queryClient.invalidateQueries({
        refetchType: "active",
        predicate: (query) => RESUME_STALE_KEYS.has(String(query.queryKey?.[0] ?? "")),
      });
    };
    window.addEventListener("app:resumed", onResumed);
    return () => {
      stop?.();
      stopMQ?.();
      window.removeEventListener("app:resumed", onResumed);
    };
  }, []);
  return null;
};


// Initialize native status bar / keyboard plugins on app boot and react to
// theme changes. No-op on web.
const NativeChromeInit = () => {
  const { isDarkMode } = useTheme();
  // Init once on mount only — uses the theme at first paint. Subsequent
  // theme changes are picked up by the second effect via applyStatusBarForTheme.
  // Eslint deps disabled intentionally: re-initialising the native plugins on
  // every theme flip would re-register Keyboard/StatusBar listeners and is a
  // real source of native-side memory growth.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void initNativeChrome(isDarkMode ? "dark" : "light"); }, []);
  useEffect(() => {
    void applyStatusBarForTheme(isDarkMode ? "dark" : "light");
  }, [isDarkMode]);
  // Offline mutation queue — register handlers + drain runner once.
  // Wires the queue defined in src/lib/offline/mutationQueue.ts so writes
  // performed while offline (smart notes, progress, bookmarks) are replayed
  // when connectivity returns. Closes the HIGH-severity gap from
  // CAPACITOR_AUDIT.md ("No mutation queue when offline").
  useEffect(() => {
    let teardown: (() => void) | undefined;
    import("@/lib/offline/registerHandlers")
      .then((m) => { teardown = m.installOfflineMutationHandlers(); })
      .catch(() => { /* noop */ });
    return () => { try { teardown?.(); } catch { /* noop */ } };
  }, []);
  return null;
};

const DeferredChatWidget = () => {
  const location = useLocation();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isChatWidgetPathAllowed(location.pathname)) return;
    const run = () => setReady(true);
    const idle = (window as typeof window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) {
      const id = idle(run, { timeout: 2500 });
      return () => (window as typeof window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(run, 1800);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  if (!ready || !isChatWidgetPathAllowed(location.pathname)) return null;
  return (
    <Suspense fallback={<div aria-hidden className="h-0 w-0" />}>

      <ChatWidget />
    </Suspense>
  );
};

// Inline-SVG brand mark — ships in JS bundle, zero network on first paint.
import BrandMark from "@/components/brand/BrandMark";
import RouteSkeleton from "@/components/RouteSkeleton";
import { startIdlePrefetch } from "@/lib/prefetch";


// Fire warm-route prefetch once after the App component mounts (idle-gated).
// Gated by auth state so anonymous visitors on the landing page don't pay
// for ~150–250 KB of authed-only chunks they may never use.
const IdlePrefetcher = () => {
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    if (isAuthenticated) startIdlePrefetch(true);
  }, [isAuthenticated]);
  return null;
};


const App = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary>
    
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BatchProvider>
            
            <TooltipProvider>
              <ConfirmDialogProvider>
              <Toaster />
              <Sonner />
              <ExitHint />
              <SplashHider />
              <NativeChromeInit />
              <QueryCacheBoot />
              <IdlePrefetcher />
              {PerfOverlay && (
                <Suspense fallback={null}>
                  <PerfOverlay />
                </Suspense>
              )}
              <OfflineBanner />
              <>
                <NavigationHistoryProvider>
                  <ScrollToTop />
                  {/* Finishes an interrupted purchase on ANY page, after ANY sign-in. */}
                  <PaymentResume />
                  <ForceUpdateGate>
                  <Suspense fallback={<RouteSkeleton />}>
                  <RouteTransitions>
                  {children}
                  </RouteTransitions>
                  </Suspense>
                  </ForceUpdateGate>
                  <BackButtonHandler />
                  <SafeAreaDebugOverlay />
                  <DeferredChatWidget />
                  <GlobalBottomNav />
                  <EdgeSwipeIndicator />

                </NavigationHistoryProvider>
              </>
              </ConfirmDialogProvider>
            </TooltipProvider>
          </BatchProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
    
  </ErrorBoundary>
);

export { NotFound };
export default App;
