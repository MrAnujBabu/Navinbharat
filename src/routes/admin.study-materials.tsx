import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { AdminRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/AdminStudyMaterials"));

export const Route = createFileRoute("/admin/study-materials")({
  head: () => ({
    meta: [
      { title: "Admin Study Materials — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Admin Study Materials — Naveen Bharat" },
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
