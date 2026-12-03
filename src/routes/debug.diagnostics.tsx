import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

const Screen = lazyWithRetry(() => import("@/screens/DebugDiagnostics"));

export const Route = createFileRoute("/debug/diagnostics")({
  head: () => ({
    meta: [
      { title: "Debug Diagnostics — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Debug Diagnostics — Naveen Bharat" },
      { property: "og:description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <Screen />;
}
