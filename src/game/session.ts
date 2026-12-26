import { gameData } from '../gameData';
import type {
  HighObstacleData,
  ItemData,
  ItemKind,
  LowObstacleData,
  ObstacleData,
  TierData,
  TrackTemplate,
} from '../gameData';

export type GamePhase = 'running' | 'caught';

export type JumpPhase = 'grounded' | 'holding' | 'rising' | 'falling';

/** Which takeoff currently owns the airborne movement. */
export type JumpType = 'none' | 'first' | 'double';

export interface TemplateSnapshot {
  readonly id: string;
  readonly tier: number;
  /** Zero-based occurrence index of this template instance along the run. */
  readonly index: number;
  /** World x of the template's left edge. */
  readonly startX: number;
  /** World x of the template's right edge (startX + lengthMeters). */
  readonly endX: number;
  /** Player world x minus startX (m). */
  readonly offsetX: number;
  readonly lengthMeters: number;
}

interface ObstacleSnapshotBase {
  readonly id: string;
  readonly templateId: string;
  readonly templateIndex: number;
  readonly left: number;
  readonly right: number;
  readonly width: number;
}

export interface LowObstacleSnapshot extends ObstacleSnapshotBase {
  readonly kind: 'low';
  readonly bottom: number;
  readonly top: number;
  readonly height: number;
}

export interface HighObstacleSnapshot extends ObstacleSnapshotBase {
  readonly kind: 'high';
  readonly bottom: number;
  readonly top: number;
  readonly clearance: number;
  readonly height: number;
}

export interface PitObstacleSnapshot extends ObstacleSnapshotBase {
  readonly kind: 'pit';
}

export type ObstacleSnapshot =
  | LowObstacleSnapshot
  | HighObstacleSnapshot
  | PitObstacleSnapshot;

export interface ItemSnapshot {
  readonly id: string;
  readonly kind: ItemKind;
  readonly templateId: string;
  readonly templateIndex: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly picked: boolean;
  /** Completed fixed step on which the item was picked, or null while available. */
  readonly pickedAtStep: number | null;
}

