import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ObstacleData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';

function templateWith(
  id: string,
  obstacles: readonly ObstacleData[],
  lengthMeters = 400,
): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

function low(id: string, x: number, width = 0.2): ObstacleData {
  return { id, kind: 'low', x, width, height: 0.8 };
}

function runSteps(
  session: GameSession,
  steps: number,
  onStep?: (step: number) => void,
): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < steps; i += 1) {
    const next = session.getSnapshot().step + 1;
    onStep?.(next);
    session.step();
    events.push(...session.drainEvents());
  }
  return events;
}

const dt = gameData.simulation.fixedStepSeconds;

describe('Ticket 06 完全失速：触发、标记与事件', () => {
  it('恢复中第二次独立受击立刻归零并标记本轮已用，发出独立 fullStallTriggered 事件且不结束本局', () => {
    // At 8.0 m/s the first low obstacle at x=10 is first touched at step 73;
    // by step 95 the 8.0 m/s² recovery has raised 4.0 to 104/15 m/s.
    const template = templateWith('repeat-hit', [
      low('repeat-low-1', 10),
      low('repeat-low-2', 12, 0.4),
    ]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });

    const firstEvents = runSteps(session, 73);
    expect(firstEvents.map((event) => event.type)).toEqual(['obstacleHit']);
    const afterFirst = session.getSnapshot();
    expect(afterFirst.player.speed).toBe(4.0);
    expect(afterFirst.player.recovering).toBe(true);
    expect(afterFirst.player.fullStallUsedThisRecovery).toBe(false);

    const secondEvents = runSteps(session, 22);
    expect(secondEvents.map((event) => event.type)).toEqual([
      'obstacleHit',
      'fullStallTriggered',
    ]);
    const speedBefore = 4.0 + 22 * (8.0 * dt);
    expect(speedBefore).toBeCloseTo(6.933333333333334, 9);
    expect(secondEvents[0]).toMatchObject({
      type: 'obstacleHit',
      step: 95,
      obstacleId: 'repeat-low-2',
      obstacleKind: 'low',
      templateId: 'repeat-hit',
      templateIndex: 0,
      speedAfter: 0,
    });
    if (secondEvents[0]?.type !== 'obstacleHit') {
      throw new Error('expected obstacleHit event');
    }
    expect(secondEvents[0].speedBefore).toBeCloseTo(speedBefore, 9);
    expect(secondEvents[1]).toMatchObject({
      type: 'fullStallTriggered',
      step: 95,
      obstacleId: 'repeat-low-2',
      obstacleKind: 'low',
      templateId: 'repeat-hit',
      templateIndex: 0,
      speedAfter: 0,
    });
    if (secondEvents[1]?.type !== 'fullStallTriggered') {
      throw new Error('expected fullStallTriggered event');
    }
    expect(secondEvents[1].speedBefore).toBeCloseTo(speedBefore, 9);

    const stalled = session.getSnapshot();
    expect(stalled.step).toBe(95);
    expect(stalled.phase).toBe('running');
    expect(stalled.player.speed).toBe(0);
    expect(stalled.player.recovering).toBe(true);
    expect(stalled.player.fullStallUsedThisRecovery).toBe(true);

    // Full stall is not an end condition: the next step resumes fixed-acceleration
    // recovery from zero and does not repeat the hit for the same contact.
    const after = runSteps(session, 1);
    expect(after).toEqual([]);
    const resumed = session.getSnapshot();
    expect(resumed.phase).toBe('running');
    expect(resumed.step).toBe(96);
    expect(resumed.player.speed).toBeCloseTo(8.0 * dt, 9);
    expect(resumed.player.recovering).toBe(true);
    expect(resumed.player.fullStallUsedThisRecovery).toBe(true);
  });
});

