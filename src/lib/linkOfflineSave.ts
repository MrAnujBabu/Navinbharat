/**
 * Shared "save this link offline" flow for the My Library link shelf.
 *
 * Single source of truth used by both the add dialog and the shelf rows, so
 * the size guard, folder handling and error copy can't drift apart.
 *
 * Crash safety: the per-file limit is checked from the response headers
 * *before* the bytes are pulled into memory. Downloading a 200 MB file first
 * and rejecting it afterwards is exactly how a low-RAM Android WebView dies.
 */
import { documentSourceCandidates } from "./fetchDocumentBlob";
import { fetchWithAuthRetry } from "./pdfProxyAuthRetry";
import { classifyLink } from "./linkSources";
import { parseStorageUrl, refreshSignedStorageUrl } from "./refreshSignedStorageUrl";
import { getMaxFileBytes } from "../services/personalLibrary";
import { canDownload, maxDownloadBytes, recordDownload, recordDownloadFailure } from "./bandwidthGuard";
import { canSaveOffline, type LinkSource } from "./linkSources";

const OFFLINE_FOLDER = "Link Imports";

/** Best-effort remote size probe. Returns null when the host won't say. */
export async function probeRemoteSize(url: string, signal?: AbortSignal): Promise<number | null> {
  for (const candidate of documentSourceCandidates(url)) {
    for (const init of [
      { method: "HEAD" as const },
      // Some CDNs reject HEAD; a 1-byte range still reveals the total size.
      { method: "GET" as const, headers: { Range: "bytes=0-0" } },
    ]) {
      try {
        const res = await fetch(candidate, { ...init, credentials: "omit", signal });
        if (!res.ok && res.status !== 206) continue;
        const range = res.headers.get("content-range");
        const total = range?.match(/\/(\d+)\s*$/)?.[1];
        if (total) return Number(total);
        const len = res.headers.get("content-length");
        if (len && init.method === "HEAD") return Number(len);
      } catch {
        /* try the next candidate */
      }
    }
  }
  return null;
}

export interface SaveLinkOfflineArgs {
  url: string;
  title: string;
  source: LinkSource;
  /** Fallback folder name when no explicit folder id is given. */
  folderName?: string;
  /** Target folder for a fresh download. */
  folderId?: string;
  /** Existing link item to upgrade in place (keeps folder/title/position). */
  itemId?: string;
  signal?: AbortSignal;
  onProgress?: (bytes: number, total: number | null, phase: "download" | "save") => void;
}


/** Filename hint from a URL path, so the offline copy keeps its extension. */
function nameFromUrl(url: string, title: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() || "");
    if (/\.[a-z0-9]{2,5}$/i.test(last)) return last;
  } catch {
    /* fall through */
  }
  return title;
}

/**
 * Stream a URL into memory, aborting the moment the byte counter passes `max`.
 *
 * This is the guard for hosts that report no `content-length` / `content-range`:
 * without it the whole (possibly 500 MB) body lands in the WebView heap before
 * anyone checks its size — the classic low-RAM Android OOM. Returns null when
 * streaming isn't possible (no body, CORS-blocked, native HTTP path), so the
 * caller can fall back to the normal URL import.
 */
