import { describe, expect, it } from 'vitest';
import type { ObstacleData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';

/**
 * Regression / characterization for the reported "low obstacle graze" case.
 *
 * User expectation: while a jump is rising, even a shallow touch of a low
 * obstacle with the feet must count as a collision and apply the complete
 * ordinary speed penalty (8.0 -> 4.0, then the usual recovery), not a lighter
 * by-body-part injury.
 *
 * Current public behaviour already does that for the touch itself: every
 * closed-hitbox contact settles the same complete ordinary hit, whether the
 * runner is grounded or airborne. The big feel difference in the report comes
 * from the three-block low group: running through it on the ground produces
 * several independent hits (ordinary hit -> full stall -> ordinary deduction),
 * while a rising jump that clips only the first block may clear the other two,
 * so it can take just the single complete ordinary hit. These tests pin both
 * faces of that behaviour so a future change cannot silently weaken the hit
 * rule or the multi-obstacle outcome.
 */

const LOW_TOP = 0.8;

function templateWith(id: string, xs: readonly number[]): TrackTemplate {
  const obstacles: ObstacleData[] = xs.map((x, index) => ({
    id: `low-${String.fromCharCode('a'.charCodeAt(0) + index)}`,
    kind: 'low',
    x,
    width: 1.2,
    height: 0.8,
  }));
  return {
    id,
    tier: 1,
    lengthMeters: 300,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

/** Runs fixed steps, optionally queueing public input at the start of a step. */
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

type ObstacleHitEvent = Extract<GameEvent, { type: 'obstacleHit' }>;

function obstacleHits(events: readonly GameEvent[]): ObstacleHitEvent[] {
  return events.filter((event): event is ObstacleHitEvent => event.type === 'obstacleHit');
}

describe('低处单障碍：直接地面撞与上升中脚部擦碰同吃一次完整普通受击', () => {
  it('直接地面撞单块低障碍：8.0→4.0，标记恢复，30 个固定步后回满 8.0', () => {
    const session = new GameSession({
      templateSequence: [templateWith('graze-single', [12])],
      offscreenCatchUpRatio: 0,
    });

    const events = advance(session, 88);
    expect(events.map((event) => event.type)).toEqual(['obstacleHit']);
    const hit = events[0];
    if (hit?.type !== 'obstacleHit') {
      throw new Error('expected one obstacleHit event');
    }
    expect(hit).toMatchObject({
      type: 'obstacleHit',
      step: 88,
      obstacleId: 'low-a',
      obstacleKind: 'low',
      templateId: 'graze-single',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });

    const hitSnapshot = session.getSnapshot();
    expect(hitSnapshot.step).toBe(88);
    expect(hitSnapshot.phase).toBe('running');
    expect(hitSnapshot.player.speed).toBe(4.0);
    expect(hitSnapshot.player.recovering).toBe(true);
    expect(hitSnapshot.player.fullStallUsedThisRecovery).toBe(false);
    expect(hitSnapshot.player.grounded).toBe(true);
    expect(hitSnapshot.player.airborne).toBe(false);
    expect(hitSnapshot.player.y).toBe(0);

    // Recovery is still in progress one step before its 30-step completion.
    expect(advance(session, 29)).toEqual([]);
    const beforeCompletion = session.getSnapshot();
    expect(beforeCompletion.step).toBe(117);
    expect(beforeCompletion.player.speed).toBeLessThan(8.0);
    expect(beforeCompletion.player.recovering).toBe(true);

    const completion = advance(session, 1);
    expect(completion.map((event) => event.type)).toEqual(['recoveryCompleted']);
    expect(completion[0]).toMatchObject({
      type: 'recoveryCompleted',
      step: 118,
      speed: 8.0,
    });
    const recovered = session.getSnapshot();
    expect(recovered.step).toBe(118);
    expect(recovered.player.speed).toBe(8.0);
    expect(recovered.player.recovering).toBe(false);
    expect(recovered.player.fullStallUsedThisRecovery).toBe(false);
  });

  it('上升中脚底落在 0<y<0.8 擦到单块低障碍：同样 8.0→4.0，30 个固定步后回满', () => {
    const session = new GameSession({
      templateSequence: [templateWith('graze-single', [12])],
      offscreenCatchUpRatio: 0,
    });

    // Tap jump: press and release are queued for the same next step (83).
    const events = advance(session, 88, (nextStep) => {
      if (nextStep === 83) {
        session.pressJump();
        session.releaseJump();
      }
    });
    expect(events.map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'obstacleHit',
    ]);
    expect(events[0]).toMatchObject({ type: 'firstJumpStarted', step: 83 });

    const hit = events[1];
    if (hit?.type !== 'obstacleHit') {
      throw new Error('expected one obstacleHit event');
    }
    expect(hit).toMatchObject({
      type: 'obstacleHit',
      step: 88,
      obstacleId: 'low-a',
      obstacleKind: 'low',
      templateId: 'graze-single',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });

    const hitSnapshot = session.getSnapshot();
    expect(hitSnapshot.step).toBe(88);
    expect(hitSnapshot.phase).toBe('running');
    const player = hitSnapshot.player;
    // Public geometry proves this is a rising, foot-only graze: the foot sits
    // inside the 0..0.8 block, the standing body extends above its top, and
    // only a thin strip above the feet overlaps.
    expect(player.airborne).toBe(true);
    expect(player.grounded).toBe(false);
    expect(player.verticalSpeed).toBeGreaterThan(0);
    expect(player.verticalSpeed).toBeCloseTo(5.563560920082657, 9);
    expect(player.y).toBeCloseTo(0.7163560920082659, 9);
    expect(player.y).toBeGreaterThan(0);
    expect(player.y).toBeLessThan(LOW_TOP);
    expect(player.hitbox.height).toBe(1.0);
    expect(player.hitbox.bottom).toBeCloseTo(player.y, 9);
    expect(player.hitbox.top).toBeGreaterThan(LOW_TOP);
    expect(LOW_TOP - player.y).toBeLessThan(0.1);
    // Same complete ordinary penalty and the same recovery flag as the grounded hit.
    expect(player.speed).toBe(4.0);
    expect(player.recovering).toBe(true);
    expect(player.fullStallUsedThisRecovery).toBe(false);
    expect(events.some((event) => event.type === 'fullStallTriggered')).toBe(false);

    // Step 115 is the landing; neither it nor any other event after the hit is
    // another obstacle hit. Recovery still finishes 30 steps after step 88.
    const afterHit = advance(session, 29);
    expect(
      afterHit.filter(
        (event) =>
          event.type === 'obstacleHit' || event.type === 'fullStallTriggered',
      ),
    ).toEqual([]);
    const beforeCompletion = session.getSnapshot();
    expect(beforeCompletion.step).toBe(117);
    expect(beforeCompletion.player.speed).toBeLessThan(8.0);
    expect(beforeCompletion.player.recovering).toBe(true);

    const completion = advance(session, 1);
    expect(completion.map((event) => event.type)).toEqual(['recoveryCompleted']);
    expect(completion[0]).toMatchObject({
      type: 'recoveryCompleted',
      step: 118,
      speed: 8.0,
    });
    const recovered = session.getSnapshot();
    expect(recovered.step).toBe(118);
    expect(recovered.player.speed).toBe(8.0);
    expect(recovered.player.recovering).toBe(false);
    expect(recovered.player.fullStallUsedThisRecovery).toBe(false);
  });
});

describe('低处三连：区别来自多块独立障碍与恢复状态，而不是按部位轻伤', () => {
  it('直接地面撞依次经历普通受击→第二次独立受击完全失速→之后普通扣减', () => {
    const session = new GameSession({
      templateSequence: [templateWith('graze-triple', [12, 13, 14])],
      offscreenCatchUpRatio: 0,
    });

    const first = advance(session, 88);
    expect(first.map((event) => event.type)).toEqual(['obstacleHit']);
    expect(first[0]).toMatchObject({
      type: 'obstacleHit',
      step: 88,
      obstacleId: 'low-a',
      obstacleKind: 'low',
      templateId: 'graze-triple',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    const afterFirst = session.getSnapshot();
    expect(afterFirst.step).toBe(88);
    expect(afterFirst.player.speed).toBe(4.0);
    expect(afterFirst.player.recovering).toBe(true);
    expect(afterFirst.player.fullStallUsedThisRecovery).toBe(false);
    expect(afterFirst.player.grounded).toBe(true);
    expect(afterFirst.player.airborne).toBe(false);
    expect(afterFirst.player.y).toBe(0);

    // 12 steps after the first hit (step 100) the recovering speed (~5.6) meets
    // the second independent block: the ordinary hit and the full stall are
    // reported together for the same contact.
    const second = advance(session, 12);
    expect(second.map((event) => event.type)).toEqual([
      'obstacleHit',
      'fullStallTriggered',
    ]);
    const secondHit = second[0];
    const stall = second[1];
    if (
      secondHit?.type !== 'obstacleHit' ||
      stall?.type !== 'fullStallTriggered'
    ) {
      throw new Error('expected obstacleHit followed by fullStallTriggered');
    }
    for (const event of [secondHit, stall]) {
      expect(event).toMatchObject({
        step: 100,
        obstacleId: 'low-b',
        templateId: 'graze-triple',
        templateIndex: 0,
        speedAfter: 0,
      });
    }
    expect(secondHit.obstacleKind).toBe('low');
    expect(stall.obstacleKind).toBe('low');
    expect(secondHit.speedBefore).toBeCloseTo(5.6, 9);
    expect(stall.speedBefore).toBeCloseTo(5.6, 9);

    const stalled = session.getSnapshot();
    expect(stalled.step).toBe(100);
    expect(stalled.phase).toBe('running');
    expect(stalled.player.speed).toBe(0);
    expect(stalled.player.recovering).toBe(true);
    expect(stalled.player.fullStallUsedThisRecovery).toBe(true);
    expect(stalled.player.grounded).toBe(true);
    expect(stalled.player.airborne).toBe(false);
    expect(stalled.player.y).toBe(0);

    // 30 steps after the stall the speed has recovered to 4.0; this recovery
    // cycle already used its full stall, so the third block is an ordinary
    // deduction 4.0 -> 1.0 and does not zero the runner.
    const third = advance(session, 30);
    expect(third.map((event) => event.type)).toEqual(['obstacleHit']);
    const thirdHit = third[0];
    if (thirdHit?.type !== 'obstacleHit') {
      throw new Error('expected one obstacleHit event');
    }
    expect(thirdHit).toMatchObject({
      type: 'obstacleHit',
      step: 130,
      obstacleId: 'low-c',
      obstacleKind: 'low',
      templateId: 'graze-triple',
      templateIndex: 0,
      speedAfter: 1.0,
    });
    expect(thirdHit.speedBefore).toBeCloseTo(4.0, 9);

    const afterThird = session.getSnapshot();
    expect(afterThird.step).toBe(130);
    expect(afterThird.player.speed).toBe(1.0);
    expect(afterThird.player.recovering).toBe(true);
    expect(afterThird.player.fullStallUsedThisRecovery).toBe(true);
    expect(afterThird.player.grounded).toBe(true);
    expect(afterThird.player.airborne).toBe(false);
    expect(afterThird.player.y).toBe(0);

    const rest = advance(session, 130);
    expect(
      rest.filter(
        (event) =>
          event.type === 'obstacleHit' || event.type === 'fullStallTriggered',
      ),
    ).toEqual([]);
    expect(
      rest
        .filter((event) => event.type === 'recoveryCompleted')
        .map((event) => event.step),
    ).toEqual([183]);

    const timeline = [...first, ...second, ...third, ...rest].map(
      (event) => `${event.type}@${event.step}`,
    );
    expect(timeline).toEqual([
      'obstacleHit@88',
      'obstacleHit@100',
      'fullStallTriggered@100',
      'obstacleHit@130',
      'recoveryCompleted@183',
    ]);

    const end = session.getSnapshot();
    expect(end.step).toBe(260);
    expect(end.phase).toBe('running');
    expect(end.player.speed).toBe(8.0);
    expect(end.player.recovering).toBe(false);
    expect(end.player.fullStallUsedThisRecovery).toBe(false);
    expect(end.player.grounded).toBe(true);
  });

  it('长按跳（step 83 按下、step 99 松开）在上升中只擦到第一块：仅一次完整普通受击，之后越过另外两块且不触发完全失速', () => {
    const session = new GameSession({
      templateSequence: [templateWith('graze-triple', [12, 13, 14])],
      offscreenCatchUpRatio: 0,
    });

    const upToHit = advance(session, 88, (nextStep) => {
      if (nextStep === 83) {
        session.pressJump();
      }
    });
    expect(upToHit.map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'obstacleHit',
    ]);
    expect(upToHit[0]).toMatchObject({ type: 'firstJumpStarted', step: 83 });

    const hitEvents = obstacleHits(upToHit);
    expect(hitEvents).toHaveLength(1);
    const hit = hitEvents[0];
    if (hit === undefined) {
      throw new Error('expected one obstacleHit event');
    }
    expect(hit).toMatchObject({
      type: 'obstacleHit',
      step: 88,
      obstacleId: 'low-a',
      obstacleKind: 'low',
      templateId: 'graze-triple',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });

    const hitSnapshot = session.getSnapshot();
    expect(hitSnapshot.step).toBe(88);
    expect(hitSnapshot.phase).toBe('running');
    const player = hitSnapshot.player;
    // Rising with positive vertical speed while the foot is just barely inside
    // the first block's 0..0.8 height: the rest of the standing body is above
    // its top, so this contact is only a foot-region graze.
    expect(player.airborne).toBe(true);
    expect(player.grounded).toBe(false);
    expect(player.verticalSpeed).toBeGreaterThan(0);
    expect(player.verticalSpeed).toBeCloseTo(6.0376043070340115, 9);
    expect(player.y).toBeCloseTo(0.7637604307034013, 9);
    expect(player.y).toBeGreaterThan(0);
    expect(player.y).toBeLessThan(LOW_TOP);
    expect(player.hitbox.height).toBe(1.0);
    expect(player.hitbox.bottom).toBeCloseTo(player.y, 9);
    expect(player.hitbox.top).toBeGreaterThan(LOW_TOP);
    expect(LOW_TOP - player.y).toBeLessThan(0.1);
    // The graze gets the same complete ordinary hit, not a lesser penalty.
    expect(player.speed).toBe(4.0);
    expect(player.recovering).toBe(true);
    expect(player.fullStallUsedThisRecovery).toBe(false);
    expect(upToHit.some((event) => event.type === 'fullStallTriggered')).toBe(
      false,
    );

    // Release at step 99 and keep stepping a long way past the group: the jump
    // clears the remaining two blocks, so there is no further obstacleHit and
    // no fullStallTriggered until at least step 260.
    const afterHit = advance(session, 172, (nextStep) => {
      if (nextStep === 99) {
        session.releaseJump();
      }
    });
    expect(afterHit.filter((event) => event.type === 'obstacleHit')).toEqual(
      [],
    );
    expect(
      afterHit.filter((event) => event.type === 'fullStallTriggered'),
    ).toEqual([]);
    expect(afterHit.map((event) => `${event.type}@${event.step}`)).toEqual([
      'recoveryCompleted@118',
      'firstJumpLanded@129',
    ]);

    const end = session.getSnapshot();
    expect(end.step).toBe(260);
    expect(end.phase).toBe('running');
    expect(end.player.speed).toBe(8.0);
    expect(end.player.recovering).toBe(false);
    expect(end.player.fullStallUsedThisRecovery).toBe(false);
    expect(end.player.grounded).toBe(true);
    expect(end.player.airborne).toBe(false);
    expect(end.player.y).toBe(0);
    // The runner is past the far edge of the third block (14 + 1.2).
    expect(end.player.x).toBeGreaterThan(15.2);

    const timeline = [...upToHit, ...afterHit].map(
      (event) => `${event.type}@${event.step}`,
    );
    expect(timeline).toEqual([
      'firstJumpStarted@83',
      'obstacleHit@88',
      'recoveryCompleted@118',
      'firstJumpLanded@129',
    ]);
  });
});
