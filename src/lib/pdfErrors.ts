/** Classify a pdf.js load error for crash telemetry. */
export function classifyPdfError(err: Error): string {
  const m = (err?.message || "").toLowerCase();
  if (m.includes("memory") || err?.name === "RangeError") return "OutOfMemory";
  if (m.includes("missing") || m.includes("not found") || m.includes("http")) return "FileNotFound";
  if (m.includes("worker") || m.includes("fetch dynamically")) return "WorkerFailed";
  if (m.includes("invalid") || m.includes("corrupt")) return "InvalidPdf";
  return "Unknown";
}

/** HTTP responses that can clear on a later request, including the proxy's 546. */
export function isRetryablePdfHttpStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504 || status === 546;
}

/** Read the response code from either fetch errors or pdf.js ResponseException messages. */
export function getPdfHttpStatus(err: unknown): number {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  if (typeof status === "number" && Number.isInteger(status)) return status;
  const message = (err as { message?: unknown } | null | undefined)?.message;
  if (typeof message !== "string") return 0;
  const match = message.match(/(?:HTTP(?:\s+|\/)|Unexpected server response\s*\()(\d{3})\b/i);
  return match?.[1] ? Number(match[1]) : 0;
}
