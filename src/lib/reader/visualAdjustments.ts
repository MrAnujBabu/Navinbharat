/** Device-only reading preferences; never alter the original PDF or downloaded bytes. */
export interface VisualAdjustments { brightness: number; contrast: number; invert: boolean; grayscale: boolean }
export const DEFAULT_VISUAL_ADJUSTMENTS: VisualAdjustments = { brightness: 100, contrast: 100, invert: false, grayscale: false };
export const VISUAL_ADJUSTMENTS_KEY = "nb-reader-visual-adjustments";
export function normalizeVisualAdjustments(value: unknown): VisualAdjustments {
  const v = value && typeof value === "object" ? value as Partial<VisualAdjustments> : {};
  const clamp = (n: unknown, min: number, max: number) => typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 100;
  return { brightness: clamp(v.brightness, 40, 160), contrast: clamp(v.contrast, 50, 180), invert: v.invert === true, grayscale: v.grayscale === true };
}
export function visualFilter(value: VisualAdjustments): string {
  const v = normalizeVisualAdjustments(value);
  return `brightness(${v.brightness}%) contrast(${v.contrast}%) invert(${v.invert ? 1 : 0}) grayscale(${v.grayscale ? 1 : 0})`;
}
