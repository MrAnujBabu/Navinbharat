import { createFileRoute } from "@tanstack/react-router";

// Backend functions carried over from the source project. Each function checks its own caller
// (session token, admin role or signature) exactly as it did before.
async function handle({ request, params }: { request: Request; params: { name: string } }) {
  const { runFunction } = await import("@/lib/functions/registry.server");
  return runFunction(params.name, request);
}

export const Route = createFileRoute("/api/functions/v1/$name")({
  server: {
    handlers: { GET: handle, HEAD: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle, OPTIONS: handle },
  },
});