describe('Ticket 06 本轮已用完全失速后的普通扣减与 0→8 恢复曲线', () => {
  it('标记生效后后续独立受击只做普通扣减：2.0→1.0，随后 1.0 受击保持 1.0，不再归零', () => {
    // Hits: x=10 at step 73 (8→4); x=12 at step 95 (104/15→0 full stall).
    // From zero the 8.0 m/s² recovery reaches 2.0 m/s 15 steps later (step 110).
    // The two narrow obstacles at 12.31 and 12.32 are first swept during step 110
    // itself, so the second hit sees the first hit's 1.0 m/s result.
    const template = templateWith('after-stall', [
      low('after-stall-1', 10, 0.2),
      low('after-stall-2', 12, 0.02),
      low('after-stall-3', 12.31, 0.005),
      low('after-stall-4', 12.32, 0.005),
    ]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });
    const events = runSteps(session, 110);
    const hits = events.filter((event) => event.type === 'obstacleHit');
    expect(hits.map((event) => event.step)).toEqual([73, 95, 110, 110]);

    if (hits[1]?.type !== 'obstacleHit' || hits[2]?.type !== 'obstacleHit') {
      throw new Error('expected obstacleHit events');
    }
    expect(hits[1].speedAfter).toBe(0);
    expect(hits[2].obstacleId).toBe('after-stall-3');
    expect(hits[2].speedBefore).toBeCloseTo(2.0, 9);
    expect(hits[2].speedAfter).toBe(1.0);
    if (hits[3]?.type !== 'obstacleHit') {
      throw new Error('expected fourth obstacleHit event');
    }
    expect(hits[3].obstacleId).toBe('after-stall-4');
    expect(hits[3].speedBefore).toBe(1.0);
    expect(hits[3].speedAfter).toBe(1.0);

    const stalls = events.filter((event) => event.type === 'fullStallTriggered');
    expect(stalls.map((event) => event.step)).toEqual([95]);
    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(110);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.player.speed).toBe(1.0);
    expect(snapshot.player.recovering).toBe(true);
    expect(snapshot.player.fullStallUsedThisRecovery).toBe(true);

    // Still recovering with the full-stall flag spent: the next hit-free step
    // resumes the same fixed acceleration from the 1.0 m/s floor.
    const nextEvents = runSteps(session, 1);
    expect(nextEvents).toEqual([]);
    const resumed = session.getSnapshot();
    expect(resumed.player.speed).toBeCloseTo(1.0 + 8.0 * dt, 9);
    expect(resumed.player.recovering).toBe(true);
    expect(resumed.player.fullStallUsedThisRecovery).toBe(true);
  });

  it('完全失速后 0→8.0 精确 60 步：逐步线性 +8/60、无低速保持，完成步回到常态并清除恢复与标记', () => {
    const template = templateWith('stall-recovery', [
      low('stall-recovery-1', 10, 0.2),
      low('stall-recovery-2', 12, 0.4),
    ]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });
    const setupEvents = runSteps(session, 95);
    expect(setupEvents.filter((event) => event.type === 'obstacleHit')).toHaveLength(2);
    expect(setupEvents.filter((event) => event.type === 'fullStallTriggered')).toHaveLength(1);
    const stalled = session.getSnapshot();
    expect(stalled.player.speed).toBe(0);
    expect(stalled.player.recovering).toBe(true);
    expect(stalled.player.fullStallUsedThisRecovery).toBe(true);

    const completionEvents: GameEvent[] = [];
    for (let k = 1; k <= 60; k += 1) {
      const before = session.getSnapshot();
      session.step();
      const snapshot = session.getSnapshot();
      const stepEvents = session.drainEvents();
      completionEvents.push(...stepEvents);
      const expectedSpeed = k < 60 ? k * 8.0 * dt : 8.0;
      expect(snapshot.step).toBe(95 + k);
      expect(snapshot.player.speed).toBeCloseTo(expectedSpeed, 9);
      expect(snapshot.distance - before.distance).toBeCloseTo(expectedSpeed * dt, 9);
      if (k < 60) {
        expect(snapshot.player.speed).toBeLessThan(8.0);
        expect(snapshot.player.recovering).toBe(true);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(true);
        expect(stepEvents).toEqual([]);
      } else {
        expect(snapshot.player.speed).toBe(8.0);
        expect(snapshot.player.recovering).toBe(false);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(false);
        expect(stepEvents.map((event) => event.type)).toEqual(['recoveryCompleted']);
        expect(stepEvents[0]).toMatchObject({
          type: 'recoveryCompleted',
          step: 155,
          speed: 8.0,
        });
      }
      if (k === 1) {
        // Acceleration is realized on the first step after the hit: there is no
        // extra low-speed hold phase, and speed zero itself lasts only that hit step.
        expect(snapshot.player.speed).toBeCloseTo(8.0 / 60, 9);
      }
      if (k === 30) {
        expect(snapshot.player.speed).toBeCloseTo(4.0, 9);
      }
    }
    expect(completionEvents.map((event) => event.type)).toEqual(['recoveryCompleted']);
  });
});

