import { useEffect, useRef } from "react";

/** One in-page Back entry, without ever undoing a route change on cleanup. */
export function useCourseDrillHistory(isDrilled: boolean, closeOneLevel: () => boolean) {
  const closeRef = useRef(closeOneLevel);
  closeRef.current = closeOneLevel;
  useEffect(() => {
    if (!isDrilled) return;
    const key = "course-drill";
    window.history.pushState({ ...window.history.state, overlay: key }, "");
    const onPop = () => {
      if (window.history.state?.overlay === key) return;
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (window.history.state?.overlay === key) {
        const { overlay: _overlay, ...state } = window.history.state;
        window.history.replaceState(state, "");
      }
    };
  }, [isDrilled]);
}
