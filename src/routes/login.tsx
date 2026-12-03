import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { PublicRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/Login"));

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Login — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Login — Naveen Bharat" },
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
