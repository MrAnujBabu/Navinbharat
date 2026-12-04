import { useCallback, useEffect, useRef, useState } from "react";

export const LIBRARY_ACTION_HIDE_MS = 3000;

/** The floating library tools collapse after three seconds without interaction. */
export function useTimedLibraryActions() {
  const [expanded, setExpanded] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reveal = useCallback(() => {
    clearTimeout(timer.current);
    setExpanded(true);
    timer.current = setTimeout(() => setExpanded(false), LIBRARY_ACTION_HIDE_MS);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setExpanded(false);
  }, []);
  useEffect(() => {
    reveal();
    return () => clearTimeout(timer.current);
  }, [reveal]);
  return { expanded, reveal, hide };
}