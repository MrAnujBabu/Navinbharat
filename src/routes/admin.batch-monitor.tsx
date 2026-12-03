import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { AdminRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/AdminBatchMonitor"));

export const Route = createFileRoute("/admin/batch-monitor")({
  head: () => ({
    meta: [
      { title: "Admin Batch Monitor — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Admin Batch Monitor — Naveen Bharat" },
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
