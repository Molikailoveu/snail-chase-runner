import { describe, expect, it } from 'vitest';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { templateWithItems } from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('Ticket 09 击退的世界坐标：可越过原点、无截断、无距离上限', () => {
  it('击退可把蜗牛推到世界原点左侧负坐标；追逐距离按定义增大不截断，击退不改变速度', () => {
    // Snail starts 2 m ahead of the player (negative chase distance) and is
    // pushed across world x = 0 by the first 4.0 m knockback.
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-cross-origin', [
          knockbackItemForStep('kb-origin-1', 2),
          knockbackItemForStep('kb-origin-2', 10),
        ]),
      ],
      initialChaseDistance: -2.0,
    });
    const initial = session.getSnapshot();
    expect(initial.snail.x).toBeCloseTo(2.0, 12);
    expect(initial.chaseDistance).toBeCloseTo(-2.0, 12);
    session.step();
    expect(session.drainEvents()).toEqual([]);
    const before = session.getSnapshot();
    expect(before.step).toBe(1);
    expect(before.snail.x).toBeCloseTo(2.0 + 7.0 / 60, 9);
    expect(before.snail.x).toBeGreaterThan(0);
    expect(before.snail.speed).toBe(7.0);

    session.step();
    const first = session.getSnapshot();
    const firstEvents = session.drainEvents();
    expect(eventTypes(firstEvents)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(firstEvents[2]).toMatchObject({
      type: 'knockbackApplied',
      step: 2,
      distance: 4.0,
      snailXBefore: expect.any(Number),
      snailXAfter: expect.any(Number),
    });
    const expectedFirstX = 2.0 + (2 * 7.0) / 60 - 4.0;
    expect(first.snail.x).toBeCloseTo(expectedFirstX, 9);
    expect(first.snail.x).toBeLessThan(0);
    expect(first.snail.speed).toBe(7.0);
    // The zero origin and the 16 m screen are not clamps: the world position
    // is exactly the moved position minus 4.0 m, not max(0, ...) or similar.
    expect(first.snail.x).toBeCloseTo(before.snail.x + 7.0 / 60 - 4.0, 12);
    expect(first.chaseDistance).toBeCloseTo(first.player.x - first.snail.x, 12);
    expect(first.chaseDistance).toBeCloseTo(16.0 / 60 + 1.7666666666666666, 9);
    expect(first.chaseDistance - before.chaseDistance).toBeCloseTo(
      4.0 + (8.0 - 7.0) / 60,
      9,
    );
    const firstKnockback = firstEvents[2]!;
    if (firstKnockback.type === 'knockbackApplied') {
      expect(firstKnockback.snailXBefore).toBeCloseTo(before.snail.x + 7.0 / 60, 12);
      expect(firstKnockback.snailXAfter).toBeCloseTo(first.snail.x, 12);
      expect(firstKnockback.snailXAfter).toBeLessThan(0);
    }

    for (let step = 3; step <= 10; step += 1) {
      session.step();
      if (step < 10) {
        session.drainEvents();
      }
    }
    const second = session.getSnapshot();
    const secondEvents = session.drainEvents();
    expect(secondEvents.filter((event) => event.type === 'knockbackApplied')).toHaveLength(1);
    expect(secondEvents.find((event) => event.type === 'knockbackApplied')).toMatchObject({
      type: 'knockbackApplied',
      step: 10,
      distance: 3.0,
      previousDistance: 4.0,
      stepsSinceLastHit: 8,
      decayed: true,
      windowReset: false,
    });
    expect(second.snail.x).toBeCloseTo(2.0 + (10 * 7.0) / 60 - 4.0 - 3.0, 9);
    expect(second.snail.x).toBeLessThan(first.snail.x);
    expect(second.snail.speed).toBe(7.0);
    expect(second.chaseDistance).toBeCloseTo(second.player.x - second.snail.x, 12);
    expect(second.chaseDistance).toBeGreaterThan(first.chaseDistance);
    expect(second.chaseDistance).toBeCloseTo(80.0 / 60 + 3.833333333333333, 9);
  });

  it('追逐距离没有上限：初始 1000 m 远距时击退仍在同一步增加追逐距离与 4.0 m 位置差', () => {
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-unbounded-chase', [
          knockbackItemForStep('kb-far-hit', 2),
          knockbackItemForStep('kb-far-hit-2', 10),
        ]),
      ],
      initialChaseDistance: 1000,
    });
    const initial = session.getSnapshot();
    expect(initial.chaseDistance).toBe(1000);
    expect(initial.snail.x).toBeCloseTo(-1000, 12);
    session.step();
    session.drainEvents();
    const before = session.getSnapshot();
    session.step();
    const after = session.getSnapshot();
    session.drainEvents();
    expect(after.snail.x).toBeCloseTo(-1000 + (2 * 7.0) / 60 - 4.0, 9);
    expect(after.chaseDistance).toBeCloseTo(1000 + (2 * 1.0) / 60 + 4.0, 9);
    expect(after.chaseDistance - before.chaseDistance).toBeCloseTo(
      4.0 + (8.0 - 7.0) / 60,
      9,
    );
    expect(after.chaseDistance).toBeGreaterThan(1004);
    expect(after.snail.speed).toBe(7.0);

    for (let step = 3; step <= 10; step += 1) {
      session.step();
      session.drainEvents();
    }
    const later = session.getSnapshot();
    expect(later.snail.x).toBeCloseTo(-1000 + (10 * 7.0) / 60 - 4.0 - 3.0, 9);
    expect(later.chaseDistance).toBeCloseTo(
      1000 + (10 * 1.0) / 60 + 4.0 + 3.0,
      9,
    );
    expect(later.chaseDistance).toBeGreaterThan(1007);
    expect(later.snail.speed).toBe(7.0);
  });

  it('屏内、屏外左右与极远距离都在拾取同一步自动命中 4.0 m，不等待飞行或检查距离', () => {
    const scenarios = [
      { label: 'on-screen', initialChaseDistance: 6.0 },
      { label: 'off-screen-right-ahead', initialChaseDistance: -500 },
      { label: 'off-screen-left-behind', initialChaseDistance: 1000 },
    ];
    for (const scenario of scenarios) {
      const hitStep = 3;
      const session = new GameSession({
        templateSequence: [
          templateWithItems(`kb-anywhere-${scenario.label}`, [
            knockbackItemForStep('kb-anywhere-item', hitStep),
          ]),
        ],
        initialChaseDistance: scenario.initialChaseDistance,
      });
      for (let step = 1; step < hitStep; step += 1) {
        session.step();
        expect(session.drainEvents()).toEqual([]);
      }
      const before = session.getSnapshot();
      session.step();
      const snapshot = session.getSnapshot();
      const events = session.drainEvents();
      expect(eventTypes(events)).toEqual([
        'itemPicked',
        'itemAutoHit',
        'knockbackApplied',
        'snailGrew',
        'growthGraceStarted',
      ]);
      expect(events[2]).toMatchObject({
        type: 'knockbackApplied',
        step: hitStep,
        itemId: 'kb-anywhere-item',
        distance: 4.0,
        previousDistance: null,
        stepsSinceLastHit: null,
        decayed: false,
        windowReset: false,
        snailSpeed: 7.0,
      });
      expect(snapshot.step).toBe(hitStep);
      expect(snapshot.snail.x).toBeCloseTo(
        -scenario.initialChaseDistance + (hitStep * 7.0) / 60 - 4.0,
        9,
      );
      expect(snapshot.snail.x - before.snail.x).toBeCloseTo(7.0 / 60 - 4.0, 9);
      expect(snapshot.snail.speed).toBe(7.0);
      expect(snapshot.snail.growthCount).toBe(1);
      expect(snapshot.snail.heightRatio).toBeCloseTo(0.2, 12);
      expect(snapshot.snail.slowRemainingSteps).toBe(0);
      expect(snapshot.snail.knockbackLastHitStep).toBe(hitStep);
      expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
      expect(snapshot.snail.nextKnockbackDistance).toBe(3.0);
      expect(snapshot.chaseDistance).toBeCloseTo(snapshot.player.x - snapshot.snail.x, 12);
      expect(snapshot.chaseDistance).toBeCloseTo(
        scenario.initialChaseDistance + (hitStep * 1.0) / 60 + 4.0,
        9,
      );
      expect(events[0]).toMatchObject({
        type: 'itemPicked',
        itemKind: 'knockback',
        step: hitStep,
      });
      expect(events[1]).toMatchObject({
        type: 'itemAutoHit',
        itemKind: 'knockback',
        step: hitStep,
      });
    }
  });
});
