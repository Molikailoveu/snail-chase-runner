import { describe, expect, it } from 'vitest';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { templateWithItems } from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('Ticket 09 击退道具：首次命中、即时后推与成长宽限', () => {
  it('首次击退同一步拾取并自动命中：世界 x 立即减 4.0 m，速度不变，随后照常成长并开启 30 步宽限', () => {
    const hitStep = 3;
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-first', [knockbackItemForStep('kb-first-item', hitStep)]),
      ],
    });
    const initial = session.getSnapshot();
    expect(initial.snail.x).toBeCloseTo(-6.0, 9);
    expect(initial.snail.knockbackLastHitStep).toBeNull();
    expect(initial.snail.knockbackStepsSinceLastHit).toBeNull();
    expect(initial.snail.knockbackSecondsSinceLastHit).toBeNull();
    expect(initial.snail.knockbackLastDistance).toBe(0);
    expect(initial.snail.nextKnockbackDistance).toBe(4.0);

    for (let step = 1; step < hitStep; step += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    const before = session.getSnapshot();
    expect(before.step).toBe(hitStep - 1);
    expect(before.snail.speed).toBe(7.0);
    expect(before.snail.x).toBeCloseTo(-6.0 + ((hitStep - 1) * 7.0) / 60, 9);
    expect(before.snail.knockbackLastHitStep).toBeNull();
    expect(before.snail.nextKnockbackDistance).toBe(4.0);

    session.step();
    const hit = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
    ]);

    // This step moved the snail at its old 7.0 m/s and then subtracted 4.0 m
    // in the same tick; the runner's movement and score are unaffected.
    expect(hit.step).toBe(hitStep);
    expect(hit.snail.speed).toBe(7.0);
    expect(hit.snail.x).toBeCloseTo(-6.0 + (hitStep * 7.0) / 60 - 4.0, 9);
    expect(hit.snail.x - before.snail.x).toBeCloseTo(7.0 / 60 - 4.0, 9);
    expect(hit.chaseDistance).toBeGreaterThan(before.chaseDistance);
    expect(hit.chaseDistance).toBeCloseTo(hit.player.x - hit.snail.x, 12);
    expect(hit.player.speed).toBe(8.0);
    expect(hit.score).toBe(Math.floor(hit.distance));

    const knockback = events[2]!;
    expect(knockback).toMatchObject({
      type: 'knockbackApplied',
      step: hitStep,
      itemId: 'kb-first-item',
      distance: 4.0,
      previousDistance: null,
      stepsSinceLastHit: null,
      decayed: false,
      windowReset: false,
      snailSpeed: 7.0,
    });
    if (knockback.type !== 'knockbackApplied') {
      throw new Error('expected knockbackApplied');
    }
    expect(knockback.snailXBefore).toBeCloseTo(before.snail.x + 7.0 / 60, 12);
    expect(knockback.snailXAfter).toBeCloseTo(hit.snail.x, 12);

    // Public window facts after the first hit: this step is step 0 of the
    // window, so a hit on the next step would already be the 3.0 m tier.
    expect(hit.snail.knockbackLastHitStep).toBe(hitStep);
    expect(hit.snail.knockbackStepsSinceLastHit).toBe(0);
    expect(hit.snail.knockbackSecondsSinceLastHit).toBe(0);
    expect(hit.snail.knockbackLastDistance).toBe(4.0);
    expect(hit.snail.nextKnockbackDistance).toBe(3.0);

    // Growth happens strictly after the knockback: the enlarged hitbox and the
    // fresh grace band are anchored on the pushed-back world position.
    expect(hit.snail.growthCount).toBe(1);
    expect(hit.snail.heightRatio).toBeCloseTo(0.2, 12);
    expect(hit.snail.hitbox.height).toBeCloseTo(1.8, 9);
    expect(hit.snail.hitbox.width).toBeCloseTo(2.16, 9);
    expect(hit.snail.hitbox.left).toBeCloseTo(hit.snail.x - 1.08, 9);
    expect(hit.snail.hitbox.right).toBeCloseTo(hit.snail.x + 1.08, 9);
    expect(hit.snail.graceBands).toHaveLength(1);
    const band = hit.snail.graceBands[0]!;
    expect(band).toMatchObject({
      id: 1,
      createdStep: hitStep,
      remainingSteps: 30,
      remainingSeconds: 0.5,
      expired: false,
      fromHeightRatio: 0.1,
      toHeightRatio: 0.2,
    });
    expect(Math.min(...band.regions.map((region) => region.left))).toBeCloseTo(
      hit.snail.x - 1.08,
      9,
    );
    expect(Math.max(...band.regions.map((region) => region.right))).toBeCloseTo(
      hit.snail.x + 1.08,
      9,
    );
    const runway = events.find((event) => event.type === 'itemPicked');
    expect(runway).toMatchObject({
      type: 'itemPicked',
      step: hitStep,
      itemKind: 'knockback',
      itemId: 'kb-first-item',
    });
    const autoHit = events.find((event) => event.type === 'itemAutoHit');
    expect(autoHit).toMatchObject({
      type: 'itemAutoHit',
      step: hitStep,
      itemKind: 'knockback',
      itemId: 'kb-first-item',
    });

    expect(hit.items.find((item) => item.id === 'kb-first-item')).toMatchObject({
      kind: 'knockback',
      picked: true,
      pickedAtStep: hitStep,
    });

    // Snapshot stays immutable with the new fields.
    expect(Object.isFrozen(hit)).toBe(true);
    expect(Object.isFrozen(hit.snail)).toBe(true);

    // The item is consumed exactly once; later steps keep its picked state and
    // produce no second hit or effect.
    for (let step = hitStep + 1; step <= hitStep + 12; step += 1) {
      session.step();
      const later = session.getSnapshot();
      const laterEvents = session.drainEvents();
      expect(laterEvents.some((event) => event.type === 'itemPicked')).toBe(false);
      expect(laterEvents.some((event) => event.type === 'knockbackApplied')).toBe(false);
      expect(later.items.find((item) => item.id === 'kb-first-item')).toMatchObject({
        picked: true,
        pickedAtStep: hitStep,
      });
      expect(later.snail.growthCount).toBe(1);
    }
  });
});
