import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ paid: false, fail: false, enrolled: false, user: false }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: async () => ({ data: { user: state.user ? { id: "student" } : null }, error: null }) },
  from: (table: string) => {
    const query = {
      insert: () => query, select: () => query, eq: () => query, in: () => query, ilike: () => query, limit: () => query,
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({
        error: state.fail && table === "notes" ? new Error("Ownership unavailable") : null,
        data: table === "materials" && state.paid ? [{ course_id: 7 }] :
          table === "enrollments" && state.enrolled ? [{ course_id: 7 }] : [],
      })),
    }; return query;
  },
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), upload: async () => ({ error: null }) }) },
}) }));
import { handler, isAllowedPdfUrl } from "../pdf-proxy.server";
import { Deno, publicSupabaseFallback } from "../_shared/deno-shim.server";
const target = "https://prod-recordings.vedantu.com/NOTES/PROD/6aeaddc616902948637f074f.pdf";
const request = (token = false) => new Request(`https://app.test/api/public/functions/v1/pdf-proxy?kind=url&url=${encodeURIComponent(target)}&download=1${token ? "&token=test-session" : ""}`);
beforeEach(() => {
  Object.assign(state, { paid: false, fail: false, enrolled: false, user: false });
  vi.stubEnv("SUPABASE_URL", "https://external.test");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-public-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-private-key");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.4\ntest", { headers: { "content-type": "application/pdf" } })));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("public library relay authorization", () => {
  it("relays an allowlisted unowned public Vedantu PDF without a session", async () => {
    const response = await handler(request());
    expect(response.status).toBe(200);
    expect((await response.text()).startsWith("%PDF-")).toBe(true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("denies anonymous paid content without fetching upstream", async () => {
    state.paid = true;
    expect((await handler(request())).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("allows an enrolled student to read paid content", async () => {
    Object.assign(state, { paid: true, enrolled: true, user: true });
    expect((await handler(request(true))).status).toBe(200);
  });
  it("denies a signed-in student without active enrollment", async () => {
    Object.assign(state, { paid: true, user: true });
    expect((await handler(request(true))).status).toBe(403);
  });
  it("fails closed when ownership lookup fails", async () => {
    state.fail = true;
    expect((await handler(request())).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails closed when deployment lacks ownership configuration", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const response = await handler(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Document access is not configured on this deployment", missing: ["SUPABASE_SERVICE_ROLE_KEY"] });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("reads public build-time Vercel configuration even when public runtime variables are absent", () => {
    const build = { VITE_SUPABASE_URL: "https://external-build.test", VITE_SUPABASE_PUBLISHABLE_KEY: "build-public-key" };
    expect(publicSupabaseFallback("SUPABASE_URL", build)).toBe("https://external-build.test");
    expect(publicSupabaseFallback("SUPABASE_ANON_KEY", build)).toBe("build-public-key");
    expect(publicSupabaseFallback("SUPABASE_SERVICE_ROLE_KEY", build)).toBeUndefined();
  });
  it("never accepts a browser-exposed private-key fallback", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_SERVICE_ROLE_KEY", "not-a-safe-private-key");
    expect(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")).toBeUndefined();
  });
  it("rejects malicious hosts, ports and credential URLs", () => {
    expect(isAllowedPdfUrl("https://prod-recordings.vedantu.com.attacker.test/file.pdf")).toBe(false);
    expect(isAllowedPdfUrl("https://prod-recordings.vedantu.com:444/file.pdf")).toBe(false);
    expect(isAllowedPdfUrl("https://user:pass@prod-recordings.vedantu.com/file.pdf")).toBe(false);
    expect(isAllowedPdfUrl("http://127.0.0.1/file.pdf")).toBe(false);
  });
  it("uses Vercel public configuration fallbacks without any private VITE fallback", () => {
    vi.stubEnv("SUPABASE_URL", ""); vi.stubEnv("SUPABASE_ANON_KEY", ""); vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_URL", "https://vercel-external.test");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "vercel-public-key");
    expect(Deno.env.get("SUPABASE_URL")).toBe("https://vercel-external.test");
    expect(Deno.env.get("SUPABASE_ANON_KEY")).toBe("vercel-public-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", ""); vi.stubEnv("VITE_SUPABASE_SERVICE_ROLE_KEY", "never-use-this");
    expect(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")).toBeUndefined();
  });
});