/** One rectangular strip of a growth band's "new box minus previous box" region. */
export interface GraceRegionSnapshot {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GrowthGraceBandSnapshot {
  /** Growth count (1..9) created by this band; also orders the bands. */
  readonly id: number;
  readonly createdStep: number;
  readonly remainingSteps: number;
  readonly remainingSeconds: number;
  /** True once the grace has run out; an expired band is permanently lethal. */
  readonly expired: boolean;
  readonly fromHeightRatio: number;
  readonly toHeightRatio: number;
  /** Current world-space strips covering newBox minus oldBox. */
  readonly regions: readonly GraceRegionSnapshot[];
}

/**
 * Domain events emitted by the simulation.
 */
export type GameEvent =
  | {
      readonly type: 'firstJumpStarted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly verticalSpeed: number;
    }
  | {
      readonly type: 'firstJumpLanded';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly holdSeconds: number;
      readonly peakHeight: number;
    }
  | {
      readonly type: 'doubleJumpStarted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly verticalSpeed: number;
    }
  | {
      readonly type: 'doubleJumpLanded';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      /** Height above the ground from which the fixed double jump was triggered. */
      readonly triggerY: number;
      /** Absolute apex above the ground reached by the fixed double jump. */
      readonly peakHeight: number;
    }
  | {
      readonly type: 'crouchStarted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly durationSeconds: number;
    }
  | {
      readonly type: 'crouchEnded';
      readonly step: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'crouchCancelledByJump';
      readonly step: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'obstacleHit';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly obstacleId: string;
      readonly obstacleKind: 'low' | 'high';
      readonly templateId: string;
      readonly templateIndex: number;
      readonly speedBefore: number;
      readonly speedAfter: number;
    }
  | {
      readonly type: 'pitFell';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly obstacleId: string;
      readonly templateId: string;
      readonly templateIndex: number;
      readonly speedBefore: number;
      readonly speedAfter: number;
    }
  | {
      readonly type: 'pitEscaped';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly obstacleId: string;
      readonly templateId: string;
      readonly templateIndex: number;
    }
  | {
      readonly type: 'fullStallTriggered';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly obstacleId: string;
      readonly obstacleKind: 'low' | 'high' | 'pit';
      readonly templateId: string;
      readonly templateIndex: number;
      readonly speedBefore: number;
      readonly speedAfter: number;
    }
  | {
      readonly type: 'snailCatchUpApplied';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      /** The hit settlement that actually lowered the player's speed. */
      readonly source: 'obstacleHit' | 'pitFell';
      readonly obstacleId: string;
      readonly obstacleKind: 'low' | 'high' | 'pit';
      readonly templateId: string;
      readonly templateIndex: number;
      readonly ratio: number;
      /** Actual centre-to-centre gap when this rush was (re)started. */
      readonly chaseDistanceBefore: number;
      /**
       * Gap the already pending rush would have left if it had finished before
       * this hit; the new ratio and floor apply to this projected gap.
       */
      readonly projectedChaseDistanceBefore: number;
      /** Gap after the planned extra displacement, in the start reference frame. */
      readonly targetChaseDistance: number;
      /** Additional extra distance granted by this hit (not the whole rush). */
      readonly plannedDistanceClosed: number;
      /** Total extra distance still scheduled from this restart onward. */
      readonly totalPendingDistance: number;
      readonly durationSteps: number;
      readonly minChaseDistance: number;
      readonly snailXBefore: number;
      /** Planned world x after the total pending extra move (before ordinary movement). */
      readonly snailXTarget: number;
    }
  | {
      readonly type: 'recoveryCompleted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly speed: number;
    }
  | {
      readonly type: 'itemPicked';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      readonly itemKind: ItemKind;
      readonly templateId: string;
      readonly templateIndex: number;
    }
  | {
      readonly type: 'itemAutoHit';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      readonly itemKind: ItemKind;
      readonly templateId: string;
      readonly templateIndex: number;
      readonly snailX: number;
      readonly snailY: number;
    }
  | {
      readonly type: 'slowStarted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      readonly remainingSteps: number;
      readonly remainingSeconds: number;
      readonly snailSpeed: number;
    }
  | {
      readonly type: 'slowRefreshed';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      readonly remainingSteps: number;
      readonly remainingSeconds: number;
      readonly snailSpeed: number;
    }
  | {
      readonly type: 'slowEnded';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly snailSpeed: number;
    }
  | {
      readonly type: 'knockbackApplied';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      /** Distance subtracted from the snail's world x by this hit (m). */
      readonly distance: number;
      /** Distance applied by the preceding knockback hit, or null for the first. */
      readonly previousDistance: number | null;
      /** Fixed-step gap since the preceding knockback hit, or null for the first. */
      readonly stepsSinceLastHit: number | null;
      /** True when the hit fell inside the combo window and used a decayed distance. */
      readonly decayed: boolean;
      /** True when the combo window had lapsed and the full distance was restored. */
      readonly windowReset: boolean;
      readonly snailXBefore: number;
      readonly snailXAfter: number;
      readonly snailSpeed: number;
    }
  | {
      readonly type: 'snailGrew';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly itemId: string;
      readonly growthCount: number;
      readonly heightRatio: number;
      readonly height: number;
      readonly width: number;
      readonly hitbox: SnailHitbox;
    }
  | {
      readonly type: 'growthGraceStarted';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly bandId: number;
      readonly growthCount: number;
      readonly remainingSteps: number;
      readonly remainingSeconds: number;
      readonly regions: readonly GraceRegionSnapshot[];
    }
  | {
      readonly type: 'growthGraceEnded';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly bandId: number;
      readonly remainingSteps: number;
      readonly remainingSeconds: number;
      /** Whether the player's closed step-end box still overlapped this band. */
      readonly overlappedAtEnd: boolean;
    }
  | {
      readonly type: 'tierAdvanced';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      /** Difficulty tier the run just left. */
      readonly fromTier: number;
      /** New difficulty tier (1-based). */
      readonly tier: number;
      /** Normal player speed of the new tier (m/s). */
      readonly tierNormalSpeed: number;
      /** Normal death-snail speed of the new tier (m/s). */
      readonly snailNormalSpeed: number;
      readonly obstacleFrequency: number;
      /** Player speed after the boundary handling (m/s). */
      readonly playerSpeed: number;
      /** Death-snail speed after the boundary handling (m/s). */
      readonly snailSpeed: number;
    }
  | {
      readonly type: 'caught';
      readonly step: number;
      readonly x: number;
      readonly y: number;
      readonly snailX: number;
      readonly snailY: number;
      readonly score: number;
    };

export interface PlayerHitbox {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PlayerSnapshot {
  /** Centre x in world metres. */
  readonly x: number;
  /** Foot y in world metres (ground is 0). */
  readonly y: number;
  /** Forward speed in m/s. */
  readonly speed: number;
  /** Upward vertical velocity in m/s; negative while falling. */
  readonly verticalSpeed: number;
  readonly grounded: boolean;
  readonly airborne: boolean;
  readonly jumpPhase: JumpPhase;
  /** Current jump type: none on the ground, first takeoff, or the fixed air jump. */
  readonly jumpType: JumpType;
  /** Remaining air jumps for this airborne period; reset on landing. */
  readonly doubleJumpsRemaining: number;
  readonly jumpDriveActive: boolean;
  /** Effective, clamped hold duration of this airborne period's first jump (s). */
  readonly jumpHoldSeconds: number;
  /** Peak height mapped from this airborne period's first-jump hold (m). */
  readonly jumpPeakHeight: number;
  /** True while the fixed crouch timer is active (standing hitbox is tightened). */
  readonly crouching: boolean;
  /** Remaining fixed simulated time of the active crouch (s); zero when standing. */
  readonly crouchRemainingSeconds: number;
  /** Closed player collision box; its bottom stays at the foot y and its top moves down. */
  readonly hitbox: PlayerHitbox;
  /** True while the player is below the current tier's normal speed after a hit. */
  readonly recovering: boolean;
  /** Whether this recovery cycle has already triggered a full stall (ticket 06). */
  readonly fullStallUsedThisRecovery: boolean;
  /** True while a pit fall is being resolved, until the player clears its right edge. */
  readonly inPit: boolean;
}

export interface SnailHitbox {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface SnailCatchUpSnapshot {
  /** True while the rush is running; false on its one completion snapshot. */
  readonly active: boolean;
  /** Fixed steps advanced since this rush was (re)started. */
  readonly elapsedSteps: number;
  /** Total fixed-step duration of this rush. */
  readonly durationSteps: number;
  /** Linear fixed-step progress (elapsedSteps / durationSteps); motion uses smoothstep. */
  readonly progress: number;
  /** Actual centre-to-centre gap at the start of this rush. */
  readonly chaseDistanceAtStart: number;
  /** Planned gap after the extra displacement, in the start reference frame. */
  readonly targetChaseDistance: number;
  readonly minChaseDistance: number;
  /** Total extra distance this rush schedules from its restart position. */
  readonly plannedDistance: number;
  /** Extra distance already delivered; may be below planned if the floor clamps. */
  readonly appliedDistance: number;
}

export interface SnailSnapshot {
  /** Centre x in world metres; never clamped to the camera view. */
  readonly x: number;
  /** Bottom y in world metres; the snail rests on the ground. */
  readonly y: number;
  /** Current forward speed in m/s. */
  readonly speed: number;
  /** Height as a ratio of the 9 m logical field. */
  readonly heightRatio: number;
  /** Number of permanent growth steps applied in this run. */
  readonly growthCount: number;
  /** Closed collision box aligned with the visible body. */
  readonly hitbox: SnailHitbox;
  /**
   * Horizontal gap between the view's left edge and the snail's right edge
   * (cameraX - hitbox.right), in metres. Positive only once the entire closed
   * AABB has left the view on the left; zero means it sits exactly on the edge.
   */
  readonly offscreenLeftGap: number;
  /**
   * True only when the whole closed AABB is at or left of the view's left edge
   * (hitbox.right <= cameraX). Any part of the snail still in view is false.
   */
  readonly fullyOffscreenLeft: boolean;
  /** Remaining slowed time in fixed steps (0 when not slowed). */
  readonly slowRemainingSteps: number;
  /** Remaining slowed time in seconds (0 when not slowed). */
  readonly slowRemainingSeconds: number;
  /** Step of the most recent knockback hit, or null before the first one. */
  readonly knockbackLastHitStep: number | null;
  /** Completed fixed steps since the last knockback hit, or null before the first. */
  readonly knockbackStepsSinceLastHit: number | null;
  /** Simulated seconds since the last knockback hit, or null before the first. */
  readonly knockbackSecondsSinceLastHit: number | null;
  /** Distance applied by the most recent knockback hit (0 before the first). */
  readonly knockbackLastDistance: number;
  /** Distance a knockback hit on the next fixed step would apply. */
  readonly nextKnockbackDistance: number;
  /** Every growth band created this run; expired bands remain listed with 0 steps. */
  readonly graceBands: readonly GrowthGraceBandSnapshot[];
  /** Active/just-completed offscreen catch-up rush, or null when none exists. */
  readonly catchUp: SnailCatchUpSnapshot | null;
}

export interface GameSnapshot {
  readonly phase: GamePhase;
  /** Number of completed fixed steps. */
  readonly step: number;
  /** Unrounded cumulative forward distance in metres. */
  readonly distance: number;
  /** Integer score: floor(distance / 1 m). */
  readonly score: number;
  /** Current difficulty tier (1-based). */
  readonly tier: number;
  /** Normal player speed for the current tier (m/s). */
  readonly tierNormalSpeed: number;
  /** Deterministic seed supplied to the run. */
  readonly seed: number;
  /** World x at the left edge of the 16 m × 9 m logical view. */
  readonly cameraX: number;
  readonly player: PlayerSnapshot;
  /** Current template instance the player is running through. */
  readonly template: TemplateSnapshot;
  /** Obstacles of the previous, current and next template instances in world coordinates. */
  readonly obstacles: readonly ObstacleSnapshot[];
  /** Item pickup regions of the previous, current and next template instances. */
  readonly items: readonly ItemSnapshot[];
  /** Pit currently being escaped, or null. */
  readonly activePitId: string | null;
  /** Death snail chasing the runner; it keeps its track position off screen. */
  readonly snail: SnailSnapshot;
  /** Player centre minus snail centre along the track; never capped. */
  readonly chaseDistance: number;
  /** Why the run ended, or null while still running. */
  readonly endReason: 'caught' | null;
}

export interface GameSessionConfig {
  /** Deterministic seed for template selection. Defaults to gameData.simulation.defaultSeed. */
  readonly seed?: number;
  /** Cumulative forward distance (m) the run starts from. Defaults to 0. */
  readonly initialDistance?: number;
  /** Forward speed (m/s) the run starts with. Defaults to the starting tier's normal speed. */
  readonly initialSpeed?: number;
  /** Difficulty tier table in tier order. Defaults to gameData.tiers. */
  readonly tiers?: readonly TierData[];
  /** 1-based tier the run starts in. Defaults to 1. */
  readonly startingTier?: number;
  /** Template pool available to the run. Defaults to gameData.templates. */
  readonly templates?: readonly TrackTemplate[];
  /** Explicit template order for scripted tests; takes priority over seed selection. */
  readonly templateSequence?: readonly TrackTemplate[];
  /** Initial centre-to-centre lead of the player over the snail (m); may be negative. */
  readonly initialChaseDistance?: number;
  /** Initial death-snail speed (m/s); defaults to the starting tier's snailSpeed. */
  readonly initialSnailSpeed?: number;
  /**
   * Share applied to the projected chase gap when an actual hit slowdown
   * starts or re-targets the offscreen catch-up rush for a fully offscreen
   * snail. The projected gap already subtracts catch-up distance still being
   * delivered by an active rush. Defaults to
   * gameData.snail.offscreenCatchUpRatio; must be finite and in [0, 1]. The
   * extra displacement is eased over the configured fixed-step duration and
   * bounded by the minimum chase distance.
   */
  readonly offscreenCatchUpRatio?: number;
  /**
   * Minimum centre-to-centre chase gap protected from extra catch-up
   * displacement. Defaults to gameData.snail.offscreenCatchUpMinChaseDistance;
   * must be finite and non-negative.
   */
  readonly offscreenCatchUpMinChaseDistance?: number;
  /**
   * Fixed duration of the eased catch-up rush in seconds. Defaults to
   * gameData.snail.offscreenCatchUpDurationSeconds; must be finite, > 0 and
   * at most 5 s.
   */
  readonly offscreenCatchUpDurationSeconds?: number;
}

interface PreparedConfig {
  readonly seed: number;
  readonly tiers: readonly TierData[];
  readonly templates: readonly TrackTemplate[];
  readonly templateSequence: readonly TrackTemplate[];
  readonly offscreenCatchUpRatio: number;
  readonly offscreenCatchUpMinChaseDistance: number;
  readonly offscreenCatchUpDurationSeconds: number;
  readonly offscreenCatchUpDurationSteps: number;
}

interface CatchUpAnimationState {
  active: boolean;
  elapsedSteps: number;
  readonly durationSteps: number;
  readonly totalDistance: number;
  appliedDistance: number;
  readonly chaseDistanceAtStart: number;
  readonly targetChaseDistance: number;
  readonly minChaseDistance: number;
}

interface TemplateInstance {
  readonly index: number;
  readonly template: TrackTemplate;
  readonly startX: number;
  readonly endX: number;
  /** Tier pool used when this instance was selected (for pending-next refresh). */
  readonly selectedTier: number;
}

interface SweepInterval {
  readonly enter: number;
  readonly exit: number;
}

interface PitLatch {
  readonly key: string;
  readonly obstacleId: string;
  readonly templateId: string;
  readonly templateIndex: number;
  readonly left: number;
  readonly right: number;
}

interface SolidBox {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

interface ItemContact {
  readonly firstContactTime: number;
  readonly worldLeft: number;
  readonly entitySequence: number;
  readonly instance: TemplateInstance;
  readonly itemIndex: number;
  readonly item: ItemData;
}

/** World-space closed pickup box shared by collision sweeps and snapshots. */
function itemBoxAt(instance: TemplateInstance, item: ItemData): SolidBox {
  const left = instance.startX + item.x;
  return {
    left,
    right: left + item.width,
    bottom: item.bottom,
    top: item.bottom + item.height,
  };
}

/** World-space closed solid box of a low or high obstacle. */
function obstacleSolidBoxAt(
  instance: TemplateInstance,
  obstacle: LowObstacleData | HighObstacleData,
): SolidBox {
  const left = instance.startX + obstacle.x;
  const bottom =
    obstacle.kind === 'low' ? gameData.world.groundY : obstacle.clearance;
  return {
    left,
    right: left + obstacle.width,
    bottom,
    top: bottom + obstacle.height,
  };
}

interface GrowthBandState {
  readonly id: number;
  readonly createdStep: number;
  remainingSteps: number;
}

const NO_EVENTS: readonly GameEvent[] = Object.freeze([]);
const NO_OBSTACLES: readonly ObstacleSnapshot[] = Object.freeze([]);
const NO_ITEMS: readonly ItemSnapshot[] = Object.freeze([]);
const NO_GRACE_BANDS: readonly GrowthGraceBandSnapshot[] = Object.freeze([]);
const CONTACT_EPS = 1e-9;
const TIME_EPS = 1e-9;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Highest tier whose threshold the unrounded distance has reached. Tiers are
 * ordered by their entering distance; thresholds beyond the end keep the last
 * tier once 900 m has been passed.
 */
function reachedTierIndex(distance: number, tiers: readonly TierData[]): number {
  for (let index = tiers.length - 1; index >= 0; index -= 1) {
    if (distance >= tiers[index]!.threshold) {
      return index;
    }
  }
  return 0;
}

/**
 * Closed time interval in [0, 1] during which a linearly moving interval
 * [a0 + da*t, a0 + da*t + size] overlaps the closed static interval [sMin, sMax].
 */
function axisSweepInterval(
  a0: number,
  da: number,
  size: number,
  sMin: number,
  sMax: number,
): { readonly lo: number; readonly hi: number } | null {
  if (Math.abs(da) < 1e-15) {
    if (a0 <= sMax + CONTACT_EPS && a0 + size >= sMin - CONTACT_EPS) {
      return { lo: -Infinity, hi: Infinity };
    }
    return null;
  }
  const tA = (sMin - a0 - size) / da;
  const tB = (sMax - a0) / da;
  return { lo: Math.min(tA, tB), hi: Math.max(tA, tB) };
}

/** Exact linear swept AABB contact for one translation of the player box. */
function sweptBoxContact(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  box: SolidBox,
): SweepInterval | null {
  const ix = axisSweepInterval(x0 - width / 2, x1 - x0, width, box.left, box.right);
  if (ix === null) {
    return null;
  }
  const iy = axisSweepInterval(y0, y1 - y0, height, box.bottom, box.top);
  if (iy === null) {
    return null;
  }
  const rawEnter = Math.max(ix.lo, iy.lo);
  const rawExit = Math.min(ix.hi, iy.hi);
  if (
    rawEnter > rawExit + TIME_EPS ||
    rawExit < -TIME_EPS ||
    rawEnter > 1 + TIME_EPS
  ) {
    return null;
  }
  return { enter: clamp01(rawEnter), exit: clamp01(rawExit) };
}

/**
 * Exact swept contact for the player's linearly translating box against the
 * death snail, which also translates along x during the same fixed step.
 * Horizontal overlap is solved in the snail's frame (relative motion against
 * a static interval); vertical overlap uses the height in effect while moving.
 */
function sweptSnailContact(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  snailX0: number,
  snailX1: number,
  snailBox: SnailHitbox,
): SweepInterval | null {
  const relativeX0 = x0 - width / 2 - (snailX0 - snailBox.width / 2);
  const relativeDx = x1 - x0 - (snailX1 - snailX0);
  const ix = axisSweepInterval(relativeX0, relativeDx, width, 0, snailBox.width);
  if (ix === null) {
    return null;
  }
  const iy = axisSweepInterval(y0, y1 - y0, height, snailBox.bottom, snailBox.top);
  if (iy === null) {
    return null;
  }
  const rawEnter = Math.max(ix.lo, iy.lo);
  const rawExit = Math.min(ix.hi, iy.hi);
  if (
    rawEnter > rawExit + TIME_EPS ||
    rawExit < -TIME_EPS ||
    rawEnter > 1 + TIME_EPS
  ) {
    return null;
  }
  return { enter: clamp01(rawEnter), exit: clamp01(rawExit) };
}

function playerBoxOverlapsSolid(
  x: number,
  y: number,
  width: number,
  height: number,
  box: SolidBox,
): boolean {
  return (
    x - width / 2 <= box.right + CONTACT_EPS &&
    x + width / 2 >= box.left - CONTACT_EPS &&
    y <= box.top + CONTACT_EPS &&
    y + height >= box.bottom - CONTACT_EPS
  );
}

/**
 * Pit contact needs the player grounded at y = 0 (closed ground boundary)
 * while the closed horizontal ranges overlap. Above the pit (y > 0) there is
 * no contact, so only the start or landing instant of a jump can touch.
 */
function pitContactInterval(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  left: number,
  right: number,
): SweepInterval | null {
  let verticalLo: number;
  let verticalHi: number;
  const grounded0 = y0 <= CONTACT_EPS;
  const grounded1 = y1 <= CONTACT_EPS;
  if (grounded0 && grounded1) {
    verticalLo = 0;
    verticalHi = 1;
  } else if (grounded0) {
    verticalLo = 0;
    verticalHi = 0;
  } else if (grounded1) {
    verticalLo = 1;
    verticalHi = 1;
  } else {
    return null;
  }
  const ix = axisSweepInterval(x0 - width / 2, x1 - x0, width, left, right);
  if (ix === null) {
    return null;
  }
  const rawEnter = Math.max(ix.lo, verticalLo);
  const rawExit = Math.min(ix.hi, verticalHi);
  if (
    rawEnter > rawExit + TIME_EPS ||
    rawExit < -TIME_EPS ||
    rawEnter > 1 + TIME_EPS
  ) {
    return null;
  }
  return { enter: clamp01(rawEnter), exit: clamp01(rawExit) };
}

type PendingInput = 'pressJump' | 'releaseJump' | 'pressCrouch';

/** Deterministic, UI-independent simulation of one run. */
export class GameSession {
  private readonly config: PreparedConfig;
  private speed: number;
  private tierIndex: number;
  private stepCount = 0;
  private distanceSum: number;
  /** Kahan compensation keeps fractional-metre scoring boundaries exact. */
  private distanceCompensation = 0;
  private footY = 0;
  private verticalSpeed = 0;
  private grounded = true;
  private jumpHeld = false;
  private pendingInputs: PendingInput[] = [];
  private events: GameEvent[] = [];
  private jumpType: JumpType = 'none';
  private doubleJumpsRemaining: number = gameData.jump.doubleJumpCount;
  private jumpAgeSteps = 0;
  private jumpDriveActive = false;
  private jumpHoldSeconds = 0;
  private jumpPeakHeight = 0;
  private doubleJumpStartY = 0;
  private doubleJumpAgeSteps = 0;
  private crouchRemainingSteps = 0;
  private crouchStartedThisStep = false;
  /** Deterministic track selection state. */
  private rngState: number;
  private sequenceCursor = 0;
  private templatesAppended = 0;
  private lastTemplateId: string | null = null;
  private instances: TemplateInstance[] = [];
  private currentInstanceIndex = 0;
  /** Recovery state; full-stall transition itself is ticket 06. */
  private recovering = false;
  private fullStallUsedThisRecovery = false;
  /** Active per-obstacle contact phases. */
  private solidLatches = new Set<string>();
  private pitLatches = new Map<string, PitLatch>();
  /** Run lifecycle and death-snail state (ticket 07). */
  private phase: GamePhase = 'running';
  private snailX = 0;
  private snailSpeed = 0;
  private snailGrowthCount = 0;
  /** Slowed time left in fixed steps; only consumed by later running steps. */
  private slowRemainingSteps = 0;
  /** Knockback combo state; only knockback hits update these fields. */
  private knockbackLastHitStep: number | null = null;
  private knockbackLastDistance = 0;
  /** Current eased offscreen catch-up rush; null when no rush is present. */
  private catchUpAnimation: CatchUpAnimationState | null = null;
  /** One band per actual growth, in growth order; expired bands stay at 0. */
  private readonly growthBands: GrowthBandState[] = [];
  /** Picked item keys ("templateInstanceIndex:itemIndex") mapped to pickup step. */
  private readonly pickedItems = new Map<string, number>();