export async function fetchCapped(
  url: string,
  max: number,
  signal?: AbortSignal,
  onProgress?: SaveLinkOfflineArgs["onProgress"],
): Promise<Blob | null> {
  signal?.throwIfAborted();
  const candidates = documentSourceCandidates(url);
  // CORS-open direct PDFs need only one GET, not HEAD + range + relay GET.
  if (classifyLink(url) === "cdn") {
    const direct = candidates.indexOf(url);
    if (direct >= 0) candidates.unshift(...candidates.splice(direct, 1));
  }
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    const ctrl = new AbortController();
    const abort = () => ctrl.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), 30_000); };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      arm();
      const res = await fetchWithAuthRetry(candidate, { credentials: "omit", signal: ctrl.signal });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const length = Number(res.headers.get("content-length"));
      const totalSize = Number.isFinite(length) && length > 0 ? length : null;
      if (totalSize !== null && totalSize > max) {
        await res.body?.cancel();
        throw new Error(`File is larger than the ${Math.round(max / 1024 / 1024)} MB per-file limit.`);
      }
      const decision = canDownload(totalSize);
      if (decision.allowed === false) { await res.body?.cancel(); throw new Error(decision.reason); }
      if (/text\/html|application\/json/i.test(res.headers.get("content-type") || "")) {
        await res.body?.cancel();
        continue;
      }
      if (!res.body?.getReader) { await res.body?.cancel(); continue; }
      reader = res.body.getReader();
      const chunks: BlobPart[] = [];
      let total = 0;
      let lastProgress = 0;
      onProgress?.(0, totalSize, "download");
      for (;;) {
        arm();
        const { done, value } = await reader.read();
        signal?.throwIfAborted();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > max) throw new Error(`File is larger than the ${Math.round(max / 1024 / 1024)} MB per-file limit.`);
        const budget = canDownload(total);
        if (budget.allowed === false) throw new Error(budget.reason);
        chunks.push(value as unknown as BlobPart);
        if (Date.now() - lastProgress >= 150) {
          lastProgress = Date.now();
          onProgress?.(total, totalSize, "download");
        }
      }
      if (!total) continue;
      onProgress?.(total, totalSize, "download");
      recordDownload(total);
      return new Blob(chunks, { type: res.headers.get("content-type") || "application/octet-stream" });
    } catch (err) {
      signal?.throwIfAborted();
      if (/larger than the|download budget/i.test((err as Error)?.message || "")) throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      ctrl.abort();
    }
  }
  recordDownloadFailure();
  return null;
}

/**
 * Download a link into the Personal Library. Throws user-facing errors.
 *
 * Two modes:
 *  - `itemId` given → upgrade that existing link row *in place*, keeping its
 *    folder, title and manual position. Nothing new appears elsewhere.
 *  - otherwise      → create a fresh item (in `folderId`, else `folderName`).
 */
export async function saveLinkOffline({
  url,
  title,
  source,
  folderName = OFFLINE_FOLDER,
  folderId,
  itemId,
  signal,
  onProgress,
}: SaveLinkOfflineArgs): Promise<{ itemId: string; folderName: string }> {
  if (!canSaveOffline(url, source)) {
    throw new Error("This link streams only — it can't be stored offline.");
  }

  // The effective ceiling is the stricter of the device/heap guard and the
  // admin-tunable bandwidth cap — whichever would break first.
  const max = Math.min(getMaxFileBytes(), maxDownloadBytes());
  const tooLarge = (bytes: number) =>
    new Error(
      `File too large (${Math.round(bytes / 1024 / 1024)} MB). Maximum is ${Math.round(
        max / 1024 / 1024,
      )} MB per file.`,
    );

  signal?.throwIfAborted();
  const decision = canDownload(null);
  if (decision.allowed === false) throw new Error(decision.reason);
  const resolvedUrl = parseStorageUrl(url)
    ? await refreshSignedStorageUrl(url).catch(() => url)
    : url;
  signal?.throwIfAborted();
  const svc = await import("../services/personalLibrary");
  let blob = await fetchCapped(resolvedUrl, max, signal, onProgress);
  if (!blob) {
    const { fetchDocumentBlob } = await import("./fetchDocumentBlob");
    blob = await fetchDocumentBlob(resolvedUrl, signal);
    recordDownload(blob.size);
  }
  signal?.throwIfAborted();
  if (!blob.size || /text\/html|application\/json/i.test(blob.type)) throw new Error("The link returned a web page, not a document.");
  if (blob.size > max) throw tooLarge(blob.size);
  const file = new File([blob], nameFromUrl(url, title), { type: blob.type || "application/octet-stream" });
  onProgress?.(blob.size, blob.size, "save");
  if (itemId) {
    await svc.replaceItem(itemId, file, { signal, offline: true });
    emitRefresh();
    return { itemId, folderName };
  }
  const folder = folderId ? { id: folderId } : await svc.getOrCreateFolder(folderName);
  signal?.throwIfAborted();
  const item = await svc.addFileToFolder(folder.id, file, "lesson", { title, signal });
  emitRefresh();
  return { itemId: item.id, folderName };
}

function emitRefresh() {
  try {
    window.dispatchEvent(new Event("personalLibrary:refresh"));
  } catch {
    /* noop */
  }
}



export { OFFLINE_FOLDER };
