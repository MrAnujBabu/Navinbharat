import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { PublicRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/Index"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Naveen Bharat — NEET preparation, live classes and tests" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Naveen Bharat — NEET preparation, live classes and tests" },
      { property: "og:description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PublicRoute element={<Screen />} />;
}