  constructor(config: GameSessionConfig = {}) {
    const seed = config.seed ?? gameData.simulation.defaultSeed;
    if (!Number.isSafeInteger(seed) || seed < 0) {
      throw new RangeError('seed must be a non-negative safe integer');
    }

    const tiers = config.tiers ?? gameData.tiers;
    if (tiers.length === 0) {
      throw new RangeError('tiers must contain at least one tier');
    }
    const requestedStartingTier = config.startingTier;
    if (
      requestedStartingTier !== undefined &&
      (!Number.isInteger(requestedStartingTier) ||
        requestedStartingTier < 1 ||
        requestedStartingTier > tiers.length)
    ) {
      throw new RangeError('startingTier must be a 1-based index into tiers');
    }
    const initialDistance = config.initialDistance ?? 0;
    if (!Number.isFinite(initialDistance) || initialDistance < 0) {
      throw new RangeError('initialDistance must be a finite, non-negative number');
    }
    // An explicit startingTier is an override (tests inject it with arbitrary
    // starting distances and speeds). Without one, the starting tier comes
    // from the same unrounded distance thresholds that govern the run.
    const startingTierIndex =
      requestedStartingTier !== undefined
        ? requestedStartingTier - 1
        : reachedTierIndex(initialDistance, tiers);
    const startingTierData = tiers[startingTierIndex];
    if (startingTierData === undefined) {
      throw new RangeError('startingTier must be a 1-based index into tiers');
    }
    const initialSpeed = config.initialSpeed ?? startingTierData.playerSpeed;
    if (!Number.isFinite(initialSpeed) || initialSpeed < 0) {
      throw new RangeError('initialSpeed must be a finite, non-negative number');
    }
    const initialChaseDistance =
      config.initialChaseDistance ?? gameData.snail.initialChaseDistance;
    if (!Number.isFinite(initialChaseDistance)) {
      throw new RangeError('initialChaseDistance must be a finite number');
    }
    const initialSnailSpeed = config.initialSnailSpeed ?? startingTierData.snailSpeed;
    if (!Number.isFinite(initialSnailSpeed) || initialSnailSpeed < 0) {
      throw new RangeError('initialSnailSpeed must be a finite, non-negative number');
    }
    const offscreenCatchUpRatio =
      config.offscreenCatchUpRatio ?? gameData.snail.offscreenCatchUpRatio;
    if (
      !Number.isFinite(offscreenCatchUpRatio) ||
      offscreenCatchUpRatio < 0 ||
      offscreenCatchUpRatio > 1
    ) {
      throw new RangeError('offscreenCatchUpRatio must be a finite number in [0, 1]');
    }
    const offscreenCatchUpMinChaseDistance =
      config.offscreenCatchUpMinChaseDistance ??
      gameData.snail.offscreenCatchUpMinChaseDistance;
    if (
      !Number.isFinite(offscreenCatchUpMinChaseDistance) ||
      offscreenCatchUpMinChaseDistance < 0
    ) {
      throw new RangeError(
        'offscreenCatchUpMinChaseDistance must be a finite, non-negative number',
      );
    }
    const offscreenCatchUpDurationSeconds =
      config.offscreenCatchUpDurationSeconds ??
      gameData.snail.offscreenCatchUpDurationSeconds;
    if (
      !Number.isFinite(offscreenCatchUpDurationSeconds) ||
      offscreenCatchUpDurationSeconds <= 0 ||
      offscreenCatchUpDurationSeconds > 5
    ) {
      throw new RangeError(
        'offscreenCatchUpDurationSeconds must be a finite number in (0, 5]',
      );
    }
    const offscreenCatchUpDurationSteps = Math.max(
      1,
      Math.round(offscreenCatchUpDurationSeconds / gameData.simulation.fixedStepSeconds),
    );

    this.config = Object.freeze({
      seed,
      tiers: Object.freeze([...tiers]),
      templates: Object.freeze([...(config.templates ?? gameData.templates)]),
      templateSequence: Object.freeze([...(config.templateSequence ?? [])]),
      offscreenCatchUpRatio,
      offscreenCatchUpMinChaseDistance,
      offscreenCatchUpDurationSeconds,
      offscreenCatchUpDurationSteps,
    });
    this.tierIndex = startingTierIndex;
    this.speed = initialSpeed;
    this.distanceSum = initialDistance;
    this.snailX = this.distanceSum - initialChaseDistance;
    this.snailSpeed = initialSnailSpeed;
    this.rngState = seed >>> 0;
    this.appendTemplateInstance();
    while (this.distanceSum >= this.currentInstance().endX) {
      this.appendTemplateInstance();
      this.currentInstanceIndex += 1;
    }
    this.ensureNextInstance();
  }

