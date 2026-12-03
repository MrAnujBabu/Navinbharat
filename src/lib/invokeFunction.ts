// Drop-in replacement for `supabase.functions.invoke`: the source project's backend
// functions now run inside this app under /api/functions/v1/<name>.
import { supabase } from "@/lib/db";

export interface InvokeOptions {
  body?: unknown;
  headers?: Record<string, string>;
  method?: "POST" | "GET" | "PUT" | "PATCH" | "DELETE";
  signal?: AbortSignal;
}

export interface FunctionsError extends Error {
  context?: Response;
}

export const functionsUrl = (name: string): string => {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/api/functions/v1/${name}`;
};

export async function invokeFunction<T = any>(
  name: string,
  options: InvokeOptions = {},
): Promise<{ data: T | null; error: FunctionsError | null; response?: Response }> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (token && !Object.keys(headers).some((h) => h.toLowerCase() === "authorization")) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    let body: BodyInit | undefined;
    const b = options.body;
    if (b !== undefined && b !== null) {
      if (typeof b === "string" || b instanceof FormData || b instanceof Blob || b instanceof ArrayBuffer) {
        body = b as BodyInit;
      } else {
        body = JSON.stringify(b);
        if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
          headers["Content-Type"] = "application/json";
        }
      }
    }
    const response = await fetch(functionsUrl(name), {
      method: options.method ?? "POST",
      headers,
      body,
      signal: options.signal,
    });
    if (!response.ok) {
      const error: FunctionsError = Object.assign(new Error("Edge Function returned a non-2xx status code"), {
        name: "FunctionsHttpError",
        context: response,
      });
      return { data: null, error, response };
    }
    const type = (response.headers.get("Content-Type") ?? "text/plain").split(";")[0]?.trim();
    let data: unknown;
    if (type === "application/json") data = await response.json();
    else if (type === "application/octet-stream" || type === "application/pdf") data = await response.blob();
    else if (type === "text/event-stream") data = response;
    else data = await response.text();
    return { data: data as T, error: null, response };
  } catch (err) {
    const error: FunctionsError = Object.assign(err instanceof Error ? err : new Error(String(err)), {
      name: "FunctionsFetchError",
    });
    return { data: null, error };
  }
}
