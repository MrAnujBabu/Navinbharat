import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { DeviceLibraryRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/Library"));

export const Route = createFileRoute("/library")({
  head: () => ({
    meta: [
      { title: "Library — Naveen Bharat" },
      { name: "description", content: "Read saved study PDFs and keep your device library available offline with Naveen Bharat." },
      { property: "og:title", content: "Library — Naveen Bharat" },
      { property: "og:description", content: "Read saved study PDFs and keep your device library available offline with Naveen Bharat." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <DeviceLibraryRoute element={<Screen />} />;
}
