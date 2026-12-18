/** How long the reader's toolbar and floating buttons stay up after the last touch. */
export const READER_CHROME_HIDE_MS = 3000;

/** Auto-scroll and its speed button follow the same idle hide; an open settings panel keeps them reachable. */
export function shouldShowAutoScrollFab(visible: boolean, active: boolean, open: boolean): boolean {
  void active;
  return visible || open;
}
