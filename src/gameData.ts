/**
 * Design data for the game.
 *
 * Every tunable initial value lives here so the simulation and the browser
 * host never carry their own copies of the tuning. Values not consumed yet are
 * recorded from docs/tuning.md and the spec, ready for the tickets that use
 * them; keeping them here does not implement those behaviours.
 */

export interface TierData {
  /** Cumulative forward distance (m, unrounded) at which the tier takes effect. */
  readonly threshold: number;
  /** Normal player running speed (m/s). */
  readonly playerSpeed: number;
  /** Normal death-snail speed (m/s). */
  readonly snailSpeed: number;
  /** Obstacle frequency relative to tier 1. */
  readonly obstacleFrequency: number;
  /** Average obstacle group interval (s) at the tier's normal speed. */
  readonly obstacleGroupIntervalSeconds: number;
}

export type ObstacleKind = 'low' | 'high' | 'pit';

/**
 * Shared fields of every hazard entity. `groupId` names the obstacle group a
 * hazard belongs to: one group is what the density target counts ("一组障碍"),
 * and a group may contain a single hazard or a tight combo of several hazards
 * that one well-timed crouch or jump sequence clears. Synthetic test templates
 * may omit it, in which case each hazard is treated as its own group.
 */
interface ObstacleDataBase {
  readonly id: string;
  /** Obstacle group this entity belongs to within its template. */
  readonly groupId?: string;
}

/** A ground obstacle that must be jumped over. */
export interface LowObstacleData extends ObstacleDataBase {
  readonly kind: 'low';
  /** Left edge offset from the template start along the track (m). */
  readonly x: number;
  readonly width: number;
  /** Solid height above the ground (m); higher than the crouched hitbox. */
  readonly height: number;
}

/** A hanging obstacle that must be passed by crouching underneath. */
export interface HighObstacleData extends ObstacleDataBase {
  readonly kind: 'high';
  readonly x: number;
  readonly width: number;
  /** Gap between the ground and the hanging lower edge (m). */
  readonly clearance: number;
  /** Solid thickness upward from the clearance (m). */
  readonly height: number;
}

/** A ground gap that must be jumped across. */
export interface PitData extends ObstacleDataBase {
  readonly kind: 'pit';
  readonly x: number;
  readonly width: number;
}

export type ObstacleData = LowObstacleData | HighObstacleData | PitData;

/** Pickup effect families currently authored on tracks. */
export type ItemKind = 'slow' | 'knockback';

/**
 * A static pickup region placed along the track. Its closed collision box is
 * [x, x + width] x [bottom, bottom + height] relative to the template start.
 */
