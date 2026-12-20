import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ItemData, ObstacleData, TierData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GameSessionConfig, GameSnapshot } from '../src/game/session';

const DT = 1 / 60;

/** Expected numbers copied from docs/tuning.md, independent of gameData. */
const TUNING_TIERS = [
  { threshold: 0, playerSpeed: 8.0, snailSpeed: 7.0, obstacleFrequency: 1.0, intervalSeconds: 2.0 },
  { threshold: 150, playerSpeed: 8.8, snailSpeed: 7.8, obstacleFrequency: 1.3413, intervalSeconds: 1.4911 },
  { threshold: 350, playerSpeed: 9.6, snailSpeed: 8.6, obstacleFrequency: 1.7016, intervalSeconds: 1.1753 },
  { threshold: 600, playerSpeed: 10.4, snailSpeed: 9.4, obstacleFrequency: 2.0952, intervalSeconds: 0.9545 },
  { threshold: 900, playerSpeed: 11.2, snailSpeed: 10.2, obstacleFrequency: 2.5302, intervalSeconds: 0.7904 },
] as const;

function track(
  id: string,
  tier: number,
  lengthMeters: number,
  obstacles: readonly ObstacleData[] = [],
  items: readonly ItemData[] = [],
): TrackTemplate {
  return {
    id,
    tier,
    lengthMeters,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
    items,
  };
}

/** Long obstacle-free track used to isolate tier mechanics from pool content. */
const LONG_TRACK = track('ticket10-long', 1, 4000);
const OPEN_SEQUENCE = [LONG_TRACK] as const;

/**
 * A compact two-tier table for boundary-state tests: tier 2 starts at 3 m so
 * hits, full stalls and slow pickups all happen close to the boundary.
 */
const BOUNDARY_TIERS: readonly TierData[] = [
  { ...gameData.tiers[0]! },
  { ...gameData.tiers[2]!, threshold: 3 },
];

function newLongSession(config: GameSessionConfig = {}): GameSession {
  return new GameSession({ templateSequence: OPEN_SEQUENCE, ...config });
}

function stepOnce(session: GameSession): readonly GameEvent[] {
  session.step();
  return session.drainEvents();
}

function initialSnapshot(distance: number, config: GameSessionConfig = {}): GameSnapshot {
  return newLongSession({ initialDistance: distance, ...config }).getSnapshot();
}

function lowObstacle(id: string, x: number): ObstacleData {
  return { id, kind: 'low', x, width: 1.2, height: 0.8, groupId: 'g1' };
}

