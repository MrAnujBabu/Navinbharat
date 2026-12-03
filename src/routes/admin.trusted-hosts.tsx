import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { AdminRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/AdminTrustedHosts"));

export const Route = createFileRoute("/admin/trusted-hosts")({
  head: () => ({
    meta: [
      { title: "Admin Trusted Hosts — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Admin Trusted Hosts — Naveen Bharat" },
      { property: "og:description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <AdminRoute element={<Screen />} />;
}
