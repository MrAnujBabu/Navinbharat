import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { DeviceLibraryRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/Downloads"));

export const Route = createFileRoute("/downloads")({
  head: () => ({
    meta: [
      { title: "Downloads — Naveen Bharat" },
      { name: "description", content: "Your saved course downloads and private My Library files, with offline reading and document notes." },
      { property: "og:title", content: "Downloads — Naveen Bharat" },
      { property: "og:description", content: "Your saved course downloads and private My Library files, with offline reading and document notes." },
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