describe('Ticket 10 五档阈值与常态速度', () => {
  it('gameData 的五档阈值、速度、频率和间隔与 docs/tuning.md 一致', () => {
    expect(
      gameData.tiers.map((tier) => ({
        threshold: tier.threshold,
        playerSpeed: tier.playerSpeed,
        snailSpeed: tier.snailSpeed,
        obstacleFrequency: tier.obstacleFrequency,
      })),
    ).toEqual(
      TUNING_TIERS.map(({ threshold, playerSpeed, snailSpeed, obstacleFrequency }) => ({
        threshold,
        playerSpeed,
        snailSpeed,
        obstacleFrequency,
      })),
    );
    gameData.tiers.forEach((tier, index) => {
      expect(tier.obstacleGroupIntervalSeconds).toBeCloseTo(
        TUNING_TIERS[index]!.intervalSeconds,
        2,
      );
    });
  });

  it('未取整累计距离恰好达到 150/350/600/900 m 的初始快照即进入新档，900 m 后保持第 5 档', () => {
    const cases: ReadonlyArray<readonly [number, number]> = [
      [0, 1],
      [149.9, 1],
      [149.999, 1],
      [150, 2],
      [349.99, 2],
      [350, 3],
      [599.99, 3],
      [600, 4],
      [899.99, 4],
      [900, 5],
      [1500, 5],
      [5000, 5],
    ];
    for (const [distance, tier] of cases) {
      const snapshot = initialSnapshot(distance);
      const tuning = TUNING_TIERS[tier - 1]!;
      expect(snapshot.tier, `distance ${distance}`).toBe(tier);
      expect(snapshot.tierNormalSpeed).toBe(tuning.playerSpeed);
      expect(snapshot.player.speed).toBe(tuning.playerSpeed);
      expect(snapshot.snail.speed).toBe(tuning.snailSpeed);
    }
  });

  it('用 149.9 m 等未取整起点观察到阈值是在恰好越线的那一步触发，而不是提前一档', () => {
    for (let index = 1; index < TUNING_TIERS.length; index += 1) {
      const tuning = TUNING_TIERS[index]!;
      const previous = TUNING_TIERS[index - 1]!;
      const start = tuning.threshold - 0.05;
      const session = newLongSession({ initialDistance: start });
      const before = session.getSnapshot();
      expect(before.tier).toBe(index);
      expect(before.tierNormalSpeed).toBe(previous.playerSpeed);
      const travelled = before.distance;
      expect(travelled).toBeLessThan(tuning.threshold);

      const events = stepOnce(session);
      const after = session.getSnapshot();
      expect(after.distance).toBeGreaterThanOrEqual(tuning.threshold);
      expect(after.tier).toBe(index + 1);
      expect(after.tierNormalSpeed).toBe(tuning.playerSpeed);
      // The crossing step still moved at the old tier's normal speed.
      expect(after.distance).toBeCloseTo(start + previous.playerSpeed * DT, 9);
      // ...and the new normal speed takes over from the next step.
      expect(after.player.speed).toBe(tuning.playerSpeed);
      expect(after.snail.speed).toBe(tuning.snailSpeed);
      const advanced = events.filter((event) => event.type === 'tierAdvanced');
      expect(advanced).toHaveLength(1);
      expect(advanced[0]).toMatchObject({
        type: 'tierAdvanced',
        step: 1,
        fromTier: index,
        tier: index + 1,
        tierNormalSpeed: tuning.playerSpeed,
        snailNormalSpeed: tuning.snailSpeed,
        obstacleFrequency: tuning.obstacleFrequency,
        playerSpeed: tuning.playerSpeed,
        snailSpeed: tuning.snailSpeed,
      });
      if (advanced[0]!.type === 'tierAdvanced') {
        expect(advanced[0]!.x).toBeCloseTo(after.distance, 9);
      }
      session.step();
      const next = session.getSnapshot();
      expect(next.distance - after.distance).toBeCloseTo(tuning.playerSpeed * DT, 9);
      expect(next.tier).toBe(index + 1);
      expect(next.player.speed).toBe(tuning.playerSpeed);
    }
  });

  it('900 m 后继续奔跑仍保持第 5 档，只发一次升档事件', () => {
    const session = newLongSession({ initialDistance: 899.96 });
    const events: GameEvent[] = [];
    let advancedAt = -1;
    for (let step = 1; step <= 720; step += 1) {
      const stepEvents = stepOnce(session);
      events.push(...stepEvents);
      const snapshot = session.getSnapshot();
      expect(snapshot.tier).toBe(5);
      if (stepEvents.some((event) => event.type === 'tierAdvanced')) {
        advancedAt = step;
      }
    }
    expect(advancedAt).toBe(1);
    expect(events.filter((event) => event.type === 'tierAdvanced')).toHaveLength(1);
    const final = session.getSnapshot();
    expect(final.tier).toBe(5);
    expect(final.tierNormalSpeed).toBe(11.2);
    expect(final.player.speed).toBe(11.2);
    // Step 1 still moves at the old tier-4 speed and crosses 900 m at its end;
    // the remaining 719 steps move at the new 11.2 m/s.
    expect(final.distance).toBeCloseTo(899.96 + 10.4 * DT + 719 * 11.2 * DT, 9);
  });

  it('未取整比较而不是 floor(score)：非整数阈值 150.5 m 在 150.6 m 时已升档（此时整数得分为 150）', () => {
    const fractionalTiers: readonly TierData[] = [
      { ...gameData.tiers[0]! },
      { ...gameData.tiers[1]!, threshold: 150.5, playerSpeed: 9.9, snailSpeed: 8.9 },
    ];
    const below = initialSnapshot(150.4, { tiers: fractionalTiers });
    expect(below.tier).toBe(1);
    expect(below.score).toBe(150);
    const exact = initialSnapshot(150.5, { tiers: fractionalTiers });
    expect(exact.tier).toBe(2);
    expect(exact.tierNormalSpeed).toBe(9.9);
    expect(exact.player.speed).toBe(9.9);
    const above = initialSnapshot(150.6, { tiers: fractionalTiers });
    expect(above.tier).toBe(2);
    expect(above.score).toBe(150); // floor(score) alone has not reached 150.5
    expect(above.tierNormalSpeed).toBe(9.9);

    const runner = newLongSession({ tiers: fractionalTiers, initialDistance: 150.49 });
    expect(runner.getSnapshot().tier).toBe(1);
    expect(runner.getSnapshot().score).toBe(150);
    stepOnce(runner);
    expect(runner.getSnapshot().distance).toBeGreaterThan(150.5);
    expect(runner.getSnapshot().tier).toBe(2);
  });

  it('五档常态速度在各自档位内保持：60 步的距离增量等于常态速度', () => {
    for (let index = 0; index < TUNING_TIERS.length; index += 1) {
      const tuning = TUNING_TIERS[index]!;
      const session = newLongSession({ initialDistance: tuning.threshold });
      const start = session.getSnapshot();
      expect(start.tier).toBe(index + 1);
      for (let step = 0; step < 60; step += 1) {
        stepOnce(session);
        const snapshot = session.getSnapshot();
        expect(snapshot.tier).toBe(index + 1);
        expect(snapshot.player.speed).toBe(tuning.playerSpeed);
        expect(snapshot.snail.speed).toBe(tuning.snailSpeed);
        expect(snapshot.tierNormalSpeed).toBe(tuning.playerSpeed);
      }
      expect(session.getSnapshot().distance - start.distance).toBeCloseTo(
        tuning.playerSpeed,
        9,
      );
    }
  });
});

