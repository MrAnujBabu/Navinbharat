import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { normalizePosition, type ReadingPosition } from "../lib/reader/readingPosition";
import { readStoredPosition, writeStoredPosition } from "../lib/reader/readingPositionStore";

const idbKey = (itemId: string) => `nb:library:readingPosition:${itemId}`;
const IDB_WRITE_MS = 600;

/**
 * Last reading position of a library item. Device storage answers synchronously so the
 * viewer opens straight on the saved page; IndexedDB is the backup when that copy is gone.
 */
export function useLibraryReadingPosition(itemId: string | null | undefined) {
  const local = useMemo(() => (itemId ? readStoredPosition(itemId) : null), [itemId]);
  const [recovered, setRecovered] = useState<{ itemId: string; position: ReadingPosition | null } | null>(null);
  const timer = useRef<number | null>(null);
  const latest = useRef<ReadingPosition | null>(null);

  useEffect(() => {
    if (!itemId || local) return;
    let cancelled = false;
    get(idbKey(itemId))
      .then((value) => { if (!cancelled) setRecovered({ itemId, position: normalizePosition(value) }); })
      .catch(() => { if (!cancelled) setRecovered({ itemId, position: null }); });
    return () => { cancelled = true; };
  }, [itemId, local]);

  const flush = useCallback(() => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    const position = latest.current;
    if (itemId && position) void set(idbKey(itemId), position).catch(() => undefined);
  }, [itemId]);

  useEffect(() => {
    latest.current = null;
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  const onPosition = useCallback((position: ReadingPosition) => {
    if (!itemId) return;
    latest.current = position;
    writeStoredPosition(itemId, position);
    if (!timer.current) timer.current = window.setTimeout(flush, IDB_WRITE_MS);
  }, [itemId, flush]);

  const fromBackup = recovered && recovered.itemId === itemId ? recovered.position : null;
  return {
    /** False only while the backup copy is still being read. */
    known: !itemId || !!local || (!!recovered && recovered.itemId === itemId),
    position: local ?? fromBackup,
    /** Page saved by the older top-edge format; none is kept on this device store. */
    legacyPage: null as number | null,
    onPosition,
  };
}
