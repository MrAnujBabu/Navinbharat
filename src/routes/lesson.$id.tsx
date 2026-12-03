import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/lesson/$id")({
  head: () => ({
    meta: [
      { title: "Lesson — Naveen Bharat" },
      { name: "description", content: "Open a lesson from your Naveen Bharat course library." },
      { property: "og:title", content: "Lesson — Naveen Bharat" },
      { property: "og:description", content: "Open a lesson from your Naveen Bharat course library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/dashboard", replace: true });
  },
});