  getSnapshot(): GameSnapshot {
    const jumpPhase: JumpPhase = this.grounded
      ? 'grounded'
      : this.jumpDriveActive
        ? 'holding'
        : this.verticalSpeed > 0
          ? 'rising'
          : 'falling';
    const hitboxHeight =
      this.crouchRemainingSteps > 0
        ? gameData.player.crouchingHeight
        : gameData.player.standingHeight;
    const hitbox: PlayerHitbox = Object.freeze({
      left: this.distanceSum - gameData.player.width / 2,
      right: this.distanceSum + gameData.player.width / 2,
      bottom: this.footY,
      top: this.footY + hitboxHeight,
      width: gameData.player.width,
      height: hitboxHeight,
    });
    const player: PlayerSnapshot = Object.freeze({
      x: this.distanceSum,
      y: this.footY,
      speed: this.speed,
      verticalSpeed: this.verticalSpeed,
      grounded: this.grounded,
      airborne: !this.grounded,
      jumpPhase,
      jumpType: this.jumpType,
      doubleJumpsRemaining: this.doubleJumpsRemaining,
      jumpDriveActive: this.jumpDriveActive,
      jumpHoldSeconds: this.jumpHoldSeconds,
      jumpPeakHeight: this.jumpPeakHeight,
      crouching: this.crouchRemainingSteps > 0,
      crouchRemainingSeconds:
        this.crouchRemainingSteps * gameData.simulation.fixedStepSeconds,
      hitbox,
      recovering: this.recovering,
      fullStallUsedThisRecovery: this.fullStallUsedThisRecovery,
      inPit: this.pitLatches.size > 0,
    });
    const instance = this.currentInstance();
    const template: TemplateSnapshot = Object.freeze({
      id: instance.template.id,
      tier: instance.template.tier,
      index: instance.index,
      startX: instance.startX,
      endX: instance.endX,
      offsetX: this.distanceSum - instance.startX,
      lengthMeters: instance.template.lengthMeters,
    });
    const obstacles = this.buildObstacleSnapshots();
    const items = this.buildItemSnapshots();
    const snailHeightRatio = this.currentSnailHeightRatio();
    const snailHitbox = this.snailHitboxAt(this.snailX);
    const snailBottom = snailHitbox.bottom;
    const cameraX = this.distanceSum - gameData.world.width * gameData.camera.playerScreenRatio;
    const offscreenLeftGap = cameraX - snailHitbox.right;
    const fullyOffscreenLeft = snailHitbox.right <= cameraX;
    const snail: SnailSnapshot = Object.freeze({
      x: this.snailX,
      y: snailBottom,
      speed: this.snailSpeed,
      heightRatio: snailHeightRatio,
      growthCount: this.snailGrowthCount,
      hitbox: snailHitbox,
      offscreenLeftGap,
      fullyOffscreenLeft,
      slowRemainingSteps: this.slowRemainingSteps,
      slowRemainingSeconds:
        this.slowRemainingSteps * gameData.simulation.fixedStepSeconds,
      knockbackLastHitStep: this.knockbackLastHitStep,
      knockbackStepsSinceLastHit:
        this.knockbackLastHitStep === null
          ? null
          : this.stepCount - this.knockbackLastHitStep,
      knockbackSecondsSinceLastHit:
        this.knockbackLastHitStep === null
          ? null
          : (this.stepCount - this.knockbackLastHitStep) *
            gameData.simulation.fixedStepSeconds,
      knockbackLastDistance: this.knockbackLastDistance,
      nextKnockbackDistance: this.nextKnockbackDistance(),
      graceBands: this.buildGraceBandSnapshots(),
      catchUp: this.buildCatchUpSnapshot(),
    });
    return Object.freeze({
      phase: this.phase,
      step: this.stepCount,
      distance: this.distanceSum,
      score: Math.floor(this.distanceSum / gameData.scoring.metersPerPoint),
      tier: this.tierIndex + 1,
      tierNormalSpeed: this.currentTier().playerSpeed,
      seed: this.config.seed,
      cameraX,
      player,
      template,
      obstacles,
      items,
      activePitId: this.pitLatches.values().next().value?.obstacleId ?? null,
      snail,
      chaseDistance: this.distanceSum - this.snailX,
      endReason: this.phase === 'caught' ? 'caught' : null,
    });
  }

  step(): void {
    if (this.phase !== 'running') {
      return;
    }
    const eventStep = this.stepCount + 1;
    this.crouchStartedThisStep = false;
    const inputs = this.pendingInputs;
    this.pendingInputs = [];
    for (const input of inputs) {
      if (input === 'pressJump') {
        this.applyPressJump(eventStep);
      } else if (input === 'pressCrouch') {
        this.applyPressCrouch(eventStep);
      } else {
        this.applyReleaseJump();
      }
    }
    // Stage 2: recovery speed is updated first, then every object moves using
    // the speed/action state in effect for this step. Timers tick afterwards.
    const x0 = this.distanceSum;
    const y0 = this.footY;
    const snailX0 = this.snailX;
    const moveHeight = this.currentHitboxHeight();
    // Only the core and bands whose grace was already over before this step are
    // lethal while the objects move. A band that runs out at this step's end
    // still protects the movement path and turns lethal only at the step end.
    const lethalRatioDuringMovement = this.lethalSnailHeightRatio();
    this.advanceRecovery(eventStep);
    const dt = gameData.simulation.fixedStepSeconds;
    this.ensureTemplatesCover(
      x0 + this.speed * dt + gameData.player.width / 2,
    );
    this.advanceForward(this.speed * dt);
    this.snailX += this.snailSpeed * dt;
    // The eased catch-up rush is real extra movement inside stage 2, before
    // the sweep captures the snail's motion for this step.
    this.advanceCatchUpAnimation();
    const snailXAfterMove = this.snailX;
    this.advanceJump(eventStep);
    this.advanceCrouch(eventStep);
    // Timers that existed before this step consume exactly one step after the
    // motion. New slow/growth effects are created later in stage 4 and are not
    // charged for this step.
    const expiredBandIds = this.advanceEffectTimers(eventStep);
    const x1 = this.distanceSum;
    const y1 = this.footY;
    const endHeight = this.currentHitboxHeight();

    // Stage 3: resolve obstacle and pit contacts in first-contact order.
    this.resolveObstacleContacts(eventStep, x0, y0, x1, y1, moveHeight, endHeight);

    // Capture the core-contact result against the motion actually completed in
    // stage 2 before stage-4 item effects run. A same-tick knockback (or any
    // other later effect) can never undo a contact that already happened.
    const coreContactDuringMovement = this.hasCoreSweepContact(
      x0,
      y0,
      x1,
      y1,
      moveHeight,
      snailX0,
      snailXAfterMove,
      lethalRatioDuringMovement,
    );
    this.stepCount = eventStep;
    // Stage 4: pickups are resolved in first-contact order; each one is
    // immediately removed and its slow effect is completed before growth.
    this.resolveItemPickups(eventStep, x0, y0, x1, y1, moveHeight, endHeight);
    // Stage 5: contact between the closed hitboxes is the only way to end a run.
    // The lethal part is the initial core plus expired bands; active grace
    // bands protect only their own newly grown area.
    if (
      this.resolveSnailContact(
        eventStep,
        x1,
        y1,
        endHeight,
        coreContactDuringMovement,
        expiredBandIds,
      )
    ) {
      this.pendingInputs = [];
      return;
    }
    // Stage 6: advance distance scoring/tier and splice the next template.
    this.advanceTier(eventStep);
    this.advanceTemplates();
    this.ensureTemplatesCover(this.distanceSum);
  }

  /** Queues a fresh jump press; it takes effect at the start of the next step(). */
  pressJump(): void {
    if (this.phase !== 'running') {
      return;
    }
    this.pendingInputs.push('pressJump');
  }

  /** Queues a jump release; it takes effect at the start of the next step(). */
  releaseJump(): void {
    if (this.phase !== 'running') {
      return;
    }
    this.pendingInputs.push('releaseJump');
  }

  /** Queues a fresh crouch press; it takes effect at the start of the next step(). */
  pressCrouch(): void {
    if (this.phase !== 'running') {
      return;
    }
    this.pendingInputs.push('pressCrouch');
  }

  /** Returns the domain events emitted since the previous drain. */
  drainEvents(): readonly GameEvent[] {
    if (this.events.length === 0) {
      return NO_EVENTS;
    }
    return Object.freeze(this.events.splice(0, this.events.length));
  }

  private currentHitboxHeight(): number {
    return this.crouchRemainingSteps > 0
      ? gameData.player.crouchingHeight
      : gameData.player.standingHeight;
  }

  private heightRatioForGrowthCount(growthCount: number): number {
    return Math.min(
      gameData.snail.maxHeightRatio,
      gameData.snail.initialHeightRatio +
        gameData.snail.growthHeightRatioPerHit * growthCount,
    );
  }

  private currentSnailHeightRatio(): number {
    return this.heightRatioForGrowthCount(this.snailGrowthCount);
  }

  /**
   * Height ratio of the permanently lethal part: the original core plus every
   * growth band whose grace has run out (bands expire in growth order).
   */
  private lethalSnailHeightRatio(): number {
    let expiredBands = 0;
    for (const band of this.growthBands) {
      if (band.remainingSteps === 0) {
        expiredBands += 1;
      }
    }
    return this.heightRatioForGrowthCount(expiredBands);
  }

  private snailHitboxAt(
    centerX: number,
    heightRatio: number = this.currentSnailHeightRatio(),
  ): SnailHitbox {
    const height = gameData.world.height * heightRatio;
    const width = height * gameData.snail.widthToHeight;
    const bottom = gameData.world.groundY;
    return Object.freeze({
      left: centerX - width / 2,
      right: centerX + width / 2,
      bottom,
      top: bottom + height,
      width,
      height,
    });
  }

  /**
   * Three disjoint closed strips covering newBox minus oldBox for the growth
   * step identified by bandId: left side, right side and the top strip.
   */
  private growthGraceRegions(bandId: number): readonly GraceRegionSnapshot[] {
    const fromRatio = this.heightRatioForGrowthCount(bandId - 1);
    const toRatio = this.heightRatioForGrowthCount(bandId);
    const oldHeight = gameData.world.height * fromRatio;
    const newHeight = gameData.world.height * toRatio;
    const oldHalfWidth = (oldHeight * gameData.snail.widthToHeight) / 2;
    const newHalfWidth = (newHeight * gameData.snail.widthToHeight) / 2;
    const bottom = gameData.world.groundY;
    const oldTop = bottom + oldHeight;
    const top = bottom + newHeight;
    const newLeft = this.snailX - newHalfWidth;
    const newRight = this.snailX + newHalfWidth;
    const oldLeft = this.snailX - oldHalfWidth;
    const oldRight = this.snailX + oldHalfWidth;
    const sideWidth = newHalfWidth - oldHalfWidth;
    return Object.freeze([
      Object.freeze({
        left: newLeft,
        right: oldLeft,
        bottom,
        top: oldTop,
        width: sideWidth,
        height: oldHeight,
      }),
      Object.freeze({
        left: oldRight,
        right: newRight,
        bottom,
        top: oldTop,
        width: sideWidth,
        height: oldHeight,
      }),
      Object.freeze({
        left: newLeft,
        right: newRight,
        bottom: oldTop,
        top,
        width: newHalfWidth * 2,
        height: newHeight - oldHeight,
      }),
    ]);
  }

  private buildGraceBandSnapshots(): readonly GrowthGraceBandSnapshot[] {
    if (this.growthBands.length === 0) {
      return NO_GRACE_BANDS;
    }
    const snapshots: GrowthGraceBandSnapshot[] = [];
    for (const band of this.growthBands) {
      snapshots.push(
        Object.freeze({
          id: band.id,
          createdStep: band.createdStep,
          remainingSteps: band.remainingSteps,
          remainingSeconds:
            band.remainingSteps * gameData.simulation.fixedStepSeconds,
          expired: band.remainingSteps === 0,
          fromHeightRatio: this.heightRatioForGrowthCount(band.id - 1),
          toHeightRatio: this.heightRatioForGrowthCount(band.id),
          regions: this.growthGraceRegions(band.id),
        }),
      );
    }
    return Object.freeze(snapshots);
  }

