import { createFileRoute } from "@tanstack/react-router";

// Entry point for outside callers (Razorpay webhooks, payment settlement schedule).
// Only the listed functions are reachable here; each verifies its caller's signature or secret.
async function handle({ request, params }: { request: Request; params: { name: string } }) {
  const { runFunction, PUBLIC_FUNCTIONS } = await import("@/lib/functions/registry.server");
  if (!PUBLIC_FUNCTIONS.has(params.name)) return Response.json({ error: "Not found" }, { status: 404 });
  return runFunction(params.name, request);
}

export const Route = createFileRoute("/api/public/functions/v1/$name")({
  server: {
    handlers: { GET: handle, HEAD: handle, POST: handle, OPTIONS: handle },
  },
});
