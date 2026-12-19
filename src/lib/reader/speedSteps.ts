/** One-tap autoscroll speeds, in the order the speed button steps through them. */
export const SPEED_STEPS = [0.5, 1, 2, 3] as const;

/** The next step above the current speed; wraps to the slowest after the fastest. */
export function nextSpeedStep(speed: number): number {
  return SPEED_STEPS.find((step) => step > speed + 0.005) ?? SPEED_STEPS[0];
}

/** How long autoscroll waits after the reader's last touch, drag or scroll before moving again. */
export const MANUAL_SCROLL_RESUME_MS = 1500;
