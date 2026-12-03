import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/Dashboard"));

export const Route = createFileRoute("/dashboard/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Dashboard — Naveen Bharat" },
      { property: "og:description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <ProtectedRoute element={<ErrorBoundary fallbackTitle="Dashboard failed to load"><Screen /></ErrorBoundary>} />;
}
