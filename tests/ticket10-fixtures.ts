import type { TrackTemplate } from '../src/gameData';

/**
 * Obstacle-free, pickup-free track for pure input / physics / determinism
 * tests. Ticket 10's authored tier-1 pool starts its first hazard at 7.2 m
 * (deliberately, so a passive runner fails early); mechanics tests that step
 * a default session through dozens of metres inject this sequence instead so
 * their intent (how jumps, crouches, scoring and clocks behave) stays
 * isolated from track content.
 */
export const OPEN_TRACK: TrackTemplate = {
  id: 'ticket10-open-track',
  tier: 1,
  lengthMeters: 5000,
  safeEntranceMeters: 0,
  safeExitMeters: 0,
  obstacles: [],
  items: [],
};
