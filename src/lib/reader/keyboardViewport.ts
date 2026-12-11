/** Text editing is not a device rotation: never fight the IME with system bars. */
export function isReaderTextEditing(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  return el instanceof HTMLInputElement && !["range", "checkbox", "radio", "button", "submit", "file", "color"].includes(el.type);
}

export function shouldReassertReaderChrome(previousWidth: number, width: number): boolean {
  // Height-only resize includes keyboard show/hide, even after the input blurs.
  return Math.abs(width - previousWidth) > 2;
}