  /**
   * Consumes one fixed step from timers that existed before this step. Newly
   * created effects (stage 4) do not pay this step's cost. Returns the IDs of
   * grace bands that reach zero now; they stay protected until stage 5.
   */
  private advanceEffectTimers(eventStep: number): number[] {
    if (this.slowRemainingSteps > 0) {
      this.slowRemainingSteps -= 1;
      if (this.slowRemainingSteps === 0) {
        this.snailSpeed = this.currentTier().snailSpeed;
        this.events.push(
          Object.freeze({
            type: 'slowEnded' as const,
            step: eventStep,
            x: this.distanceSum,
            y: this.footY,
            snailSpeed: this.snailSpeed,
          }),
        );
      }
    }
    const expiredBandIds: number[] = [];
    for (const band of this.growthBands) {
      if (band.remainingSteps <= 0) {
        continue;
      }
      band.remainingSteps -= 1;
      if (band.remainingSteps === 0) {
        expiredBandIds.push(band.id);
      }
    }
    return expiredBandIds;
  }

  private resolveItemPickups(
    eventStep: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    moveHeight: number,
    endHeight: number,
  ): void {
    const playerWidth = gameData.player.width;
    const contacts: ItemContact[] = [];
    const first = Math.max(0, this.currentInstanceIndex - 1);
    for (let position = first; position < this.instances.length; position += 1) {
      const instance = this.instances[position]!;
      const items = instance.template.items ?? [];
      for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
        const item = items[itemIndex]!;
        if (this.pickedItems.has(`${instance.index}:${itemIndex}`)) {
          continue;
        }
        const box = itemBoxAt(instance, item);
        const swept = sweptBoxContact(
          x0,
          y0,
          x1,
          y1,
          playerWidth,
          moveHeight,
          box,
        );
        const endContact = playerBoxOverlapsSolid(
          x1,
          y1,
          playerWidth,
          endHeight,
          box,
        );
        let enter: number | null = null;
        if (swept !== null) {
          enter = swept.enter;
        } else if (endContact) {
          enter = 1;
        }
        if (enter === null) {
          continue;
        }
        contacts.push({
          firstContactTime: enter,
          worldLeft: box.left,
          entitySequence: instance.index * 100000 + itemIndex,
          instance,
          itemIndex,
          item,
        });
      }
    }
    contacts.sort(
      (a, b) =>
        a.firstContactTime - b.firstContactTime ||
        a.worldLeft - b.worldLeft ||
        a.entitySequence - b.entitySequence,
    );
    for (const contact of contacts) {
      const { instance, item } = contact;
      const key = `${instance.index}:${contact.itemIndex}`;
      if (this.pickedItems.has(key)) {
        continue;
      }
      this.pickedItems.set(key, eventStep);
      this.events.push(
        Object.freeze({
          type: 'itemPicked' as const,
          step: eventStep,
          x: this.distanceSum,
          y: this.footY,
          itemId: item.id,
          itemKind: item.kind,
          templateId: instance.template.id,
          templateIndex: instance.index,
        }),
      );
      const snailBox = this.snailHitboxAt(this.snailX);
      this.events.push(
        Object.freeze({
          type: 'itemAutoHit' as const,
          step: eventStep,
          x: this.distanceSum,
          y: this.footY,
          itemId: item.id,
          itemKind: item.kind,
          templateId: instance.template.id,
          templateIndex: instance.index,
          snailX: this.snailX,
          snailY: snailBox.bottom,
        }),
      );
      // Each hit strictly completes its own effect before growth.
      switch (item.kind) {
        case 'slow':
          this.applySlowEffect(eventStep, item.id);
          break;
        case 'knockback':
          this.applyKnockbackEffect(eventStep, item.id);
          break;
        default: {
          const exhaustive: never = item.kind;
          void exhaustive;
          break;
        }
      }
      this.applyGrowth(eventStep, item.id);
    }
  }

  private nextKnockbackDistance(): number {
    return this.knockbackDecisionForStep(this.stepCount + 1).distance;
  }

  /**
   * Distance and combo facts for a knockback hit landing on `eventStep`.
   * Windows are compared in exact fixed steps: an interval of exactly 72 steps
   * still decays, while 73 or more restores the full distance.
   */
  private knockbackDecisionForStep(eventStep: number): {
    readonly distance: number;
    readonly previousDistance: number | null;
    readonly stepsSinceLastHit: number | null;
    readonly decayed: boolean;
    readonly windowReset: boolean;
  } {
    const { fullDistance, distanceStep, minimumDistance, comboWindowSeconds } =
      gameData.knockbackItem;
    if (this.knockbackLastHitStep === null) {
      return {
        distance: fullDistance,
        previousDistance: null,
        stepsSinceLastHit: null,
        decayed: false,
        windowReset: false,
      };
    }
    const stepsSinceLastHit = eventStep - this.knockbackLastHitStep;
    const previousDistance = this.knockbackLastDistance;
    const windowSteps = Math.round(
      comboWindowSeconds / gameData.simulation.fixedStepSeconds,
    );
    if (stepsSinceLastHit > windowSteps) {
      return {
        distance: fullDistance,
        previousDistance,
        stepsSinceLastHit,
        decayed: false,
        windowReset: true,
      };
    }
    return {
      distance: Math.max(minimumDistance, previousDistance - distanceStep),
      previousDistance,
      stepsSinceLastHit,
      decayed: true,
      windowReset: false,
    };
  }

  private applyKnockbackEffect(eventStep: number, itemId: string): void {
    const decision = this.knockbackDecisionForStep(eventStep);
    const { distance, previousDistance, stepsSinceLastHit, decayed, windowReset } =
      decision;
    const snailXBefore = this.snailX;
    this.snailX -= distance;
    this.knockbackLastHitStep = eventStep;
    this.knockbackLastDistance = distance;
    this.events.push(
      Object.freeze({
        type: 'knockbackApplied' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        itemId,
        distance,
        previousDistance,
        stepsSinceLastHit,
        decayed,
        windowReset,
        snailXBefore,
        snailXAfter: this.snailX,
        snailSpeed: this.snailSpeed,
      }),
    );
  }

  private applySlowEffect(eventStep: number, itemId: string): void {
    const wasSlowed = this.slowRemainingSteps > 0;
    const durationSteps = Math.round(
      gameData.slowItem.durationSeconds / gameData.simulation.fixedStepSeconds,
    );
    this.slowRemainingSteps = durationSteps;
    this.snailSpeed = this.currentTier().snailSpeed - gameData.slowItem.speedReduction;
    const payload = {
      step: eventStep,
      x: this.distanceSum,
      y: this.footY,
      itemId,
      remainingSteps: durationSteps,
      remainingSeconds: durationSteps * gameData.simulation.fixedStepSeconds,
      snailSpeed: this.snailSpeed,
    };
    this.events.push(
      Object.freeze(
        wasSlowed
          ? { type: 'slowRefreshed' as const, ...payload }
          : { type: 'slowStarted' as const, ...payload },
      ),
    );
  }

  private applyGrowth(eventStep: number, itemId: string): void {
    if (this.snailGrowthCount >= gameData.growth.maxGrowthCount) {
      return;
    }
    this.snailGrowthCount += 1;
    const bandId = this.snailGrowthCount;
    const remainingSteps = Math.round(
      gameData.growth.graceSeconds / gameData.simulation.fixedStepSeconds,
    );
    this.growthBands.push({
      id: bandId,
      createdStep: eventStep,
      remainingSteps,
    });
    const hitbox = this.snailHitboxAt(this.snailX);
    this.events.push(
      Object.freeze({
        type: 'snailGrew' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        itemId,
        growthCount: this.snailGrowthCount,
        heightRatio: this.currentSnailHeightRatio(),
        height: hitbox.height,
        width: hitbox.width,
        hitbox,
      }),
    );
    this.events.push(
      Object.freeze({
        type: 'growthGraceStarted' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        bandId,
        growthCount: this.snailGrowthCount,
        remainingSteps,
        remainingSeconds: remainingSteps * gameData.simulation.fixedStepSeconds,
        regions: this.growthGraceRegions(bandId),
      }),
    );
  }

  private hasCoreSweepContact(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    moveHeight: number,
    snailX0: number,
    snailX1: number,
    lethalRatioDuringMovement: number,
  ): boolean {
    const sweepBox = this.snailHitboxAt(snailX1, lethalRatioDuringMovement);
    return (
      sweptSnailContact(
        x0,
        y0,
        x1,
        y1,
        gameData.player.width,
        moveHeight,
        snailX0,
        snailX1,
        sweepBox,
      ) !== null
    );
  }

  private resolveSnailContact(
    eventStep: number,
    x1: number,
    y1: number,
    endHeight: number,
    coreContactDuringMovement: boolean,
    expiredBandIds: readonly number[],
  ): boolean {
    const playerWidth = gameData.player.width;
    // Bands that reached zero during this step's timer tick are still
    // protected while moving; at the step end they merge into the lethal part.
    for (const bandId of expiredBandIds) {
      const band = this.growthBands.find((candidate) => candidate.id === bandId);
      const remainingSteps = band?.remainingSteps ?? 0;
      const regions = this.growthGraceRegions(bandId);
      const overlappedAtEnd = regions.some((region) =>
        playerBoxOverlapsSolid(x1, y1, playerWidth, endHeight, region),
      );
      this.events.push(
        Object.freeze({
          type: 'growthGraceEnded' as const,
          step: eventStep,
          x: this.distanceSum,
          y: this.footY,
          bandId,
          remainingSteps,
          remainingSeconds: remainingSteps * gameData.simulation.fixedStepSeconds,
          overlappedAtEnd,
        }),
      );
    }

    // `coreContactDuringMovement` was captured against the geometry that was
    // lethal during movement (core + already-expired bands), before any
    // stage-4 effect. New growth never retroactively sweeps the pre-growth path.
    // Standing up when a crouch expires can create a new end-of-step contact
    // even when the swept path at the crouched height did not touch. Bands
    // that expired now are lethal at the end position via this box.
    const endBox = this.snailHitboxAt(this.snailX, this.lethalSnailHeightRatio());
    const endContact = playerBoxOverlapsSolid(
      x1,
      y1,
      playerWidth,
      endHeight,
      endBox,
    );
    if (!coreContactDuringMovement && !endContact) {
      return false;
    }
    this.phase = 'caught';
    this.events.push(
      Object.freeze({
        type: 'caught' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        snailX: this.snailX,
        snailY: endBox.bottom,
        score: Math.floor(this.distanceSum / gameData.scoring.metersPerPoint),
      }),
    );
    return true;
  }

  private advanceRecovery(eventStep: number): void {
    if (!this.recovering) {
      return;
    }
    const normalSpeed = this.currentTier().playerSpeed;
    const nextSpeed =
      this.speed + gameData.recovery.acceleration * gameData.simulation.fixedStepSeconds;
    if (this.speed >= normalSpeed - 1e-12 || nextSpeed >= normalSpeed - 1e-12) {
      this.speed = normalSpeed;
      this.recovering = false;
      this.fullStallUsedThisRecovery = false;
      this.events.push(
        Object.freeze({
          type: 'recoveryCompleted',
          step: eventStep,
          x: this.distanceSum,
          y: this.footY,
          speed: normalSpeed,
        }),
      );
      return;
    }
    this.speed = nextSpeed;
  }

