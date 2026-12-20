import { gameData } from '../src/gameData';
import type { ItemData } from '../src/gameData';
import {
  FIXED_STEP,
  TIER1_PLAYER_SPEED,
  contactX,
} from './ticket08-fixtures';

export { FIXED_STEP, TIER1_PLAYER_SPEED, contactX };

/** A track knockback-item box floating at the natural standing/crouched body height. */
export function knockbackItem(
  id: string,
  x: number,
  overrides: Partial<Omit<ItemData, 'id' | 'kind'>> = {},
): ItemData {
  return {
    id,
    kind: 'knockback',
    x,
    bottom: 0.2,
    width: 0.2,
    height: 0.8,
    ...overrides,
  };
}

/** Knockback item first contacted during `step` by a straight-running runner. */
export function knockbackItemForStep(
  id: string,
  step: number,
  speed: number = TIER1_PLAYER_SPEED,
): ItemData {
  return knockbackItem(id, contactX(step, speed));
}

export const FULL_KNOCKBACK = gameData.knockbackItem.fullDistance;
export const KNOCKBACK_STEP = gameData.knockbackItem.distanceStep;
export const MIN_KNOCKBACK = gameData.knockbackItem.minimumDistance;
export const KNOCKBACK_WINDOW_STEPS = Math.round(
  gameData.knockbackItem.comboWindowSeconds / FIXED_STEP,
);
