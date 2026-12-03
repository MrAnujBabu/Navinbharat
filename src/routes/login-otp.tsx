import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { PublicRoute } from "@/components/routing/guards";

const Screen = lazyWithRetry(() => import("@/screens/PhoneLogin"));

export const Route = createFileRoute("/login-otp")({
  head: () => ({
    meta: [
      { title: "Login Otp — Naveen Bharat" },
      { name: "description", content: "Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app." },
      { property: "og:title", content: "Login Otp — Naveen Bharat" },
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
