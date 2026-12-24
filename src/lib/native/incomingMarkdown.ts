/**
 * Markdown files handed to the app from outside ("Open with" on Android).
 *
 * The native shell reads the file at once (the sender's read permission does
 * not outlive the activity), buffers it and exposes it as
 * `window.AndroidIncomingFile.take()`. It fires `nb:incoming-file` on the
 * window whenever a new file is buffered, so a file that arrives before the
 * web app has mounted is picked up by the first `takeIncomingMarkdown()`.
 * PDFs never travel this path.
 */
export const INCOMING_FILE_EVENT = "nb:incoming-file";

/** Mirrors MAX_BYTES in IncomingMarkdownFiles.java. */
export const INCOMING_MARKDOWN_MAX_CHARS = 8 * 1024 * 1024;

export type IncomingMarkdown =
  | { ok: true; name: string; title: string; text: string }
  | { ok: false; name: string; reason: "too_large" | "unreadable" };

interface IncomingFileBridge {
  take: () => string;
}

const MARKDOWN_MIMES = new Set(["text/markdown", "text/x-markdown"]);

export const isMarkdownFileName = (name: string): boolean => /\.(md|markdown)$/i.test(name.trim());

/** Only Markdown is accepted: by extension, or by MIME type when the name has none. */
export function isIncomingMarkdown(name: string, mime?: string | null): boolean {
  const clean = name.trim();
  if (isMarkdownFileName(clean)) return true;
  // A file that names another type (notes.pdf, sheet.xlsx) is never Markdown,
  // whatever MIME type the sender attached.
  if (/\.[a-z0-9]{1,8}$/i.test(clean)) return false;
  return MARKDOWN_MIMES.has((mime || "").split(";")[0]!.trim().toLowerCase());
}

const baseName = (name: string) => name.replace(/^.*[\\/]/, "").trim();

export function parseIncomingMarkdown(raw: string | null | undefined): IncomingMarkdown | null {
  if (!raw) return null;
  let data: { name?: unknown; mime?: unknown; text?: unknown; error?: unknown };
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const given = typeof data.name === "string" ? baseName(data.name) : "";
  const mime = typeof data.mime === "string" ? data.mime : null;
  if (!isIncomingMarkdown(given, mime)) return null;
  const name = isMarkdownFileName(given) ? given : `${given || "Markdown note"}.md`;
  if (data.error === "too_large" || data.error === "unreadable") {
    return { ok: false, name, reason: data.error };
  }
  if (typeof data.text !== "string") return { ok: false, name, reason: "unreadable" };
  if (data.text.length > INCOMING_MARKDOWN_MAX_CHARS) return { ok: false, name, reason: "too_large" };
  return {
    ok: true,
    name,
    title: name.replace(/\.(md|markdown)$/i, "") || "Markdown note",
    text: data.text.replace(/^\uFEFF/, ""),
  };
}

/** Next buffered Markdown file, or null. Entries that are not Markdown are dropped. */
export function takeIncomingMarkdown(): IncomingMarkdown | null {
  const bridge = (window as unknown as { AndroidIncomingFile?: IncomingFileBridge }).AndroidIncomingFile;
  if (!bridge || typeof bridge.take !== "function") return null;
  // Bounded: the native buffer holds a handful of files at most.
  for (let i = 0; i < 8; i++) {
    let raw = "";
    try {
      raw = bridge.take();
    } catch {
      return null;
    }
    if (!raw) return null;
    const parsed = parseIncomingMarkdown(raw);
    if (parsed) return parsed;
  }
  return null;
}