describe('Ticket 10 跨档边界：状态接管与不残留旧档速度', () => {
  it('正常态跨档：本步位移按旧速，快照速度直接等于新档常态（不是渐进）', () => {
    const session = newLongSession({ tiers: BOUNDARY_TIERS });
    for (let step = 1; step <= 22; step += 1) {
      const events = stepOnce(session);
      expect(events).toEqual([]);
    }
    const before = session.getSnapshot();
    expect(before.step).toBe(22);
    expect(before.tier).toBe(1);
    expect(before.player.speed).toBe(8.0);
    expect(before.player.recovering).toBe(false);
    expect(before.distance).toBeCloseTo(22 * 8 * DT, 9);
    expect(before.distance).toBeLessThan(3);

    const events = stepOnce(session);
    const after = session.getSnapshot();
    expect(after.step).toBe(23);
    expect(after.tier).toBe(2);
    expect(after.tierNormalSpeed).toBe(9.6);
    expect(after.distance).toBeCloseTo(23 * 8 * DT, 9);
    expect(after.distance).toBeGreaterThanOrEqual(3);
    expect(after.player.speed).toBe(9.6);
    expect(after.player.recovering).toBe(false);
    expect(after.player.fullStallUsedThisRecovery).toBe(false);
    expect(after.snail.speed).toBe(8.6);
    expect(events.map((event) => event.type)).toEqual(['tierAdvanced']);
    expect(events[0]).toMatchObject({
      type: 'tierAdvanced',
      step: 23,
      fromTier: 1,
      tier: 2,
    });

    stepOnce(session);
    const next = session.getSnapshot();
    expect(next.distance - after.distance).toBeCloseTo(9.6 * DT, 9);
    expect(next.player.speed).toBe(9.6);
    expect(next.tier).toBe(2);
  });

  it('恢复中跨档：保留当时速度，下一步起仍按 8.0 m/s² 朝新常态回升，到新常态才清周期', () => {
    const slowedTrack = track('recovering-boundary', 1, 100, [lowObstacle('rb-low', 1.5)]);
    const session = new GameSession({ tiers: BOUNDARY_TIERS, templateSequence: [slowedTrack] });
    let boundaryStep = -1;
    let beforeBoundary: GameSnapshot | null = null;
    let boundaryEvents: readonly GameEvent[] = [];
    for (let step = 1; step <= 120; step += 1) {
      const before = session.getSnapshot();
      const events = stepOnce(session);
      if (session.getSnapshot().tier === 2) {
        boundaryStep = step;
        beforeBoundary = before;
        boundaryEvents = events;
        break;
      }
    }
    expect(boundaryStep).toBeGreaterThan(0);
    const before = beforeBoundary!;
    expect(before.tier).toBe(1);
    expect(before.player.recovering).toBe(true);
    expect(before.player.fullStallUsedThisRecovery).toBe(false);

    const boundary = session.getSnapshot();
    expect(boundary.tier).toBe(2);
    expect(boundary.tierNormalSpeed).toBe(9.6);
    expect(boundary.player.recovering).toBe(true);
    expect(boundary.player.fullStallUsedThisRecovery).toBe(false);
    // The recovery target changes, not the current speed: this step's speed is
    // exactly the old acceleration result, far below the new 9.6 m/s.
    expect(boundary.player.speed).toBeCloseTo(before.player.speed + 8.0 * DT, 9);
    expect(boundary.player.speed).toBeLessThan(9.6);
    expect(boundaryEvents.some((event) => event.type === 'tierAdvanced')).toBe(true);
    expect(boundaryEvents.some((event) => event.type === 'recoveryCompleted')).toBe(false);

    // Every following step adds 8.0 m/s² toward the new normal and never
    // snaps back to the old 8.0 speed.
    let previousSpeed = boundary.player.speed;
    let completedStep = -1;
    let completionEvent: GameEvent | null = null;
    for (let step = boundaryStep + 1; step <= boundaryStep + 200; step += 1) {
      const events = stepOnce(session);
      const snapshot = session.getSnapshot();
      const expected = Math.min(9.6, previousSpeed + 8.0 * DT);
      expect(snapshot.player.speed).toBeCloseTo(expected, 9);
      for (const event of events) {
        if (event.type === 'recoveryCompleted') {
          completionEvent = event;
          completedStep = step;
        }
      }
      if (completedStep >= 0) {
        expect(snapshot.player.speed).toBe(9.6);
        expect(snapshot.player.recovering).toBe(false);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(false);
        expect(snapshot.tier).toBe(2);
        break;
      }
      expect(snapshot.player.recovering).toBe(true);
      expect(snapshot.player.speed).toBeLessThan(9.6);
      previousSpeed = snapshot.player.speed;
    }
    expect(completedStep).toBeGreaterThan(boundaryStep);
    expect(completionEvent).toMatchObject({
      type: 'recoveryCompleted',
      step: completedStep,
      speed: 9.6,
    });
  });

  it('升档不清除本轮已用的完全失速标记：恢复从 0 一路加速到新的 9.6 m/s 才完成', () => {
    const stallTrack = track('stall-boundary', 1, 100, [
      lowObstacle('sb-low-1', 1.5),
      { ...lowObstacle('sb-low-2', 2.5), groupId: 'g2' },
    ]);
    const session = new GameSession({ tiers: BOUNDARY_TIERS, templateSequence: [stallTrack] });
    let sawFullStall = false;
    let beforeBoundary: GameSnapshot | null = null;
    let boundaryStep = -1;
    const allEvents: GameEvent[] = [];
    for (let step = 1; step <= 150; step += 1) {
      const before = session.getSnapshot();
      const events = stepOnce(session);
      allEvents.push(...events);
      if (events.some((event) => event.type === 'fullStallTriggered')) {
        sawFullStall = true;
      }
      if (events.some((event) => event.type === 'tierAdvanced')) {
        boundaryStep = step;
        beforeBoundary = before;
        break;
      }
    }
    expect(sawFullStall).toBe(true);
    expect(boundaryStep).toBeGreaterThan(0);
    const before = beforeBoundary!;
    expect(before.tier).toBe(1);
    expect(before.player.fullStallUsedThisRecovery).toBe(true);
    expect(before.player.recovering).toBe(true);
    expect(before.player.speed).toBeLessThan(8.0);

    const boundary = session.getSnapshot();
    expect(boundary.tier).toBe(2);
    expect(boundary.tierNormalSpeed).toBe(9.6);
    expect(boundary.player.recovering).toBe(true);
    expect(boundary.player.fullStallUsedThisRecovery).toBe(true);
    expect(boundary.player.speed).toBeLessThan(8.0);
    expect(boundary.player.speed).toBeLessThan(9.6);
    // The flag was not cleared by the tier change, and no recoveryCompleted
    // event was emitted at the boundary step.
    expect(
      allEvents.filter(
        (event) => event.type === 'recoveryCompleted' && event.step <= boundaryStep,
      ),
    ).toEqual([]);

    let completionStep = -1;
    let completionEvent: GameEvent | null = null;
    for (let step = boundaryStep + 1; step <= boundaryStep + 300; step += 1) {
      const events = stepOnce(session);
      const snapshot = session.getSnapshot();
      if (events.some((event) => event.type === 'recoveryCompleted')) {
        completionStep = step;
        completionEvent = events.find((event) => event.type === 'recoveryCompleted')!;
      }
      if (completionStep >= 0) {
        expect(snapshot.player.speed).toBe(9.6);
        expect(snapshot.player.recovering).toBe(false);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(false);
        expect(snapshot.tier).toBe(2);
        break;
      }
      // Until the new 9.6 m/s normal is reached the flag must survive, even
      // while the speed passes the old 8.0 m/s mark.
      expect(snapshot.player.recovering).toBe(true);
      expect(snapshot.player.fullStallUsedThisRecovery).toBe(true);
      expect(snapshot.player.speed).toBeLessThan(9.6);
    }
    expect(completionStep).toBeGreaterThan(boundaryStep);
    expect(completionEvent).toMatchObject({
      type: 'recoveryCompleted',
      step: completionStep,
      speed: 9.6,
    });
    const stallAtBoundary = allEvents.find(
      (event) => event.type === 'fullStallTriggered',
    );
    expect(stallAtBoundary).toBeDefined();
  });

  it('蜗牛减速中跨档：立即变为“新常态 − 3.5”且剩余步数不变，结束后回到新常态', () => {
    const slowTrack = track('slow-boundary', 1, 100, [], [
      { id: 'sb-slow', kind: 'slow', x: 1.0, bottom: 0.2, width: 0.2, height: 0.8 },
    ]);
    const session = new GameSession({ tiers: BOUNDARY_TIERS, templateSequence: [slowTrack] });
    let pickupStep = -1;
    let boundaryStep = -1;
    let boundaryEvents: readonly GameEvent[] = [];
    for (let step = 1; step <= 80; step += 1) {
      const events = stepOnce(session);
      const snapshot = session.getSnapshot();
      if (events.some((event) => event.type === 'slowStarted')) {
        pickupStep = step;
      }
      if (events.some((event) => event.type === 'tierAdvanced')) {
        boundaryStep = step;
        boundaryEvents = events;
        break;
      }
      expect(snapshot.tier).toBe(1);
    }
    expect(pickupStep).toBeGreaterThan(0);
    expect(boundaryStep).toBeGreaterThan(pickupStep);
    const boundary = session.getSnapshot();
    expect(boundary.tier).toBe(2);
    expect(boundary.tierNormalSpeed).toBe(9.6);
    expect(boundary.snail.speed).toBe(5.1); // new tier's snail normal 8.6 - 3.5
    expect(boundary.snail.slowRemainingSteps).toBe(90 - (boundaryStep - pickupStep));
    expect(boundary.snail.slowRemainingSteps).toBeGreaterThan(0);
    expect(boundary.snail.slowRemainingSeconds).toBeCloseTo(
      boundary.snail.slowRemainingSteps * DT,
      12,
    );
    expect(boundaryEvents.some((event) => event.type === 'slowEnded')).toBe(false);

    let endedStep = -1;
    let endedEvent: GameEvent | null = null;
    for (let step = boundaryStep + 1; step <= pickupStep + 120; step += 1) {
      const events = stepOnce(session);
      const snapshot = session.getSnapshot();
      if (events.some((event) => event.type === 'slowEnded')) {
        endedStep = step;
        endedEvent = events.find((event) => event.type === 'slowEnded')!;
      }
      if (endedStep >= 0) {
        expect(snapshot.snail.speed).toBe(8.6);
        expect(snapshot.snail.slowRemainingSteps).toBe(0);
        expect(snapshot.tier).toBe(2);
        break;
      }
      expect(snapshot.snail.speed).toBe(5.1);
      expect(snapshot.snail.slowRemainingSteps).toBe(90 - (step - pickupStep));
      expect(snapshot.tier).toBe(2);
    }
    expect(endedStep).toBe(pickupStep + 90);
    expect(endedEvent).toMatchObject({
      type: 'slowEnded',
      step: pickupStep + 90,
      snailSpeed: 8.6,
    });
  });

  it('蜗牛未处于减速时跨档的直接设为新档常态（即使注入了旧初速）', () => {
    const session = newLongSession({ tiers: BOUNDARY_TIERS, initialSnailSpeed: 5.0 });
    for (let step = 1; step <= 22; step += 1) {
      stepOnce(session);
    }
    const before = session.getSnapshot();
    expect(before.snail.speed).toBe(5.0);
    stepOnce(session);
    const after = session.getSnapshot();
    expect(after.tier).toBe(2);
    expect(after.snail.speed).toBe(8.6);
    expect(after.snail.slowRemainingSteps).toBe(0);
  });

  it('本步结束为 caught 时不升档也不拼接：保留本步得分位移但档位/速度/模板仍为旧值', () => {
    const shortTrack = track('caught-at-boundary', 1, 3);
    const session = new GameSession({
      tiers: BOUNDARY_TIERS,
      templateSequence: [shortTrack],
      initialDistance: 2.99,
      initialChaseDistance: 0.3,
    });
    const before = session.getSnapshot();
    expect(before.tier).toBe(1);
    expect(before.template.index).toBe(0);

    const events = stepOnce(session);
    const after = session.getSnapshot();
    expect(after.phase).toBe('caught');
    expect(after.endReason).toBe('caught');
    expect(after.distance).toBeCloseTo(2.99 + 8.0 * DT, 9);
    expect(after.distance).toBeGreaterThanOrEqual(3);
    expect(after.score).toBe(Math.floor(after.distance));
    // Crossing the threshold in the same step as the catch must not advance.
    expect(after.tier).toBe(1);
    expect(after.tierNormalSpeed).toBe(8.0);
    expect(after.player.speed).toBe(8.0);
    expect(after.template.index).toBe(0);
    expect(after.template.id).toBe('caught-at-boundary');
    expect(events.some((event) => event.type === 'caught')).toBe(true);
    expect(events.filter((event) => event.type === 'tierAdvanced')).toEqual([]);

    const frozen = session.getSnapshot();
    session.step();
    session.step();
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });
});