  private applyHit(): {
    speedBefore: number;
    speedAfter: number;
    fullStallTriggered: boolean;
  } {
    const speedBefore = this.speed;
    if (this.recovering && !this.fullStallUsedThisRecovery) {
      this.speed = 0;
      this.fullStallUsedThisRecovery = true;
      return { speedBefore, speedAfter: 0, fullStallTriggered: true };
    }
    const speedAfter = Math.max(
      gameData.recovery.minimumSpeed,
      speedBefore - gameData.recovery.hitSpeedLoss,
    );
    this.speed = speedAfter;
    if (speedAfter < this.currentTier().playerSpeed) {
      if (!this.recovering) {
        this.fullStallUsedThisRecovery = false;
      }
      this.recovering = true;
    } else {
      this.recovering = false;
      this.fullStallUsedThisRecovery = false;
    }
    return { speedBefore, speedAfter, fullStallTriggered: false };
  }

  private resolveObstacleContacts(
    eventStep: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    moveHeight: number,
    endHeight: number,
  ): void {
    const width = gameData.player.width;
    const solidHits: Array<{
      readonly time: number;
      readonly order: number;
      readonly sequence: number;
      readonly obstacleId: string;
      readonly obstacleKind: 'low' | 'high';
      readonly templateId: string;
      readonly templateIndex: number;
    }> = [];
    const pitHits: Array<{
      readonly time: number;
      readonly order: number;
      readonly sequence: number;
      readonly latch: PitLatch;
    }> = [];
    const pitEscapes = new Map<
      string,
      {
        readonly time: number;
        readonly order: number;
        readonly sequence: number;
        readonly latch: PitLatch;
      }
    >();

    const firstInstance = Math.max(0, this.currentInstanceIndex - 1);
    for (let instancePos = firstInstance; instancePos < this.instances.length; instancePos += 1) {
      const instance = this.instances[instancePos]!;
      const obstacles = instance.template.obstacles;
      // Solid hazards are collected into hit units first: an authored groupId
      // is one visible wall = one hit unit; a synthetic hazard without a
      // groupId keeps its own unit. Pits keep their existing per-pit latches.
      const solidUnits: Array<{
        readonly key: string;
        readonly memberIndices: number[];
      }> = [];
      const solidUnitsByKey = new Map<
        string,
        { readonly key: string; readonly memberIndices: number[] }
      >();
      for (let obstacleIndex = 0; obstacleIndex < obstacles.length; obstacleIndex += 1) {
        const obstacle = obstacles[obstacleIndex]!;
        const pitKey = `${instance.index}:${obstacleIndex}`;
        const sequence = instance.index * 100000 + obstacleIndex;
        const left = instance.startX + obstacle.x;
        const right = left + obstacle.width;
        const order = left;

        if (obstacle.kind === 'pit') {
          const active = this.pitLatches.get(pitKey);
          if (active !== undefined) {
            const dx = x1 - x0;
            if (dx > 0 && x1 - width / 2 > right + CONTACT_EPS) {
              const escapeTime = clamp01((right + width / 2 - x0) / dx);
              pitEscapes.set(pitKey, { time: escapeTime, order, sequence, latch: active });
            }
            continue;
          }
          const interval = pitContactInterval(x0, y0, x1, y1, width, left, right);
          if (interval === null) {
            continue;
          }
          const latch: PitLatch = {
            key: pitKey,
            obstacleId: obstacle.id,
            templateId: instance.template.id,
            templateIndex: instance.index,
            left,
            right,
          };
          pitHits.push({ time: interval.enter, order, sequence, latch });
          const dx = x1 - x0;
          if (dx > 0 && x1 - width / 2 > right + CONTACT_EPS) {
            const escapeTime = Math.max(
              interval.enter,
              clamp01((right + width / 2 - x0) / dx),
            );
            pitEscapes.set(pitKey, { time: escapeTime, order, sequence, latch });
          }
          continue;
        }

        const unitKey =
          obstacle.groupId === undefined
            ? `obstacle:${instance.index}:${obstacleIndex}`
            : `group:${instance.index}:${obstacle.groupId}`;
        let unit = solidUnitsByKey.get(unitKey);
        if (unit === undefined) {
          unit = { key: unitKey, memberIndices: [] };
          solidUnitsByKey.set(unitKey, unit);
          solidUnits.push(unit);
        }
        unit.memberIndices.push(obstacleIndex);
      }

      for (const unit of solidUnits) {
        const wasLatched = this.solidLatches.has(unit.key);
        let endContactAny = false;
        let best: {
          readonly time: number;
          readonly order: number;
          readonly sequence: number;
          readonly obstacleId: string;
          readonly obstacleKind: 'low' | 'high';
        } | null = null;
        for (const obstacleIndex of unit.memberIndices) {
          const obstacle = obstacles[obstacleIndex]!;
          if (obstacle.kind === 'pit') {
            continue;
          }
          const box = obstacleSolidBoxAt(instance, obstacle);
          const endContact = playerBoxOverlapsSolid(x1, y1, width, endHeight, box);
          if (endContact) {
            endContactAny = true;
          }
          if (wasLatched) {
            continue;
          }
          const swept = sweptBoxContact(
            x0,
            y0,
            x1,
            y1,
            width,
            moveHeight,
            box,
          );
          let enter: number | null = null;
          if (swept !== null) {
            enter = swept.enter;
          } else if (endContact) {
            // Standing up from a crouch (or another height change) can create a
            // new contact at the step end even without the swept movement path.
            enter = 1;
          }
          if (enter === null) {
            continue;
          }
          const order = instance.startX + obstacle.x;
          const sequence = instance.index * 100000 + obstacleIndex;
          if (
            best === null ||
            enter < best.time ||
            (enter === best.time &&
              (order < best.order || (order === best.order && sequence < best.sequence)))
          ) {
            best = {
              time: enter,
              order,
              sequence,
              obstacleId: obstacle.id,
              obstacleKind: obstacle.kind,
            };
          }
        }
        if (endContactAny) {
          this.solidLatches.add(unit.key);
        } else {
          this.solidLatches.delete(unit.key);
        }
        if (wasLatched || best === null) {
          continue;
        }
        solidHits.push({
          ...best,
          templateId: instance.template.id,
          templateIndex: instance.index,
        });
      }
    }

    type Action =
      | {
          readonly type: 'solidHit';
          readonly time: number;
          readonly order: number;
          readonly sequence: number;
          readonly suborder: number;
          readonly hit: (typeof solidHits)[number];
        }
      | {
          readonly type: 'pitHit';
          readonly time: number;
          readonly order: number;
          readonly sequence: number;
          readonly suborder: number;
          readonly hit: (typeof pitHits)[number];
        }
      | {
          readonly type: 'pitEscape';
          readonly time: number;
          readonly order: number;
          readonly sequence: number;
          readonly suborder: number;
          readonly escape: NonNullable<ReturnType<typeof pitEscapes.get>>;
        };

    const actions: Action[] = [];
    for (const hit of solidHits) {
      actions.push({
        type: 'solidHit',
        time: hit.time,
        order: hit.order,
        sequence: hit.sequence,
        suborder: 0,
        hit,
      });
    }
    for (const hit of pitHits) {
      actions.push({
        type: 'pitHit',
        time: hit.time,
        order: hit.order,
        sequence: hit.sequence,
        suborder: 0,
        hit,
      });
    }
    for (const escape of pitEscapes.values()) {
      actions.push({
        type: 'pitEscape',
        time: escape.time,
        order: escape.order,
        sequence: escape.sequence,
        suborder: 1,
        escape,
      });
    }
    actions.sort(
      (a, b) =>
        a.time - b.time ||
        a.order - b.order ||
        a.sequence - b.sequence ||
        a.suborder - b.suborder,
    );

    for (const action of actions) {
      if (action.type === 'solidHit') {
        const { speedBefore, speedAfter, fullStallTriggered } = this.applyHit();
        this.events.push(
          Object.freeze({
            type: 'obstacleHit',
            step: eventStep,
            x: this.distanceSum,
            y: this.footY,
            obstacleId: action.hit.obstacleId,
            obstacleKind: action.hit.obstacleKind,
            templateId: action.hit.templateId,
            templateIndex: action.hit.templateIndex,
            speedBefore,
            speedAfter,
          }),
        );
        if (fullStallTriggered) {
          this.events.push(
            Object.freeze({
              type: 'fullStallTriggered',
              step: eventStep,
              x: this.distanceSum,
              y: this.footY,
              obstacleId: action.hit.obstacleId,
              obstacleKind: action.hit.obstacleKind,
              templateId: action.hit.templateId,
              templateIndex: action.hit.templateIndex,
              speedBefore,
              speedAfter,
            }),
          );
        }
        if (speedAfter < speedBefore) {
          this.maybeApplyOffscreenCatchUp(
            eventStep,
            'obstacleHit',
            action.hit.obstacleId,
            action.hit.obstacleKind,
            action.hit.templateId,
            action.hit.templateIndex,
          );
        }
      } else if (action.type === 'pitHit') {
        const { speedBefore, speedAfter, fullStallTriggered } = this.applyHit();
        this.pitLatches.set(action.hit.latch.key, action.hit.latch);
        this.events.push(
          Object.freeze({
            type: 'pitFell',
            step: eventStep,
            x: this.distanceSum,
            y: this.footY,
            obstacleId: action.hit.latch.obstacleId,
            templateId: action.hit.latch.templateId,
            templateIndex: action.hit.latch.templateIndex,
            speedBefore,
            speedAfter,
          }),
        );
        if (fullStallTriggered) {
          this.events.push(
            Object.freeze({
              type: 'fullStallTriggered',
              step: eventStep,
              x: this.distanceSum,
              y: this.footY,
              obstacleId: action.hit.latch.obstacleId,
              obstacleKind: 'pit',
              templateId: action.hit.latch.templateId,
              templateIndex: action.hit.latch.templateIndex,
              speedBefore,
              speedAfter,
            }),
          );
        }
        if (speedAfter < speedBefore) {
          this.maybeApplyOffscreenCatchUp(
            eventStep,
            'pitFell',
            action.hit.latch.obstacleId,
            'pit',
            action.hit.latch.templateId,
            action.hit.latch.templateIndex,
          );
        }
      } else if (this.pitLatches.delete(action.escape.latch.key)) {
        this.events.push(
          Object.freeze({
            type: 'pitEscaped',
            step: eventStep,
            x: this.distanceSum,
            y: this.footY,
            obstacleId: action.escape.latch.obstacleId,
            templateId: action.escape.latch.templateId,
            templateIndex: action.escape.latch.templateIndex,
          }),
        );
      }
    }
  }

