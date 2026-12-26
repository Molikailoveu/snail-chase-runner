import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ItemData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GameSessionConfig, GameSnapshot } from '../src/game/session';
import { slowItemForStep } from './ticket08-fixtures';
import { knockbackItem, knockbackItemForStep } from './ticket09-fixtures';

/**
 * Offscreen catch-up is a deterministic 30-step eased rush (smoothstep over
 * real snail movement, not an instant teleport) with a 6.4 m minimum
 * centre-to-centre chase gap. The floor only limits the extra caught-up
 * displacement; ordinary snail movement, knockback and item effects stay real.
 */

const dt = gameData.simulation.fixedStepSeconds;
const DEFAULT_MIN_CHASE = 6.4;
const DEFAULT_DURATION_STEPS = 30;

function smoothstep(progress: number): number {
  return progress * progress * (3 - 2 * progress);
}

function only<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Extract<GameEvent, { type: T }>[] {
  return events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
}

function advance(
  session: GameSession,
  steps: number,
  beforeStep?: (nextStep: number) => void,
): GameEvent[] {
  const events: GameEvent[] = [];
  for (let index = 0; index < steps; index += 1) {
    beforeStep?.(session.getSnapshot().step + 1);
    session.step();
    events.push(...session.drainEvents());
  }
  return events;
}

function templateWithObstacles(id: string, obstacles: TrackTemplate['obstacles']): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters: 2000,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

function templateWithItems(id: string, items: readonly ItemData[]): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters: 2000,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles: [],
    items,
  };
}

function low(id: string, x: number, width = 0.2): TrackTemplate['obstacles'][number] {
  return { id, kind: 'low', x, width, height: 0.8 };
}

/** Starting at x=10 already overlapping a low box at x=10, so step 1 hits. */
function firstStepHitTemplate(id: string): TrackTemplate {
  return templateWithObstacles(id, [low(`${id}-low`, 10)]);
}

/**
 * At normal tier-1 speeds the first step adds (8 - 7) / 60 m to the gap, so
 * this initial chase distance settles at exactly `gapAtHit` on the hit step.
 */
function configForHitGap(
  id: string,
  gapAtHit: number,
  overrides: Partial<GameSessionConfig> = {},
): GameSessionConfig {
  return {
    templateSequence: [firstStepHitTemplate(id)],
    initialDistance: 10,
    initialChaseDistance: gapAtHit - (8 - 7) * dt,
    ...overrides,
  };
}

type CatchUpState = NonNullable<GameSnapshot['snail']['catchUp']>;

function catchUpState(snapshot: GameSnapshot): CatchUpState {
  const state = snapshot.snail.catchUp;
  if (state === null) {
    throw new Error('expected an active catch-up animation snapshot');
  }
  return state;
}

