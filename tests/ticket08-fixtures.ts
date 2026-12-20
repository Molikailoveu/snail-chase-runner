import { gameData } from '../src/gameData';
import type { ItemData, TrackTemplate } from '../src/gameData';

export const FIXED_STEP = gameData.simulation.fixedStepSeconds;
export const TIER1_PLAYER_SPEED = gameData.tiers[0]!.playerSpeed;

/** A template with only item pickup regions (no obstacles). */
export function templateWithItems(
  id: string,
  items: readonly ItemData[],
  lengthMeters = 2000,
): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles: [],
    items,
  };
}

/** A track slow-item box floating at the natural standing/crouched body height. */
export function slowItem(
  id: string,
  x: number,
  overrides: Partial<Omit<ItemData, 'id' | 'kind'>> = {},
): ItemData {
  return {
    id,
    kind: 'slow',
    x,
    bottom: 0.2,
    width: 0.2,
    height: 0.8,
    ...overrides,
  };
}

/**
 * Left edge that makes the runner's closed hitbox first touch the item halfway
 * through `step` when moving straight at `speed` from distance 0 with no input.
 */
export function contactX(step: number, speed: number = TIER1_PLAYER_SPEED): number {
  return speed * (step - 0.5) * FIXED_STEP + gameData.player.width / 2;
}

/** Slow item first contacted during `step` by a straight-running runner. */
export function slowItemForStep(
  id: string,
  step: number,
  speed: number = TIER1_PLAYER_SPEED,
): ItemData {
  return slowItem(id, contactX(step, speed));
}
