import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { ProtectedRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/LectureListing"));

export const Route = createFileRoute("/classes/$courseId/chapter/$chapterId")({
  head: () => ({
    meta: [
      { title: "Classes Chapter — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Classes Chapter — Naveen Bharat" },
      { property: "og:description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <ProtectedRoute element={<Screen />} />;
}