describe('Ticket 06 恢复完成边界与同 tick 新受击计轮', () => {
  it('本轮已用完全失速后恢复正常的那一步先清标记，随后同 tick 新受击为新一轮首次普通扣减 8.0→4.0', () => {
    // First hit at step 73 (8→4), full stall at step 95 (104/15→0). From zero
    // the 8.0 m/s² recovery completes at step 95+60=155. These tuned x positions
    // put a new low obstacle in the swept path of step 155 only.
    const template = templateWith('next-cycle', [
      low('next-cycle-1', 10, 0.2),
      low('next-cycle-2', 12, 0.4),
      low('next-cycle-3', 16.05, 0.05),
    ]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });
    const beforeBoundary = runSteps(session, 154);
    expect(beforeBoundary.filter((event) => event.type === 'fullStallTriggered')).toHaveLength(1);
    expect(beforeBoundary.filter((event) => event.type === 'recoveryCompleted')).toEqual([]);
    const justBefore = session.getSnapshot();
    expect(justBefore.step).toBe(154);
    expect(justBefore.player.recovering).toBe(true);
    expect(justBefore.player.fullStallUsedThisRecovery).toBe(true);
    expect(justBefore.player.speed).toBeLessThan(8.0);

    const boundaryEvents = runSteps(session, 1);
    expect(boundaryEvents.map((event) => event.type)).toEqual([
      'recoveryCompleted',
      'obstacleHit',
    ]);
    expect(boundaryEvents[0]).toMatchObject({
      type: 'recoveryCompleted',
      step: 155,
      speed: 8.0,
    });
    expect(boundaryEvents[1]).toMatchObject({
      type: 'obstacleHit',
      step: 155,
      obstacleId: 'next-cycle-3',
      obstacleKind: 'low',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(boundaryEvents.filter((event) => event.type === 'fullStallTriggered')).toEqual([]);

    const afterBoundary = session.getSnapshot();
    expect(afterBoundary.step).toBe(155);
    expect(afterBoundary.phase).toBe('running');
    expect(afterBoundary.player.speed).toBe(4.0);
    expect(afterBoundary.player.recovering).toBe(true);
    expect(afterBoundary.player.fullStallUsedThisRecovery).toBe(false);
  });
});

describe('Ticket 06 完全失速与恢复中仍可操作', () => {
  const controlsTemplate = (): TrackTemplate =>
    templateWith('zero-speed-controls', [
      low('zero-speed-controls-1', 10, 0.2),
      low('zero-speed-controls-2', 12, 0.4),
    ]);

  function runToFullStall(): GameSession {
    const session = new GameSession({
      templateSequence: [controlsTemplate()],
      offscreenCatchUpRatio: 0,
    });
    const events = runSteps(session, 95);
    expect(events.filter((event) => event.type === 'fullStallTriggered')).toHaveLength(1);
    expect(session.getSnapshot().player.speed).toBe(0);
    expect(session.getSnapshot().player.recovering).toBe(true);
    expect(session.getSnapshot().player.fullStallUsedThisRecovery).toBe(true);
    expect(session.getSnapshot().player.grounded).toBe(true);
    return session;
  }

  it('速度为 0 时下蹲仍立即生效：动作状态、碰撞箱、事件与向前位移照常', () => {
    const session = runToFullStall();
    const before = session.getSnapshot();
    session.pressCrouch();
    session.step();
    const events = session.drainEvents();
    const after = session.getSnapshot();

    expect(after.step).toBe(96);
    expect(after.phase).toBe('running');
    expect(after.player.crouching).toBe(true);
    expect(after.player.crouchRemainingSeconds).toBeCloseTo(0.6, 9);
    expect(after.player.hitbox.height).toBe(0.5);
    expect(after.player.y).toBe(0);
    expect(after.player.speed).toBeCloseTo(8.0 * dt, 9);
    expect(after.distance - before.distance).toBeCloseTo((8.0 * dt) * dt, 9);
    expect(after.player.recovering).toBe(true);
    expect(after.player.fullStallUsedThisRecovery).toBe(true);
    expect(events.map((event) => event.type)).toEqual(['crouchStarted']);
    expect(events[0]).toMatchObject({ type: 'crouchStarted', step: 96, y: 0 });
  });

  it('速度为 0 时起跳仍立即生效：第一段跳、事件、垂直位移与恢复中的水平位移照常', () => {
    const session = runToFullStall();
    const before = session.getSnapshot();
    session.pressJump();
    session.step();
    const events = session.drainEvents();
    const after = session.getSnapshot();

    expect(after.step).toBe(96);
    expect(after.phase).toBe('running');
    expect(after.player.airborne).toBe(true);
    expect(after.player.grounded).toBe(false);
    expect(after.player.jumpType).toBe('first');
    expect(after.player.jumpDriveActive).toBe(true);
    expect(after.player.y).toBeGreaterThan(0);
    expect(after.player.verticalSpeed).toBeGreaterThan(0);
    expect(after.player.speed).toBeCloseTo(8.0 * dt, 9);
    expect(after.distance - before.distance).toBeCloseTo((8.0 * dt) * dt, 9);
    expect(after.player.recovering).toBe(true);
    expect(after.player.fullStallUsedThisRecovery).toBe(true);
    expect(events.map((event) => event.type)).toEqual(['firstJumpStarted']);
    expect(events[0]).toMatchObject({
      type: 'firstJumpStarted',
      step: 96,
      x: before.distance,
      y: 0,
    });

    // Airborne crouch is still accepted while the full-stall recovery flag is set
    // and the arc continues: the action state changes without any end condition.
    session.pressCrouch();
    session.step();
    const airCrouchEvents = session.drainEvents();
    const airCrouched = session.getSnapshot();
    expect(airCrouched.step).toBe(97);
    expect(airCrouched.player.airborne).toBe(true);
    expect(airCrouched.player.crouching).toBe(true);
    expect(airCrouched.player.hitbox.height).toBe(0.5);
    expect(airCrouched.player.y).toBeGreaterThan(after.player.y);
    expect(airCrouched.player.recovering).toBe(true);
    expect(airCrouched.player.fullStallUsedThisRecovery).toBe(true);
    expect(airCrouchEvents.map((event) => event.type)).toEqual(['crouchStarted']);
  });
});

describe('Ticket 06 接触阶段、离开再入与掉坑', () => {
  it('恢复中暂时离开同一低障碍后重新接触形成新的独立受击，触发完全失速且持续接触不重复', () => {
    const template = templateWith('reentry', [low('reentry-low-1', 10, 20)]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });
    const firstEvents = runSteps(session, 73);
    expect(firstEvents.map((event) => event.type)).toEqual(['obstacleHit']);
    expect(session.getSnapshot().player.speed).toBe(4.0);
    expect(session.getSnapshot().player.recovering).toBe(true);
    expect(session.getSnapshot().player.fullStallUsedThisRecovery).toBe(false);

    // Step 74: a fresh first jump leaves the ground while still touching.
    session.pressJump();
    expect(runSteps(session, 1).map((event) => event.type)).toEqual(['firstJumpStarted']);
    // Step 75: release then fresh press triggers the fixed double jump; the
    // runner is still low, so the original obstacle latch stays active.
    session.releaseJump();
    session.pressJump();
    expect(runSteps(session, 1).map((event) => event.type)).toEqual(['doubleJumpStarted']);
    expect(session.getSnapshot().player.jumpType).toBe('double');
    expect(session.getSnapshot().player.y).toBeLessThan(0.8);

    // From step 76 through step 97 there is no new hit: first the runner is
    // still latched, then its feet clear the 0.8 m obstacle top (no contact).
    const whileLeaving = runSteps(session, 22);
    expect(whileLeaving).toEqual([]);
    const away = session.getSnapshot();
    expect(away.step).toBe(97);
    expect(away.player.airborne).toBe(true);
    expect(away.player.y).toBeGreaterThan(0.8);
    expect(away.player.recovering).toBe(true);
    expect(away.player.fullStallUsedThisRecovery).toBe(false);
    expect(away.player.speed).toBeCloseTo(4.0 + 24 * 8.0 * dt, 9);
    expect(away.player.hitbox.right).toBeGreaterThan(10);
    expect(away.player.hitbox.left).toBeLessThan(30);

    // Step 98: the descending feet re-enter the same obstacle's box. This is a
    // fresh contact phase, so it is settled as a second independent hit from
    // the still-recovering speed and becomes a full stall.
    const reentryEvents = runSteps(session, 1);
    expect(reentryEvents.map((event) => event.type)).toEqual([
      'obstacleHit',
      'fullStallTriggered',
    ]);
    const speedBefore = 4.0 + 25 * 8.0 * dt;
    expect(speedBefore).toBeCloseTo(7.333333333333334, 9);
    for (const event of reentryEvents) {
      if (event.type !== 'obstacleHit' && event.type !== 'fullStallTriggered') {
        throw new Error('expected a hit event pair');
      }
      expect(event.step).toBe(98);
      expect(event.obstacleId).toBe('reentry-low-1');
      expect(event.obstacleKind).toBe('low');
      expect(event.speedAfter).toBe(0);
      expect(event.speedBefore).toBeCloseTo(speedBefore, 9);
    }
    const stalled = session.getSnapshot();
    expect(stalled.step).toBe(98);
    expect(stalled.phase).toBe('running');
    expect(stalled.player.airborne).toBe(true);
    expect(stalled.player.y).toBeLessThan(0.8);
    expect(stalled.player.speed).toBe(0);
    expect(stalled.player.recovering).toBe(true);
    expect(stalled.player.fullStallUsedThisRecovery).toBe(true);

    // Still inside the same obstacle: the re-established latch prevents repeats.
    expect(runSteps(session, 2)).toEqual([]);
    const continued = session.getSnapshot();
    expect(continued.step).toBe(100);
    expect(continued.player.speed).toBeCloseTo(16.0 * dt, 9);
    expect(continued.player.fullStallUsedThisRecovery).toBe(true);
  });
});

