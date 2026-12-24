import { Suspense, useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import ReaderErrorBoundary from "./ReaderErrorBoundary";
import {
  INCOMING_FILE_EVENT,
  takeIncomingMarkdown,
  type IncomingMarkdown,
} from "@/lib/native/incomingMarkdown";

const MarkdownViewer = lazyWithRetry(() => import("./MarkdownViewer"));

type OpenFile = Extract<IncomingMarkdown, { ok: true }> & { key: string };

const LIBRARY_FOLDER = "Markdown";

/* The open file lives outside React: taking a file from the phone is
   one-shot, and the app shell can remount while it boots (auth, lazy
   chunks). Component state would lose the file on that remount. */
type Store = { file: OpenFile | null; saved: boolean };
let store: Store = { file: null, saved: false };
let opened = 0;
const listeners = new Set<() => void>();
const setStore = (next: Store) => {
  store = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const getStore = () => store;

/**
 * Opens a Markdown file the phone handed to the app ("Open with → Naveen
 * Bharat") in the existing Markdown reader, above whatever screen is showing.
 * Markdown only: this never mounts the PDF reader.
 */
export default function IncomingMarkdownHost() {
  const { file, saved } = useSyncExternalStore(subscribe, getStore, getStore);
  const savingRef = useRef(false);

  const saveToLibrary = useCallback(async () => {
    const current = store.file;
    if (!current || savingRef.current) return;
    savingRef.current = true;
    const t = toast.loading("Saving to My Library…");
    try {
      const lib = await import("@/services/personalLibrary");
      const folder = await lib.getOrCreateFolder(LIBRARY_FOLDER);
      const blob = new File([current.text], current.name, { type: "text/markdown" });
      await lib.addFileToFolder(folder.id, blob, "device", { title: current.title });
      lib.emitLibraryRefresh();
      if (store.file === current) setStore({ file: current, saved: true });
      toast.success(`Saved to My Library → ${LIBRARY_FOLDER}`, { id: t });
    } catch (e) {
      toast.error((e as Error)?.message || "Could not save to My Library", { id: t });
    } finally {
      savingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const pull = () => {
      const next = takeIncomingMarkdown();
      if (!next) return;
      if (next.ok === false) {
        toast.error(
          next.reason === "too_large"
            ? `${next.name} is too large to open here (limit 8 MB).`
            : `Couldn't read ${next.name}. Open it again from your file manager.`,
        );
        return;
      }
      opened += 1;
      setStore({ file: { ...next, key: `incoming-markdown:${opened}` }, saved: false });
    };
    pull();
    window.addEventListener(INCOMING_FILE_EVENT, pull);
    return () => window.removeEventListener(INCOMING_FILE_EVENT, pull);
  }, []);

  const close = useCallback(() => setStore({ file: null, saved: false }), []);

  if (!file) return null;
  return (
    <ReaderErrorBoundary onBack={close} resetKey={file.key} label="incoming-markdown">
      <Suspense fallback={<div className="fixed inset-0 z-[60] bg-background" aria-busy="true" />}>
        <MarkdownViewer
          key={file.key}
          url={file.key}
          text={file.text}
          title={file.title}
          filename={file.name}
          onBack={close}
          hideDownload
          onSaveToLibrary={saveToLibrary}
          savedToLibrary={saved}
        />
      </Suspense>
    </ReaderErrorBoundary>
  );
}
