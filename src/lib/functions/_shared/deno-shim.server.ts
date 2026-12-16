// Minimal Deno compatibility for backend functions ported from the source project.
import { BACKEND_URL, BACKEND_PUBLISHABLE_KEY } from "@/lib/backend/config";

type Handler = (req: Request) => Response | Promise<Response>;

type PublicBuildConfig = {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
};
export function publicSupabaseFallback(key: string, config: PublicBuildConfig): string | undefined {
  if (key === "SUPABASE_URL") return config.VITE_SUPABASE_URL;
  if (key === "SUPABASE_ANON_KEY" || key === "SUPABASE_PUBLISHABLE_KEY") {
    return config.VITE_SUPABASE_PUBLISHABLE_KEY || config.VITE_SUPABASE_ANON_KEY;
  }
  return undefined;
}

const env = {
  get(key: string): string | undefined {
    const v = process.env[key];
    if (v !== undefined && v !== "") return v;
    // Only public configuration has VITE fallbacks; private keys never do.
    if (key === "SUPABASE_URL") return process.env["VITE_SUPABASE_URL"] || publicSupabaseFallback(key, import.meta.env) || BACKEND_URL;
    // SUPABASE_* secret names are reserved on this platform, so the existing backend's private key is stored under EXTERNAL_*.
    if (key === "SUPABASE_SERVICE_ROLE_KEY") return process.env["EXTERNAL_SUPABASE_SERVICE_ROLE_KEY"] || undefined;
    if (key === "SUPABASE_ANON_KEY" || key === "SUPABASE_PUBLISHABLE_KEY") {
      return process.env["SUPABASE_ANON_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"] ||
        process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_ANON_KEY"] ||
        publicSupabaseFallback(key, import.meta.env) || BACKEND_PUBLISHABLE_KEY;
    }
    return undefined;
  },
};

export const Deno = { env };

export function createDenoShim() {
  let handler: Handler | undefined;
  const serve = (a: unknown, b?: unknown) => {
    handler = (typeof a === "function" ? a : b) as Handler;
  };
  return {
    Deno: { env, serve },
    serve,
    getHandler: (): Handler => (req) => {
      if (!handler) return new Response("Function not initialised", { status: 500 });
      return handler(req);
    },
  };
}
