export type ImportByteProgress = { writtenBytes: number; totalBytes: number; phase: "writing" | "committing" | "saved" };

/** One bounded base64 payload at a time; unknown Android RAM uses the safe 4 MB tier. */
export function libraryWriteChunkBytes(size: number, memory?: number): number {
  const mb = 1024 * 1024;
  if (memory && memory <= 2) return mb;
  if (size > 50 * mb) return memory && memory >= 8 ? 8 * mb : 4 * mb;
  return mb;
}

export function importByteLabel(progress?: ImportByteProgress): string {
  if (!progress) return "";
  const { writtenBytes, totalBytes, phase } = progress;
  const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
  if (phase === "committing") return `Saving to device · ${mb(totalBytes)} MB`;
  const percent = totalBytes ? Math.min(100, Math.floor(writtenBytes / totalBytes * 100)) : 0;
  return `${mb(writtenBytes)} / ${mb(totalBytes)} MB · ${percent}%`;
}
