import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import {
  FIXED_STEP,
  slowItemForStep,
  templateWithItems,
} from './ticket08-fixtures';

const DT = FIXED_STEP;

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('Ticket 08 减速道具：90 步、刷新、档位基准', () => {
  it('第 1 档 7.0→3.5 m/s 恰好 90 个固定步：命中当步不消耗新时长，下一步按新速度，结束回到 7.0', () => {
    const hitStep = 5;
    const session = new GameSession({
      templateSequence: [
        templateWithItems('slow-timing', [slowItemForStep('slow-timing-item', hitStep)]),
      ],
    });

    for (let step = 1; step < hitStep; step += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(hitStep - 1);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.slowRemainingSeconds).toBe(0);
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + ((hitStep - 1) * 7.0) / 60, 9);

    // Hit step: slow state is publicly visible in the same step, but the
    // movement already completed for this step used the old 7.0 m/s.
    session.step();
    snapshot = session.getSnapshot();
    let events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(events[2]).toMatchObject({
      type: 'slowStarted',
      step: hitStep,
      itemId: 'slow-timing-item',
      remainingSteps: 90,
      remainingSeconds: 1.5,
      snailSpeed: 3.5,
    });
    expect(snapshot.step).toBe(hitStep);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.slowRemainingSeconds).toBe(1.5);
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + (hitStep * 7.0) / 60, 9);
    expect(snapshot.player.speed).toBe(8.0);

    // Steps hitStep+1 .. hitStep+89: slowed movement, timer drops to 1.
    for (let k = 1; k <= 89; k += 1) {
      session.step();
      snapshot = session.getSnapshot();
      events = session.drainEvents();
      expect(snapshot.step).toBe(hitStep + k);
      expect(snapshot.snail.slowRemainingSteps).toBe(90 - k);
      expect(snapshot.snail.slowRemainingSeconds).toBeCloseTo(((90 - k) * 1) / 60, 12);
      expect(snapshot.snail.speed).toBe(3.5);
      expect(snapshot.snail.x).toBeCloseTo(
        -6.0 + (hitStep * 7.0 + k * 3.5) / 60,
        9,
      );
      expect(events.some((event) => event.type === 'slowEnded')).toBe(false);
    }
    expect(snapshot.snail.slowRemainingSteps).toBe(1);

    // The 90th slowed movement step also expires the timer at the end of the
    // step: movement used 3.5, the snapshot reports the restored 7.0 speed.
    session.step();
    snapshot = session.getSnapshot();
    events = session.drainEvents();
    expect(snapshot.step).toBe(hitStep + 90);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.slowRemainingSeconds).toBe(0);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.x).toBeCloseTo(
      -6.0 + (hitStep * 7.0 + 90 * 3.5) / 60,
      9,
    );
    expect(eventTypes(events)).toEqual(['slowEnded']);
    expect(events[0]).toMatchObject({ type: 'slowEnded', step: hitStep + 90, snailSpeed: 7.0 });

    // The very next step moves at the restored 7.0 m/s.
    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.x).toBeCloseTo(
      -6.0 + (hitStep * 7.0 + 90 * 3.5 + 7.0) / 60,
      9,
    );
    expect(snapshot.player.x).toBeCloseTo((8.0 * (hitStep + 91)) / 60, 9);
    expect(snapshot.score).toBe(Math.floor(snapshot.distance));
    expect(snapshot.snail.growthCount).toBe(1);
  });

  it('减速中再次命中只刷新为完整 90 步：不叠加幅度、不降速，结束时刻从刷新步重算', () => {
    const firstHit = 3;
    const secondHit = 43;
    const session = new GameSession({
      templateSequence: [
        templateWithItems('slow-refresh', [
          slowItemForStep('slow-first', firstHit),
          slowItemForStep('slow-second', secondHit),
        ]),
      ],
    });

    for (let step = 1; step <= firstHit; step += 1) {
      session.step();
    }
    let snapshot = session.getSnapshot();
    let events = session.drainEvents();
    expect(eventTypes(events)).toContain('slowStarted');
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.speed).toBe(3.5);

    for (let step = firstHit + 1; step < secondHit; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      events = session.drainEvents();
      expect(snapshot.snail.speed).toBe(3.5);
      expect(snapshot.snail.slowRemainingSteps).toBe(90 - (step - firstHit));
      expect(events.some((event) => event.type === 'slowEnded')).toBe(false);
    }
    expect(snapshot.step).toBe(secondHit - 1);
    expect(snapshot.snail.slowRemainingSteps).toBe(90 - (secondHit - 1 - firstHit));
    expect(snapshot.snail.slowRemainingSteps).toBe(51);

    // Second hit: decrement 51→50 first, then refresh to the full 90 steps.
    session.step();
    snapshot = session.getSnapshot();
    events = session.drainEvents();
    expect(snapshot.step).toBe(secondHit);
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowRefreshed',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(events[2]).toMatchObject({
      type: 'slowRefreshed',
      step: secondHit,
      itemId: 'slow-second',
      remainingSteps: 90,
      remainingSeconds: 1.5,
      snailSpeed: 3.5,
    });
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.slowRemainingSeconds).toBe(1.5);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.growthCount).toBe(2);

    // The refresh extends the effect to secondHit+90; the old first-hit expiry
    // (firstHit+90 = 93) must not end it, and speed never drops below 3.5.
    for (let step = secondHit + 1; step <= secondHit + 89; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      events = session.drainEvents();
      expect(snapshot.snail.speed).toBe(3.5);
      expect(snapshot.snail.slowRemainingSteps).toBe(90 - (step - secondHit));
      expect(events.some((event) => event.type === 'slowEnded')).toBe(false);
    }
    expect(snapshot.step).toBe(secondHit + 89);
    expect(snapshot.step).toBe(132);
    expect(snapshot.snail.slowRemainingSteps).toBe(1);

    session.step();
    snapshot = session.getSnapshot();
    events = session.drainEvents();
    expect(snapshot.step).toBe(secondHit + 90);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(eventTypes(events)).toEqual(['slowEnded']);
    expect(events[0]).toMatchObject({ type: 'slowEnded', step: 133, snailSpeed: 7.0 });
    // Steps 1..3 at 7.0, then steps 4..133 (130 steps) at the single 3.5 m/s speed.
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + (3 * 7.0 + 130 * 3.5) / 60, 9);
  });

  it('减速基准是当前档常态速度：第 5 档 10.2→6.7 m/s，结束后回 10.2', () => {
    const tierFive = gameData.tiers[4]!;
    const hitStep = 3;
    const session = new GameSession({
      tiers: gameData.tiers,
      startingTier: 5,
      templateSequence: [
        templateWithItems('tier5-slow', [
          slowItemForStep('tier5-slow-item', hitStep, tierFive.playerSpeed),
        ]),
      ],
    });
    const initial = session.getSnapshot();
    expect(initial.tier).toBe(5);
    expect(initial.tierNormalSpeed).toBe(11.2);
    expect(initial.snail.speed).toBe(10.2);
    expect(initial.player.speed).toBe(11.2);

    for (let step = 1; step <= hitStep; step += 1) {
      session.step();
    }
    let snapshot = session.getSnapshot();
    const eventsAtHit = session.drainEvents();
    expect(eventTypes(eventsAtHit)).toContain('slowStarted');
    expect(snapshot.snail.speed).toBeCloseTo(10.2 - 3.5, 12);
    expect(snapshot.snail.speed).toBeCloseTo(6.7, 12);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + (hitStep * 10.2) / 60, 9);

    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.snail.x).toBeCloseTo(
      -6.0 + (hitStep * 10.2 + 6.7) / 60,
      9,
    );
    expect(snapshot.snail.speed).toBeCloseTo(6.7, 12);

    for (let step = hitStep + 2; step <= hitStep + 90; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      if (step < hitStep + 90) {
        expect(snapshot.snail.speed).toBeCloseTo(6.7, 12);
        expect(snapshot.snail.slowRemainingSteps).toBe(hitStep + 90 - step);
      }
    }
    expect(snapshot.step).toBe(hitStep + 90);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.speed).toBe(10.2);
    expect(snapshot.snail.x).toBeCloseTo(
      -6.0 + (hitStep * 10.2 + 90 * 6.7) / 60,
      9,
    );
    expect(session.drainEvents().some((event) => event.type === 'slowEnded')).toBe(true);
    expect(snapshot.tier).toBe(5);
  });
});

