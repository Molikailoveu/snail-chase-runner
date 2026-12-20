import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { templateWithItems } from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';

const BASE_SNAIL_X = -gameData.snail.initialChaseDistance;

interface KnockbackPayload {
  readonly step: number;
  readonly distance: number;
  readonly previousDistance: number | null;
  readonly stepsSinceLastHit: number | null;
  readonly decayed: boolean;
  readonly windowReset: boolean;
}

function knockbackEvents(events: readonly GameEvent[]): KnockbackPayload[] {
  return events
    .filter((event): event is Extract<GameEvent, { type: 'knockbackApplied' }> => {
      return event.type === 'knockbackApplied';
    })
    .map((event) => ({
      step: event.step,
      distance: event.distance,
      previousDistance: event.previousDistance,
      stepsSinceLastHit: event.stepsSinceLastHit,
      decayed: event.decayed,
      windowReset: event.windowReset,
    }));
}

function sessionWithKnockbacksAt(id: string, hitSteps: readonly number[]): GameSession {
  return new GameSession({
    templateSequence: [
      templateWithItems(
        id,
        hitSteps.map((step, index) => knockbackItemForStep(`${id}-item-${index + 1}`, step)),
      ),
    ],
  });
}

describe('Ticket 09 击退衰减：步边界、序列与每次重开窗口', () => {
  it('1.20 s 内连续命中依次为 4.0→3.0→2.0→1.0→1.0→1.0，每次命中都立即后推并公开下一击距离', () => {
    const hitSteps = [2, 12, 22, 32, 42, 52];
    const expectedDistances = [4.0, 3.0, 2.0, 1.0, 1.0, 1.0];
    const session = sessionWithKnockbacksAt('kb-combo', hitSteps);
    let cumulative = 0;

    for (let index = 0; index < hitSteps.length; index += 1) {
      const hitStep = hitSteps[index]!;
      while (session.getSnapshot().step < hitStep - 1) {
        session.step();
        expect(session.drainEvents()).toEqual([]);
      }
      const before = session.getSnapshot();
      expect(before.snail.x).toBeCloseTo(
        BASE_SNAIL_X + (7.0 * (hitStep - 1)) / 60 - cumulative,
        9,
      );
      session.step();
      const after = session.getSnapshot();
      const events = session.drainEvents();
      const knockbacks = knockbackEvents(events);
      expect(knockbacks).toHaveLength(1);
      const distance = expectedDistances[index]!;
      cumulative += distance;
      const expectedPrevious = index === 0 ? null : expectedDistances[index - 1]!;
      const expectedInterval = index === 0 ? null : hitStep - hitSteps[index - 1]!;
      expect(knockbacks[0]).toEqual({
        step: hitStep,
        distance,
        previousDistance: expectedPrevious,
        stepsSinceLastHit: expectedInterval,
        decayed: index > 0,
        windowReset: false,
      });
      expect(after.snail.speed).toBe(7.0);
      expect(after.snail.x).toBeCloseTo(
        BASE_SNAIL_X + (7.0 * hitStep) / 60 - cumulative,
        9,
      );
      expect(after.snail.knockbackLastHitStep).toBe(hitStep);
      expect(after.snail.knockbackStepsSinceLastHit).toBe(0);
      expect(after.snail.knockbackSecondsSinceLastHit).toBe(0);
      expect(after.snail.knockbackLastDistance).toBe(distance);
      expect(after.snail.nextKnockbackDistance).toBe(
        Math.max(1.0, distance - 1.0),
      );
      expect(after.snail.growthCount).toBe(index + 1);
    }
  });

  it('恰好相隔 72 个固定步仍执行下一档递减；相隔 73 步才恢复全额 4.0', () => {
    const exact = sessionWithKnockbacksAt('kb-exact-72', [2, 74]);
    for (let step = 1; step <= 74; step += 1) {
      exact.step();
      const events = exact.drainEvents();
      if (step === 2) {
        expect(knockbackEvents(events)[0]).toMatchObject({
          step: 2,
          distance: 4.0,
          previousDistance: null,
          stepsSinceLastHit: null,
          decayed: false,
          windowReset: false,
        });
      } else if (step === 74) {
        expect(knockbackEvents(events)).toEqual([
          {
            step: 74,
            distance: 3.0,
            previousDistance: 4.0,
            stepsSinceLastHit: 72,
            decayed: true,
            windowReset: false,
          },
        ]);
      } else {
        expect(knockbackEvents(events)).toEqual([]);
        expect(events.every((event) => event.type === 'growthGraceEnded')).toBe(true);
      }
    }
    const exactAfter = exact.getSnapshot();
    expect(exactAfter.step).toBe(74);
    expect(exactAfter.snail.x).toBeCloseTo(BASE_SNAIL_X + (7.0 * 74) / 60 - 7.0, 9);
    expect(exactAfter.snail.knockbackLastDistance).toBe(3.0);
    expect(exactAfter.snail.knockbackLastHitStep).toBe(74);

    const beyond = sessionWithKnockbacksAt('kb-beyond-72', [2, 75]);
    for (let step = 1; step <= 75; step += 1) {
      beyond.step();
      const events = beyond.drainEvents();
      if (step === 75) {
        expect(knockbackEvents(events)).toEqual([
          {
            step: 75,
            distance: 4.0,
            previousDistance: 4.0,
            stepsSinceLastHit: 73,
            decayed: false,
            windowReset: true,
          },
        ]);
      } else if (step !== 2) {
        expect(knockbackEvents(events)).toEqual([]);
        expect(events.every((event) => event.type === 'growthGraceEnded')).toBe(true);
      }
    }
    const beyondAfter = beyond.getSnapshot();
    expect(beyondAfter.step).toBe(75);
    expect(beyondAfter.snail.x).toBeCloseTo(BASE_SNAIL_X + (7.0 * 75) / 60 - 8.0, 9);
    expect(beyondAfter.snail.knockbackLastDistance).toBe(4.0);
    expect(beyondAfter.snail.nextKnockbackDistance).toBe(3.0);
    expect(beyondAfter.snail.knockbackLastHitStep).toBe(75);
  });

  it('每次击退命中都从本次重新起算窗口：上次后第 82 步命中仍是 2.0，再严格超过 72 步才回 4.0', () => {
    // Hits: step 2 (4.0), step 12 (3.0); step 84 is 82 steps after step 2 but
    // exactly 72 steps after step 12, so the window must have restarted at 12.
    const session = sessionWithKnockbacksAt('kb-restart', [2, 12, 84, 157]);
    const observed: KnockbackPayload[] = [];
    for (let step = 1; step <= 157; step += 1) {
      session.step();
      observed.push(...knockbackEvents(session.drainEvents()));
    }
    expect(observed).toEqual([
      {
        step: 2,
        distance: 4.0,
        previousDistance: null,
        stepsSinceLastHit: null,
        decayed: false,
        windowReset: false,
      },
      {
        step: 12,
        distance: 3.0,
        previousDistance: 4.0,
        stepsSinceLastHit: 10,
        decayed: true,
        windowReset: false,
      },
      {
        step: 84,
        distance: 2.0,
        previousDistance: 3.0,
        stepsSinceLastHit: 72,
        decayed: true,
        windowReset: false,
      },
      {
        step: 157,
        distance: 4.0,
        previousDistance: 2.0,
        stepsSinceLastHit: 73,
        decayed: false,
        windowReset: true,
      },
    ]);
    const after = session.getSnapshot();
    expect(after.snail.x).toBeCloseTo(
      BASE_SNAIL_X + (7.0 * 157) / 60 - (4.0 + 3.0 + 2.0 + 4.0),
      9,
    );
    expect(after.snail.knockbackLastDistance).toBe(4.0);
    expect(after.snail.nextKnockbackDistance).toBe(3.0);
  });

  it('没有新击退命中时窗口也随模拟时间自然经过：步 73 末下一击仍为 3.0，步 74 末恢复 4.0', () => {
    const session = sessionWithKnockbacksAt('kb-time-only', [2]);
    for (let step = 1; step <= 74; step += 1) {
      session.step();
      const events = session.drainEvents();
      if (step === 2) {
        expect(knockbackEvents(events)).toHaveLength(1);
      } else {
        // Only expiry events from the growth band may occur; the combo window
        // itself emits nothing as simulated time passes.
        expect(knockbackEvents(events)).toEqual([]);
        expect(events.every((event) => event.type === 'growthGraceEnded')).toBe(true);
      }
      if (step >= 2) {
        const snapshot = session.getSnapshot();
        expect(snapshot.snail.knockbackLastHitStep).toBe(2);
        expect(snapshot.snail.knockbackStepsSinceLastHit).toBe(step - 2);
        expect(snapshot.snail.knockbackSecondsSinceLastHit).toBeCloseTo(
          ((step - 2) * 1) / 60,
          12,
        );
        expect(snapshot.snail.knockbackLastDistance).toBe(4.0);
        // A hit on the next step would come at a gap of (step - 2) + 1 steps.
        // Up to the end of step 73 that gap is at most 72, so it would decay;
        // from the end of step 74 it is 73 and the full 4.0 is restored.
        expect(snapshot.snail.nextKnockbackDistance).toBe(step < 74 ? 3.0 : 4.0);
      }
    }
    const at74 = session.getSnapshot();
    expect(at74.step).toBe(74);
    expect(at74.snail.knockbackStepsSinceLastHit).toBe(72);
    expect(at74.snail.nextKnockbackDistance).toBe(4.0);
    expect(at74.snail.knockbackLastDistance).toBe(4.0);
    expect(at74.snail.x).toBeCloseTo(BASE_SNAIL_X + (7.0 * 74) / 60 - 4.0, 9);
  });

  it('新一局重置击退衰减：同配置两个实例逐步一致，新实例首次命中仍为 4.0 m', () => {
    const config = {
      seed: 9090,
      templateSequence: [
        templateWithItems('kb-deterministic', [
          knockbackItemForStep('kb-det-1', 2),
          knockbackItemForStep('kb-det-2', 12),
          knockbackItemForStep('kb-det-3', 84),
        ]),
      ],
    };
    const first = new GameSession(config);
    const second = new GameSession(config);
    const firstEvents: GameEvent[] = [];
    for (let step = 1; step <= 95; step += 1) {
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      const firstDrained = first.drainEvents();
      const secondDrained = second.drainEvents();
      expect(secondDrained).toEqual(firstDrained);
      firstEvents.push(...firstDrained);
    }
    expect(knockbackEvents(firstEvents).map((event) => event.distance)).toEqual([
      4.0, 3.0, 2.0,
    ]);
    expect(first.getSnapshot().snail.knockbackLastDistance).toBe(2.0);

    const fresh = new GameSession(config);
    const initial = fresh.getSnapshot();
    expect(initial.step).toBe(0);
    expect(initial.snail.knockbackLastHitStep).toBeNull();
    expect(initial.snail.knockbackStepsSinceLastHit).toBeNull();
    expect(initial.snail.knockbackSecondsSinceLastHit).toBeNull();
    expect(initial.snail.knockbackLastDistance).toBe(0);
    expect(initial.snail.nextKnockbackDistance).toBe(4.0);
    expect(initial.snail.speed).toBe(7.0);
    expect(initial.snail.x).toBeCloseTo(BASE_SNAIL_X, 9);
    expect(initial.snail.growthCount).toBe(0);
    expect(fresh.drainEvents()).toEqual([]);

    for (let step = 1; step <= 2; step += 1) {
      fresh.step();
    }
    const firstHitEvents = fresh.drainEvents();
    // Step 1 has no events: drain it explicitly before reading step 2's.
    expect(knockbackEvents(firstHitEvents)).toHaveLength(1);
    expect(knockbackEvents(firstHitEvents)[0]).toMatchObject({
      step: 2,
      distance: 4.0,
      stepsSinceLastHit: null,
      decayed: false,
      windowReset: false,
    });
    expect(fresh.getSnapshot().snail.knockbackLastDistance).toBe(4.0);
  });
});
