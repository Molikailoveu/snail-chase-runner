import type { GameSnapshot } from './game/session';

/**
 * Distance behind the view's left edge over which the offscreen snail's
 * pressure falls from full strength to nothing, in logical metres. This is a
 * presentation-only range; the simulation and background music never read it.
 */
export const OFFSCREEN_ATTENUATION_METERS = 12;

/**
 * Presentation strength in [0, 1] derived only from the public snapshot.
 *
 * Any part of the snail still in the view yields zero (the visible snail is
 * drawn directly instead). Once the complete closed AABB is at or left of the
 * view's left edge, strength is a continuous, strictly monotonic function of
 * the remaining gap: it is maximal at the edge and fades to zero at
 * OFFSCREEN_ATTENUATION_METERS behind it. The smoothstep falloff keeps both
 * ends continuous as the snail leaves or re-enters the view.
 */
export function offscreenAtmosphereIntensity(
  snapshot: Pick<GameSnapshot, 'snail'>,
): number {
  const { fullyOffscreenLeft, offscreenLeftGap } = snapshot.snail;
  if (!fullyOffscreenLeft || offscreenLeftGap < 0) {
    return 0;
  }
  if (offscreenLeftGap >= OFFSCREEN_ATTENUATION_METERS) {
    return 0;
  }
  const t = offscreenLeftGap / OFFSCREEN_ATTENUATION_METERS;
  return 1 - t * t * (3 - 2 * t);
}
