/** Visual viewport coordinates only apply outside a transformed reader frame. */
export function autoscrollSheetViewport(height: number, top: number, layoutHeight: number, rotatedHeight = 0) {
  if (rotatedHeight > 0) return { height: rotatedHeight, top: 0 };
  const available = Math.max(1, layoutHeight);
  return { height: Math.min(available, Math.max(1, height)), top: Math.max(0, Math.min(top, available - Math.min(available, Math.max(1, height)))) };
}