describe('离屏追赶：保底、缓动动画与触发边界', () => {
  it('默认参数来自 gameData，并可分别校验/覆写保底距离与动画时长', () => {
    expect(gameData.snail.offscreenCatchUpRatio).toBe(0.5);
    expect(gameData.snail.offscreenCatchUpMinChaseDistance).toBe(DEFAULT_MIN_CHASE);
    expect(gameData.snail.offscreenCatchUpDurationSeconds).toBe(0.5);

    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, -0.01, -1]) {
      expect(
        () => new GameSession({ offscreenCatchUpMinChaseDistance: value }),
        `min ${value}`,
      ).toThrow(RangeError);
    }
    for (const value of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0,
      -0.01,
      5.01,
    ]) {
      expect(
        () => new GameSession({ offscreenCatchUpDurationSeconds: value }),
        `duration ${value}`,
      ).toThrow(RangeError);
    }
    for (const value of [0, 6.4, 100]) {
      expect(
        () => new GameSession({ offscreenCatchUpMinChaseDistance: value }),
        `valid min ${value}`,
      ).not.toThrow();
    }
    for (const value of [0.01, 0.5, 5]) {
      expect(
        () => new GameSession({ offscreenCatchUpDurationSeconds: value }),
        `valid duration ${value}`,
      ).not.toThrow();
    }
  });

  it('启动步不瞬移：事件与快照给出实际起点、目标、计划位移和 30 步动画状态', () => {
    const cases = [
      { gap: 6.95, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 6.4 },
      { gap: 8.07, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 6.4 },
      { gap: 10, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 6.4 },
      { gap: 14, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 7 },
      { gap: 20, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 10 },
      { gap: 20, ratio: 1, min: DEFAULT_MIN_CHASE, target: 6.4 },
      { gap: 14, ratio: 0.5, min: 8, target: 8 },
    ] as const;
    for (const scenario of cases) {
      const session = new GameSession(
        configForHitGap(`catchup-${scenario.gap}-${scenario.ratio}-${scenario.min}`, scenario.gap, {
          offscreenCatchUpRatio: scenario.ratio,
          offscreenCatchUpMinChaseDistance: scenario.min,
        }),
      );
      const control = new GameSession(
        configForHitGap(`catchup-${scenario.gap}-${scenario.ratio}-${scenario.min}`, scenario.gap, {
          offscreenCatchUpRatio: 0,
          offscreenCatchUpMinChaseDistance: scenario.min,
        }),
      );
      const before = session.getSnapshot();
      session.step();
      control.step();
      control.drainEvents();
      const snapshot = session.getSnapshot();
      const controlSnapshot = control.getSnapshot();
      const events = session.drainEvents();
      expect(events.map((event) => event.type)).toEqual([
        'obstacleHit',
        'snailCatchUpApplied',
      ]);
      const catchUp = only(events, 'snailCatchUpApplied')[0]!;
      const expectedPlanned = scenario.gap - scenario.target;
      expect(catchUp).toMatchObject({
        type: 'snailCatchUpApplied',
        step: 1,
        source: 'obstacleHit',
        obstacleId: `catchup-${scenario.gap}-${scenario.ratio}-${scenario.min}-low`,
        obstacleKind: 'low',
        ratio: scenario.ratio,
        durationSteps: DEFAULT_DURATION_STEPS,
        minChaseDistance: scenario.min,
      });
      expect(catchUp.x).toBe(snapshot.player.x);
      expect(catchUp.y).toBe(snapshot.player.y);
      expect(catchUp.chaseDistanceBefore).toBeCloseTo(scenario.gap, 9);
      expect(catchUp.projectedChaseDistanceBefore).toBeCloseTo(scenario.gap, 9);
      expect(catchUp.targetChaseDistance).toBeCloseTo(scenario.target, 9);
      expect(catchUp.plannedDistanceClosed).toBeCloseTo(expectedPlanned, 9);
      expect(catchUp.totalPendingDistance).toBeCloseTo(expectedPlanned, 9);
      expect(catchUp.snailXBefore).toBeCloseTo(
        before.snail.x + before.snail.speed * dt,
        9,
      );
      expect(catchUp.snailXTarget).toBeCloseTo(
        snapshot.player.x - scenario.target,
        9,
      );
      expect(catchUp.snailXTarget - catchUp.snailXBefore).toBeCloseTo(
        catchUp.totalPendingDistance,
        9,
      );

      // Starting the animation never jumps the simulation's snail position.
      expect(snapshot.snail.x).toBeCloseTo(catchUp.snailXBefore, 12);
      expect(snapshot.chaseDistance).toBeCloseTo(scenario.gap, 9);
      const state = catchUpState(snapshot);
      expect(state).toMatchObject({
        active: true,
        elapsedSteps: 0,
        durationSteps: DEFAULT_DURATION_STEPS,
        progress: 0,
        minChaseDistance: scenario.min,
        appliedDistance: 0,
      });
      expect(state.chaseDistanceAtStart).toBeCloseTo(scenario.gap, 9);
      expect(state.targetChaseDistance).toBeCloseTo(scenario.target, 9);
      expect(state.plannedDistance).toBeCloseTo(expectedPlanned, 9);
      expect(Object.isFrozen(catchUp)).toBe(true);
      expect(Object.isFrozen(events)).toBe(true);
      expect(Object.isFrozen(state)).toBe(true);
      expect(Object.isFrozen(snapshot.snail)).toBe(true);

      // Only the snail's extra catch-up movement differs from the ratio-0 control.
      expect(snapshot.player).toEqual(controlSnapshot.player);
      expect(snapshot.distance).toBe(controlSnapshot.distance);
      expect(snapshot.score).toBe(controlSnapshot.score);
      expect(snapshot.snail.x).toBeCloseTo(controlSnapshot.snail.x, 12);
      expect(snapshot.snail.speed).toBe(7.0);
      expect(snapshot.snail.slowRemainingSteps).toBe(0);
      expect(snapshot.snail.knockbackLastHitStep).toBeNull();
      expect(snapshot.snail.knockbackLastDistance).toBe(0);
      expect(snapshot.snail.nextKnockbackDistance).toBe(4.0);
      expect(snapshot.snail.growthCount).toBe(0);
      expect(snapshot.snail.graceBands).toEqual([]);
    }
  });

  it('30 步内按 smoothstep 单调推进真实蜗牛位置：普通移动叠加、起始不动、结束清空', () => {
    const session = new GameSession(configForHitGap('catchup-trajectory', 20));
    const control = new GameSession(
      configForHitGap('catchup-trajectory', 20, { offscreenCatchUpRatio: 0 }),
    );
    session.step();
    control.step();
    control.drainEvents();
    let previous = session.getSnapshot();
    const initial = catchUpState(previous);
    const planned = initial.plannedDistance;
    expect(planned).toBeCloseTo(10, 9);
    let previousGap = previous.chaseDistance;
    let previousExtra = 0;
    let previousSnailX = previous.snail.x;

    for (let k = 1; k <= DEFAULT_DURATION_STEPS; k += 1) {
      session.step();
      control.step();
      control.drainEvents();
      const snapshot = session.getSnapshot();
      const controlSnapshot = control.getSnapshot();
      const state = catchUpState(snapshot);
      const expectedApplied = planned * smoothstep(k / DEFAULT_DURATION_STEPS);
      const extra = snapshot.snail.x - controlSnapshot.snail.x;

      expect(state.elapsedSteps).toBe(k);
      expect(state.durationSteps).toBe(DEFAULT_DURATION_STEPS);
      expect(state.progress).toBeCloseTo(k / DEFAULT_DURATION_STEPS, 12);
      expect(state.appliedDistance).toBeCloseTo(expectedApplied, 9);
      expect(extra).toBeCloseTo(expectedApplied, 9);
      expect(state.appliedDistance).toBeGreaterThan(previousExtra);
      expect(extra).toBeGreaterThan(previousExtra);
      expect(snapshot.snail.x).toBeGreaterThan(previousSnailX);
      expect(snapshot.chaseDistance).toBeLessThan(previousGap);
      expect(state.active).toBe(k < DEFAULT_DURATION_STEPS);
      if (k < DEFAULT_DURATION_STEPS) {
        expect(state.progress).toBeLessThan(1);
      } else {
        expect(state.progress).toBe(1);
        expect(state.appliedDistance).toBeCloseTo(planned, 9);
      }

      // Ordinary movement is untouched: player, recovery, score and snail
      // speed/slow/knockback match the ratio-0 control; only x has extra move.
      expect(snapshot.player).toEqual(controlSnapshot.player);
      expect(snapshot.distance).toBe(controlSnapshot.distance);
      expect(snapshot.score).toBe(controlSnapshot.score);
      expect(snapshot.snail.speed).toBe(controlSnapshot.snail.speed);
      expect(snapshot.snail.slowRemainingSteps).toBe(
        controlSnapshot.snail.slowRemainingSteps,
      );
      expect(snapshot.snail.knockbackLastHitStep).toBe(
        controlSnapshot.snail.knockbackLastHitStep,
      );
      expect(snapshot.snail.growthCount).toBe(controlSnapshot.snail.growthCount);
      expect(snapshot.snail.graceBands).toEqual(controlSnapshot.snail.graceBands);
      expect(snapshot.snail.hitbox.width).toBe(controlSnapshot.snail.hitbox.width);
      expect(snapshot.snail.hitbox.right - snapshot.snail.hitbox.left).toBeCloseTo(
        snapshot.snail.hitbox.width,
        12,
      );
      expect(snapshot.snail.hitbox.left + snapshot.snail.hitbox.width / 2).toBeCloseTo(
        snapshot.snail.x,
        12,
      );

      previous = snapshot;
      previousGap = snapshot.chaseDistance;
      previousExtra = extra;
      previousSnailX = snapshot.snail.x;
    }
    expect(catchUpState(previous).active).toBe(false);
    expect(catchUpState(previous).elapsedSteps).toBe(DEFAULT_DURATION_STEPS);
    expect(previous.chaseDistance).toBeGreaterThan(DEFAULT_MIN_CHASE);

    // The step after the completion frame returns to no animation and the
    // same position as ordinary movement alone.
    session.step();
    control.step();
    control.drainEvents();
    const after = session.getSnapshot();
    const controlAfter = control.getSnapshot();
    expect(after.snail.catchUp).toBeNull();
    expect(after.snail.x).toBeCloseTo(controlAfter.snail.x + planned, 12);
    expect(after.chaseDistance).toBeCloseTo(
      controlAfter.chaseDistance - planned,
      12,
    );
  });

  it('保底 6.4 m 钳制额外追赶位移：普通追击仍照常，动画永不靠额外位移突破保底', () => {
    const cases = [
      { gap: 10, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 6.4 },
      { gap: 13, ratio: 0.5, min: DEFAULT_MIN_CHASE, target: 6.5 },
      { gap: 20, ratio: 1, min: DEFAULT_MIN_CHASE, target: 6.4 },
    ] as const;
    for (const scenario of cases) {
      const session = new GameSession(
        configForHitGap(`catchup-floor-${scenario.gap}-${scenario.ratio}`, scenario.gap, {
          offscreenCatchUpRatio: scenario.ratio,
          offscreenCatchUpMinChaseDistance: scenario.min,
        }),
      );
      const control = new GameSession(
        configForHitGap(`catchup-floor-${scenario.gap}-${scenario.ratio}`, scenario.gap, {
          offscreenCatchUpRatio: 0,
          offscreenCatchUpMinChaseDistance: scenario.min,
        }),
      );
      session.step();
      control.step();
      control.drainEvents();
      const start = catchUpState(session.getSnapshot());
      const planned = start.plannedDistance;
      expect(start.targetChaseDistance).toBeCloseTo(scenario.target, 9);
      expect(planned).toBeCloseTo(scenario.gap - scenario.target, 9);
      let completed: CatchUpState | null = null;
      for (let k = 1; k <= DEFAULT_DURATION_STEPS; k += 1) {
        session.step();
        control.step();
        control.drainEvents();
        const snapshot = session.getSnapshot();
        const controlSnapshot = control.getSnapshot();
        const state = catchUpState(snapshot);
        const extra = snapshot.snail.x - controlSnapshot.snail.x;
        expect(extra).toBeCloseTo(state.appliedDistance, 9);
        expect(extra).toBeLessThanOrEqual(planned + 1e-9);
        expect(extra).toBeLessThanOrEqual(
          Math.max(0, controlSnapshot.chaseDistance - scenario.min) + 1e-9,
        );
        if (controlSnapshot.chaseDistance >= scenario.min - 1e-12) {
          expect(snapshot.chaseDistance).toBeGreaterThanOrEqual(scenario.min - 1e-9);
        }
        // The floor never touches ordinary player recovery or normal chase.
        expect(snapshot.player).toEqual(controlSnapshot.player);
        expect(snapshot.snail.speed).toBe(controlSnapshot.snail.speed);
        if (k === DEFAULT_DURATION_STEPS) {
          completed = state;
        }
      }
      expect(completed).not.toBeNull();
      expect(completed!.active).toBe(false);
      expect(completed!.progress).toBe(1);
      expect(completed!.appliedDistance).toBeLessThan(planned - 1e-6);
      const final = session.getSnapshot();
      expect(final.chaseDistance).toBeCloseTo(scenario.min, 9);
      expect(final.snail.x).toBeCloseTo(
        control.getSnapshot().snail.x + completed!.appliedDistance,
        9,
      );
    }
  });

  it('时长可覆写：0.25 s 即 15 个固定步，完成事件与快照进度一致', () => {
    const session = new GameSession(
      configForHitGap('catchup-short-duration', 20, {
        offscreenCatchUpDurationSeconds: 0.25,
      }),
    );
    session.step();
    const events = session.drainEvents();
    const catchUp = only(events, 'snailCatchUpApplied')[0]!;
    expect(catchUp.durationSteps).toBe(15);
    const start = catchUpState(session.getSnapshot());
    expect(start.durationSteps).toBe(15);
    expect(start.progress).toBe(0);
    for (let k = 1; k <= 15; k += 1) {
      session.step();
      const state = catchUpState(session.getSnapshot());
      expect(state.elapsedSteps).toBe(k);
      expect(state.progress).toBeCloseTo(k / 15, 12);
      expect(state.durationSteps).toBe(15);
      expect(state.active).toBe(k < 15);
    }
    expect(catchUpState(session.getSnapshot()).appliedDistance).toBeCloseTo(
      start.plannedDistance,
      9,
    );
    session.step();
    expect(session.getSnapshot().snail.catchUp).toBeNull();
  });

  it('完全离屏边界、屏内/部分可见、屏内成长 AABB、ratio 0 与保底已到均不误触发', () => {
    // Same boundary as the existing fullyOffscreenLeft semantics: the closed
    // AABB's right edge exactly on the camera's left edge qualifies.
    const halfWidth =
      (gameData.world.height *
        gameData.snail.initialHeightRatio *
        gameData.snail.widthToHeight) /
      2;
    const boundaryChase =
      gameData.world.width * gameData.camera.playerScreenRatio +
      halfWidth +
      (gameData.tiers[0]!.snailSpeed - gameData.tiers[0]!.playerSpeed) * dt;
    for (const offset of [-0.001, 0, 0.001]) {
      const configFor = (ratio: number): GameSessionConfig => ({
        templateSequence: [firstStepHitTemplate('boundary-hit')],
        initialDistance: 10,
        initialChaseDistance: boundaryChase + offset,
        offscreenCatchUpRatio: ratio,
      });
      const control = new GameSession(configFor(0));
      control.step();
      control.drainEvents();
      const controlSnapshot = control.getSnapshot();
      if (offset === 0) {
        expect(controlSnapshot.snail.offscreenLeftGap).toBeCloseTo(0, 9);
      }
      const session = new GameSession(configFor(0.5));
      session.step();
      const events = session.drainEvents();
      expect(only(events, 'obstacleHit')).toHaveLength(1);
      expect(only(events, 'snailCatchUpApplied')).toHaveLength(
        controlSnapshot.snail.fullyOffscreenLeft ? 1 : 0,
      );
      if (controlSnapshot.snail.fullyOffscreenLeft) {
        expect(catchUpState(session.getSnapshot()).active).toBe(true);
      } else {
        expect(session.getSnapshot().snail.catchUp).toBeNull();
      }
    }

    // On-screen and partially visible snail: no event, no animation, only
    // the normal snailSpeed movement.
    for (const initialChaseDistance of [3.0, 6.0]) {
      const session = new GameSession({
        templateSequence: [firstStepHitTemplate('onscreen-hit')],
        initialDistance: 10,
        initialChaseDistance,
      });
      const before = session.getSnapshot();
      expect(before.snail.fullyOffscreenLeft).toBe(false);
      session.step();
      const snapshot = session.getSnapshot();
      expect(session.drainEvents().map((event) => event.type)).toEqual(['obstacleHit']);
      expect(snapshot.snail.catchUp).toBeNull();
      expect(snapshot.snail.x).toBeCloseTo(
        before.snail.x + before.snail.speed * dt,
        12,
      );
      expect(snapshot.chaseDistance).toBeCloseTo(
        before.chaseDistance + (before.player.speed - before.snail.speed) * dt,
        12,
      );
    }

    // Floor >= gap at settlement: target would be >= gapBefore, so nothing starts.
    const alreadyAtFloor = new GameSession(
      configForHitGap('catchup-floor-reached', 6.95, {
        offscreenCatchUpMinChaseDistance: 7.5,
      }),
    );
    alreadyAtFloor.step();
    expect(alreadyAtFloor.drainEvents().map((event) => event.type)).toEqual([
      'obstacleHit',
    ]);
    expect(alreadyAtFloor.getSnapshot().snail.catchUp).toBeNull();
    for (let k = 0; k < 10; k += 1) {
      alreadyAtFloor.step();
      expect(alreadyAtFloor.getSnapshot().snail.catchUp).toBeNull();
      alreadyAtFloor.drainEvents();
    }

    // ratio 0: no event and no animation.
    const zeroRatio = new GameSession(
      configForHitGap('catchup-zero-ratio', 20, { offscreenCatchUpRatio: 0 }),
    );
    zeroRatio.step();
    expect(zeroRatio.drainEvents().map((event) => event.type)).toEqual(['obstacleHit']);
    expect(zeroRatio.getSnapshot().snail.catchUp).toBeNull();
  });

  it('成长后的更宽 AABB 仍决定是否整只离屏；只是小体型离屏不算', () => {
    const template: TrackTemplate = {
      id: 'grown-boundary-hit',
      tier: 1,
      lengthMeters: 2000,
      safeEntranceMeters: 0,
      safeExitMeters: 0,
      obstacles: [low('grown-boundary-low', 10, 0.2)],
      items: [slowItemForStep('grown-boundary-item', 72)],
    };
    const configFor = (ratio: number, initialChaseDistance: number): GameSessionConfig => ({
      templateSequence: [template],
      initialChaseDistance,
      offscreenCatchUpRatio: ratio,
    });
    const control = new GameSession(configFor(0, 6.2));
    const controlEvents = advance(control, 73);
    expect(only(controlEvents, 'obstacleHit')).toHaveLength(1);
    expect(only(controlEvents, 'snailGrew')).toHaveLength(1);
    const controlSnapshot = control.getSnapshot();
    expect(controlSnapshot.snail.growthCount).toBe(1);
    expect(controlSnapshot.snail.fullyOffscreenLeft).toBe(false);
    expect(controlSnapshot.snail.offscreenLeftGap).toBeLessThan(0);

    const session = new GameSession(configFor(0.5, 6.2));
    const events = advance(session, 73);
    expect(only(events, 'obstacleHit')).toHaveLength(1);
    expect(only(events, 'snailCatchUpApplied')).toHaveLength(0);
    expect(session.getSnapshot().snail.catchUp).toBeNull();
    expect(session.getSnapshot().snail.x).toBeCloseTo(controlSnapshot.snail.x, 9);

    const beyond = new GameSession(configFor(0.5, 6.25));
    const beyondEvents = advance(beyond, 73);
    expect(only(beyondEvents, 'obstacleHit')).toHaveLength(1);
    expect(only(beyondEvents, 'snailCatchUpApplied')).toHaveLength(1);
    expect(catchUpState(beyond.getSnapshot()).active).toBe(true);
    expect(beyond.getSnapshot().snail.x).toBeCloseTo(
      controlSnapshot.snail.x - (6.25 - 6.2),
      9,
    );
  });
});