describe('Ticket 08 成长：每次 +10 个百分点、等比碰撞箱、第 9 次满高并封顶', () => {
  const hitSteps = [2, 5, 8, 11, 14, 17, 20, 23, 26, 29];

  function growthSession(): GameSession {
    const items = hitSteps.map((step, index) => slowItemForStep(`hit-${index + 1}`, step));
    return new GameSession({
      templateSequence: [templateWithItems('growth-run', items)],
      initialChaseDistance: 1000,
    });
  }

  it('命中逐步成长 10%→100%：完整身体/宽度/AABB 等比放大且底边与中心轴不变，速度与计分不变', () => {
    const session = growthSession();
    const hitSet = new Set(hitSteps);
    const eventsByStep = new Map<number, readonly GameEvent[]>();
    let expectedSlowSteps = 0;

    for (let step = 1; step <= 40; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      const events = session.drainEvents();
      eventsByStep.set(step, events);

      const hitCount = hitSteps.filter((hitStep) => hitStep <= step).length;
      const expectedGrowth = Math.min(9, hitCount);
      const expectedRatio = Math.min(1, 0.1 * (1 + expectedGrowth));
      const expectedHeight = 9 * expectedRatio;
      const expectedWidth = expectedHeight * 1.2;

      // Growth in this step never slows/speeds the runner or adds score.
      expect(snapshot.player.speed).toBe(8.0);
      expect(snapshot.player.x).toBeCloseTo((8.0 * step) / 60, 9);
      expect(snapshot.score).toBe(Math.floor(snapshot.distance));
      expect(snapshot.score).toBe(Math.floor((8.0 * step) / 60 + 1e-9));

      // Snail speed: 7.0 before the first hit (steps 1 and 2), then the single
      // slowed 3.5 m/s value for the rest of this test. Growth never alters it.
      expect(snapshot.snail.speed).toBe(step >= 2 ? 3.5 : 7.0);
      const expectedSnailX =
        -1000 +
        (7.0 * Math.min(step, 2) + 3.5 * Math.max(0, step - 2)) / 60;
      expect(snapshot.snail.x).toBeCloseTo(expectedSnailX, 9);

      if (hitSet.has(step)) {
        expectedSlowSteps = 90;
      } else if (expectedSlowSteps > 0) {
        expectedSlowSteps -= 1;
      }
      expect(snapshot.snail.slowRemainingSteps).toBe(expectedSlowSteps);
      expect(snapshot.snail.slowRemainingSeconds).toBeCloseTo(expectedSlowSteps * DT, 12);

      expect(snapshot.snail.growthCount).toBe(expectedGrowth);
      expect(snapshot.snail.heightRatio).toBeCloseTo(expectedRatio, 12);
      expect(snapshot.snail.y).toBe(0);
      expect(snapshot.snail.hitbox.bottom).toBe(0);
      expect(snapshot.snail.hitbox.height).toBeCloseTo(expectedHeight, 9);
      expect(snapshot.snail.hitbox.width).toBeCloseTo(expectedWidth, 9);
      expect(snapshot.snail.hitbox.left).toBeCloseTo(expectedSnailX - expectedWidth / 2, 9);
      expect(snapshot.snail.hitbox.right).toBeCloseTo(expectedSnailX + expectedWidth / 2, 9);
      expect((snapshot.snail.hitbox.left + snapshot.snail.hitbox.right) / 2).toBeCloseTo(
        snapshot.snail.x,
        12,
      );
      expect(snapshot.snail.graceBands).toHaveLength(expectedGrowth);

      for (let bandIndex = 0; bandIndex < expectedGrowth; bandIndex += 1) {
        const band = snapshot.snail.graceBands[bandIndex]!;
        const createdStep = hitSteps[bandIndex]!;
        const expectedRemaining = Math.max(0, 30 - (step - createdStep));
        expect(band.id).toBe(bandIndex + 1);
        expect(band.createdStep).toBe(createdStep);
        expect(band.remainingSteps).toBe(expectedRemaining);
        expect(band.remainingSeconds).toBeCloseTo(expectedRemaining * DT, 12);
        expect(band.expired).toBe(expectedRemaining === 0);
        expect(band.fromHeightRatio).toBeCloseTo(0.1 * (bandIndex + 1), 12);
        expect(band.toHeightRatio).toBeCloseTo(Math.min(1, 0.1 * (bandIndex + 2)), 12);
        // The three disjoint strips exactly tile newBox minus oldBox.
        const oldHeight = 9 * band.fromHeightRatio;
        const newHeight = 9 * band.toHeightRatio;
        const expectedArea =
          newHeight * newHeight * 1.2 - oldHeight * oldHeight * 1.2;
        const regionArea = band.regions.reduce(
          (sum, region) => sum + region.width * region.height,
          0,
        );
        expect(regionArea).toBeCloseTo(expectedArea, 8);
        expect(Math.min(...band.regions.map((region) => region.left))).toBeCloseTo(
          snapshot.snail.x - (newHeight * 1.2) / 2,
          9,
        );
        expect(Math.max(...band.regions.map((region) => region.right))).toBeCloseTo(
          snapshot.snail.x + (newHeight * 1.2) / 2,
          9,
        );
        expect(Math.min(...band.regions.map((region) => region.bottom))).toBeCloseTo(0, 9);
        expect(Math.max(...band.regions.map((region) => region.top))).toBeCloseTo(
          newHeight,
          9,
        );
      }

      if (hitSet.has(step)) {
        const hitNumber = hitSteps.indexOf(step) + 1;
        const expectedTypes =
          hitNumber <= 9
            ? [
                'itemPicked',
                'itemAutoHit',
                hitNumber === 1 ? 'slowStarted' : 'slowRefreshed',
                'snailGrew',
                'growthGraceStarted',
              ]
            : ['itemPicked', 'itemAutoHit', 'slowRefreshed'];
        expect(eventTypes(events)).toEqual(expectedTypes);

        const slowEvent = events.find((event) => event.type === 'slowStarted' || event.type === 'slowRefreshed');
        expect(slowEvent).toMatchObject({
          step,
          itemId: `hit-${hitNumber}`,
          remainingSteps: 90,
          remainingSeconds: 1.5,
          snailSpeed: 3.5,
        });

        if (hitNumber <= 9) {
          const grew = events.find((event) => event.type === 'snailGrew');
          expect(grew).toMatchObject({
            step,
            itemId: `hit-${hitNumber}`,
            growthCount: hitNumber,
          });
          if (grew?.type !== 'snailGrew') {
            throw new Error('expected snailGrew event');
          }
          expect(grew.heightRatio).toBeCloseTo(expectedRatio, 12);
          expect(grew.height).toBeCloseTo(expectedHeight, 9);
          expect(grew.width).toBeCloseTo(expectedWidth, 9);
          expect(grew.hitbox).toEqual(snapshot.snail.hitbox);
          expect(Object.isFrozen(grew.hitbox)).toBe(true);
          const graceStarted = events.find((event) => event.type === 'growthGraceStarted');
          expect(graceStarted).toMatchObject({
            step,
            bandId: hitNumber,
            growthCount: hitNumber,
            remainingSteps: 30,
            remainingSeconds: 0.5,
          });
          if (graceStarted?.type !== 'growthGraceStarted') {
            throw new Error('expected growthGraceStarted event');
          }
          expect(Object.isFrozen(graceStarted.regions)).toBe(true);
          expect(graceStarted.regions).toHaveLength(3);
        } else {
          // Capped 10th hit: full slow refresh, but no growth or grace band.
          expect(events.some((event) => event.type === 'snailGrew')).toBe(false);
          expect(events.some((event) => event.type === 'growthGraceStarted')).toBe(false);
          expect(snapshot.snail.growthCount).toBe(9);
          expect(snapshot.snail.heightRatio).toBe(1);
          expect(snapshot.snail.graceBands).toHaveLength(9);
        }

        // Ordering: the item's own effect is complete before growth, and growth
        // is complete before its grace band starts.
        if (hitNumber <= 9) {
          const types = eventTypes(events);
          const effectIndex = types.findIndex(
            (type) => type === 'slowStarted' || type === 'slowRefreshed',
          );
          expect(effectIndex).toBeGreaterThanOrEqual(0);
          expect(effectIndex).toBeLessThan(types.indexOf('snailGrew'));
          expect(types.indexOf('snailGrew')).toBeLessThan(
            types.indexOf('growthGraceStarted'),
          );
        }
      }
    }

    const final = session.getSnapshot();
    expect(final.step).toBe(40);
    expect(final.snail.growthCount).toBe(9);
    expect(final.snail.heightRatio).toBe(1);
    expect(final.snail.hitbox.height).toBeCloseTo(9, 12);
    expect(final.snail.hitbox.width).toBeCloseTo(10.8, 12);
    expect(final.snail.graceBands).toHaveLength(9);
    expect(final.score).toBe(Math.floor(final.distance));

    // Band 1 (created at step 2) expires at step 32; the capped 10th hit at 29
    // never created a 10th band.
    const step32 = eventsByStep.get(32)!;
    expect(step32.map((event) => event.type)).toEqual(['growthGraceEnded']);
    expect(step32[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 32,
      bandId: 1,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: false,
    });
    const expiredAt40 = final.snail.graceBands.filter((band) => band.expired);
    expect(expiredAt40.length).toBeGreaterThan(0);
    expect(final.snail.graceBands[0]).toMatchObject({ remainingSteps: 0, expired: true });
    expect(final.snail.graceBands[8]).toMatchObject({ remainingSteps: 16, expired: false });
  });

  it('第 8 次到 90%、第 9 次首次 100%；新一局回到 0 次、10%、0.90 m，已拾取状态清空', () => {
    const session = growthSession();
    for (let step = 1; step <= 23; step += 1) {
      session.step();
    }
    session.drainEvents();
    const eighth = session.getSnapshot();
    expect(eighth.snail.growthCount).toBe(8);
    expect(eighth.snail.heightRatio).toBeCloseTo(0.9, 12);
    expect(eighth.snail.hitbox.height).toBeCloseTo(8.1, 9);
    expect(eighth.snail.hitbox.width).toBeCloseTo(9.72, 9);

    for (let step = 24; step <= 26; step += 1) {
      session.step();
    }
    const ninth = session.getSnapshot();
    expect(ninth.snail.growthCount).toBe(9);
    expect(ninth.snail.heightRatio).toBe(1);
    expect(ninth.snail.hitbox.height).toBeCloseTo(9, 12);
    expect(ninth.snail.hitbox.width).toBeCloseTo(10.8, 12);
    expect(ninth.snail.hitbox.bottom).toBe(0);
    expect(ninth.snail.graceBands).toHaveLength(9);

    const fresh = new GameSession({
      templateSequence: [
        templateWithItems(
          'growth-run',
          hitSteps.map((step, index) => slowItemForStep(`hit-${index + 1}`, step)),
        ),
      ],
      initialChaseDistance: 1000,
    });
    const reset = fresh.getSnapshot();
    expect(reset.snail.growthCount).toBe(0);
    expect(reset.snail.heightRatio).toBeCloseTo(0.1, 12);
    expect(reset.snail.hitbox.height).toBeCloseTo(0.9, 12);
    expect(reset.snail.hitbox.width).toBeCloseTo(1.08, 12);
    expect(reset.snail.graceBands).toEqual([]);
    expect(reset.snail.slowRemainingSteps).toBe(0);
    expect(reset.snail.slowRemainingSeconds).toBe(0);
    expect(reset.snail.speed).toBe(7.0);
    expect(reset.items.every((item) => !item.picked && item.pickedAtStep === null)).toBe(true);
    expect(fresh.drainEvents()).toEqual([]);
  });
});
