import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import {
  TIER1_PLAYER_SPEED,
  slowItemForStep,
  templateWithItems,
} from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';

const INITIAL_SNAIL_X = -gameData.snail.initialChaseDistance;

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

function knockbackPayloads(events: readonly GameEvent[]) {
  return events
    .filter((event): event is Extract<GameEvent, { type: 'knockbackApplied' }> => {
      return event.type === 'knockbackApplied';
    })
    .map((event) => ({
      step: event.step,
      itemId: event.itemId,
      distance: event.distance,
      previousDistance: event.previousDistance,
      stepsSinceLastHit: event.stepsSinceLastHit,
      decayed: event.decayed,
      windowReset: event.windowReset,
      snailSpeed: event.snailSpeed,
      snailXBefore: event.snailXBefore,
      snailXAfter: event.snailXAfter,
    }));
}

describe('Ticket 09 减速与击退相互独立、可交替与同 tick 共存', () => {
  it('减速命中不推进、不重置、不暂停击退窗口；击退命中也不刷新或清除减速，二者独立到期', () => {
    // Knockback at step 2 (4.0), slow at step 13, knockback at step 74: the
    // second knockback is 61 steps after the slow hit but exactly 72 steps
    // after the last knockback hit, so it must be the 3.0 m tier.
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-slow-independent', [
          knockbackItemForStep('kb-a', 2),
          slowItemForStep('slow-a', 13),
          knockbackItemForStep('kb-b', 74),
        ]),
      ],
    });
    const eventsAt = new Map<number, readonly GameEvent[]>();
    for (let step = 1; step <= 104; step += 1) {
      session.step();
      eventsAt.set(step, session.drainEvents());
    }

    for (const [step, events] of eventsAt) {
      if (step !== 2 && step !== 13 && step !== 74 && step !== 103) {
        expect(knockbackPayloads(events)).toEqual([]);
      }
    }
    expect(eventTypes(eventsAt.get(13)!)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(eventTypes(eventsAt.get(74)!)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);

    // The slow hit does not count as a knockback hit and does not reset the
    // combo window: its event carries the slowed speed, and at step 74 the
    // knockback still sees the 72-step interval since step 2.
    const slowEvents = eventsAt.get(13)!;
    expect(slowEvents[2]).toMatchObject({
      type: 'slowStarted',
      step: 13,
      itemId: 'slow-a',
      remainingSteps: 90,
      snailSpeed: 3.5,
    });
    const kbAt74 = knockbackPayloads(eventsAt.get(74)!);
    expect(kbAt74).toHaveLength(1);
    expect(kbAt74[0]).toMatchObject({
      step: 74,
      itemId: 'kb-b',
      distance: 3.0,
      previousDistance: 4.0,
      stepsSinceLastHit: 72,
      decayed: true,
      windowReset: false,
      snailSpeed: 3.5,
    });
    const xBefore74 = INITIAL_SNAIL_X + (13 * 7.0 + 61 * 3.5) / 60 - 4.0;
    expect(kbAt74[0]!.snailXBefore).toBeCloseTo(xBefore74, 9);
    expect(kbAt74[0]!.snailXAfter).toBeCloseTo(xBefore74 - 3.0, 9);

    // The knockback at step 74 leaves the slow untouched: 90 - 61 = 29 steps
    // remain and the snail still moves at 3.5 m/s.
    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(104);
    expect(snapshot.snail.knockbackLastHitStep).toBe(74);
    expect(snapshot.snail.knockbackStepsSinceLastHit).toBe(30);
    expect(snapshot.snail.knockbackSecondsSinceLastHit).toBeCloseTo(0.5, 12);
    expect(snapshot.snail.knockbackLastDistance).toBe(3.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(2.0);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.slowRemainingSeconds).toBe(0);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.growthCount).toBe(3);
    // Step 104 is the first step after slowEnded: the restored 7.0 m/s moved
    // the snail once more, while the 104-step position includes that move.
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + (13 * 7.0 + 90 * 3.5 + 7.0) / 60 - 7.0,
      9,
    );
    // Slow expired at 13 + 90 = 103; its expiry emitted only slowEnded and
    // did not clear the still-active knockback decay state (last hit 74 gives
    // 29 steps since, so the next hit would still be the 2.0 m tier).
    expect(eventTypes(eventsAt.get(103)!)).toEqual(['slowEnded']);
    expect(eventTypes(eventsAt.get(104)!)).toEqual(['growthGraceEnded']);
  });

  it('即使减速刚命中，严格超过 72 步的击退仍恢复 4.0：减速不会冒充上次击退时刻', () => {
    const session = new GameSession({
      templateSequence: [
        templateWithItems('slow-does-not-reset-kb', [
          knockbackItemForStep('kb-first', 2),
          slowItemForStep('slow-late', 70),
          knockbackItemForStep('kb-late', 75),
        ]),
      ],
    });
    for (let step = 1; step <= 75; step += 1) {
      session.step();
      if (step < 75) {
        session.drainEvents();
      }
    }
    const events = session.drainEvents();
    const kb = knockbackPayloads(events);
    expect(kb).toHaveLength(1);
    expect(kb[0]).toMatchObject({
      step: 75,
      itemId: 'kb-late',
      distance: 4.0,
      previousDistance: 4.0,
      stepsSinceLastHit: 73,
      decayed: false,
      windowReset: true,
      snailSpeed: 3.5,
    });
    const snapshot = session.getSnapshot();
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(85);
    expect(snapshot.snail.slowRemainingSeconds).toBeCloseTo(85 / 60, 12);
    expect(snapshot.snail.knockbackLastHitStep).toBe(75);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(3.0);
    expect(snapshot.snail.growthCount).toBe(3);
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + (70 * 7.0 + 5 * 3.5) / 60 - 8.0,
      9,
    );
  });

  it('同一 tick 先减速后击退：按首次接触顺序依次结算，先减速再击退再各自成长，两种效果并存', () => {
    const hitStep = 3;
    const x0 = (TIER1_PLAYER_SPEED * (hitStep - 1)) / 60;
    const nearSlow = {
      ...slowItemForStep('near-slow', hitStep),
      x: x0 + 0.3 + 0.02,
    };
    const farKnockback = {
      ...knockbackItemForStep('far-knockback', hitStep),
      x: x0 + 0.3 + 0.08,
    };
    // Declared knockback first to prove resolution follows first contact.
    const session = new GameSession({
      templateSequence: [
        templateWithItems('same-tick-slow-then-kb', [farKnockback, nearSlow]),
      ],
    });
    for (let i = 0; i < hitStep - 1; i += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(events[0]).toMatchObject({ type: 'itemPicked', itemId: 'near-slow', itemKind: 'slow' });
    expect(events[2]).toMatchObject({ type: 'slowStarted', snailSpeed: 3.5, remainingSteps: 90 });
    expect(events[5]).toMatchObject({
      type: 'itemPicked',
      itemId: 'far-knockback',
      itemKind: 'knockback',
    });
    expect(knockbackPayloads(events)[0]).toMatchObject({
      step: hitStep,
      itemId: 'far-knockback',
      distance: 4.0,
      previousDistance: null,
      stepsSinceLastHit: null,
      decayed: false,
      windowReset: false,
      snailSpeed: 3.5,
    });
    expect(snapshot.snail.x).toBeCloseTo(INITIAL_SNAIL_X + (hitStep * 7.0) / 60 - 4.0, 9);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(3.0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(hitStep);
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.heightRatio).toBeCloseTo(0.3, 12);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    expect(snapshot.snail.graceBands.map((band) => band.remainingSteps)).toEqual([30, 30]);
    expect(snapshot.snail.graceBands.map((band) => band.createdStep)).toEqual([
      hitStep,
      hitStep,
    ]);
    expect(snapshot.snail.hitbox.left).toBeCloseTo(snapshot.snail.x - 1.62, 9);
    expect(snapshot.snail.hitbox.right).toBeCloseTo(snapshot.snail.x + 1.62, 9);
  });

  it('同一 tick 先击退后减速：相反顺序同样共存，击退事件保留当时未减速的速度，减速随后生效', () => {
    const hitStep = 3;
    const x0 = (TIER1_PLAYER_SPEED * (hitStep - 1)) / 60;
    const nearKnockback = {
      ...knockbackItemForStep('near-knockback', hitStep),
      x: x0 + 0.3 + 0.02,
    };
    const farSlow = {
      ...slowItemForStep('far-slow', hitStep),
      x: x0 + 0.3 + 0.08,
    };
    const session = new GameSession({
      templateSequence: [
        templateWithItems('same-tick-kb-then-slow', [farSlow, nearKnockback]),
      ],
    });
    for (let i = 0; i < hitStep - 1; i += 1) {
      session.step();
    }
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(events[0]).toMatchObject({ type: 'itemPicked', itemId: 'near-knockback' });
    expect(knockbackPayloads(events)[0]).toMatchObject({
      step: hitStep,
      itemId: 'near-knockback',
      distance: 4.0,
      snailSpeed: 7.0,
    });
    expect(events[7]).toMatchObject({
      type: 'slowStarted',
      step: hitStep,
      itemId: 'far-slow',
      remainingSteps: 90,
      snailSpeed: 3.5,
    });
    expect(snapshot.snail.x).toBeCloseTo(INITIAL_SNAIL_X + (hitStep * 7.0) / 60 - 4.0, 9);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(hitStep);
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    // Growth for both hits is anchored on the post-knockback position.
    expect(snapshot.snail.hitbox.left).toBeCloseTo(snapshot.snail.x - 1.62, 9);
    expect(snapshot.snail.hitbox.right).toBeCloseTo(snapshot.snail.x + 1.62, 9);
  });

  it('同一 tick 两个击退按首次接触顺序结算：第一次 4.0，第二次立即按窗口衰减为 3.0，同 tick 各自成长与宽限', () => {
    const hitStep = 3;
    const x0 = (TIER1_PLAYER_SPEED * (hitStep - 1)) / 60;
    const near = {
      ...knockbackItemForStep('near-kb', hitStep),
      x: x0 + 0.3 + 0.02,
    };
    const far = {
      ...knockbackItemForStep('far-kb', hitStep),
      x: x0 + 0.3 + 0.08,
    };
    const session = new GameSession({
      templateSequence: [templateWithItems('same-tick-two-kb', [far, near])],
    });
    for (let i = 0; i < hitStep - 1; i += 1) {
      session.step();
    }
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);
    const knockbacks = knockbackPayloads(events);
    expect(knockbacks).toHaveLength(2);
    expect(knockbacks[0]).toMatchObject({
      step: hitStep,
      itemId: 'near-kb',
      distance: 4.0,
      previousDistance: null,
      stepsSinceLastHit: null,
      decayed: false,
      windowReset: false,
    });
    expect(knockbacks[1]).toMatchObject({
      step: hitStep,
      itemId: 'far-kb',
      distance: 3.0,
      previousDistance: 4.0,
      stepsSinceLastHit: 0,
      decayed: true,
      windowReset: false,
    });
    expect(knockbacks[1]!.snailXBefore).toBeCloseTo(knockbacks[0]!.snailXAfter, 12);
    expect(knockbacks[1]!.snailXAfter).toBeCloseTo(knockbacks[1]!.snailXBefore - 3.0, 12);
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + (hitStep * 7.0) / 60 - 7.0,
      9,
    );
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(hitStep);
    expect(snapshot.snail.knockbackLastDistance).toBe(3.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(2.0);
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.heightRatio).toBeCloseTo(0.3, 12);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    expect(snapshot.snail.graceBands.map((band) => band.remainingSteps)).toEqual([30, 30]);
    expect(snapshot.snail.graceBands.map((band) => band.toHeightRatio)).toEqual([
      expect.closeTo(0.2, 12),
      expect.closeTo(0.3, 12),
    ]);
    const pickedIds = events
      .filter((event) => event.type === 'itemPicked')
      .map((event) => event.itemId);
    expect(pickedIds).toEqual(['near-kb', 'far-kb']);
  });

  it('击退窗口随时间过期也不清除仍在生效的减速；减速结束后两者状态互不影响', () => {
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-window-expiry-keeps-slow', [
          knockbackItemForStep('kb-early', 2),
          slowItemForStep('slow-early', 3),
        ]),
      ],
    });
    for (let step = 1; step <= 75; step += 1) {
      session.step();
      session.drainEvents();
    }
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(75);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(18);
    expect(snapshot.snail.knockbackLastHitStep).toBe(2);
    expect(snapshot.snail.knockbackStepsSinceLastHit).toBe(73);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(4.0);
    expect(snapshot.snail.growthCount).toBe(2);

    for (let step = 76; step <= 92; step += 1) {
      session.step();
      session.drainEvents();
    }
    snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(92);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(1);

    session.step(); // step 93 = slow hit at step 3 + 90 steps
    snapshot = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual(['slowEnded']);
    expect(snapshot.step).toBe(93);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(2);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(4.0);
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + (3 * 7.0 + 90 * 3.5) / 60 - 4.0,
      9,
    );
  });

  it('已有击退窗口时同 tick 再命中减速与击退：减速不重置窗口，第二击击退仍按 72 步内规则衰减为 3.0', () => {
    const hitStep = 12;
    const x0 = (TIER1_PLAYER_SPEED * (hitStep - 1)) / 60;
    const nearSlow = {
      ...slowItemForStep('tick-slow', hitStep),
      x: x0 + 0.3 + 0.02,
    };
    const farKnockback = {
      ...knockbackItemForStep('tick-kb', hitStep),
      x: x0 + 0.3 + 0.08,
    };
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-window-with-same-tick-slow', [
          knockbackItemForStep('early-kb', 2),
          farKnockback,
          nearSlow,
        ]),
      ],
    });
    for (let step = 1; step <= hitStep; step += 1) {
      session.step();
      if (step < hitStep) {
        session.drainEvents();
      }
    }
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(knockbackPayloads(events)[0]).toMatchObject({
      step: hitStep,
      itemId: 'tick-kb',
      distance: 3.0,
      previousDistance: 4.0,
      stepsSinceLastHit: 10,
      decayed: true,
      windowReset: false,
      snailSpeed: 3.5,
    });
    const snapshot = session.getSnapshot();
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.knockbackLastHitStep).toBe(hitStep);
    expect(snapshot.snail.knockbackLastDistance).toBe(3.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(2.0);
    expect(snapshot.snail.growthCount).toBe(3);
    expect(snapshot.snail.graceBands).toHaveLength(3);
    const movementBefore = (2 * 7.0 + 10 * 7.0) / 60;
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + movementBefore - 4.0 - 3.0,
      9,
    );
  });
});
