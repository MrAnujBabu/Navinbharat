// Route guards carried over from the source app's App.tsx.
import { memo, useState, useEffect, forwardRef, Suspense } from "react";
import { Navigate, useLocation } from "@/lib/router-compat";
import { useAuth } from "@/contexts/AuthContext";
import { isNativeShellAtBoot, shouldWaitForNativeHome } from "@/lib/native/homeBootstrap";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

const OfflineMyLibrary = lazyWithRetry(() => import("@/components/library/personal/MyLibrary"));

import BrandMark from "@/components/brand/BrandMark";

export const PageLoader = memo(() => (
  <div className="min-h-dvh flex items-center justify-center bg-background">
    <div className="flex flex-col items-center gap-4">
      <div className="relative">
        <BrandMark size={64} className="h-16 w-16 rounded-2xl animate-pulse" />
        <div className="absolute inset-0 rounded-2xl border-2 border-primary/40 animate-spin" style={{ animationDuration: '3s' }} />
      </div>
      <span className="sr-only">Loading</span>
    </div>
  </div>
));

PageLoader.displayName = "PageLoader";

// Route guards accept (and ignore) a ref: React logs a console.error when a
// plain function component is handed one, and in production that console line
// is forwarded to Sentry as a bogus issue.
export const PublicRoute = forwardRef<unknown, { element: React.ReactElement }>(({ element }, _ref) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const online = useOnlineStatus();
  if (!online && location.pathname === "/") return <Navigate to="/downloads" replace />;
  // Capacitor injects its bridge before React mounts. Hold only native home,
  // avoiding a landing paint before the restored session redirects to dashboard.
  if (shouldWaitForNativeHome(location.pathname, isLoading, isNativeShellAtBoot())) return <PageLoader />;
  // Do NOT gate public pages behind `isLoading`. Swapping in a PageLoader during
  // auth bootstrap unmounts the sign-in form, so anything typed in the first few
  // hundred ms is discarded and submit fails with "Please fill in all fields"
  // against an empty email (caught by e2e/student-flow.spec.ts). These routes are
  // public, so rendering immediately leaks nothing — an already-signed-in user is
  // redirected as soon as the session resolves.
  if (!isLoading && isAuthenticated) {
    // Honour a deep-link the guard interrupted; otherwise land on the dashboard,
    // which is what the sign-in copy ("access your courses") promises.
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from || "/dashboard"} replace />;
  }
  return element;
});
PublicRoute.displayName = "PublicRoute";


// forwardRef for the same reason as PublicRoute: react-router hands guards a ref
// and a plain function component logs a console.error that Sentry ingests.
export const ProtectedRoute = forwardRef<unknown, { element: React.ReactElement }>(({ element }, _ref) => {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return element;
});
ProtectedRoute.displayName = "ProtectedRoute";

export const AdminRoute = forwardRef<unknown, { element: React.ReactElement }>(({ element }, _ref) => {
  const { isAdmin, isLoading, isAuthenticated, roleLoaded } = useAuth();
  // Escape hatch: if the role RPC is paused offline (`networkMode: offlineFirst`
  // pauses fetches without resolving/rejecting), roleLoaded never flips and the
  // admin sees an infinite spinner. After 6s stop waiting -- but FAIL CLOSED.
  // Previously this fell through to `isAdmin`, which is seeded from the
  // localStorage role cache (`nb:last_role:<uid>`); a user who edited that key
  // to "admin" and then went offline (or throttled the RPC) got the admin shell
  // rendered past the 6s mark. Server RLS still rejected every query, but the
  // admin surface must not render on a client-tamperable hint. Deny instead.
  const [roleTimedOut, setRoleTimedOut] = useState(false);
  useEffect(() => {
    if (!isAuthenticated || roleLoaded) return;
    const t = window.setTimeout(() => setRoleTimedOut(true), 6000);
    return () => window.clearTimeout(t);
  }, [isAuthenticated, roleLoaded]);
  if (isLoading || (isAuthenticated && !roleLoaded && !roleTimedOut)) return <PageLoader />;
  if (isAuthenticated && !roleLoaded) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/login" replace />;
  return element;
});
AdminRoute.displayName = "AdminRoute";


/** Offline access exposes device-owned files only, never the course catalogue. */
export function DeviceLibraryRoute({ element }: { element: React.ReactElement }) {
  const online = useOnlineStatus();
  if (online) return <ProtectedRoute element={element} />;
  return (
    <main className="min-h-dvh bg-background px-4 pt-4 pb-24">
      <h1 className="mb-4 text-lg font-semibold">My Library</h1>
      <Suspense fallback={<PageLoader />}><OfflineMyLibrary /></Suspense>
    </main>
  );
}