describe('Ticket 06 完全失速周期的确定性', () => {
  it('相同配置、模板与含完全失速、恢复中下蹲跳跃的输入序列，逐步快照与事件完全相同', () => {
    const template = templateWith('stall-determinism', [
      low('stall-determinism-1', 10, 0.2),
      low('stall-determinism-2', 12, 0.4),
    ]);
    const config = {
      seed: 60606,
      templateSequence: [template],
      // These legacy synthetic cases pin the full-stall/recovery timings in
      // isolation; offscreen catch-up has its own dedicated public tests.
      offscreenCatchUpRatio: 0,
    };
    const first = new GameSession(config);
    const second = new GameSession(config);
    const timeline: string[] = [];
    let reentryHit: GameEvent | undefined;

    for (let step = 1; step <= 220; step += 1) {
      for (const session of [first, second]) {
        if (step === 96 || step === 120) {
          session.pressCrouch();
        }
        if (step === 97) {
          session.pressJump();
        }
        if (step === 98) {
          session.releaseJump();
        }
      }
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      const firstEvents = first.drainEvents();
      const secondEvents = second.drainEvents();
      expect(secondEvents).toEqual(firstEvents);
      timeline.push(...firstEvents.map((event) => `${event.type}@${event.step}`));
      for (const event of firstEvents) {
        if (event.type === 'obstacleHit' && event.step === 122) {
          reentryHit = event;
        }
      }
    }

    expect(timeline).toEqual([
      'obstacleHit@73',
      'obstacleHit@95',
      'fullStallTriggered@95',
      'crouchStarted@96',
      'crouchCancelledByJump@97',
      'firstJumpStarted@97',
      'crouchStarted@120',
      // The jump left the second obstacle's box and the descent re-enters it.
      // The full-stall flag is already spent, so this is an ordinary hit.
      'obstacleHit@122',
      'firstJumpLanded@129',
      'crouchEnded@156',
      'recoveryCompleted@175',
    ]);
    expect(reentryHit).toMatchObject({
      type: 'obstacleHit',
      step: 122,
      obstacleId: 'stall-determinism-2',
      obstacleKind: 'low',
      speedAfter: 1.0,
    });
    if (reentryHit?.type !== 'obstacleHit') {
      throw new Error('expected the re-entry obstacleHit event');
    }
    // 27 steps after the full stall, recovery has reached 3.6 m/s; the ordinary
    // max(1, speed-4) deduction floors at 1.0 and does not zero the runner.
    expect(reentryHit.speedBefore).toBeCloseTo(3.6, 9);
    // From 1.0 m/s to 8.0 m/s needs 52.5 -> 53 fixed steps: 122 + 53 = 175.

    const final = first.getSnapshot();
    expect(final.step).toBe(220);
    expect(final.phase).toBe('running');
    expect(final.player.speed).toBe(8.0);
    expect(final.player.recovering).toBe(false);
    expect(final.player.fullStallUsedThisRecovery).toBe(false);
    expect(final.player.grounded).toBe(true);
    expect(final.player.crouching).toBe(false);
    expect(final.score).toBe(Math.floor(final.distance));
  });
});
