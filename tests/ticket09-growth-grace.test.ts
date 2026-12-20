import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { templateWithItems } from './ticket08-fixtures';
import { knockbackItem, knockbackItemForStep } from './ticket09-fixtures';

const INITIAL_SNAIL_X = -gameData.snail.initialChaseDistance;

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('Ticket 09 击退与成长/宽限：先效果后成长、独立保护带与封顶', () => {
  it('击退命中先后推再成长：每次实际成长新开 30 步带，旧带余量不刷新，全部带随当前身体位置一起移动', () => {
    const hitSteps = [2, 12, 22];
    const session = new GameSession({
      templateSequence: [
        templateWithItems(
          'kb-growth-bands',
          hitSteps.map((step, index) => knockbackItemForStep(`kb-growth-${index + 1}`, step)),
        ),
      ],
    });
    const hitEvents = new Map<number, readonly GameEvent[]>();
    for (let step = 1; step <= 23; step += 1) {
      session.step();
      hitEvents.set(step, session.drainEvents());
    }

    // Step 22 is the third hit: 4.0, 3.0 and 2.0 were subtracted, growth is
    // now three steps (30%), and bands were created at 2, 12 and 22.
    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(23);
    expect(snapshot.snail.growthCount).toBe(3);
    expect(snapshot.snail.heightRatio).toBeCloseTo(0.4, 12);
    expect(snapshot.snail.hitbox.height).toBeCloseTo(3.6, 9);
    expect(snapshot.snail.hitbox.width).toBeCloseTo(4.32, 9);
    expect(snapshot.snail.hitbox.left).toBeCloseTo(snapshot.snail.x - 2.16, 9);
    expect(snapshot.snail.hitbox.right).toBeCloseTo(snapshot.snail.x + 2.16, 9);
    expect(snapshot.snail.hitbox.bottom).toBe(0);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.x).toBeCloseTo(
      INITIAL_SNAIL_X + (23 * 7.0) / 60 - (4.0 + 3.0 + 2.0),
      9,
    );
    expect(snapshot.snail.graceBands).toHaveLength(3);
    expect(snapshot.snail.graceBands.map((band) => band.id)).toEqual([1, 2, 3]);
    expect(snapshot.snail.graceBands.map((band) => band.createdStep)).toEqual(hitSteps);
    expect(snapshot.snail.graceBands.map((band) => band.remainingSteps)).toEqual([
      9, 19, 29,
    ]);
    expect(snapshot.snail.graceBands.map((band) => band.expired)).toEqual([
      false, false, false,
    ]);
    const halfWidths = [1.08, 1.62, 2.16];
    const tops = [1.8, 2.7, 3.6];
    for (let index = 0; index < 3; index += 1) {
      const band = snapshot.snail.graceBands[index]!;
      expect(band.fromHeightRatio).toBeCloseTo(0.1 * (index + 1), 12);
      expect(band.toHeightRatio).toBeCloseTo(0.1 * (index + 2), 12);
      expect(Math.min(...band.regions.map((region) => region.left))).toBeCloseTo(
        snapshot.snail.x - halfWidths[index]!,
        9,
      );
      expect(Math.max(...band.regions.map((region) => region.right))).toBeCloseTo(
        snapshot.snail.x + halfWidths[index]!,
        9,
      );
      expect(Math.max(...band.regions.map((region) => region.top))).toBeCloseTo(
        tops[index]!,
        9,
      );
      const area = band.regions.reduce((sum, region) => sum + region.width * region.height, 0);
      const newHeight = tops[index]!;
      const oldHeight = 9 * band.fromHeightRatio;
      expect(area).toBeCloseTo(newHeight * newHeight * 1.2 - oldHeight * oldHeight * 1.2, 8);
    }

    for (const step of hitSteps) {
      const events = hitEvents.get(step)!;
      expect(eventTypes(events)).toEqual([
        'itemPicked',
        'itemAutoHit',
        'knockbackApplied',
        'snailGrew',
        'growthGraceStarted',
      ]);
    }
    const knockback = hitEvents.get(22)![2]!;
    expect(knockback).toMatchObject({
      type: 'knockbackApplied',
      step: 22,
      itemId: 'kb-growth-3',
      distance: 2.0,
      previousDistance: 3.0,
      stepsSinceLastHit: 10,
      decayed: true,
      windowReset: false,
    });
    if (knockback.type === 'knockbackApplied') {
      expect(knockback.snailXAfter).toBeCloseTo(snapshot.snail.x - 7.0 / 60, 9);
    }
    const grew = hitEvents.get(22)![3]!;
    if (grew.type === 'snailGrew') {
      expect(grew).toMatchObject({ step: 22, itemId: 'kb-growth-3', growthCount: 3 });
      expect(grew.hitbox.height).toBeCloseTo(3.6, 9);
      expect(grew.hitbox.width).toBeCloseTo(4.32, 9);
      if (knockback.type === 'knockbackApplied') {
        expect((grew.hitbox.left + grew.hitbox.right) / 2).toBeCloseTo(
          knockback.snailXAfter,
          9,
        );
      }
    } else {
      throw new Error('expected snailGrew');
    }

    // Check the third-hit snapshot itself (before the extra step 23 movement):
    // bands then had [10, 20, 30] and were anchored on the post-knockback
    // position at step 22, proving old bands moved with the pushed body.
    const at22 = new GameSession({
      templateSequence: [
        templateWithItems(
          'kb-growth-bands-22',
          hitSteps.map((step, index) => knockbackItemForStep(`kb-growth-${index + 1}`, step)),
        ),
      ],
    });
    for (let step = 1; step <= 22; step += 1) {
      at22.step();
      at22.drainEvents();
    }
    const snap22 = at22.getSnapshot();
    if (grew.type !== 'snailGrew') {
      throw new Error('expected snailGrew');
    }
    expect(grew.hitbox).toEqual(snap22.snail.hitbox);
    expect(snap22.snail.graceBands.map((band) => band.remainingSteps)).toEqual([10, 20, 30]);
    expect(snap22.snail.graceBands[0]).toMatchObject({
      createdStep: 2,
      remainingSteps: 10,
      expired: false,
    });
    expect(snap22.snail.graceBands[1]).toMatchObject({
      createdStep: 12,
      remainingSteps: 20,
      expired: false,
    });
    expect(snap22.snail.graceBands[2]).toMatchObject({
      createdStep: 22,
      remainingSteps: 30,
      expired: false,
    });
    for (let index = 0; index < 3; index += 1) {
      const band = snap22.snail.graceBands[index]!;
      expect(Math.min(...band.regions.map((region) => region.left))).toBeCloseTo(
        snap22.snail.x - halfWidths[index]!,
        9,
      );
      expect(Math.max(...band.regions.map((region) => region.right))).toBeCloseTo(
        snap22.snail.x + halfWidths[index]!,
        9,
      );
    }
  });

  it('封顶后击退完整生效并照常衰减，但不再成长、不再新增保护带', () => {
    const hitSteps = [2, 12, 22, 32, 42, 52, 62, 72, 82, 92];
    const allHitSteps = [...hitSteps, 165];
    const session = new GameSession({
      templateSequence: [
        templateWithItems(
          'kb-growth-cap',
          allHitSteps.map((step, index) => knockbackItemForStep(`kb-cap-${index + 1}`, step)),
        ),
      ],
    });
    let ninthBefore = 0;
    for (let step = 1; step <= 92; step += 1) {
      if (step === 92) {
        ninthBefore = session.getSnapshot().snail.x;
      }
      session.step();
      const events = session.drainEvents();
      if (step === 82) {
        expect(eventTypes(events).slice(0, 5)).toEqual([
          'itemPicked',
          'itemAutoHit',
          'knockbackApplied',
          'snailGrew',
          'growthGraceStarted',
        ]);
        expect(events[5]).toMatchObject({
          type: 'growthGraceEnded',
          step: 82,
          bandId: 6,
        });
      }
      if (step === 92) {
        // The capped 10th hit still applies its decayed 1.0 m knockback and
        // grows neither the snapshot counters nor a new grace band.
        expect(eventTypes(events)).toEqual([
          'itemPicked',
          'itemAutoHit',
          'knockbackApplied',
          'growthGraceEnded',
        ]);
        expect(events[3]).toMatchObject({
          type: 'growthGraceEnded',
          step: 92,
          bandId: 7,
        });
        expect(events[2]).toMatchObject({
          type: 'knockbackApplied',
          step: 92,
          itemId: 'kb-cap-10',
          distance: 1.0,
          previousDistance: 1.0,
          stepsSinceLastHit: 10,
          decayed: true,
          windowReset: false,
        });
      }
    }
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(92);
    expect(snapshot.snail.growthCount).toBe(9);
    expect(snapshot.snail.heightRatio).toBe(1);
    expect(snapshot.snail.hitbox.height).toBeCloseTo(9, 12);
    expect(snapshot.snail.hitbox.width).toBeCloseTo(10.8, 12);
    expect(snapshot.snail.graceBands).toHaveLength(9);
    expect(snapshot.snail.graceBands.map((band) => band.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(snapshot.snail.graceBands[8]).toMatchObject({
      createdStep: 82,
      remainingSteps: 20,
      expired: false,
    });
    // The 10th hit moved the snail by exactly 1.0 m despite the growth cap.
    expect(snapshot.snail.x).toBeCloseTo(ninthBefore + 7.0 / 60 - 1.0, 9);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.snail.knockbackLastHitStep).toBe(92);
    expect(snapshot.snail.knockbackLastDistance).toBe(1.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(1.0);
    expect(snapshot.snail.hitbox.left).toBeCloseTo(snapshot.snail.x - 5.4, 9);
    expect(snapshot.snail.hitbox.right).toBeCloseTo(snapshot.snail.x + 5.4, 9);

    // After the full window the next capped hit restores 4.0 m and still does
    // not grow or create a band.
    const cappedXBeforeLast = snapshot.snail.x;
    for (let step = 93; step <= 165; step += 1) {
      session.step();
      const events = session.drainEvents();
      if (step === 165) {
        expect(eventTypes(events)).toEqual([
          'itemPicked',
          'itemAutoHit',
          'knockbackApplied',
        ]);
        expect(events[2]).toMatchObject({
          type: 'knockbackApplied',
          step: 165,
          distance: 4.0,
          previousDistance: 1.0,
          stepsSinceLastHit: 73,
          decayed: false,
          windowReset: true,
        });
      }
    }
    snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(165);
    expect(snapshot.snail.x).toBeCloseTo(cappedXBeforeLast + (73 * 7.0) / 60 - 4.0, 9);
    expect(snapshot.snail.growthCount).toBe(9);
    expect(snapshot.snail.heightRatio).toBe(1);
    expect(snapshot.snail.graceBands).toHaveLength(9);
    expect(snapshot.snail.graceBands.every((band) => band.expired)).toBe(true);
    expect(snapshot.snail.knockbackLastHitStep).toBe(165);
    expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(3.0);
  });

  it('同 tick 的击退不能撤回已经发生的旧核心接触：仍立即 caught，但击退与成长写入冻结快照', () => {
    const playerSpeed = 8.0;
    const initialDistance = 0.95;
    const growthSnailX = 0.51; // after step 1 movement; old 10% core spans [-0.03, 1.05]
    const initialSnailX = growthSnailX - gameData.tiers[0]!.snailSpeed / 60;
    const session = new GameSession({
      templateSequence: [
        templateWithItems('kb-core-contact', [knockbackItem('kb-core-item', 0.9)]),
      ],
      initialDistance,
      initialChaseDistance: initialDistance - initialSnailX,
    });
    const before = session.getSnapshot();
    expect(before.phase).toBe('running');
    expect(before.player.hitbox.left).toBeCloseTo(0.65, 12);
    expect(before.snail.hitbox.right).toBeCloseTo(initialSnailX + 0.54, 12);
    expect(before.snail.hitbox.right).toBeGreaterThan(before.player.hitbox.left);

    session.step(); // step 1: pickup, knockback, growth, but the old core already touched
    const caught = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'knockbackApplied',
      'snailGrew',
      'growthGraceStarted',
      'caught',
    ]);
    expect(events[2]).toMatchObject({
      type: 'knockbackApplied',
      step: 1,
      itemId: 'kb-core-item',
      distance: 4.0,
    });
    expect(events[5]).toMatchObject({ type: 'caught', step: 1, score: 1 });
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBe(1);
    expect(caught.distance).toBeCloseTo(initialDistance + playerSpeed / 60, 12);
    expect(caught.score).toBe(1);
    expect(caught.snail.x).toBeCloseTo(growthSnailX - 4.0, 9);
    expect(caught.snail.speed).toBe(7.0);
    expect(caught.snail.knockbackLastHitStep).toBe(1);
    expect(caught.snail.knockbackLastDistance).toBe(4.0);
    expect(caught.snail.growthCount).toBe(1);
    expect(caught.snail.heightRatio).toBeCloseTo(0.2, 12);
    expect(caught.snail.hitbox.height).toBeCloseTo(1.8, 9);
    expect(caught.snail.hitbox.width).toBeCloseTo(2.16, 9);
    expect(caught.snail.hitbox.left).toBeCloseTo(growthSnailX - 4.0 - 1.08, 9);
    expect(caught.snail.hitbox.right).toBeCloseTo(growthSnailX - 4.0 + 1.08, 9);
    expect(caught.snail.graceBands).toHaveLength(1);
    expect(caught.snail.graceBands[0]).toMatchObject({
      id: 1,
      createdStep: 1,
      remainingSteps: 30,
      expired: false,
    });
    expect(Math.min(...caught.snail.graceBands[0]!.regions.map((region) => region.left))).toBeCloseTo(
      growthSnailX - 4.0 - 1.08,
      9,
    );

    const frozen = caught;
    session.pressJump();
    session.pressCrouch();
    session.releaseJump();
    for (let i = 0; i < 10; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });
});
