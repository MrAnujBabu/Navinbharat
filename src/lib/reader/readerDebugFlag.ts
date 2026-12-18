import { safeGet } from "@/lib/storage";

/**
 * Reader diagnostics gate.
 *
 * Opt-in only, never on by build type: shown when the session opted in
 * (`localStorage.nb_reader_debug = "1"`, the same switch the admin debug
 * tooling flips). It covers page content, so previews must not show it. Keeping this a plain function means callers pay one
 * boolean check and the panel chunk is never fetched otherwise.
 */
export function readerDebugEnabled(): boolean {
  try {
    return safeGet("nb_reader_debug") === "1";
  } catch {
    return false;
  }
}