describe('离屏追赶动画：多次触发累计、重定与状态兼容', () => {
  it('同一步两次减速且保底未到：各自保留权益，第二次按 projected gap 计算，不双算不越界', () => {
    const template = templateWithObstacles('catchup-same-step-far', [
      low('same-step-far-1', 10, 0.2),
      low('same-step-far-2', 10.05, 0.2),
    ]);
    const gapAtHit = 50;
    const make = (ratio: number): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialDistance: 10,
        initialChaseDistance: gapAtHit - dt,
        offscreenCatchUpRatio: ratio,
      });
    const session = make(0.5);
    const control = make(0);
    session.step();
    control.step();
    control.drainEvents();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
      'obstacleHit',
      'fullStallTriggered',
      'snailCatchUpApplied',
    ]);
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(catchUps).toHaveLength(2);
    expect(catchUps[0]).toMatchObject({
      step: 1,
      source: 'obstacleHit',
      obstacleId: 'same-step-far-1',
      obstacleKind: 'low',
      ratio: 0.5,
      durationSteps: DEFAULT_DURATION_STEPS,
      minChaseDistance: DEFAULT_MIN_CHASE,
    });
    expect(catchUps[1]).toMatchObject({
      step: 1,
      source: 'obstacleHit',
      obstacleId: 'same-step-far-2',
      obstacleKind: 'low',
      ratio: 0.5,
      durationSteps: DEFAULT_DURATION_STEPS,
      minChaseDistance: DEFAULT_MIN_CHASE,
    });
    expect(catchUps[0]!.chaseDistanceBefore).toBeCloseTo(gapAtHit, 9);
    expect(catchUps[0]!.projectedChaseDistanceBefore).toBeCloseTo(gapAtHit, 9);
    expect(catchUps[0]!.targetChaseDistance).toBeCloseTo(25, 9);
    expect(catchUps[0]!.plannedDistanceClosed).toBeCloseTo(25, 9);
    expect(catchUps[0]!.totalPendingDistance).toBeCloseTo(25, 9);
    expect(catchUps[1]!.chaseDistanceBefore).toBeCloseTo(gapAtHit, 9);
    expect(catchUps[1]!.projectedChaseDistanceBefore).toBeCloseTo(25, 9);
    expect(catchUps[1]!.targetChaseDistance).toBeCloseTo(12.5, 9);
    expect(catchUps[1]!.plannedDistanceClosed).toBeCloseTo(12.5, 9);
    expect(catchUps[1]!.totalPendingDistance).toBeCloseTo(37.5, 9);
    expect(catchUps[1]!.snailXBefore).toBeCloseTo(catchUps[0]!.snailXBefore, 12);
    expect(catchUps[1]!.snailXTarget).toBeCloseTo(
      catchUps[1]!.snailXBefore + 37.5,
      9,
    );
    const start = catchUpState(session.getSnapshot());
    expect(start).toMatchObject({
      active: true,
      elapsedSteps: 0,
      progress: 0,
      appliedDistance: 0,
    });
    expect(start.chaseDistanceAtStart).toBeCloseTo(gapAtHit, 9);
    expect(start.targetChaseDistance).toBeCloseTo(12.5, 9);
    expect(start.plannedDistance).toBeCloseTo(37.5, 9);
    expect(session.getSnapshot().snail.x).toBeCloseTo(
      catchUps[0]!.snailXBefore,
      12,
    );

    for (let k = 1; k <= DEFAULT_DURATION_STEPS; k += 1) {
      session.step();
      control.step();
      control.drainEvents();
      const snapshot = session.getSnapshot();
      const state = catchUpState(snapshot);
      expect(state.progress).toBeCloseTo(k / DEFAULT_DURATION_STEPS, 12);
      expect(state.appliedDistance).toBeCloseTo(
        37.5 * smoothstep(k / DEFAULT_DURATION_STEPS),
        8,
      );
    }
    const completed = catchUpState(session.getSnapshot());
    expect(completed.active).toBe(false);
    expect(completed.appliedDistance).toBeCloseTo(
      catchUps[0]!.plannedDistanceClosed + catchUps[1]!.plannedDistanceClosed,
      8,
    );
    const final = session.getSnapshot();
    const controlFinal = control.getSnapshot();
    expect(final.chaseDistance).toBeGreaterThan(DEFAULT_MIN_CHASE);
    expect(final.snail.x - controlFinal.snail.x).toBeCloseTo(
      catchUps[0]!.plannedDistanceClosed + catchUps[1]!.plannedDistanceClosed,
      8,
    );
    session.step();
    expect(session.getSnapshot().snail.catchUp).toBeNull();
  });

  it('同一步两次减速但首次已到保底：第二次无可追额外位移，不重复发事件，启动步仍不瞬移', () => {
    const template = templateWithObstacles('catchup-same-step-at-floor', [
      low('same-step-floor-1', 10, 0.2),
      low('same-step-floor-2', 10.05, 0.2),
    ]);
    const gapAtHit = 10;
    const session = new GameSession({
      templateSequence: [template],
      initialDistance: 10,
      initialChaseDistance: gapAtHit - dt,
    });
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
      'obstacleHit',
      'fullStallTriggered',
    ]);
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(catchUps).toHaveLength(1);
    expect(catchUps[0]).toMatchObject({
      step: 1,
      obstacleId: 'same-step-floor-1',
      obstacleKind: 'low',
      ratio: 0.5,
      durationSteps: DEFAULT_DURATION_STEPS,
      minChaseDistance: DEFAULT_MIN_CHASE,
    });
    expect(catchUps[0]!.chaseDistanceBefore).toBeCloseTo(10, 9);
    expect(catchUps[0]!.targetChaseDistance).toBeCloseTo(6.4, 9);
    expect(catchUps[0]!.plannedDistanceClosed).toBeCloseTo(3.6, 9);
    expect(catchUps[0]!.totalPendingDistance).toBeCloseTo(3.6, 9);
    // The second hit is not lost: its projected gap is already at the floor,
    // so it has no additional entitlement and starts no new animation.
    expect(snapshot.snail.fullyOffscreenLeft).toBe(true);
    expect(snapshot.snail.x).toBeCloseTo(catchUps[0]!.snailXBefore, 12);
    expect(snapshot.chaseDistance).toBeCloseTo(10, 9);
    expect(catchUpState(snapshot).plannedDistance).toBeCloseTo(3.6, 9);
    expect(snapshot.player.speed).toBe(0);
    expect(snapshot.player.fullStallUsedThisRecovery).toBe(true);
    expect(only(events, 'fullStallTriggered')).toHaveLength(1);
  });

  it('动画中途再次减速：保留原剩余量，再从当前实际位置重定 smoothstep，最终不吞权益不越保底', () => {
    const template = templateWithObstacles('catchup-retarget', [
      low('retarget-1', 10, 0.2),
      low('retarget-2', 11.25, 0.2),
    ]);
    const gapAtHit = 50;
    const make = (ratio: number): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialDistance: 10,
        initialChaseDistance: gapAtHit - dt,
        offscreenCatchUpRatio: ratio,
      });
    const session = make(0.5);
    const control = make(0);
    session.step();
    control.step();
    control.drainEvents();
    const firstEvents = session.drainEvents();
    const first = only(firstEvents, 'snailCatchUpApplied')[0]!;
    expect(first).toMatchObject({ step: 1, obstacleId: 'retarget-1', ratio: 0.5 });
    expect(first.targetChaseDistance).toBeCloseTo(25, 9);
    expect(first.plannedDistanceClosed).toBeCloseTo(25, 9);

    // Steps 2..11 advance the first animation by 10 frames; the second hit is
    // on step 12 (11th animation frame happens in stage 2 before the hit).
    const beforeRetargetEvents: GameEvent[] = [];
    for (let step = 2; step <= 11; step += 1) {
      session.step();
      control.step();
      control.drainEvents();
      beforeRetargetEvents.push(...session.drainEvents());
    }
    expect(only(beforeRetargetEvents, 'obstacleHit')).toHaveLength(0);
    const beforeRetarget = session.getSnapshot();
    const priorState = catchUpState(beforeRetarget);
    expect(priorState.elapsedSteps).toBe(10);
    expect(priorState.progress).toBeCloseTo(10 / 30, 12);
    expect(priorState.appliedDistance).toBeCloseTo(25 * smoothstep(10 / 30), 9);
    const appliedBeforeReset = 25 * smoothstep(11 / 30);

    session.step();
    control.step();
    const retargetEvents = [...control.drainEvents(), ...session.drainEvents()];
    const retargetHit = only(retargetEvents, 'obstacleHit').find(
      (event) => event.obstacleId === 'retarget-2',
    );
    expect(retargetHit).toMatchObject({ step: 12 });
    const second = only(retargetEvents, 'snailCatchUpApplied')[0]!;
    expect(second).toMatchObject({
      step: 12,
      obstacleId: 'retarget-2',
      ratio: 0.5,
      durationSteps: DEFAULT_DURATION_STEPS,
      minChaseDistance: DEFAULT_MIN_CHASE,
    });
    const controlGapAt12 = control.getSnapshot().chaseDistance;
    const normalGap = controlGapAt12;
    const actualGapBefore = normalGap - appliedBeforeReset;
    const projected = normalGap - 25;
    const target = Math.max(DEFAULT_MIN_CHASE, projected * 0.5);
    const plannedSecond = projected - target;
    const pendingRemaining = 25 - appliedBeforeReset;
    expect(second.chaseDistanceBefore).toBeCloseTo(actualGapBefore, 8);
    expect(second.projectedChaseDistanceBefore).toBeCloseTo(projected, 8);
    expect(second.targetChaseDistance).toBeCloseTo(target, 8);
    expect(second.plannedDistanceClosed).toBeCloseTo(plannedSecond, 8);
    expect(second.totalPendingDistance).toBeCloseTo(
      pendingRemaining + plannedSecond,
      8,
    );
    const resetState = catchUpState(session.getSnapshot());
    expect(resetState).toMatchObject({ active: true, elapsedSteps: 0, progress: 0 });
    expect(resetState.chaseDistanceAtStart).toBeCloseTo(actualGapBefore, 8);
    expect(resetState.targetChaseDistance).toBeCloseTo(target, 8);
    expect(resetState.plannedDistance).toBeCloseTo(
      pendingRemaining + plannedSecond,
      8,
    );
    expect(resetState.appliedDistance).toBe(0);
    expect(session.getSnapshot().snail.x).toBeCloseTo(
      control.getSnapshot().snail.x + appliedBeforeReset,
      8,
    );

    for (let k = 1; k <= DEFAULT_DURATION_STEPS; k += 1) {
      session.step();
      control.step();
      control.drainEvents();
      const state = catchUpState(session.getSnapshot());
      expect(state.progress).toBeCloseTo(k / DEFAULT_DURATION_STEPS, 12);
      expect(state.appliedDistance).toBeCloseTo(
        resetState.plannedDistance * smoothstep(k / DEFAULT_DURATION_STEPS),
        8,
      );
    }
    const completed = catchUpState(session.getSnapshot());
    expect(completed.active).toBe(false);
    expect(completed.appliedDistance).toBeCloseTo(resetState.plannedDistance, 8);
    const final = session.getSnapshot();
    const controlFinal = control.getSnapshot();
    expect(final.chaseDistance).toBeGreaterThan(DEFAULT_MIN_CHASE);
    expect(final.snail.x - controlFinal.snail.x).toBeCloseTo(
      first.plannedDistanceClosed + second.plannedDistanceClosed,
      8,
    );
  });

  it('普通、全失速、后续 2→1 都各启动一次；1→1 不触发；完成后的额外位移等于计划之和，1→1 无事件', () => {
    const template = templateWithObstacles('catchup-hit-chain', [
      low('chain-1', 10, 0.2),
      low('chain-2', 12, 0.02),
      low('chain-3', 12.31, 0.005),
      low('chain-4', 12.32, 0.005),
    ]);
    const make = (ratio: number): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialChaseDistance: 1000,
        offscreenCatchUpRatio: ratio,
      });
    const session = make(0.5);
    const control = make(0);
    const events: GameEvent[] = [];
    let at110: GameSnapshot | null = null;
    for (let step = 1; step <= 141; step += 1) {
      session.step();
      control.step();
      control.drainEvents();
      events.push(...session.drainEvents());
      if (step === 110) {
        at110 = session.getSnapshot();
      }
    }
    const hits = only(events, 'obstacleHit');
    expect(hits.map((event) => [event.step, event.obstacleId])).toEqual([
      [73, 'chain-1'],
      [95, 'chain-2'],
      [110, 'chain-3'],
      [110, 'chain-4'],
    ]);
    expect(hits[0]).toMatchObject({ speedBefore: 8.0, speedAfter: 4.0 });
    expect(hits[1]!.speedAfter).toBe(0);
    expect(hits[2]!.speedBefore).toBeCloseTo(2.0, 9);
    expect(hits[2]!.speedAfter).toBe(1.0);
    expect(hits[3]!.speedBefore).toBe(1.0);
    expect(hits[3]!.speedAfter).toBe(1.0);
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(catchUps.map((event) => [event.step, event.obstacleId, event.source])).toEqual([
      [73, 'chain-1', 'obstacleHit'],
      [95, 'chain-2', 'obstacleHit'],
      [110, 'chain-3', 'obstacleHit'],
    ]);
    expect(catchUps.every((event) => event.durationSteps === DEFAULT_DURATION_STEPS)).toBe(
      true,
    );
    expect(catchUps.every((event) => event.plannedDistanceClosed > 0)).toBe(true);
    expect(catchUps.every((event) => event.targetChaseDistance < event.chaseDistanceBefore)).toBe(
      true,
    );
    const step95 = events.filter((event) => event.step === 95).map((event) => event.type);
    expect(step95).toEqual(['obstacleHit', 'fullStallTriggered', 'snailCatchUpApplied']);
    const step110 = events.filter((event) => event.step === 110).map((event) => event.type);
    expect(step110).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
      'obstacleHit',
    ]);
    expect(only(events.filter((event) => event.step === 110), 'snailCatchUpApplied')).toHaveLength(
      1,
    );
    expect(at110).not.toBeNull();
    expect(at110!.player).toMatchObject({
      speed: 1.0,
      recovering: true,
      fullStallUsedThisRecovery: true,
    });
    const resetAt110 = catchUpState(at110!);
    expect(resetAt110).toMatchObject({ active: true, elapsedSteps: 0, progress: 0 });
    expect(resetAt110.targetChaseDistance).toBeCloseTo(catchUps[2]!.targetChaseDistance, 9);
    expect(resetAt110.plannedDistance).toBeCloseTo(catchUps[2]!.totalPendingDistance, 9);
    const final = session.getSnapshot();
    const controlFinal = control.getSnapshot();
    expect(final.phase).toBe('running');
    expect(final.snail.speed).toBe(7.0);
    expect(final.snail.slowRemainingSteps).toBe(0);
    expect(final.snail.knockbackLastHitStep).toBeNull();
    expect(final.snail.knockbackLastDistance).toBe(0);
    expect(final.snail.growthCount).toBe(0);
    expect(final.snail.graceBands).toEqual([]);
    expect(final.score).toBe(Math.floor(final.distance));
    expect(final.snail.catchUp).toBeNull();
    const entitlement = catchUps.reduce((sum, event) => sum + event.plannedDistanceClosed, 0);
    expect(entitlement).toBeGreaterThan(0);
    expect(final.snail.x - controlFinal.snail.x).toBeCloseTo(entitlement, 8);
    expect(final.chaseDistance).toBeCloseTo(
      controlFinal.chaseDistance - entitlement,
      8,
    );
    expect(final.chaseDistance).toBeGreaterThan(DEFAULT_MIN_CHASE);
  });

  it('掉入深坑的实际减速同样启动动画：source 为 pitFell、kind 为 pit', () => {
    const template = templateWithObstacles('catchup-pit', [
      { id: 'catchup-pit-1', kind: 'pit', x: 10, width: 2.0 },
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 1000,
    });
    const events = advance(session, 73);
    const hitSnapshot = session.getSnapshot();
    events.push(...advance(session, 7));
    const fell = only(events, 'pitFell');
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(fell).toHaveLength(1);
    expect(fell[0]).toMatchObject({
      step: 73,
      obstacleId: 'catchup-pit-1',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(catchUps).toHaveLength(1);
    expect(catchUps[0]).toMatchObject({
      step: 73,
      source: 'pitFell',
      obstacleId: 'catchup-pit-1',
      obstacleKind: 'pit',
      templateId: 'catchup-pit',
      templateIndex: 0,
      ratio: 0.5,
      durationSteps: DEFAULT_DURATION_STEPS,
      minChaseDistance: DEFAULT_MIN_CHASE,
    });
    expect(catchUps[0]!.targetChaseDistance).toBeCloseTo(
      Math.max(DEFAULT_MIN_CHASE, catchUps[0]!.chaseDistanceBefore * 0.5),
      8,
    );
    expect(catchUps[0]!.plannedDistanceClosed).toBeCloseTo(
      catchUps[0]!.chaseDistanceBefore - catchUps[0]!.targetChaseDistance,
      8,
    );
    expect(catchUps[0]!.snailXBefore).toBeCloseTo(hitSnapshot.snail.x, 9);
    expect(catchUps[0]!.snailXBefore).toBeCloseTo(
      1000 * -1 + 73 * 7 * dt,
      8,
    );
    expect(hitSnapshot.snail.catchUp).toMatchObject({
      active: true,
      elapsedSteps: 0,
      progress: 0,
    });
    expect(hitSnapshot.snail.x).toBeCloseTo(catchUps[0]!.snailXBefore, 12);
    expect(events.map((event) => event.type).slice(0, 2)).toEqual([
      'pitFell',
      'snailCatchUpApplied',
    ]);
    expect(only(events, 'fullStallTriggered')).toHaveLength(0);
    expect(session.getSnapshot().snail.catchUp).toMatchObject({
      active: true,
      elapsedSteps: 7,
    });
  });

  it('减速/击退道具与成长不是受击减速：不触发离屏追赶，也不产生动画或新事件', () => {
    const template = templateWithItems('catchup-items-no-hit', [
      slowItemForStep('catchup-slow', 2),
      knockbackItemForStep('catchup-knockback', 10),
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 1000,
    });
    const events = advance(session, 40);
    expect(only(events, 'itemAutoHit')).toHaveLength(2);
    expect(only(events, 'slowStarted')).toHaveLength(1);
    expect(only(events, 'knockbackApplied')).toHaveLength(1);
    expect(only(events, 'snailGrew')).toHaveLength(2);
    expect(only(events, 'obstacleHit')).toHaveLength(0);
    expect(only(events, 'pitFell')).toHaveLength(0);
    expect(only(events, 'snailCatchUpApplied')).toHaveLength(0);
    const snapshot = session.getSnapshot();
    expect(snapshot.snail.x).toBeLessThan(-900);
    expect(snapshot.chaseDistance).toBeGreaterThan(900);
    expect(snapshot.snail.slowRemainingSteps).toBeGreaterThan(0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(10);
    expect(snapshot.snail.catchUp).toBeNull();
  });

  it('击退发生在动画中时普通击退仍完整叠加，动画剩余量继续推进且不退回击退效果', () => {
    const template: TrackTemplate = {
      id: 'catchup-with-knockback',
      tier: 1,
      lengthMeters: 2000,
      safeEntranceMeters: 0,
      safeExitMeters: 0,
      obstacles: [low('catchup-kb-low', 10, 0.2)],
      items: [knockbackItem('catchup-kb-item', 10.8)],
    };
    const make = (ratio: number): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialDistance: 10,
        initialChaseDistance: 50 - dt,
        offscreenCatchUpRatio: ratio,
      });
    const session = make(0.5);
    const control = make(0);
    const events: GameEvent[] = [];
    for (let step = 1; step <= 5; step += 1) {
      session.step();
      control.step();
      control.drainEvents();
      events.push(...session.drainEvents());
    }
    const beforeKnockback = session.getSnapshot();
    const stateBefore = catchUpState(beforeKnockback);
    expect(stateBefore.active).toBe(true);
    expect(stateBefore.elapsedSteps).toBe(4);
    expect(only(events, 'snailCatchUpApplied')).toHaveLength(1);
    session.step();
    control.step();
    control.drainEvents();
    const knockbackEvents = session.drainEvents();
    expect(knockbackEvents.map((event) => event.type)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);
    const knockback = only(knockbackEvents, 'knockbackApplied')[0]!;
    expect(knockback.distance).toBe(4.0);
    const knockbackStep = session.getSnapshot();
    const controlKnockback = control.getSnapshot();
    // Knockback moves both by the same full distance; the animation does not
    // reset or cancel the item and the actual snapshot still shows the push.
    expect(knockbackStep.snail.knockbackLastDistance).toBe(4.0);
    expect(knockbackStep.snail.knockbackLastHitStep).toBe(6);
    expect(knockbackStep.snail.growthCount).toBe(1);
    expect(knockbackStep.snail.slowRemainingSteps).toBe(0);
    const plannedDistance = stateBefore.plannedDistance;
    expect(catchUpState(knockbackStep).appliedDistance).toBeCloseTo(
      plannedDistance * smoothstep(5 / DEFAULT_DURATION_STEPS),
      8,
    );
    expect(knockbackStep.snail.x).toBeCloseTo(
      controlKnockback.snail.x +
        catchUpState(knockbackStep).appliedDistance,
      9,
    );
    // Continue until the 30-frame animation completes: total extra delivery
    // still equals the originally planned catch-up distance.
    let completed: CatchUpState | null = null;
    for (let k = 1; k <= DEFAULT_DURATION_STEPS; k += 1) {
      session.step();
      control.step();
      control.drainEvents();
      session.drainEvents();
      const state = session.getSnapshot().snail.catchUp;
      if (state !== null && state.active === false) {
        completed = state;
      }
    }
    expect(completed).not.toBeNull();
    const final = session.getSnapshot();
    const controlFinal = control.getSnapshot();
    expect(final.snail.catchUp).toBeNull();
    expect(controlFinal.snail.knockbackLastDistance).toBe(4.0);
    expect(final.snail.knockbackLastDistance).toBe(4.0);
    expect(final.snail.growthCount).toBe(controlFinal.snail.growthCount);
    expect(
      final.snail.graceBands.map(
        ({ id, createdStep, remainingSteps, expired, fromHeightRatio, toHeightRatio }) => ({
          id,
          createdStep,
          remainingSteps,
          expired,
          fromHeightRatio,
          toHeightRatio,
        }),
      ),
    ).toEqual(
      controlFinal.snail.graceBands.map(
        ({ id, createdStep, remainingSteps, expired, fromHeightRatio, toHeightRatio }) => ({
          id,
          createdStep,
          remainingSteps,
          expired,
          fromHeightRatio,
          toHeightRatio,
        }),
      ),
    );
    expect(final.snail.x - controlFinal.snail.x).toBeCloseTo(
      completed!.appliedDistance,
      8,
    );
    expect(final.snail.x).toBeGreaterThan(controlFinal.snail.x);
  });

  it('被追上时冻结：已 caught 后动画步数/位置/事件不再推进', () => {
    const session = new GameSession(
      configForHitGap('catchup-caught-freeze', 6.95, {
        offscreenCatchUpMinChaseDistance: 0,
        offscreenCatchUpRatio: 1,
      }),
    );
    session.step();
    expect(session.drainEvents().map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
    ]);
    let caughtAt = -1;
    for (let step = 2; step <= 60; step += 1) {
      session.step();
      const events = session.drainEvents();
      if (events.some((event) => event.type === 'caught')) {
        caughtAt = step;
        break;
      }
    }
    expect(caughtAt).toBeGreaterThan(1);
    const frozen = session.getSnapshot();
    expect(frozen.phase).toBe('caught');
    expect(frozen.endReason).toBe('caught');
    const state = catchUpState(frozen);
    expect(state.active).toBe(true);
    expect(state.elapsedSteps).toBeGreaterThan(0);
    expect(state.elapsedSteps).toBeLessThan(DEFAULT_DURATION_STEPS);
    expect(state.progress).toBeGreaterThan(0);
    expect(state.progress).toBeLessThan(1);
    session.pressJump();
    session.pressCrouch();
    for (let i = 0; i < 5; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });

  it('同种子同输入逐步快照与事件一致（含动画重定与完成）', () => {
    const template = firstStepHitTemplate('catchup-deterministic');
    const make = (): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialDistance: 10,
        initialChaseDistance: 20 - dt,
      });
    const first = make();
    const second = make();
    for (let step = 1; step <= 40; step += 1) {
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      expect(second.drainEvents()).toEqual(first.drainEvents());
    }
  });
});
