import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ItemData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GameSessionConfig, GameSnapshot } from '../src/game/session';
import { slowItemForStep } from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';

/**
 * Offscreen catch-up: a hit that really lowers the player's speed and lands
 * while the whole snail AABB is left of the camera lets the snail instantly
 * close the configured share (default 50%) of the current centre-to-centre
 * chase distance. Nothing else about the hit or snail changes.
 */

const dt = gameData.simulation.fixedStepSeconds;

function only<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Extract<GameEvent, { type: T }>[] {
  return events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
}

function advance(session: GameSession, steps: number, beforeStep?: (nextStep: number) => void): GameEvent[] {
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

function expectCatchUpArithmetic(
  event: Extract<GameEvent, { type: 'snailCatchUpApplied' }>,
  snapshot: GameSnapshot,
): void {
  expect(event.chaseDistanceBefore).toBeGreaterThan(0);
  expect(event.ratio).toBeGreaterThan(0);
  expect(event.ratio).toBeLessThanOrEqual(1);
  expect(event.distanceClosed).toBeCloseTo(event.chaseDistanceBefore * event.ratio, 9);
  expect(event.chaseDistanceAfter).toBeCloseTo(
    event.chaseDistanceBefore - event.distanceClosed,
    9,
  );
  expect(event.snailXAfter).toBeCloseTo(event.snailXBefore + event.distanceClosed, 9);
  expect(event.chaseDistanceBefore).toBeCloseTo(snapshot.player.x - event.snailXBefore, 9);
  expect(event.chaseDistanceAfter).toBeCloseTo(snapshot.chaseDistance, 9);
  expect(event.snailXAfter).toBeCloseTo(snapshot.snail.x, 9);
  expect(event.x).toBe(snapshot.player.x);
  expect(event.y).toBe(snapshot.player.y);
  expect(event.step).toBe(snapshot.step);
}

describe('离屏追赶：触发条件与 50% 精确结算', () => {
  it('默认比例来自 gameData.snail.offscreenCatchUpRatio=0.5：离屏受击后追逐距离与蜗牛位置按 50% 结算', () => {
    expect(gameData.snail.offscreenCatchUpRatio).toBe(0.5);
    const session = new GameSession({
      templateSequence: [firstStepHitTemplate('catchup-default')],
      initialDistance: 10,
      initialChaseDistance: 1000,
    });
    const before = session.getSnapshot();
    expect(before.snail.fullyOffscreenLeft).toBe(true);
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
    ]);
    const [hit, catchUp] = events;
    if (hit?.type !== 'obstacleHit' || catchUp?.type !== 'snailCatchUpApplied') {
      throw new Error('expected obstacleHit followed by snailCatchUpApplied');
    }
    expect(hit).toMatchObject({
      step: 1,
      obstacleId: 'catchup-default-low',
      obstacleKind: 'low',
      templateId: 'catchup-default',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(catchUp).toMatchObject({
      type: 'snailCatchUpApplied',
      step: 1,
      source: 'obstacleHit',
      obstacleId: 'catchup-default-low',
      obstacleKind: 'low',
      templateId: 'catchup-default',
      templateIndex: 0,
      ratio: 0.5,
      x: snapshot.player.x,
      y: snapshot.player.y,
    });
    expect(catchUp.snailXBefore).toBeCloseTo(
      before.snail.x + before.snail.speed * dt,
      9,
    );
    expect(catchUp.chaseDistanceBefore).toBeCloseTo(
      before.chaseDistance + (before.player.speed - before.snail.speed) * dt,
      9,
    );
    expect(catchUp.chaseDistanceAfter).toBeCloseTo(catchUp.chaseDistanceBefore * 0.5, 9);
    expect(catchUp.distanceClosed).toBeCloseTo(catchUp.chaseDistanceBefore * 0.5, 9);
    expect(catchUp.snailXAfter).toBeCloseTo(
      catchUp.snailXBefore + catchUp.chaseDistanceBefore * 0.5,
      9,
    );
    expectCatchUpArithmetic(catchUp, snapshot);
    expect(Object.isFrozen(events)).toBe(true);
    expect(Object.isFrozen(hit)).toBe(true);
    expect(Object.isFrozen(catchUp)).toBe(true);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.snail)).toBe(true);
    expect(Object.isFrozen(snapshot.player)).toBe(true);

    // Ratio 0 is the same run without the catch-up: only the snail position /
    // chase distance change; every other player, snail and scoring state stays
    // byte-for-byte the same as the control.
    const control = new GameSession({
      templateSequence: [firstStepHitTemplate('catchup-default')],
      initialDistance: 10,
      initialChaseDistance: 1000,
      offscreenCatchUpRatio: 0,
    });
    control.step();
    expect(control.drainEvents().map((event) => event.type)).toEqual(['obstacleHit']);
    const controlSnapshot = control.getSnapshot();
    expect(snapshot.player).toEqual(controlSnapshot.player);
    expect(snapshot.snail.speed).toBe(controlSnapshot.snail.speed);
    expect(snapshot.snail.heightRatio).toBe(controlSnapshot.snail.heightRatio);
    expect(snapshot.snail.growthCount).toBe(controlSnapshot.snail.growthCount);
    expect(snapshot.snail.slowRemainingSteps).toBe(controlSnapshot.snail.slowRemainingSteps);
    expect(snapshot.snail.slowRemainingSeconds).toBe(controlSnapshot.snail.slowRemainingSeconds);
    expect(snapshot.snail.knockbackLastHitStep).toBe(
      controlSnapshot.snail.knockbackLastHitStep,
    );
    expect(snapshot.snail.knockbackLastDistance).toBe(
      controlSnapshot.snail.knockbackLastDistance,
    );
    expect(snapshot.snail.nextKnockbackDistance).toBe(
      controlSnapshot.snail.nextKnockbackDistance,
    );
    expect(snapshot.snail.graceBands).toEqual(controlSnapshot.snail.graceBands);
    expect(snapshot.score).toBe(controlSnapshot.score);
    expect(snapshot.distance).toBe(controlSnapshot.distance);
    expect(snapshot.tier).toBe(controlSnapshot.tier);
    expect(snapshot.phase).toBe('running');
  });

  it('比例可由构造配置覆盖为 25%，实际移动严格按该比例结算', () => {
    const session = new GameSession({
      templateSequence: [firstStepHitTemplate('catchup-quarter')],
      initialDistance: 10,
      initialChaseDistance: 1000,
      offscreenCatchUpRatio: 0.25,
    });
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
    ]);
    const catchUp = only(events, 'snailCatchUpApplied')[0]!;
    expect(catchUp.ratio).toBe(0.25);
    expect(catchUp.chaseDistanceAfter).toBeCloseTo(catchUp.chaseDistanceBefore * 0.75, 9);
    expect(catchUp.distanceClosed).toBeCloseTo(catchUp.chaseDistanceBefore * 0.25, 9);
    expectCatchUpArithmetic(catchUp, snapshot);
  });

  it('构造时校验离屏追赶比例：仅接受有限且 0..1 的数', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, -0.01, 1.01]) {
      expect(() => new GameSession({ offscreenCatchUpRatio: value })).toThrow(RangeError);
    }
    for (const value of [0, 0.5, 1]) {
      expect(
        () =>
          new GameSession({
            templateSequence: [firstStepHitTemplate('ratio-valid')],
            offscreenCatchUpRatio: value,
          }),
      ).not.toThrow();
    }
  });

  it('蜗牛完全在屏内或只露一部分时均不触发：snail.x 只按正常的 snailSpeed*dt 前进', () => {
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
      const events = session.drainEvents();
      expect(events.map((event) => event.type)).toEqual(['obstacleHit']);
      expect(snapshot.snail.fullyOffscreenLeft).toBe(false);
      expect(snapshot.snail.x).toBeCloseTo(
        before.snail.x + before.snail.speed * dt,
        12,
      );
      expect(snapshot.chaseDistance).toBeCloseTo(
        before.chaseDistance + (before.player.speed - before.snail.speed) * dt,
        12,
      );
    }
  });

  it('边界与既有 fullyOffscreenLeft 语义一致：右缘恰好等于相机左缘算完全离屏', () => {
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
      // The ratio-0 control snapshot exposes the exact geometry at settlement:
      // the catch-up test must apply exactly when that control says the full
      // closed AABB is already fully left of the camera.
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
      if (offset < 0) {
        expect(controlSnapshot.snail.fullyOffscreenLeft).toBe(false);
      }
      if (offset > 0) {
        expect(controlSnapshot.snail.fullyOffscreenLeft).toBe(true);
      }
      if (offset === 0) {
        expect(controlSnapshot.snail.fullyOffscreenLeft).toBe(
          controlSnapshot.snail.hitbox.right <= controlSnapshot.cameraX,
        );
      }
    }
  });

  it('成长后按更宽的当前 AABB 判定：只是小体型离屏不算整只离屏，不触发追赶', () => {
    // The pickup lands on step 72 and grows the snail before the low obstacle
    // is hit on step 73. At the chosen chase distance the old small AABB would
    // already be left of the camera, but the grown AABB still pokes into view.
    const template: TrackTemplate = {
      id: 'grown-boundary-hit',
      tier: 1,
      lengthMeters: 2000,
      safeEntranceMeters: 0,
      safeExitMeters: 0,
      obstacles: [low('grown-boundary-low', 10, 0.2)],
      items: [slowItemForStep('grown-boundary-item', 72)],
    };
    const initialChaseDistance = 6.2;
    const configFor = (ratio: number): GameSessionConfig => ({
      templateSequence: [template],
      initialChaseDistance,
      offscreenCatchUpRatio: ratio,
    });
    const control = new GameSession(configFor(0));
    const controlEvents = advance(control, 73);
    expect(only(controlEvents, 'obstacleHit')).toHaveLength(1);
    expect(only(controlEvents, 'snailGrew')).toHaveLength(1);
    const controlSnapshot = control.getSnapshot();
    expect(controlSnapshot.snail.growthCount).toBe(1);
    expect(controlSnapshot.snail.hitbox.width).toBeCloseTo(
      gameData.world.height *
        (gameData.snail.initialHeightRatio + gameData.snail.growthHeightRatioPerHit) *
        gameData.snail.widthToHeight,
      9,
    );
    expect(controlSnapshot.snail.fullyOffscreenLeft).toBe(false);
    expect(controlSnapshot.snail.offscreenLeftGap).toBeLessThan(0);
    expect(controlSnapshot.chaseDistance).toBeGreaterThan(
      gameData.world.width * gameData.camera.playerScreenRatio + 0.54,
    );

    const session = new GameSession(configFor(0.5));
    const events = advance(session, 73);
    expect(only(events, 'obstacleHit')).toHaveLength(1);
    expect(only(events, 'snailCatchUpApplied')).toHaveLength(0);
    expect(session.getSnapshot().snail.x).toBeCloseTo(controlSnapshot.snail.x, 9);

    // Nudging the chase distance over the same grown-AABB boundary crosses
    // back to the normal fully-offscreen trigger.
    const beyond = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 6.25,
      offscreenCatchUpRatio: 0.5,
    });
    const beyondEvents = advance(beyond, 73);
    expect(only(beyondEvents, 'obstacleHit')).toHaveLength(1);
    expect(only(beyondEvents, 'snailCatchUpApplied')).toHaveLength(1);
  });
});

