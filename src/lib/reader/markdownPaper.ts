/**
 * Paper colour of the Markdown reader. The sepia tint is a multiply overlay on
 * the page, so anything painted outside that overlay (document floor, native
 * status bar) needs the already-blended colour to match the page.
 */
export const MARKDOWN_SEPIA_TINT = { r: 244, g: 208, b: 144, alpha: 0.18 } as const;

export const markdownSepiaOverlayColor = `rgba(${MARKDOWN_SEPIA_TINT.r}, ${MARKDOWN_SEPIA_TINT.g}, ${MARKDOWN_SEPIA_TINT.b}, ${MARKDOWN_SEPIA_TINT.alpha})`;

/** `hslTriplet` is a theme token value such as "38 30% 97.5%". */
export function markdownPaperHex(hslTriplet: string, sepia: boolean): string {
  const [h = 0, s = 0, l = 100] = hslTriplet.trim().split(/\s+/).map((part) => parseFloat(part));
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  const { r, g, b, alpha } = MARKDOWN_SEPIA_TINT;
  const tint = [r, g, b];
  return `#${[channel(0), channel(8), channel(4)]
    .map((value, i) => (sepia ? value * (1 - alpha * (1 - (tint[i] ?? 255) / 255)) : value))
    .map((value) => Math.round(value).toString(16).padStart(2, "0"))
    .join("")}`;
}