export interface ItemData {
  readonly id: string;
  readonly kind: ItemKind;
  /** Left edge offset from the template start along the track (m). */
  readonly x: number;
  /** Bottom edge above the ground (m). */
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A hand-made track template. Obstacles use coordinates along the ground
 * relative to the template start; safe entrance and exit strips guarantee that
 * concatenated templates always leave room to land or recover between them.
 */
export interface TrackTemplate {
  readonly id: string;
  /** Difficulty tier (1-based) whose pool owns the template. */
  readonly tier: number;
  readonly lengthMeters: number;
  /** Safe ground from the template entrance to the first obstacle (m). */
  readonly safeEntranceMeters: number;
  /** Safe ground from the last obstacle end to the template exit (m). */
  readonly safeExitMeters: number;
  readonly obstacles: readonly ObstacleData[];
  /** Optional pickup regions placed on the same track coordinates. */
  readonly items?: readonly ItemData[];
}

const rawGameData = {
  simulation: {
    fixedStepSeconds: 1 / 60,
    defaultSeed: 0,
  },
  world: {
    width: 16,
    height: 9,
    groundY: 0,
  },
  camera: {
    /** Screen-space horizontal position of the player, as a ratio of field width. */
    playerScreenRatio: 0.4,
  },
  player: {
    width: 0.6,
    standingHeight: 1.0,
    crouchingHeight: 0.5,
  },
  snail: {
    initialHeightRatio: 0.1,
    growthHeightRatioPerHit: 0.1,
    maxHeightRatio: 1.0,
    /** Width divided by height. */
    widthToHeight: 1.2,
    initialChaseDistance: 6.0,
    /**
     * Share of the projected centre-to-centre chase gap that an actual hit
     * slowdown may close while the whole snail AABB is already left of the
     * camera. The projected gap subtracts catch-up distance still pending
     * from an active rush, so repeated triggers never count pending catch-up
     * twice. Displacement is applied by the fixed-step eased rush and bounded
     * by the minimum chase gap.
     */
    offscreenCatchUpRatio: 0.5,
    /**
     * Minimum centre-to-centre chase gap the offscreen catch-up extra
     * displacement may not push the snail past. In the 16 m view with the
     * runner at 0.4 of the width, 6.4 m is the half-body-visible lead; this is
     * a tunable data value independent of camera and growth size.
     */
    offscreenCatchUpMinChaseDistance: 6.4,
    /** Fixed duration of the eased catch-up rush (0.5 s = 30 fixed steps). */
    offscreenCatchUpDurationSeconds: 0.5,
  },
  scoring: {
    metersPerPoint: 1.0,
  },
  tiers: [
    {
      threshold: 0,
      playerSpeed: 8.0,
      snailSpeed: 7.0,
      obstacleFrequency: 1.0,
      obstacleGroupIntervalSeconds: 2.0,
    },
    {
      threshold: 150,
      playerSpeed: 8.8,
      snailSpeed: 7.8,
      obstacleFrequency: 1.3413,
      obstacleGroupIntervalSeconds: 1.4911,
    },
    {
      threshold: 350,
      playerSpeed: 9.6,
      snailSpeed: 8.6,
      obstacleFrequency: 1.7016,
      obstacleGroupIntervalSeconds: 1.1753,
    },
    {
      threshold: 600,
      playerSpeed: 10.4,
      snailSpeed: 9.4,
      obstacleFrequency: 2.0952,
      obstacleGroupIntervalSeconds: 0.9545,
    },
    {
      threshold: 900,
      playerSpeed: 11.2,
      snailSpeed: 10.2,
      obstacleFrequency: 2.5302,
      obstacleGroupIntervalSeconds: 0.7904,
    },
  ],
  recovery: {
    acceleration: 8.0,
    hitSpeedLoss: 4.0,
    minimumSpeed: 1.0,
  },
  jump: {
    gravity: 32.0,
    minHoldSeconds: 0.08,
    maxHoldSeconds: 0.35,
    minPeakHeight: 1.2,
    maxPeakHeight: 3.0,
    doubleJumpSpeed: 8.0,
    /** Fixed number of air jumps available per airborne period. */
    doubleJumpCount: 1,
  },
  crouch: {
    durationSeconds: 0.6,
  },
  slowItem: {
    durationSeconds: 1.5,
    speedReduction: 3.5,
  },
  knockbackItem: {
    fullDistance: 4.0,
    comboWindowSeconds: 1.2,
    distanceStep: 1.0,
    minimumDistance: 1.0,
  },
  growth: {
    graceSeconds: 0.5,
    maxGrowthCount: 9,
  },
  audio: {
    sfxVolume: 0.8,
    musicVolume: 0.5,
  },
  /**
   * Authored track templates: two per tier, hand-laid from one of a few
   * readable motifs. Tier 1 keeps five groups at about 2.0 s apart; each
   * higher tier adds groups without shortening the template or adding
   * pickups: 5 / 7 / 9 / 11 / 13 groups for tiers 1..5. Inside each template
   * the group starts sit at one uniform start-to-start spacing, so the real
   * reaction gap shrinks strictly by tier (about 16.4 m at tier 1 down to
   * about 7.9 m at tier 5) even though lengthMeters and the item cadence stay
   * unchanged. obstacleGroupIntervalSeconds is the average
   * lengthMeters / (groups * normal speed); obstacleFrequency is 2 / that
   * interval, relative to the tier-1 reference.
   *
   * A "group" (groupId) is one obstacle entity or a tight combo: a triple of
   * hanging obstacles passed by one crouch, or a triple of low obstacles
   * cleared by a short first jump plus the fixed air jump. All members of one
   * group are one visible wall and one hit unit. Groups are spaced so a
   * passive runner keeps getting slowed without being caught early; the
   * denser tier-4/tier-5 cadence and the 50% offscreen catch-up make the
   * default passive run reach its catch in the high tiers, while every combo
   * still has a clean public input script.
   *
   * Each template carries one aerial pickup; the two templates of a tier
   * alternate slow and knockback, so the pool stays about 50/50 and averages
   * roughly one pickup per ten seconds. Pickups float at 1.6 m: a scripted
   * jump sweeps them, while a standing runner that never presses a key cannot
   * collect them and so gets no free relief.
   *
   * safeEntranceMeters is the first hazard's left edge; safeExitMeters is the
   * clear ground after the last hazard's right edge. Concatenating any
   * ordered pair of templates leaves more than a second of clear ground, and
   * the public input scripts clear every splice.
   */
  templates: [
    {
      id: 'tier1-gauntlet',
      tier: 1,
      lengthMeters: 80,
      safeEntranceMeters: 7.2,
      safeExitMeters: 6,
      obstacles: [
        { id: 'tier1-gauntlet-h1-1', kind: 'high', x: 7.2, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier1-gauntlet-h1-2', kind: 'high', x: 7.9, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier1-gauntlet-h1-3', kind: 'high', x: 8.6, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier1-gauntlet-l2-1', kind: 'low', x: 23.6, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier1-gauntlet-l2-2', kind: 'low', x: 24.6, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier1-gauntlet-l2-3', kind: 'low', x: 25.6, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier1-gauntlet-p3', kind: 'pit', x: 40, width: 4.4, groupId: 'g3' },
        { id: 'tier1-gauntlet-h4-1', kind: 'high', x: 56.4, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier1-gauntlet-h4-2', kind: 'high', x: 57.1, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier1-gauntlet-h4-3', kind: 'high', x: 57.8, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier1-gauntlet-l5', kind: 'low', x: 72.8, width: 1.2, height: 0.8, groupId: 'g5' },
      ],
      items: [
        { id: 'tier1-gauntlet-item', kind: 'slow', x: 21, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier1-weave',
      tier: 1,
      lengthMeters: 80,
      safeEntranceMeters: 7.2,
      safeExitMeters: 5,
      obstacles: [
        { id: 'tier1-weave-l1-1', kind: 'low', x: 7.2, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier1-weave-l1-2', kind: 'low', x: 8.2, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier1-weave-l1-3', kind: 'low', x: 9.2, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier1-weave-h2-1', kind: 'high', x: 23.6, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier1-weave-h2-2', kind: 'high', x: 24.3, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier1-weave-h2-3', kind: 'high', x: 25, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier1-weave-p3', kind: 'pit', x: 40, width: 4.4, groupId: 'g3' },
        { id: 'tier1-weave-l4-1', kind: 'low', x: 56.4, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier1-weave-l4-2', kind: 'low', x: 57.4, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier1-weave-l4-3', kind: 'low', x: 58.4, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier1-weave-h5-1', kind: 'high', x: 72.8, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier1-weave-h5-2', kind: 'high', x: 73.5, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier1-weave-h5-3', kind: 'high', x: 74.2, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
      ],
      items: [
        { id: 'tier1-weave-item', kind: 'knockback', x: 5, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier2-gauntlet',
      tier: 2,
      lengthMeters: 91.849,
      safeEntranceMeters: 7.92,
      safeExitMeters: 5.697,
      obstacles: [
        { id: 'tier2-gauntlet-h1-1', kind: 'high', x: 7.92, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier2-gauntlet-h1-2', kind: 'high', x: 8.62, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier2-gauntlet-h1-3', kind: 'high', x: 9.32, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier2-gauntlet-l2-1', kind: 'low', x: 20.759, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier2-gauntlet-l2-2', kind: 'low', x: 21.759, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier2-gauntlet-p3', kind: 'pit', x: 33.597, width: 4.4, groupId: 'g3' },
        { id: 'tier2-gauntlet-l4-1', kind: 'low', x: 46.436, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier2-gauntlet-l4-2', kind: 'low', x: 47.436, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier2-gauntlet-l4-3', kind: 'low', x: 48.436, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier2-gauntlet-h5-1', kind: 'high', x: 59.275, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier2-gauntlet-h5-2', kind: 'high', x: 59.975, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier2-gauntlet-h6-1', kind: 'high', x: 72.113, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-gauntlet-h6-2', kind: 'high', x: 72.813, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-gauntlet-h6-3', kind: 'high', x: 73.513, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-gauntlet-l7-1', kind: 'low', x: 84.952, width: 1.2, height: 0.8, groupId: 'g7' },
      ],
      items: [
        { id: 'tier2-gauntlet-item', kind: 'slow', x: 20.5, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier2-weave',
      tier: 2,
      lengthMeters: 91.849,
      safeEntranceMeters: 7.92,
      safeExitMeters: 8.249,
      obstacles: [
        { id: 'tier2-weave-l1-1', kind: 'low', x: 7.92, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier2-weave-l1-2', kind: 'low', x: 8.92, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier2-weave-l1-3', kind: 'low', x: 9.92, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier2-weave-h2-1', kind: 'high', x: 20.333, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier2-weave-h2-2', kind: 'high', x: 21.033, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier2-weave-h2-3', kind: 'high', x: 21.733, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier2-weave-p3', kind: 'pit', x: 32.747, width: 4.4, groupId: 'g3' },
        { id: 'tier2-weave-h4-1', kind: 'high', x: 45.16, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier2-weave-h4-2', kind: 'high', x: 45.86, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier2-weave-h4-3', kind: 'high', x: 46.56, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier2-weave-l5-1', kind: 'low', x: 57.573, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier2-weave-l5-2', kind: 'low', x: 58.573, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier2-weave-l5-3', kind: 'low', x: 59.573, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier2-weave-h6-1', kind: 'high', x: 69.987, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-weave-h6-2', kind: 'high', x: 70.687, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-weave-h6-3', kind: 'high', x: 71.387, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier2-weave-l7-1', kind: 'low', x: 82.4, width: 1.2, height: 0.8, groupId: 'g7' },
      ],
      items: [
        { id: 'tier2-weave-item', kind: 'knockback', x: 5.5, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier3-gauntlet',
      tier: 3,
      lengthMeters: 101.549,
      safeEntranceMeters: 8.64,
      safeExitMeters: 6.517,
      obstacles: [
        { id: 'tier3-gauntlet-h1-1', kind: 'high', x: 8.64, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier3-gauntlet-h1-2', kind: 'high', x: 9.34, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier3-gauntlet-h1-3', kind: 'high', x: 10.04, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier3-gauntlet-l2-1', kind: 'low', x: 19.289, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier3-gauntlet-l2-2', kind: 'low', x: 20.289, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier3-gauntlet-l2-3', kind: 'low', x: 21.289, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier3-gauntlet-p3', kind: 'pit', x: 29.938, width: 4.4, groupId: 'g3' },
        { id: 'tier3-gauntlet-l4-1', kind: 'low', x: 40.587, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier3-gauntlet-l4-2', kind: 'low', x: 41.587, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier3-gauntlet-h5-1', kind: 'high', x: 51.236, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier3-gauntlet-h5-2', kind: 'high', x: 51.936, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier3-gauntlet-l6-1', kind: 'low', x: 61.885, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-gauntlet-l6-2', kind: 'low', x: 62.885, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-gauntlet-l6-3', kind: 'low', x: 63.885, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-gauntlet-h7-1', kind: 'high', x: 72.534, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-gauntlet-h7-2', kind: 'high', x: 73.234, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-gauntlet-h7-3', kind: 'high', x: 73.934, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-gauntlet-h8-1', kind: 'high', x: 83.183, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier3-gauntlet-h8-2', kind: 'high', x: 83.883, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier3-gauntlet-l9-1', kind: 'low', x: 93.832, width: 1.2, height: 0.8, groupId: 'g9' },
      ],
      items: [
        { id: 'tier3-gauntlet-item', kind: 'slow', x: 20, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier3-weave',
      tier: 3,
      lengthMeters: 101.549,
      safeEntranceMeters: 8.64,
      safeExitMeters: 7.669,
      obstacles: [
        { id: 'tier3-weave-l1-1', kind: 'low', x: 8.64, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier3-weave-l1-2', kind: 'low', x: 9.64, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier3-weave-l1-3', kind: 'low', x: 10.64, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier3-weave-h2-1', kind: 'high', x: 19.145, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier3-weave-h2-2', kind: 'high', x: 19.845, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier3-weave-h2-3', kind: 'high', x: 20.545, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier3-weave-p3', kind: 'pit', x: 29.65, width: 4.4, groupId: 'g3' },
        { id: 'tier3-weave-l4-1', kind: 'low', x: 40.155, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier3-weave-l4-2', kind: 'low', x: 41.155, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier3-weave-l4-3', kind: 'low', x: 42.155, width: 1.2, height: 0.8, groupId: 'g4' },
        { id: 'tier3-weave-h5-1', kind: 'high', x: 50.66, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier3-weave-h5-2', kind: 'high', x: 51.36, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier3-weave-h5-3', kind: 'high', x: 52.06, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier3-weave-l6-1', kind: 'low', x: 61.165, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-weave-l6-2', kind: 'low', x: 62.165, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-weave-l6-3', kind: 'low', x: 63.165, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier3-weave-h7-1', kind: 'high', x: 71.67, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-weave-h7-2', kind: 'high', x: 72.37, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-weave-h7-3', kind: 'high', x: 73.07, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier3-weave-h8-1', kind: 'high', x: 82.175, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier3-weave-h8-2', kind: 'high', x: 82.875, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier3-weave-l9-1', kind: 'low', x: 92.68, width: 1.2, height: 0.8, groupId: 'g9' },
      ],
      items: [
        { id: 'tier3-weave-item', kind: 'knockback', x: 6, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier4-gauntlet',
      tier: 4,
      lengthMeters: 109.2,
      safeEntranceMeters: 9.36,
      safeExitMeters: 6.368,
      obstacles: [
        { id: 'tier4-gauntlet-h1-1', kind: 'high', x: 9.36, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier4-gauntlet-h1-2', kind: 'high', x: 10.06, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier4-gauntlet-h1-3', kind: 'high', x: 10.76, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier4-gauntlet-l2-1', kind: 'low', x: 18.587, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier4-gauntlet-l2-2', kind: 'low', x: 19.587, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier4-gauntlet-h3-1', kind: 'high', x: 27.814, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g3' },
        { id: 'tier4-gauntlet-h3-2', kind: 'high', x: 28.514, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g3' },
        { id: 'tier4-gauntlet-p4', kind: 'pit', x: 37.042, width: 4.4, groupId: 'g4' },
        { id: 'tier4-gauntlet-l5-1', kind: 'low', x: 46.269, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier4-gauntlet-h6-1', kind: 'high', x: 55.496, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-gauntlet-h6-2', kind: 'high', x: 56.196, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-gauntlet-h6-3', kind: 'high', x: 56.896, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-gauntlet-l7-1', kind: 'low', x: 64.723, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier4-gauntlet-l7-2', kind: 'low', x: 65.723, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier4-gauntlet-l7-3', kind: 'low', x: 66.723, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier4-gauntlet-h8-1', kind: 'high', x: 73.95, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier4-gauntlet-h8-2', kind: 'high', x: 74.65, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier4-gauntlet-h8-3', kind: 'high', x: 75.35, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier4-gauntlet-l9-1', kind: 'low', x: 83.178, width: 1.2, height: 0.8, groupId: 'g9' },
        { id: 'tier4-gauntlet-h10-1', kind: 'high', x: 92.405, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier4-gauntlet-h10-2', kind: 'high', x: 93.105, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier4-gauntlet-h10-3', kind: 'high', x: 93.805, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier4-gauntlet-l11-1', kind: 'low', x: 101.632, width: 1.2, height: 0.8, groupId: 'g11' },
      ],
      items: [
        { id: 'tier4-gauntlet-item', kind: 'slow', x: 19.5, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier4-weave',
      tier: 4,
      lengthMeters: 109.2,
      safeEntranceMeters: 9.36,
      safeExitMeters: 4.96,
      obstacles: [
        { id: 'tier4-weave-l1-1', kind: 'low', x: 9.36, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier4-weave-l1-2', kind: 'low', x: 10.36, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier4-weave-l1-3', kind: 'low', x: 11.36, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier4-weave-h2-1', kind: 'high', x: 18.728, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier4-weave-h2-2', kind: 'high', x: 19.428, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier4-weave-h2-3', kind: 'high', x: 20.128, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier4-weave-p3', kind: 'pit', x: 28.096, width: 4.4, groupId: 'g3' },
        { id: 'tier4-weave-h4-1', kind: 'high', x: 37.464, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier4-weave-h4-2', kind: 'high', x: 38.164, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier4-weave-l5-1', kind: 'low', x: 46.832, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier4-weave-l5-2', kind: 'low', x: 47.832, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier4-weave-l5-3', kind: 'low', x: 48.832, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier4-weave-h6-1', kind: 'high', x: 56.2, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-weave-h6-2', kind: 'high', x: 56.9, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-weave-h6-3', kind: 'high', x: 57.6, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier4-weave-l7-1', kind: 'low', x: 65.568, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier4-weave-l8-1', kind: 'low', x: 74.936, width: 1.2, height: 0.8, groupId: 'g8' },
        { id: 'tier4-weave-l8-2', kind: 'low', x: 75.936, width: 1.2, height: 0.8, groupId: 'g8' },
        { id: 'tier4-weave-l8-3', kind: 'low', x: 76.936, width: 1.2, height: 0.8, groupId: 'g8' },
        { id: 'tier4-weave-h9-1', kind: 'high', x: 84.304, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier4-weave-h9-2', kind: 'high', x: 85.004, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier4-weave-h9-3', kind: 'high', x: 85.704, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier4-weave-l10-1', kind: 'low', x: 93.672, width: 1.2, height: 0.8, groupId: 'g10' },
        { id: 'tier4-weave-l11-1', kind: 'low', x: 103.04, width: 1.2, height: 0.8, groupId: 'g11' },
      ],
      items: [
        { id: 'tier4-weave-item', kind: 'knockback', x: 6.5, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier5-gauntlet',
      tier: 5,
      lengthMeters: 115.089,
      safeEntranceMeters: 10.08,
      safeExitMeters: 8.057,
      obstacles: [
        { id: 'tier5-gauntlet-h1-1', kind: 'high', x: 10.08, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier5-gauntlet-h1-2', kind: 'high', x: 10.78, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier5-gauntlet-h1-3', kind: 'high', x: 11.48, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g1' },
        { id: 'tier5-gauntlet-l2-1', kind: 'low', x: 18.059, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier5-gauntlet-l2-2', kind: 'low', x: 19.059, width: 1.2, height: 0.8, groupId: 'g2' },
        { id: 'tier5-gauntlet-h3-1', kind: 'high', x: 26.039, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g3' },
        { id: 'tier5-gauntlet-h3-2', kind: 'high', x: 26.739, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g3' },
        { id: 'tier5-gauntlet-p4', kind: 'pit', x: 34.018, width: 4.4, groupId: 'g4' },
        { id: 'tier5-gauntlet-h5-1', kind: 'high', x: 41.997, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier5-gauntlet-h5-2', kind: 'high', x: 42.697, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier5-gauntlet-h5-3', kind: 'high', x: 43.397, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g5' },
        { id: 'tier5-gauntlet-l6-1', kind: 'low', x: 49.977, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier5-gauntlet-l6-2', kind: 'low', x: 50.977, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier5-gauntlet-l6-3', kind: 'low', x: 51.977, width: 1.2, height: 0.8, groupId: 'g6' },
        { id: 'tier5-gauntlet-h7-1', kind: 'high', x: 57.956, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier5-gauntlet-h7-2', kind: 'high', x: 58.656, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g7' },
        { id: 'tier5-gauntlet-l8-1', kind: 'low', x: 65.935, width: 1.2, height: 0.8, groupId: 'g8' },
        { id: 'tier5-gauntlet-h9-1', kind: 'high', x: 73.915, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier5-gauntlet-h9-2', kind: 'high', x: 74.615, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier5-gauntlet-h9-3', kind: 'high', x: 75.315, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g9' },
        { id: 'tier5-gauntlet-l10-1', kind: 'low', x: 81.894, width: 1.2, height: 0.8, groupId: 'g10' },
        { id: 'tier5-gauntlet-l10-2', kind: 'low', x: 82.894, width: 1.2, height: 0.8, groupId: 'g10' },
        { id: 'tier5-gauntlet-l10-3', kind: 'low', x: 83.894, width: 1.2, height: 0.8, groupId: 'g10' },
        { id: 'tier5-gauntlet-h11-1', kind: 'high', x: 89.873, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g11' },
        { id: 'tier5-gauntlet-h11-2', kind: 'high', x: 90.573, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g11' },
        { id: 'tier5-gauntlet-l12-1', kind: 'low', x: 97.853, width: 1.2, height: 0.8, groupId: 'g12' },
        { id: 'tier5-gauntlet-l13-1', kind: 'low', x: 105.832, width: 1.2, height: 0.8, groupId: 'g13' },
      ],
      items: [
        { id: 'tier5-gauntlet-item', kind: 'slow', x: 19, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
    {
      id: 'tier5-weave',
      tier: 5,
      lengthMeters: 115.089,
      safeEntranceMeters: 10.08,
      safeExitMeters: 8.729,
      obstacles: [
        { id: 'tier5-weave-l1-1', kind: 'low', x: 10.08, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier5-weave-l1-2', kind: 'low', x: 11.08, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier5-weave-l1-3', kind: 'low', x: 12.08, width: 1.2, height: 0.8, groupId: 'g1' },
        { id: 'tier5-weave-h2-1', kind: 'high', x: 18.003, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier5-weave-h2-2', kind: 'high', x: 18.703, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier5-weave-h2-3', kind: 'high', x: 19.403, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g2' },
        { id: 'tier5-weave-p3', kind: 'pit', x: 25.927, width: 4.4, groupId: 'g3' },
        { id: 'tier5-weave-h4-1', kind: 'high', x: 33.85, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier5-weave-h4-2', kind: 'high', x: 34.55, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g4' },
        { id: 'tier5-weave-l5-1', kind: 'low', x: 41.773, width: 1.2, height: 0.8, groupId: 'g5' },
        { id: 'tier5-weave-h6-1', kind: 'high', x: 49.697, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier5-weave-h6-2', kind: 'high', x: 50.397, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier5-weave-h6-3', kind: 'high', x: 51.097, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g6' },
        { id: 'tier5-weave-l7-1', kind: 'low', x: 57.62, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier5-weave-l7-2', kind: 'low', x: 58.62, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier5-weave-l7-3', kind: 'low', x: 59.62, width: 1.2, height: 0.8, groupId: 'g7' },
        { id: 'tier5-weave-h8-1', kind: 'high', x: 65.543, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier5-weave-h8-2', kind: 'high', x: 66.243, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g8' },
        { id: 'tier5-weave-l9-1', kind: 'low', x: 73.467, width: 1.2, height: 0.8, groupId: 'g9' },
        { id: 'tier5-weave-h10-1', kind: 'high', x: 81.39, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier5-weave-h10-2', kind: 'high', x: 82.09, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier5-weave-h10-3', kind: 'high', x: 82.79, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g10' },
        { id: 'tier5-weave-l11-1', kind: 'low', x: 89.313, width: 1.2, height: 0.8, groupId: 'g11' },
        { id: 'tier5-weave-l11-2', kind: 'low', x: 90.313, width: 1.2, height: 0.8, groupId: 'g11' },
        { id: 'tier5-weave-l11-3', kind: 'low', x: 91.313, width: 1.2, height: 0.8, groupId: 'g11' },
        { id: 'tier5-weave-h12-1', kind: 'high', x: 97.237, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g12' },
        { id: 'tier5-weave-h12-2', kind: 'high', x: 97.937, width: 0.8, clearance: 0.75, height: 8.25, groupId: 'g12' },
        { id: 'tier5-weave-l13-1', kind: 'low', x: 105.16, width: 1.2, height: 0.8, groupId: 'g13' },
      ],
      items: [
        { id: 'tier5-weave-item', kind: 'knockback', x: 7, bottom: 1.6, width: 0.8, height: 0.8 },
      ],
    },
  ] as readonly TrackTemplate[],
} as const;

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const nested of Object.values(value as Record<string, unknown>)) {
    deepFreeze(nested);
  }
  return value;
}

export type GameData = typeof rawGameData;

export const gameData: GameData = deepFreeze(rawGameData);