  /**
   * Offscreen catch-up for one hit that really lowered the player's speed
   * (`speedAfter < speedBefore`). Only a snail whose whole closed AABB is
   * already at or left of the camera's left edge qualifies. It starts or
   * re-targets an eased rush that closes `ratio` of the projected gap, up to
   * but never past the data-configured minimum chase distance. The snail does
   * not jump on this step; ordinary movement, knockback, slow, growth and
   * scoring stay untouched.
   */
  private maybeApplyOffscreenCatchUp(
    eventStep: number,
    source: 'obstacleHit' | 'pitFell',
    obstacleId: string,
    obstacleKind: 'low' | 'high' | 'pit',
    templateId: string,
    templateIndex: number,
  ): void {
    const ratio = this.config.offscreenCatchUpRatio;
    if (!(ratio > 0)) {
      return;
    }
    const cameraX =
      this.distanceSum - gameData.world.width * gameData.camera.playerScreenRatio;
    const hitbox = this.snailHitboxAt(this.snailX);
    if (hitbox.right > cameraX) {
      // Part or all of the closed snail AABB is still in view.
      return;
    }
    const chaseDistanceBefore = this.distanceSum - this.snailX;
    if (!(chaseDistanceBefore > 0)) {
      return;
    }
    const active = this.catchUpAnimation;
    const pendingRemaining =
      active !== null && active.active
        ? Math.max(0, active.totalDistance - active.appliedDistance)
        : 0;
    // A new hit never double-counts a rush that is still being delivered:
    // its ratio and floor apply to the gap that remains once the pending
    // extra distance has finished.
    const projectedChaseDistanceBefore = chaseDistanceBefore - pendingRemaining;
    const targetChaseDistance = Math.max(
      this.config.offscreenCatchUpMinChaseDistance,
      projectedChaseDistanceBefore * (1 - ratio),
    );
    if (!(targetChaseDistance < projectedChaseDistanceBefore)) {
      return;
    }
    const plannedDistanceClosed = projectedChaseDistanceBefore - targetChaseDistance;
    const snailXBefore = this.snailX;
    const snailXTarget = this.distanceSum - targetChaseDistance;
    const totalPendingDistance = snailXTarget - snailXBefore;
    if (!(totalPendingDistance > 0)) {
      return;
    }
    const durationSteps = this.config.offscreenCatchUpDurationSteps;
    this.catchUpAnimation = {
      active: true,
      elapsedSteps: 0,
      durationSteps,
      totalDistance: totalPendingDistance,
      appliedDistance: 0,
      chaseDistanceAtStart: chaseDistanceBefore,
      targetChaseDistance,
      minChaseDistance: this.config.offscreenCatchUpMinChaseDistance,
    };
    this.events.push(
      Object.freeze({
        type: 'snailCatchUpApplied' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        source,
        obstacleId,
        obstacleKind,
        templateId,
        templateIndex,
        ratio,
        chaseDistanceBefore,
        projectedChaseDistanceBefore,
        targetChaseDistance,
        plannedDistanceClosed,
        totalPendingDistance,
        durationSteps,
        minChaseDistance: this.config.offscreenCatchUpMinChaseDistance,
        snailXBefore,
        snailXTarget,
      }),
    );
  }

  /**
   * Advances an existing rush by one fixed step: smoothstep easing on the
   * total pending extra distance, applied on top of the normal movement just
   * completed. The floor only limits this extra delta, so ordinary chase
   * motion can still bring the snail closer on its own. A completion snapshot
   * keeps `active: false` for one frame; the following running step clears it.
   */
  private advanceCatchUpAnimation(): void {
    const state = this.catchUpAnimation;
    if (state === null) {
      return;
    }
    if (!state.active) {
      this.catchUpAnimation = null;
      return;
    }
    const elapsedSteps = Math.min(state.durationSteps, state.elapsedSteps + 1);
    const linearProgress = elapsedSteps / state.durationSteps;
    const easedProgress = linearProgress * linearProgress * (3 - 2 * linearProgress);
    const scheduledDelta = Math.max(
      0,
      state.totalDistance * easedProgress - state.appliedDistance,
    );
    const gapAfterNormalMovement = this.distanceSum - this.snailX;
    const extraRoom = Math.max(
      0,
      gapAfterNormalMovement - state.minChaseDistance,
    );
    const delta = Math.min(scheduledDelta, extraRoom);
    if (delta > 0) {
      this.snailX += delta;
      state.appliedDistance += delta;
    }
    state.elapsedSteps = elapsedSteps;
    if (elapsedSteps >= state.durationSteps) {
      state.active = false;
    }
  }

  private buildCatchUpSnapshot(): SnailCatchUpSnapshot | null {
    const state = this.catchUpAnimation;
    if (state === null) {
      return null;
    }
    return Object.freeze({
      active: state.active,
      elapsedSteps: state.elapsedSteps,
      durationSteps: state.durationSteps,
      progress: state.elapsedSteps / state.durationSteps,
      chaseDistanceAtStart: state.chaseDistanceAtStart,
      targetChaseDistance: state.targetChaseDistance,
      minChaseDistance: state.minChaseDistance,
      plannedDistance: state.totalDistance,
      appliedDistance: state.appliedDistance,
    });
  }

  private applyPressJump(eventStep: number): void {
    if (this.jumpHeld) {
      return;
    }
    this.jumpHeld = true;
    if (this.grounded) {
      this.cancelCrouchByJump(eventStep);
      this.startFirstJump(eventStep);
      return;
    }
    if (this.doubleJumpsRemaining <= 0) {
      return;
    }
    this.cancelCrouchByJump(eventStep);
    this.startDoubleJump(eventStep);
  }

  private startFirstJump(eventStep: number): void {
    const { gravity, minPeakHeight, minHoldSeconds } = gameData.jump;
    this.grounded = false;
    this.footY = gameData.world.groundY;
    this.verticalSpeed = Math.sqrt(2 * gravity * minPeakHeight);
    this.jumpType = 'first';
    this.doubleJumpsRemaining = gameData.jump.doubleJumpCount;
    this.jumpAgeSteps = 0;
    this.jumpDriveActive = true;
    this.jumpHoldSeconds = minHoldSeconds;
    this.jumpPeakHeight = minPeakHeight;
    this.events.push(
      Object.freeze({
        type: 'firstJumpStarted',
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        verticalSpeed: this.verticalSpeed,
      }),
    );
  }

  private startDoubleJump(eventStep: number): void {
    // The air jump is fixed: a fresh press replaces vertical velocity wherever the
    // runner is in the first arc, cancelling any remaining first-jump drive.
    this.jumpType = 'double';
    this.doubleJumpsRemaining = Math.max(0, this.doubleJumpsRemaining - 1);
    this.doubleJumpStartY = this.footY;
    this.doubleJumpAgeSteps = 0;
    this.jumpDriveActive = false;
    this.verticalSpeed = gameData.jump.doubleJumpSpeed;
    this.events.push(
      Object.freeze({
        type: 'doubleJumpStarted',
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        verticalSpeed: this.verticalSpeed,
      }),
    );
  }

  private applyPressCrouch(eventStep: number): void {
    if (this.crouchRemainingSteps > 0) {
      return;
    }
    const durationSteps = Math.round(
      gameData.crouch.durationSeconds / gameData.simulation.fixedStepSeconds,
    );
    this.crouchRemainingSteps = durationSteps;
    this.crouchStartedThisStep = true;
    this.events.push(
      Object.freeze({
        type: 'crouchStarted',
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        durationSeconds: gameData.crouch.durationSeconds,
      }),
    );
  }

  private advanceCrouch(eventStep: number): void {
    // A crouch created by this step's input has not yet existed for a full step;
    // its 36 steps are consumed by the following 36 running steps.
    if (this.crouchRemainingSteps <= 0 || this.crouchStartedThisStep) {
      return;
    }
    this.crouchRemainingSteps -= 1;
    if (this.crouchRemainingSteps === 0) {
      this.events.push(
        Object.freeze({
          type: 'crouchEnded',
          step: eventStep,
          x: this.distanceSum,
          y: this.footY,
        }),
      );
    }
  }

  private cancelCrouchByJump(eventStep: number): void {
    if (this.crouchRemainingSteps <= 0) {
      return;
    }
    this.crouchRemainingSteps = 0;
    this.crouchStartedThisStep = false;
    this.events.push(
      Object.freeze({
        type: 'crouchCancelledByJump',
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
      }),
    );
  }

  private applyReleaseJump(): void {
    if (!this.jumpHeld) {
      return;
    }
    this.jumpHeld = false;
    if (this.jumpType === 'first' && this.jumpDriveActive) {
      const dt = gameData.simulation.fixedStepSeconds;
      const holdSeconds = Math.min(
        gameData.jump.maxHoldSeconds,
        Math.max(gameData.jump.minHoldSeconds, this.jumpAgeSteps * dt),
      );
      this.jumpHoldSeconds = holdSeconds;
      this.jumpPeakHeight = this.peakHeightForHold(holdSeconds);
      this.jumpDriveActive = false;
    }
  }

  private advanceJump(eventStep: number): void {
    if (this.jumpType === 'double') {
      this.advanceDoubleJump(eventStep);
      return;
    }
    if (this.jumpType !== 'first') {
      return;
    }
    const { gravity, maxHoldSeconds } = gameData.jump;
    const dt = gameData.simulation.fixedStepSeconds;
    this.jumpAgeSteps += 1;
    const t = this.jumpAgeSteps * dt;

    if (this.jumpDriveActive && t >= maxHoldSeconds - 1e-12) {
      // Reaching the upper hold bound cancels the drive even while the key stays down.
      this.jumpHoldSeconds = maxHoldSeconds;
      this.jumpPeakHeight = this.peakHeightForHold(maxHoldSeconds);
      this.jumpDriveActive = false;
    }
    if (this.jumpDriveActive) {
      const holdSeconds = Math.min(maxHoldSeconds, Math.max(gameData.jump.minHoldSeconds, t));
      this.jumpHoldSeconds = holdSeconds;
      this.jumpPeakHeight = this.peakHeightForHold(holdSeconds);
    }

    // Both the held profile and the free ballistic arc are exact parabolas that
    // reach their mapped peak at t = A and return to the ground at t = 2A.
    const peakHeight = this.jumpPeakHeight;
    const a = Math.sqrt((2 * peakHeight) / gravity);
    if (!this.jumpDriveActive && t >= 2 * a - 1e-12) {
      const holdSeconds = this.jumpHoldSeconds;
      const groundY = gameData.world.groundY;
      this.footY = groundY;
      this.verticalSpeed = 0;
      this.grounded = true;
      this.resetJumpState();
      this.events.push(
        Object.freeze({
          type: 'firstJumpLanded',
          step: eventStep,
          x: this.distanceSum,
          y: groundY,
          holdSeconds,
          peakHeight,
        }),
      );
      return;
    }
    this.footY = peakHeight - 0.5 * gravity * (a - t) * (a - t);
    this.verticalSpeed = gravity * (a - t);
  }

