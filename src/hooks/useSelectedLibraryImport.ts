import { useRef, useState } from "react";
import { toast } from "sonner";
import { addFilesToFolder } from "../services/personalLibrary";
import { importByteLabel } from "../lib/reader/libraryImportProgress";

/** Cancellation owns the same signal as the disk writer and atomic web transaction. */
export function useSelectedLibraryImport() {
  const controllerRef = useRef<AbortController | null>(null);
  const [importing, setImporting] = useState(false);
  const runImport = async (folderId: string, files: File[]) => {
    if (controllerRef.current) throw new Error("An import is already running.");
    const controller = new AbortController();
    controllerRef.current = controller;
    setImporting(true);
    const id = "nb-library-import";
    const cancel = {
      label: "Cancel",
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        controller.abort();
        toast.loading("Cancelling import…", { id, cancel: null, description: null });
      },
    };
    toast.loading(`Saving 1 of ${files.length} files...`, { id, cancel });
    try {
      const result = await addFilesToFolder(folderId, files, "device", (done, total, name, bytes) => {
        if (controller.signal.aborted) return;
        toast.loading(done < total ? `Saving ${done + 1} of ${total} files...` : `Saved ${total} files`, {
          id, description: [name, importByteLabel(bytes)].filter(Boolean).join(" · "), cancel,
        });
      }, controller.signal);
      const settled = { id, cancel: null, duration: 3000 };
      if (result.cancelled.length) toast.info(`Import cancelled · ${result.added.length} saved`, {
        ...settled, description: "Already saved files are kept.",
      });
      else if (result.failed.length || result.skipped.length) toast.error(`Saved ${result.added.length} of ${files.length} files`, {
        ...settled, description: result.failed[0]?.error || "Device storage is full. Free up space and try again.",
      });
      else toast.success(result.added.length === 1 ? `Added "${result.added[0]?.title}"` : `Added ${result.added.length} files`, {
        ...settled, description: null,
      });
      return result;
    } catch (error) {
      toast.dismiss(id);
      throw error;
    } finally {
      controllerRef.current = null;
      setImporting(false);
    }
  };
  return { runImport, importing };
}