describe('离屏追赶：每次实际减速结算一次，不改变其它状态', () => {
  it('普通第一击、恢复中第二击 fullStall、后续 2→1 都触发；1→1 无实际减速不触发', () => {
    const template = templateWithObstacles('catchup-hit-chain', [
      low('chain-1', 10, 0.2),
      low('chain-2', 12, 0.02),
      low('chain-3', 12.31, 0.005),
      low('chain-4', 12.32, 0.005),
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 1000,
    });
    const events = advance(session, 110);
    const hits = only(events, 'obstacleHit');
    expect(hits.map((event) => [event.step, event.obstacleId])).toEqual([
      [73, 'chain-1'],
      [95, 'chain-2'],
      [110, 'chain-3'],
      [110, 'chain-4'],
    ]);
    expect(hits[0]).toMatchObject({ speedBefore: 8.0, speedAfter: 4.0 });
    expect(hits[1]!.speedBefore).toBeCloseTo(4.0 + 22 * (8.0 * dt), 9);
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
    // Full stall is still one hit and one catch-up: the catch-up follows the
    // fullStallTriggered event of the same hit, never precedes or duplicates it.
    const step95 = events.filter((event) => event.step === 95).map((event) => event.type);
    expect(step95).toEqual(['obstacleHit', 'fullStallTriggered', 'snailCatchUpApplied']);
    const step110 = events.filter((event) => event.step === 110).map((event) => event.type);
    expect(step110).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
      'obstacleHit',
    ]);
    // 1→1 is not an actual slowdown, so the last hit has no catch-up.
    expect(only(events.filter((event) => event.step === 110), 'snailCatchUpApplied')).toHaveLength(1);

    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(110);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.player).toMatchObject({
      speed: 1.0,
      recovering: true,
      fullStallUsedThisRecovery: true,
    });
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.knockbackLastHitStep).toBeNull();
    expect(snapshot.snail.knockbackLastDistance).toBe(0);
    expect(snapshot.snail.growthCount).toBe(0);
    expect(snapshot.snail.graceBands).toEqual([]);
    expect(snapshot.score).toBe(Math.floor(snapshot.distance));
    for (const catchUp of catchUps) {
      expect(catchUp.chaseDistanceAfter).toBeCloseTo(catchUp.chaseDistanceBefore * 0.5, 9);
      expect(catchUp.distanceClosed).toBeCloseTo(catchUp.chaseDistanceBefore * 0.5, 9);
    }
  });

  it('掉入深坑的实际减速同样触发：源码为 pitFell、kind 为 pit', () => {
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
    });
    expect(events.map((event) => event.type).slice(0, 2)).toEqual([
      'pitFell',
      'snailCatchUpApplied',
    ]);
    expect(only(events, 'fullStallTriggered')).toHaveLength(0);
    expectCatchUpArithmetic(catchUps[0]!, hitSnapshot);
  });

  it('同一步多个独立受击按顺序结算：首次离屏追赶把蜗牛带入画面后，第二次受击不再触发', () => {
    const template = templateWithObstacles('catchup-same-step', [
      low('same-step-1', 10, 0.2),
      low('same-step-2', 10.05, 0.2),
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialDistance: 10,
      initialChaseDistance: 10,
    });
    const before = session.getSnapshot();
    expect(before.snail.fullyOffscreenLeft).toBe(true);
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
      'obstacleHit',
      'fullStallTriggered',
    ]);
    const hits = only(events, 'obstacleHit');
    expect(hits.map((event) => event.obstacleId)).toEqual(['same-step-1', 'same-step-2']);
    expect(hits.map((event) => event.speedAfter)).toEqual([4.0, 0]);
    expect(only(events, 'fullStallTriggered')[0]).toMatchObject({
      step: 1,
      obstacleId: 'same-step-2',
      speedAfter: 0,
    });
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(catchUps).toHaveLength(1);
    expect(catchUps[0]).toMatchObject({
      step: 1,
      source: 'obstacleHit',
      obstacleId: 'same-step-1',
      obstacleKind: 'low',
      ratio: 0.5,
    });
    // The first hit's catch-up moved the snail into view; the second hit sees
    // the current state and therefore must not halve the remaining distance.
    expect(snapshot.snail.fullyOffscreenLeft).toBe(false);
    expect(snapshot.snail.hitbox.right).toBeGreaterThan(snapshot.cameraX);
    expect(snapshot.chaseDistance).toBeCloseTo(
      (before.chaseDistance + (before.player.speed - before.snail.speed) * dt) * 0.5,
      9,
    );
    expect(catchUps[0]!.chaseDistanceAfter).toBeCloseTo(snapshot.chaseDistance, 9);
    expect(snapshot.player.speed).toBe(0);
    expect(snapshot.player.fullStallUsedThisRecovery).toBe(true);
  });

  it('同一步多个受击都仍完全离屏时各自结算一次：第二次按第一次追赶后的当前距离计算', () => {
    const template = templateWithObstacles('catchup-same-step-far', [
      low('same-step-far-1', 10, 0.2),
      low('same-step-far-2', 10.05, 0.2),
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialDistance: 10,
      initialChaseDistance: 1000,
    });
    session.step();
    const snapshot = session.getSnapshot();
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
    });
    expect(catchUps[1]).toMatchObject({
      step: 1,
      source: 'obstacleHit',
      obstacleId: 'same-step-far-2',
      obstacleKind: 'low',
      ratio: 0.5,
    });
    expect(catchUps[1]!.chaseDistanceBefore).toBeCloseTo(
      catchUps[0]!.chaseDistanceAfter,
      9,
    );
    expect(catchUps[1]!.snailXBefore).toBeCloseTo(catchUps[0]!.snailXAfter, 9);
    expect(catchUps[1]!.chaseDistanceAfter).toBeCloseTo(
      catchUps[1]!.chaseDistanceBefore * 0.5,
      9,
    );
    expect(snapshot.chaseDistance).toBeCloseTo(catchUps[1]!.chaseDistanceAfter, 9);
    expect(snapshot.snail.fullyOffscreenLeft).toBe(true);
    expect(snapshot.player.speed).toBe(0);
    expect(only(events, 'fullStallTriggered')).toHaveLength(1);
  });

  it('减速/击退道具与成长不是受击减速：不触发离屏追赶，也不产生新事件', () => {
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
  });

  it('同样输入的两局离屏追赶快照与事件逐步一致（确定性）', () => {
    const template = firstStepHitTemplate('catchup-deterministic');
    const make = (): GameSession =>
      new GameSession({
        templateSequence: [template],
        initialDistance: 10,
        initialChaseDistance: 1000,
      });
    const first = make();
    const second = make();
    for (let step = 1; step <= 20; step += 1) {
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      expect(second.drainEvents()).toEqual(first.drainEvents());
    }
  });
});
