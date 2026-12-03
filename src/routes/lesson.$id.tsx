import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/lesson/$id")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard", replace: true });
  },
});
