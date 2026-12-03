import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { AdminRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/AdminPdfHealth"));

export const Route = createFileRoute("/admin/pdf-health")({
  head: () => ({
    meta: [
      { title: "Admin Pdf Health — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Admin Pdf Health — Naveen Bharat" },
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