  private advanceDoubleJump(eventStep: number): void {
    const { gravity, doubleJumpSpeed } = gameData.jump;
    const dt = gameData.simulation.fixedStepSeconds;
    const groundY = gameData.world.groundY;
    this.doubleJumpAgeSteps += 1;
    const age = this.doubleJumpAgeSteps * dt;
    // After the velocity replacement the arc only obeys gravity, starting from
    // the trigger height: y(tau) = y0 + v0*tau - g*tau^2/2.
    const nextY = this.doubleJumpStartY + doubleJumpSpeed * age - 0.5 * gravity * age * age;
    const nextVerticalSpeed = doubleJumpSpeed - gravity * age;
    if (nextY <= groundY && nextVerticalSpeed < 0) {
      const triggerY = this.doubleJumpStartY;
      this.footY = groundY;
      this.verticalSpeed = 0;
      this.grounded = true;
      this.resetJumpState();
      this.events.push(
        Object.freeze({
          type: 'doubleJumpLanded',
          step: eventStep,
          x: this.distanceSum,
          y: groundY,
          triggerY,
          peakHeight: triggerY + (doubleJumpSpeed * doubleJumpSpeed) / (2 * gravity),
        }),
      );
      return;
    }
    this.footY = nextY;
    this.verticalSpeed = nextVerticalSpeed;
  }

  private resetJumpState(): void {
    this.jumpType = 'none';
    this.doubleJumpsRemaining = gameData.jump.doubleJumpCount;
    this.jumpAgeSteps = 0;
    this.jumpDriveActive = false;
    this.jumpHoldSeconds = 0;
    this.jumpPeakHeight = 0;
    this.doubleJumpAgeSteps = 0;
    this.doubleJumpStartY = 0;
  }

  private peakHeightForHold(holdSeconds: number): number {
    const { minHoldSeconds, maxHoldSeconds, minPeakHeight, maxPeakHeight } = gameData.jump;
    if (holdSeconds <= minHoldSeconds) {
      return minPeakHeight;
    }
    if (holdSeconds >= maxHoldSeconds) {
      return maxPeakHeight;
    }
    return (
      minPeakHeight +
      ((maxPeakHeight - minPeakHeight) * (holdSeconds - minHoldSeconds)) /
        (maxHoldSeconds - minHoldSeconds)
    );
  }

  private nextRandom(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private pickTemplate(): TrackTemplate {
    if (this.config.templateSequence.length > 0) {
      const template =
        this.config.templateSequence[this.sequenceCursor % this.config.templateSequence.length];
      if (template === undefined) {
        throw new RangeError('templateSequence must contain a template');
      }
      this.sequenceCursor += 1;
      this.lastTemplateId = template.id;
      return template;
    }

    const tier = this.tierIndex + 1;
    let pool: readonly TrackTemplate[] = this.config.templates.filter(
      (template) => template.tier === tier,
    );
    if (pool.length === 0) {
      // Synthetic configurations may inject a pool without templates for the
      // current tier; they fall back to the whole injected pool.
      pool = this.config.templates;
    }
    if (pool.length === 0) {
      throw new RangeError(`no track template available for tier ${tier}`);
    }
    if (this.templatesAppended === 0) {
      return pool[0]!;
    }
    const start = Math.floor(this.nextRandom() * pool.length);
    for (let offset = 0; offset < pool.length; offset += 1) {
      const candidate = pool[(start + offset) % pool.length]!;
      if (this.lastTemplateId === null || candidate.id !== this.lastTemplateId) {
        return candidate;
      }
    }
    return pool[start]!;
  }

  private appendTemplateInstance(): TemplateInstance {
    const template = this.pickTemplate();
    const startX =
      this.instances.length === 0 ? 0 : this.instances[this.instances.length - 1]!.endX;
    const instance: TemplateInstance = {
      index: this.templatesAppended,
      template,
      startX,
      endX: startX + template.lengthMeters,
      selectedTier: this.tierIndex + 1,
    };
    this.instances.push(instance);
    this.templatesAppended += 1;
    this.lastTemplateId = template.id;
    return instance;
  }

  /**
   * Maintains one preview instance after the current one. Without an explicit
   * test sequence the preview is re-selected from the new tier pool when the
   * tier changes before that next template has started.
   */
  private ensureNextInstance(): void {
    const pendingIndex = this.currentInstanceIndex + 1;
    if (pendingIndex < this.instances.length) {
      const pending = this.instances[pendingIndex]!;
      if (
        this.config.templateSequence.length === 0 &&
        pending.selectedTier !== this.tierIndex + 1
      ) {
        // The preview was never entered: discard it (and any previews after
        // it) and let the next selection reuse its occurrence index so
        // template.index stays a gap-free count of templates actually run.
        const removed = this.instances.length - pendingIndex;
        this.instances.splice(pendingIndex);
        this.templatesAppended -= removed;
        this.lastTemplateId = this.currentInstance().template.id;
      }
    }
    if (this.instances.length <= pendingIndex) {
      this.appendTemplateInstance();
    }
  }

  /** Ensures generated template geometry covers through world x (for sweeps/preview). */
  private ensureTemplatesCover(x: number): void {
    this.ensureNextInstance();
    while (this.instances[this.instances.length - 1]!.endX <= x) {
      this.appendTemplateInstance();
    }
  }

  /** Stage 6 track splice: current template keeps its geometry until its end. */
  private advanceTemplates(): void {
    while (this.distanceSum >= this.currentInstance().endX) {
      this.ensureNextInstance();
      if (this.instances.length <= this.currentInstanceIndex + 1) {
        break;
      }
      this.currentInstanceIndex += 1;
    }
    if (this.currentInstanceIndex > 1) {
      const drop = this.currentInstanceIndex - 1;
      this.instances.splice(0, drop);
      this.currentInstanceIndex -= drop;
    }
    this.ensureNextInstance();
  }

  /**
   * Stage 6 tier boundary. The step's motion has already used the old tier's
   * speeds and target, so the new tier takes over only from the next step:
   * a normal runner is set straight to the new normal speed, a recovering
   * runner keeps the current speed and simply accelerates toward the new
   * target (the full-stall flag survives), and a slowed snail becomes
   * "new normal - 3.5 m/s" for its unchanged remaining slow steps. When the
   * step was caught this method is never reached.
   */
  private advanceTier(eventStep: number): void {
    const nextIndex = reachedTierIndex(this.distanceSum, this.config.tiers);
    if (nextIndex <= this.tierIndex) {
      return;
    }
    const fromTier = this.tierIndex + 1;
    this.tierIndex = nextIndex;
    const tier = this.currentTier();
    if (!this.recovering) {
      this.speed = tier.playerSpeed;
    }
    if (this.slowRemainingSteps > 0) {
      this.snailSpeed = tier.snailSpeed - gameData.slowItem.speedReduction;
    } else {
      this.snailSpeed = tier.snailSpeed;
    }
    this.events.push(
      Object.freeze({
        type: 'tierAdvanced' as const,
        step: eventStep,
        x: this.distanceSum,
        y: this.footY,
        fromTier,
        tier: nextIndex + 1,
        tierNormalSpeed: tier.playerSpeed,
        snailNormalSpeed: tier.snailSpeed,
        obstacleFrequency: tier.obstacleFrequency,
        playerSpeed: this.speed,
        snailSpeed: this.snailSpeed,
      }),
    );
    // The previewed next template was chosen for the old tier's pool. If it
    // has not been entered yet, re-select it from the new tier's pool now;
    // the current (already entered) template instance is never touched.
    this.ensureNextInstance();
  }

  private currentInstance(): TemplateInstance {
    const instance = this.instances[this.currentInstanceIndex];
    if (instance === undefined) {
      throw new RangeError('current template instance is not available');
    }
    return instance;
  }

  private buildObstacleSnapshots(): readonly ObstacleSnapshot[] {
    if (this.instances.length === 0) {
      return NO_OBSTACLES;
    }
    const first = Math.max(0, this.currentInstanceIndex - 1);
    const last = Math.min(this.instances.length, this.currentInstanceIndex + 2);
    const snapshots: ObstacleSnapshot[] = [];
    for (let index = first; index < last; index += 1) {
      const instance = this.instances[index]!;
      for (const obstacle of instance.template.obstacles) {
        snapshots.push(this.obstacleSnapshot(instance, obstacle));
      }
    }
    return snapshots.length === 0 ? NO_OBSTACLES : Object.freeze(snapshots);
  }

  private buildItemSnapshots(): readonly ItemSnapshot[] {
    if (this.instances.length === 0) {
      return NO_ITEMS;
    }
    const first = Math.max(0, this.currentInstanceIndex - 1);
    const last = Math.min(this.instances.length, this.currentInstanceIndex + 2);
    const snapshots: ItemSnapshot[] = [];
    for (let index = first; index < last; index += 1) {
      const instance = this.instances[index]!;
      const items = instance.template.items ?? [];
      for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
        const item = items[itemIndex]!;
        const box = itemBoxAt(instance, item);
        const pickedAtStep = this.pickedItems.get(`${instance.index}:${itemIndex}`);
        snapshots.push(
          Object.freeze({
            id: item.id,
            kind: item.kind,
            templateId: instance.template.id,
            templateIndex: instance.index,
            left: box.left,
            right: box.right,
            bottom: box.bottom,
            top: box.top,
            width: item.width,
            height: item.height,
            picked: pickedAtStep !== undefined,
            pickedAtStep: pickedAtStep ?? null,
          }),
        );
      }
    }
    return snapshots.length === 0 ? NO_ITEMS : Object.freeze(snapshots);
  }

  private obstacleSnapshot(
    instance: TemplateInstance,
    obstacle: ObstacleData,
  ): ObstacleSnapshot {
    if (obstacle.kind === 'pit') {
      const left = instance.startX + obstacle.x;
      return Object.freeze({
        id: obstacle.id,
        templateId: instance.template.id,
        templateIndex: instance.index,
        left,
        right: left + obstacle.width,
        width: obstacle.width,
        kind: 'pit' as const,
      });
    }
    const box = obstacleSolidBoxAt(instance, obstacle);
    const base = {
      id: obstacle.id,
      templateId: instance.template.id,
      templateIndex: instance.index,
      left: box.left,
      right: box.right,
      width: obstacle.width,
    };
    if (obstacle.kind === 'low') {
      return Object.freeze({
        ...base,
        kind: 'low' as const,
        bottom: box.bottom,
        top: box.top,
        height: obstacle.height,
      });
    }
    return Object.freeze({
      ...base,
      kind: 'high' as const,
      bottom: box.bottom,
      top: box.top,
      clearance: obstacle.clearance,
      height: obstacle.height,
    });
  }

  private currentTier(): TierData {
    const tier = this.config.tiers[this.tierIndex];
    if (tier === undefined) {
      throw new RangeError('current tier index is out of range');
    }
    return tier;
  }

  /** Integrates forward motion; compensated summation avoids drift at metre boundaries. */
  private advanceForward(delta: number): void {
    const adjusted = delta - this.distanceCompensation;
    const next = this.distanceSum + adjusted;
    this.distanceCompensation = next - this.distanceSum - adjusted;
    this.distanceSum = next;
  }
}
