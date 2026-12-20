import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ObstacleData, TierData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { replayScriptOnSession } from './ticket10-template-scripts';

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

const TIER_ONE_TIERS: readonly TierData[] = [gameData.tiers[0]!];

describe('Ticket 05 第一档人工模板数据', () => {
  const tierOneSpeed = gameData.tiers[0]!.playerSpeed;
  const templates = gameData.templates.filter((template) => template.tier === 1);

  it('第一档至少两条模板，均带长度、入口/出口安全段和障碍几何', () => {
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const template of templates) {
      expect(template.id.length).toBeGreaterThan(0);
      expect(template.lengthMeters).toBeGreaterThan(0);
      expect(template.safeEntranceMeters).toBeGreaterThanOrEqual(0);
      expect(template.safeExitMeters).toBeGreaterThanOrEqual(0);
      expect(template.safeEntranceMeters + template.safeExitMeters).toBeLessThan(
        template.lengthMeters,
      );
      expect(template.obstacles.length).toBeGreaterThan(0);
    }
  });

  it('池整体覆盖低处障碍、高处障碍和深坑，且每条都落在入口与出口安全段之间', () => {
    const kinds = new Set<string>();
    for (const template of templates) {
      const lastEnd = template.lengthMeters - template.safeExitMeters;
      for (const obstacle of template.obstacles) {
        kinds.add(obstacle.kind);
        expect(obstacle.width).toBeGreaterThan(0);
        expect(obstacle.x).toBeGreaterThanOrEqual(template.safeEntranceMeters);
        expect(obstacle.x + obstacle.width).toBeLessThanOrEqual(lastEnd + 1e-9);
        if (obstacle.kind === 'low') {
          // Higher than the crouched hitbox, so standing and crouching both hit.
          expect(obstacle.height).toBeGreaterThan(gameData.player.crouchingHeight);
          expect(obstacle.height).toBeGreaterThan(0);
        } else if (obstacle.kind === 'high') {
          // Clearance strictly between crouch height and standing height.
          expect(obstacle.clearance).toBeGreaterThan(gameData.player.crouchingHeight);
          expect(obstacle.clearance).toBeLessThan(gameData.player.standingHeight);
          expect(obstacle.height).toBeGreaterThan(0);
        }
      }
    }
    expect(kinds).toEqual(new Set(['low', 'high', 'pit']));
  });

  it('第 1 档模板池在常态速度下平均每 2.0 秒一组障碍（按显式障碍组计数）', () => {
    // Ticket 10 groups a tight combo of hazards as one design "group"; the
    // pool density counts those groups, not the individual hazard entities.
    const groupCount = (template: TrackTemplate): number =>
      new Set(template.obstacles.map((obstacle) => obstacle.groupId ?? obstacle.id)).size;
    const seconds = templates.reduce((sum, template) => sum + template.lengthMeters / tierOneSpeed, 0);
    const groups = templates.reduce((sum, template) => sum + groupCount(template), 0);
    expect(seconds / groups).toBeCloseTo(2.0, 2);
    for (const template of templates) {
      const templateSeconds = template.lengthMeters / tierOneSpeed;
      const templateAverage = templateSeconds / groupCount(template);
      expect(templateAverage).toBeCloseTo(2.0, 1);
    }
  });

  it('默认会话从第 1 档的第一条模板开始，并公开当前模板与沿赛道偏移', () => {
    const session = new GameSession();
    const snapshot = session.getSnapshot();
    expect(snapshot.template.id).toBe(templates[0]!.id);
    expect(snapshot.template.tier).toBe(1);
    expect(snapshot.template.index).toBe(0);
    expect(snapshot.template.startX).toBe(0);
    expect(snapshot.template.endX).toBe(templates[0]!.lengthMeters);
    expect(snapshot.template.offsetX).toBe(0);
    expect(snapshot.obstacles.length).toBeGreaterThan(0);

    session.step();
    const moved = session.getSnapshot();
    expect(moved.template.offsetX).toBeCloseTo(8 / 60, 9);
    expect(moved.template.id).toBe(templates[0]!.id);
  });

  it('公开快照的模板、障碍列表、障碍对象与玩家新字段都不可变', () => {
    const session = new GameSession();
    const snapshot = session.getSnapshot();
    expect(Object.isFrozen(snapshot.template)).toBe(true);
    expect(Object.isFrozen(snapshot.obstacles)).toBe(true);
    expect(Object.isFrozen(snapshot.obstacles[0])).toBe(true);
    expect(() => {
      (snapshot.template as unknown as { offsetX: number }).offsetX = 99;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.obstacles as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.obstacles[0] as unknown as { left: number }).left = 0;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.player as unknown as { recovering: boolean }).recovering = true;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.player as unknown as { inPit: boolean }).inPit = true;
    }).toThrow(TypeError);
  });
});

describe('Ticket 05 障碍碰撞、接触锁存与普通减速', () => {
  const dt = 1 / 60;

  it('低处障碍高于下蹲箱：站立或下蹲跑到都会碰一次，跳跃可越过', () => {
    const low = templateWith('low-test', [
      { id: 'low-1', kind: 'low', x: 10, width: 1.2, height: 0.8 },
    ]);

    // Standing run: closed contact begins when player.right reaches x = 10.
    const standing = new GameSession({ templateSequence: [low] });
    const standingEvents = runSteps(standing, 90);
    const standingHits = standingEvents.filter((event) => event.type === 'obstacleHit');
    expect(standingHits).toHaveLength(1);
    expect(standingHits[0]).toMatchObject({
      type: 'obstacleHit',
      obstacleId: 'low-1',
      obstacleKind: 'low',
      templateId: 'low-test',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    // 8 * (73 / 60) = 9.7333 m; the player's right edge 10.0333 first overlaps.
    expect(standingHits[0]!.step).toBe(73);
    expect(standing.getSnapshot().player.x).toBeGreaterThan(10.3);

    const crouching = new GameSession({ templateSequence: [low] });
    const crouchedEvents = runSteps(crouching, 90, (step) => {
      if (step === 60) {
        crouching.pressCrouch();
      }
    });
    const crouchedHits = crouchedEvents.filter((event) => event.type === 'obstacleHit');
    expect(crouchedHits).toHaveLength(1);
    expect(crouchedHits[0]).toMatchObject({ obstacleKind: 'low', speedAfter: 4.0 });
  });

  it('低处障碍闭 AABB 边界贴合也算接触；前一不合格步不触发', () => {
    // After 37 steps at 8 m/s the player's right edge is exactly 37*8/60 + 0.3.
    const boundaryX = (37 * 8) / 60 + gameData.player.width / 2;
    const boundary = templateWith('low-boundary', [
      { id: 'boundary-low', kind: 'low', x: boundaryX, width: 1, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [boundary] });
    const before = runSteps(session, 36);
    expect(before).toEqual([]);
    expect(session.getSnapshot().player.x + 0.3).toBeLessThan(boundaryX);
    const atBoundary = runSteps(session, 1);
    expect(atBoundary.map((event) => event.type)).toEqual(['obstacleHit']);
    expect(atBoundary[0]).toMatchObject({
      step: 37,
      obstacleId: 'boundary-low',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
  });

  it('低处障碍投影不接触不误触：跃过时水平重叠但脚底高于障碍即安全', () => {
    const low = templateWith('low-jump', [
      { id: 'low-jump-1', kind: 'low', x: 10, width: 1.2, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [low] });
    let overlappedAbove = false;
    let landed = false;
    const events: GameEvent[] = [];
    for (let step = 1; step <= 100; step += 1) {
      if (step === 66) {
        session.pressJump(); // short jump: 1.20 m apex
      }
      if (step === 67) {
        session.releaseJump();
      }
      session.step();
      const snapshot = session.getSnapshot();
      events.push(...session.drainEvents());
      if (
        snapshot.player.hitbox.right >= 10 &&
        snapshot.player.hitbox.left <= 11.2 &&
        !snapshot.player.grounded
      ) {
        overlappedAbove = true;
        expect(snapshot.player.hitbox.bottom).toBeGreaterThan(0.8);
      }
      if (snapshot.player.grounded && snapshot.player.x > 11.5) {
        landed = true;
      }
    }
    expect(overlappedAbove).toBe(true);
    expect(landed).toBe(true);
    expect(events.filter((event) => event.type === 'obstacleHit')).toEqual([]);
    expect(session.getSnapshot().player.speed).toBe(8.0);
    expect(session.getSnapshot().player.recovering).toBe(false);
  });

  it('高处障碍净空在 (0.50, 1.00) 内：站立会碰，下蹲通过；再站起在同一障碍内重新接触会再次受击', () => {
    const high = templateWith('high-test', [
      { id: 'high-1', kind: 'high', x: 5, width: 1.2, clearance: 0.75, height: 8.25 },
    ]);

    const standing = new GameSession({ templateSequence: [high] });
    const standingEvents = runSteps(standing, 80);
    const hits = standingEvents.filter((event) => event.type === 'obstacleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      type: 'obstacleHit',
      obstacleId: 'high-1',
      obstacleKind: 'high',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(hits[0]!.step).toBe(36); // x = 4.8, right edge reaches 5.1? first closed overlap at right>=5

    // Crouch before the obstacle and stay low: crouching hitbox top 0.50 < 0.75.
    const crouched = new GameSession({ templateSequence: [high] });
    let enteredWhileCrouched = false;
    const crouchedEvents: GameEvent[] = [];
    for (let step = 1; step <= 100; step += 1) {
      if (step === 31) {
        crouched.pressCrouch();
      }
      crouched.step();
      const snapshot = crouched.getSnapshot();
      crouchedEvents.push(...crouched.drainEvents());
      if (snapshot.player.hitbox.right >= 5 && snapshot.player.hitbox.left <= 6.2) {
        expect(snapshot.player.crouching).toBe(true);
        expect(snapshot.player.hitbox.top).toBeLessThan(0.75);
        enteredWhileCrouched = true;
      }
    }
    expect(enteredWhileCrouched).toBe(true);
    expect(crouchedEvents.filter((event) => event.type === 'obstacleHit')).toEqual([]);

    // Stand -> crouch (leave contact) -> stand under the same wide obstacle:
    // leaving and re-entering starts a new independent hit.
    const wideHigh = templateWith('high-wide-test', [
      { id: 'high-wide-1', kind: 'high', x: 5, width: 8, clearance: 0.75, height: 8.25 },
    ]);
    const reenter = new GameSession({ templateSequence: [wideHigh] });
    let crouchedOnce = false;
    const reenterEvents: GameEvent[] = [];
    let speedAtSecondHit = 0;
    for (let step = 1; step <= 120; step += 1) {
      if (step === 37 && !crouchedOnce) {
        crouchedOnce = true;
        reenter.pressCrouch();
      }
      reenter.step();
      reenterEvents.push(...reenter.drainEvents());
      if (step === 73) {
        speedAtSecondHit = reenter.getSnapshot().player.speed;
      }
    }
    const reenterHits = reenterEvents
      .filter((event) => event.type === 'obstacleHit')
      .map((event) => `${event.type}@${event.step}`);
    expect(reenterHits).toEqual(['obstacleHit@36', 'obstacleHit@73']);
    // The first hit recovered to 8.0 by step 66; standing up at step 73 is a
    // fresh ordinary hit on the same obstacle: 8.0 -> 4.0, and by step 103 it
    // is back at 8.0 (no full stall in ticket 05).
    expect(speedAtSecondHit).toBe(4.0);
    expect(reenter.getSnapshot().player.speed).toBe(8.0);
    expect(reenter.getSnapshot().player.recovering).toBe(false);
  });

  it('竖直投影分开不触发：高处障碍净空高于站立箱时不碰', () => {
    const high = templateWith('high-clear', [
      { id: 'high-clear-1', kind: 'high', x: 5, width: 8, clearance: 1.2, height: 7.8 },
    ]);
    const session = new GameSession({ templateSequence: [high] });
    const events = runSteps(session, 120);
    expect(events.filter((event) => event.type === 'obstacleHit')).toEqual([]);
    expect(session.getSnapshot().player.speed).toBe(8.0);
  });

  it('闭 AABB 上边界贴合也接触：自定义净空恰为 1.00 m 时站立顶边贴合受击', () => {
    const high = templateWith('high-touch', [
      { id: 'high-touch-1', kind: 'high', x: 5, width: 1.2, clearance: 1.0, height: 8.0 },
    ]);
    const session = new GameSession({ templateSequence: [high] });
    const events = runSteps(session, 45);
    const hits = events.filter((event) => event.type === 'obstacleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ step: 36, speedBefore: 8.0, speedAfter: 4.0 });
    expect(session.getSnapshot().player.hitbox.top).toBeCloseTo(1.0, 9);
  });

  it('高速一步跨过整段障碍也连续扫掠命中，不因只测步末点穿透', () => {
    const low = templateWith('sweep-low', [
      { id: 'sweep-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
    ]);
    const session = new GameSession({
      templateSequence: [low],
      initialSpeed: 2000,
      offscreenCatchUpRatio: 0,
    });
    session.step();
    const snapshot = session.getSnapshot();
    expect(snapshot.player.x).toBeCloseTo(2000 / 60, 9);
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['obstacleHit']);
    expect(events[0]).toMatchObject({
      obstacleId: 'sweep-low-1',
      obstacleKind: 'low',
      speedBefore: 2000,
      speedAfter: 1996,
    });
  });

  it('高速一步穿过多个障碍按首次接触顺序逐个结算，每次独立普通扣减', () => {
    const low = templateWith('sweep-many', [
      { id: 'sweep-a', kind: 'low', x: 1.0, width: 0.2, height: 0.8 },
      { id: 'sweep-b', kind: 'low', x: 1.5, width: 0.2, height: 0.8 },
    ]);
    const session = new GameSession({
      templateSequence: [low],
      initialSpeed: 120,
      offscreenCatchUpRatio: 0,
    });
    session.step();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['obstacleHit', 'obstacleHit']);
    expect(events[0]).toMatchObject({
      obstacleId: 'sweep-a',
      speedBefore: 120,
      speedAfter: 116,
    });
    expect(events[1]).toMatchObject({
      obstacleId: 'sweep-b',
      speedBefore: 116,
      speedAfter: 112,
    });
  });

  it('高速一步跨过整个深坑：闭 AABB 连续扫掠触发一次 pitFell，同一步越过右缘给出 pitEscaped，下一步不重复', () => {
    const pit = templateWith('sweep-pit', [
      { id: 'sweep-pit-1', kind: 'pit', x: 5, width: 1.0 },
    ]);
    const session = new GameSession({
      templateSequence: [pit],
      initialSpeed: 600,
      offscreenCatchUpRatio: 0,
    });
    session.step();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['pitFell', 'pitEscaped']);
    expect(events[0]).toMatchObject({
      type: 'pitFell',
      step: 1,
      obstacleId: 'sweep-pit-1',
      speedBefore: 600,
      speedAfter: 596,
    });
    expect(events[1]).toMatchObject({
      type: 'pitEscaped',
      step: 1,
      obstacleId: 'sweep-pit-1',
    });
    const after = session.getSnapshot();
    expect(after.player.x).toBeCloseTo(10, 9);
    expect(after.player.inPit).toBe(false);
    expect(after.activePitId).toBeNull();
    session.step();
    expect(session.drainEvents().filter((event) => event.type === 'pitFell')).toEqual([]);
  });

  it('首次正常受击：8.0→4.0，扣速在下一步运动兑现、不回退本步位移；随后每步 +8/60 精确 30 步回到 8.0 且不再加速', () => {
    const low = templateWith('recovery-low', [
      { id: 'recovery-low-1', kind: 'low', x: 10, width: 1.2, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [low] });
    const hitEvents = runSteps(session, 73);
    expect(hitEvents.filter((event) => event.type === 'obstacleHit')).toHaveLength(1);
    const hitSnapshot = session.getSnapshot();
    expect(hitSnapshot.player.speed).toBe(4.0);
    expect(hitSnapshot.player.recovering).toBe(true);
    expect(hitSnapshot.player.fullStallUsedThisRecovery).toBe(false);
    // The hit step moved at the pre-hit 8.0 m/s; the deduction did not rewind it.
    expect(hitSnapshot.distance).toBeCloseTo((73 * 8) / 60, 9);
    expect(hitSnapshot.player.x).toBeCloseTo((73 * 8) / 60, 9);

    const expectedRecoveringSteps: number[] = [];
    const recoveryEvents: GameEvent[] = [];
    for (let k = 1; k <= 30; k += 1) {
      const before = session.getSnapshot();
      session.step();
      const snapshot = session.getSnapshot();
      recoveryEvents.push(...session.drainEvents());
      const speed = 4.0 + k * (8.0 * dt);
      expect(snapshot.player.speed).toBeCloseTo(speed, 9);
      expect(snapshot.distance - before.distance).toBeCloseTo(speed * dt, 9);
      if (k < 30) {
        expect(snapshot.player.recovering).toBe(true);
        expect(snapshot.player.speed).toBeLessThan(8.0);
        expectedRecoveringSteps.push(k);
      } else {
        expect(snapshot.player.speed).toBe(8.0);
        expect(snapshot.player.recovering).toBe(false);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(false);
      }
    }
    expect(expectedRecoveringSteps).toHaveLength(29);
    const completed = recoveryEvents.filter((event) => event.type === 'recoveryCompleted');
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      type: 'recoveryCompleted',
      step: 103,
    });
    if (completed[0]?.type === 'recoveryCompleted') {
      expect(completed[0].speed).toBe(8.0);
    }

    // Further steps remain at the tier's normal speed without extra events.
    const after = runSteps(session, 10);
    expect(after).toEqual([]);
    expect(session.getSnapshot().player.speed).toBe(8.0);
    expect(session.getSnapshot().player.recovering).toBe(false);
  });

  it('3.0→1.0 与 1.0 受击仍为 1.0 下限，随后按 8 m/s² 回升', () => {
    const low = templateWith('floor-low', [
      { id: 'floor-low-1', kind: 'low', x: 5, width: 1.2, height: 0.8 },
    ]);
    for (const [initialSpeed, expectedAfter] of [
      [3.0, 1.0],
      [1.0, 1.0],
    ] as const) {
      const session = new GameSession({
        templateSequence: [low],
        initialDistance: 4.7,
        initialSpeed,
      });
      session.step();
      const hit = session.getSnapshot();
      expect(hit.player.speed).toBe(expectedAfter);
      expect(hit.player.recovering).toBe(true);
      const events = session.drainEvents();
      const hitEvent = events.find((event) => event.type === 'obstacleHit');
      expect(hitEvent).toMatchObject({
        speedBefore: initialSpeed,
        speedAfter: expectedAfter,
      });

      session.step();
      const firstRecovery = session.getSnapshot();
      expect(firstRecovery.player.speed).toBeCloseTo(expectedAfter + 8.0 * dt, 9);
      expect(firstRecovery.distance - hit.distance).toBeCloseTo(
        (expectedAfter + 8.0 * dt) * dt,
        9,
      );
    }
  });

  it('恢复中仍可下蹲与跳跃，恢复照常按 8 m/s² 完成且不打断动作', () => {
    const low = templateWith('input-recovery', [
      { id: 'input-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [low], offscreenCatchUpRatio: 0 });
    const hitEvents = runSteps(session, 73);
    expect(hitEvents.map((event) => event.type)).toEqual(['obstacleHit']);
    expect(session.getSnapshot().player.speed).toBe(4.0);

    // Crouch while recovering: input takes effect next step and the speed keeps rising.
    session.pressCrouch();
    session.step();
    const crouched = session.getSnapshot();
    expect(crouched.player.crouching).toBe(true);
    expect(crouched.player.hitbox.height).toBe(0.5);
    expect(crouched.player.speed).toBeCloseTo(4.0 + 8.0 * dt, 9);
    expect(session.drainEvents().map((event) => event.type)).toEqual(['crouchStarted']);

    // Jump cancels crouch and starts a first jump while still recovering.
    session.pressJump();
    session.step();
    const jumped = session.getSnapshot();
    expect(jumped.player.airborne).toBe(true);
    expect(jumped.player.crouching).toBe(false);
    expect(jumped.player.jumpType).toBe('first');
    expect(jumped.player.speed).toBeCloseTo(4.0 + 16.0 * dt, 9);
    expect(jumped.player.recovering).toBe(true);
    expect(session.drainEvents().map((event) => event.type)).toEqual([
      'crouchCancelledByJump',
      'firstJumpStarted',
    ]);

    session.releaseJump();
    const after: GameEvent[] = [];
    while (session.getSnapshot().step < 140) {
      const before = session.getSnapshot();
      session.step();
      const events = session.drainEvents();
      after.push(...events);
      const snapshot = session.getSnapshot();
      if (snapshot.step === 103) {
        expect(before.player.recovering).toBe(true);
        expect(snapshot.player.speed).toBe(8.0);
        expect(snapshot.player.recovering).toBe(false);
        expect(snapshot.player.fullStallUsedThisRecovery).toBe(false);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          type: 'recoveryCompleted',
          step: 103,
          speed: 8.0,
        });
      }
    }
    expect(after.filter((event) => event.type === 'obstacleHit')).toEqual([]);
    expect(after.filter((event) => event.type === 'recoveryCompleted')).toHaveLength(1);
    const settled = session.getSnapshot();
    expect(settled.player.speed).toBe(8.0);
    expect(settled.player.recovering).toBe(false);
    expect(settled.player.fullStallUsedThisRecovery).toBe(false);
  });

  it('恢复中再次独立受击立刻转入完全失速：当前速度→0、标记本轮已用并发出 fullStallTriggered，不结束本局', () => {
    const low = templateWith('repeat-hit', [
      { id: 'repeat-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
      { id: 'repeat-low-2', kind: 'low', x: 12, width: 0.4, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [low] });
    const events = runSteps(session, 120);
    const hits = events.filter((event) => event.type === 'obstacleHit');
    expect(hits.map((event) => event.step)).toEqual([73, 95]);
    expect(hits[0]).toMatchObject({ speedBefore: 8.0, speedAfter: 4.0 });
    // By step 95 the first recovery has raised speed to 4 + 22 * 8/60.
    const beforeSecond = 4.0 + 22 * (8.0 * dt);
    expect(hits[1]!.type === 'obstacleHit' && hits[1]!.speedBefore).toBeCloseTo(beforeSecond, 9);
    expect(hits[1]!.type === 'obstacleHit' && hits[1]!.speedAfter).toBe(0);
    const stalls = events.filter((event) => event.type === 'fullStallTriggered');
    expect(stalls).toHaveLength(1);
    expect(stalls[0]).toMatchObject({
      type: 'fullStallTriggered',
      step: 95,
      obstacleId: 'repeat-low-2',
      obstacleKind: 'low',
      templateId: 'repeat-hit',
      templateIndex: 0,
      speedAfter: 0,
    });
    if (stalls[0]?.type === 'fullStallTriggered') {
      expect(stalls[0].speedBefore).toBeCloseTo(beforeSecond, 9);
    }
    // From 0 the full-stall recovery needs 60 accelerated steps, so it is not
    // complete by step 120; the fixed acceleration is still applied every step.
    expect(events.filter((event) => event.type === 'recoveryCompleted')).toEqual([]);
    const final = session.getSnapshot();
    expect(final.player.speed).toBeCloseTo((120 - 95) * 8.0 * dt, 9);
    expect(final.phase).toBe('running');
    expect(final.player.recovering).toBe(true);
    expect(final.player.fullStallUsedThisRecovery).toBe(true);
  });

  it('恢复到常态的同一固定步先结束恢复周期，再处理该步新受击：作为新一轮首次普通扣减 8.0→4.0', () => {
    const low = templateWith('complete-then-hit', [
      { id: 'complete-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
      { id: 'complete-low-2', kind: 'low', x: 13, width: 1.0, height: 0.8 },
    ]);
    const session = new GameSession({ templateSequence: [low] });
    let completion: GameEvent | undefined;
    let secondHit: GameEvent | undefined;
    let atCompletion: ReturnType<GameSession['getSnapshot']> | undefined;
    let step103Types: string[] | undefined;
    for (let step = 1; step <= 120; step += 1) {
      session.step();
      const events = session.drainEvents();
      for (const event of events) {
        if (event.type === 'recoveryCompleted') {
          completion = event;
        }
        if (event.type === 'obstacleHit' && event.step > 73) {
          secondHit = event;
        }
      }
      if (session.getSnapshot().step === 103) {
        atCompletion = session.getSnapshot();
        step103Types = events.map((event) => event.type);
      }
    }
    expect(step103Types).toEqual(['recoveryCompleted', 'obstacleHit']);
    expect(completion).toMatchObject({ type: 'recoveryCompleted', step: 103, speed: 8.0 });
    expect(secondHit).toMatchObject({
      type: 'obstacleHit',
      step: 103,
      obstacleId: 'complete-low-2',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(atCompletion!.player.speed).toBe(4.0);
    expect(atCompletion!.player.recovering).toBe(true);
    expect(atCompletion!.player.fullStallUsedThisRecovery).toBe(false);
  });

  it('恢复中落入深坑触发同一个完全失速流程：6.933→0、不结束，8 m/s² 从 0 恢复并在第 155 步回到 8.0', () => {
    const template = templateWith('pit-while-recovering', [
      { id: 'pwr-low', kind: 'low', x: 10, width: 0.2, height: 0.8 },
      { id: 'pwr-pit', kind: 'pit', x: 12, width: 2.0 },
    ]);
    const session = new GameSession({ templateSequence: [template], offscreenCatchUpRatio: 0 });
    let pitFell: GameEvent | undefined;
    let fullStall: GameEvent | undefined;
    let pitEscaped: GameEvent | undefined;
    let recovery: GameEvent | undefined;
    for (let step = 1; step <= 170; step += 1) {
      session.step();
      for (const event of session.drainEvents()) {
        if (event.type === 'pitFell') {
          pitFell = event;
        }
        if (event.type === 'fullStallTriggered') {
          fullStall = event;
        }
        if (event.type === 'pitEscaped') {
          pitEscaped = event;
        }
        if (event.type === 'recoveryCompleted') {
          recovery = event;
        }
      }
    }
    const before = 4 + 22 * (8 / 60);
    expect(before).toBeCloseTo(6.933333333333334, 9);
    expect(pitFell).toMatchObject({
      type: 'pitFell',
      step: 95,
      obstacleId: 'pwr-pit',
    });
    if (pitFell?.type === 'pitFell') {
      expect(pitFell.speedBefore).toBeCloseTo(before, 9);
      expect(pitFell.speedAfter).toBe(0);
    }
    expect(fullStall).toMatchObject({
      type: 'fullStallTriggered',
      step: 95,
      obstacleId: 'pwr-pit',
      obstacleKind: 'pit',
      templateId: 'pit-while-recovering',
      templateIndex: 0,
      speedAfter: 0,
    });
    if (fullStall?.type === 'fullStallTriggered') {
      expect(fullStall.speedBefore).toBeCloseTo(before, 9);
    }
    // The pit process still only costs time: it ends when the player clears the
    // right edge, while full-stall recovery continues independently to step 155.
    expect(pitEscaped).toMatchObject({
      type: 'pitEscaped',
      step: 143,
      obstacleId: 'pwr-pit',
    });
    // From 0 to 8.0 m/s at +8/60 per step is 60 steps: 95 + 60 = 155.
    expect(recovery).toMatchObject({ type: 'recoveryCompleted', step: 155, speed: 8.0 });
    const final = session.getSnapshot();
    expect(final.player.speed).toBe(8.0);
    expect(final.player.recovering).toBe(false);
    expect(final.player.fullStallUsedThisRecovery).toBe(false);
    expect(final.player.inPit).toBe(false);
    expect(final.phase).toBe('running');
  });

  it('模板在精确长度边界切换：到达 endX 的那一步进入下一模板 offset 0，构造初值在边界同理', () => {
    const firstTemplate = templateWith('boundary-a', [], 4);
    const secondTemplate = templateWith('boundary-b', [], 4);
    const session = new GameSession({
      templateSequence: [firstTemplate, secondTemplate],
    });
    runSteps(session, 29);
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(29);
    expect(snapshot.player.x).toBeCloseTo((29 * 8) / 60, 9);
    expect(snapshot.template.id).toBe('boundary-a');
    expect(snapshot.template.index).toBe(0);
    expect(snapshot.template.offsetX).toBeCloseTo((29 * 8) / 60, 9);
    session.step(); // step 30 reaches exactly 4.0 m
    snapshot = session.getSnapshot();
    expect(snapshot.player.x).toBeCloseTo(4.0, 9);
    expect(snapshot.template.id).toBe('boundary-b');
    expect(snapshot.template.index).toBe(1);
    expect(snapshot.template.startX).toBe(4.0);
    expect(snapshot.template.endX).toBe(8.0);
    expect(snapshot.template.offsetX).toBe(0);
    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.template.id).toBe('boundary-b');
    expect(snapshot.template.offsetX).toBeCloseTo(8 / 60, 9);

    const injected = new GameSession({
      templateSequence: [firstTemplate, secondTemplate],
      initialDistance: 4.0,
    }).getSnapshot();
    expect(injected.template.id).toBe('boundary-b');
    expect(injected.template.index).toBe(1);
    expect(injected.template.startX).toBe(4.0);
    expect(injected.template.offsetX).toBe(0);
  });
});

describe('Ticket 05 深坑：落入、普通减速、脱困与不重复受击', () => {
  const dt = 1 / 60;

  it('未跳过而落地/跑到坑上：在第 73 步落入，普通扣速 8.0→4.0，贴地继续前进到越过右缘才脱困，不结束、不重置得分', () => {
    const pit = templateWith('pit-fall', [
      { id: 'pit-1', kind: 'pit', x: 10, width: 2.0 },
    ]);
    const session = new GameSession({ templateSequence: [pit] });
    let fell: GameEvent | undefined;
    let escaped: GameEvent | undefined;
    let previousDistance = 0;
    let previousScore = 0;
    let previousStep = 0;
    const atSteps = new Map<
      number,
      ReturnType<GameSession['getSnapshot']>
    >();

    for (let step = 1; step <= 150; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      const events = session.drainEvents();
      atSteps.set(step, snapshot);
      for (const event of events) {
        if (event.type === 'pitFell') {
          expect(fell).toBeUndefined();
          fell = event;
        }
        if (event.type === 'pitEscaped') {
          expect(escaped).toBeUndefined();
          escaped = event;
        }
      }
      // Distance and score never rewind, teleport or reset during the pit process.
      expect(snapshot.distance).toBeGreaterThan(previousDistance);
      expect(snapshot.score).toBeGreaterThanOrEqual(previousScore);
      expect(snapshot.score).toBe(Math.floor(snapshot.distance));
      previousDistance = snapshot.distance;
      previousScore = snapshot.score;
      if (step >= 73 && step <= 99) {
        expect(snapshot.player.inPit).toBe(true);
        expect(snapshot.activePitId).toBe('pit-1');
        expect(snapshot.player.grounded).toBe(true);
        expect(snapshot.player.y).toBe(0);
      }
      if (step >= 72 && step <= 99) {
        expect(snapshot.step).toBe(previousStep + 1);
      }
      previousStep = snapshot.step;
    }

    expect(fell).toMatchObject({
      type: 'pitFell',
      step: 73,
      obstacleId: 'pit-1',
      templateId: 'pit-fall',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(escaped).toMatchObject({
      type: 'pitEscaped',
      step: 100,
      obstacleId: 'pit-1',
      templateId: 'pit-fall',
      y: 0,
    });
    expect(escaped!.x).toBeCloseTo(12.373333333333335, 9);
    // At the escape step the left edge is strictly past the right edge 12.0.
    const beforeEscape = atSteps.get(99)!;
    const afterEscape = atSteps.get(100)!;
    expect(beforeEscape.player.x - 0.3).toBeLessThanOrEqual(12.0);
    expect(afterEscape.player.x - 0.3).toBeGreaterThan(12.0);
    expect(afterEscape.player.inPit).toBe(false);
    expect(afterEscape.activePitId).toBeNull();
    // The hit step moved at the old 8.0 m/s; the deduction is realized from step 74.
    expect(atSteps.get(73)!.distance).toBeCloseTo((73 * 8) / 60, 9);
    expect(atSteps.get(73)!.player.speed).toBe(4.0);
    expect(atSteps.get(73)!.player.recovering).toBe(true);
    expect(atSteps.get(74)!.distance - atSteps.get(73)!.distance).toBeCloseTo(
      (4.0 + 8.0 * dt) * dt,
      9,
    );
    expect(atSteps.get(74)!.player.speed).toBeCloseTo(4.0 + 8.0 * dt, 9);
    for (let k = 1; k <= 30; k += 1) {
      const step = 73 + k;
      const snapshot = atSteps.get(step)!;
      if (k < 30) {
        expect(snapshot.player.speed).toBeCloseTo(4.0 + k * 8.0 * dt, 9);
        expect(snapshot.player.recovering).toBe(true);
      } else {
        expect(snapshot.player.speed).toBe(8.0);
        expect(snapshot.player.recovering).toBe(false);
      }
    }
    expect(session.getSnapshot().phase).toBe('running');
    expect(session.getSnapshot().score).toBe(Math.floor(session.getSnapshot().distance));
    expect(session.getSnapshot().distance).toBeGreaterThan(13.2);
  });

  it('深坑受击与同一步撞低处障碍后的速度、位移和 30 步恢复轨迹完全一致', () => {
    const low = templateWith('same-low', [
      { id: 'same-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
    ]);
    const pit = templateWith('same-pit', [
      { id: 'same-pit-1', kind: 'pit', x: 10, width: 2.0 },
    ]);
    const lowSession = new GameSession({ templateSequence: [low] });
    const pitSession = new GameSession({ templateSequence: [pit] });

    for (let step = 1; step <= 110; step += 1) {
      lowSession.step();
      pitSession.step();
      const lowSnap = lowSession.getSnapshot();
      const pitSnap = pitSession.getSnapshot();
      lowSession.drainEvents();
      pitSession.drainEvents();
      expect(pitSnap.distance).toBeCloseTo(lowSnap.distance, 9);
      expect(pitSnap.player.x).toBeCloseTo(lowSnap.player.x, 9);
      expect(pitSnap.player.y).toBe(lowSnap.player.y);
      expect(pitSnap.player.grounded).toBe(lowSnap.player.grounded);
      expect(pitSnap.player.speed).toBeCloseTo(lowSnap.player.speed, 9);
      expect(pitSnap.player.recovering).toBe(lowSnap.player.recovering);
      expect(pitSnap.player.fullStallUsedThisRecovery).toBe(
        lowSnap.player.fullStallUsedThisRecovery,
      );
      expect(pitSnap.score).toBe(lowSnap.score);
    }
  });

  it('成功跃过深坑不触发任何掉坑/脱困/受击事件；在坑上方空中期间 inPit 为假', () => {
    const pit = templateWith('pit-jump', [
      { id: 'pit-jump-1', kind: 'pit', x: 10, width: 2.0 },
    ]);
    const session = new GameSession({ templateSequence: [pit] });
    let airborneOverPit = false;
    const events: GameEvent[] = [];
    for (let step = 1; step <= 130; step += 1) {
      if (step === 67) {
        session.pressJump(); // takeoff starts at x = 8.8 m
      }
      if (step === 68) {
        session.releaseJump();
      }
      session.step();
      const snapshot = session.getSnapshot();
      events.push(...session.drainEvents());
      if (snapshot.step >= 67 && snapshot.step <= 98) {
        expect(snapshot.player.airborne).toBe(true);
        expect(snapshot.player.y).toBeGreaterThan(0);
        expect(snapshot.player.inPit).toBe(false);
        if (
          snapshot.player.hitbox.right >= 10 &&
          snapshot.player.hitbox.left <= 12
        ) {
          airborneOverPit = true;
        }
      }
      if (snapshot.step === 99) {
        expect(snapshot.player.grounded).toBe(true);
        expect(snapshot.player.y).toBe(0);
        expect(snapshot.player.x - 0.3).toBeGreaterThan(12.0);
      }
    }
    expect(airborneOverPit).toBe(true);
    expect(events.filter((event) => event.type === 'pitFell')).toEqual([]);
    expect(events.filter((event) => event.type === 'pitEscaped')).toEqual([]);
    expect(events.filter((event) => event.type === 'obstacleHit')).toEqual([]);
    expect(events.map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'firstJumpLanded',
    ]);
    const final = session.getSnapshot();
    expect(final.player.speed).toBe(8.0);
    expect(final.player.recovering).toBe(false);
    expect(final.player.inPit).toBe(false);
  });

  it('起跳后在坑上方仍为空中时不误触；落到坑内同一步才触发，且后续不重复受击', () => {
    const pit = templateWith('pit-land', [
      { id: 'pit-land-1', kind: 'pit', x: 10, width: 5.6 },
    ]);
    const session = new GameSession({ templateSequence: [pit], offscreenCatchUpRatio: 0 });
    const eventsAtStep = new Map<number, string[]>();
    let fellCount = 0;
    for (let step = 1; step <= 120; step += 1) {
      if (step === 67) {
        session.pressJump();
      }
      if (step === 68) {
        session.releaseJump();
      }
      session.step();
      const snapshot = session.getSnapshot();
      const types = session.drainEvents().map((event) => event.type);
      eventsAtStep.set(step, types);
      fellCount += types.filter((type) => type === 'pitFell').length;
      if (step >= 67 && step <= 98) {
        // Horizontally above the gap but still airborne: no pit contact yet.
        expect(snapshot.player.airborne).toBe(true);
        expect(snapshot.player.inPit).toBe(false);
        expect(snapshot.activePitId).toBeNull();
      }
      if (step === 99) {
        expect(snapshot.player.grounded).toBe(true);
        expect(snapshot.player.y).toBe(0);
        expect(snapshot.player.inPit).toBe(true);
        expect(snapshot.activePitId).toBe('pit-land-1');
        expect(types).toEqual(['firstJumpLanded', 'pitFell']);
        expect(snapshot.player.speed).toBe(4.0);
      }
    }
    expect(fellCount).toBe(1);
    expect(eventsAtStep.get(99)).toEqual(['firstJumpLanded', 'pitFell']);
    // Still inside the wide gap, so the single active process remains until the
    // right edge is actually cleared.
    expect(session.getSnapshot().player.inPit).toBe(true);
    expect(
      [...eventsAtStep.values()].flat().filter((type) => type === 'pitEscaped'),
    ).toEqual([]);
  });

  it('闭 AABB 坑左缘：脚掌右缘恰好贴合坑左缘的步即触发掉坑，前一步不触发', () => {
    const leftEdge = (37 * 8) / 60 + gameData.player.width / 2;
    const pit = templateWith('pit-left-edge', [
      { id: 'pit-left-edge-1', kind: 'pit', x: leftEdge, width: 2.0 },
    ]);
    const session = new GameSession({ templateSequence: [pit] });
    expect(runSteps(session, 36)).toEqual([]);
    expect(session.getSnapshot().player.inPit).toBe(false);
    const atBoundary = runSteps(session, 1);
    expect(atBoundary.map((event) => event.type)).toEqual(['pitFell']);
    expect(atBoundary[0]).toMatchObject({
      step: 37,
      obstacleId: 'pit-left-edge-1',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(session.getSnapshot().player.inPit).toBe(true);
  });

  it('闭 AABB 坑右缘：空中降落到脚掌左缘恰好贴合坑右缘也触发掉坑，下一步才脱困', () => {
    // At 6.0 m/s the player advances 0.1 m per step. A short jump pressed for
    // step 70 starts at x = 6.9 and lands at step 102 at x = 10.2, so the left
    // edge is exactly 9.9 m: touching the pit's right edge 9.9 m.
    const pit = templateWith('pit-right-edge', [
      { id: 'pit-right-edge-1', kind: 'pit', x: 7.9, width: 2.0 },
    ]);
    const session = new GameSession({
      templateSequence: [pit],
      initialSpeed: 6.0,
    });
    const beforeLanding: GameEvent[] = [];
    for (let step = 1; step <= 101; step += 1) {
      if (step === 70) {
        session.pressJump();
      }
      if (step === 71) {
        session.releaseJump();
      }
      session.step();
      beforeLanding.push(...session.drainEvents());
    }
    expect(beforeLanding.map((event) => event.type)).toEqual(['firstJumpStarted']);
    const airborne = session.getSnapshot();
    expect(airborne.player.airborne).toBe(true);
    expect(airborne.player.inPit).toBe(false);

    session.step(); // step 102: landing step
    const landed = session.getSnapshot();
    expect(landed.step).toBe(102);
    expect(landed.player.x).toBeCloseTo(10.2, 9);
    expect(landed.player.y).toBe(0);
    expect(landed.player.grounded).toBe(true);
    expect(landed.player.hitbox.left).toBeCloseTo(9.9, 9);
    expect(landed.player.inPit).toBe(true);
    expect(landed.player.speed).toBe(2.0);
    const landingEvents = session.drainEvents();
    expect(landingEvents.map((event) => event.type)).toEqual([
      'firstJumpLanded',
      'pitFell',
    ]);
    expect(landingEvents[1]).toMatchObject({
      type: 'pitFell',
      step: 102,
      obstacleId: 'pit-right-edge-1',
      speedBefore: 6.0,
      speedAfter: 2.0,
    });

    session.step(); // step 103: left edge moves past 9.9
    const escaped = session.getSnapshot();
    expect(escaped.player.x - 0.3).toBeGreaterThan(9.9);
    expect(escaped.player.inPit).toBe(false);
    expect(session.drainEvents().map((event) => event.type)).toEqual(['pitEscaped']);
  });

  it('掉坑脱困过程中仍可下蹲与跳跃，同一坑过程只受击一次，落地仍在同一坑内也不重复', () => {
    const pit = templateWith('pit-controls', [
      { id: 'pit-controls-1', kind: 'pit', x: 10, width: 20 },
    ]);
    const session = new GameSession({ templateSequence: [pit] });
    runSteps(session, 73);
    expect(session.getSnapshot().player.inPit).toBe(true);
    expect(session.getSnapshot().player.speed).toBe(4.0);

    // Crouch while inside the active pit process.
    session.pressCrouch();
    session.step(); // step 74
    const crouched = session.getSnapshot();
    expect(crouched.step).toBe(74);
    expect(crouched.player.crouching).toBe(true);
    expect(crouched.player.hitbox.height).toBe(0.5);
    expect(crouched.player.inPit).toBe(true);
    expect(crouched.player.speed).toBeCloseTo(4.0 + 8.0 * dt, 9);
    expect(session.drainEvents().map((event) => event.type)).toEqual(['crouchStarted']);

    // Jump out of the crouch while still over the gap.
    session.pressJump();
    session.step(); // step 75
    const jumped = session.getSnapshot();
    expect(jumped.step).toBe(75);
    expect(jumped.player.airborne).toBe(true);
    expect(jumped.player.crouching).toBe(false);
    expect(jumped.player.jumpType).toBe('first');
    expect(jumped.player.inPit).toBe(true);
    expect(jumped.player.speed).toBeCloseTo(4.0 + 16.0 * dt, 9);
    expect(session.drainEvents().map((event) => event.type)).toEqual([
      'crouchCancelledByJump',
      'firstJumpStarted',
    ]);
    session.releaseJump();

    const events: GameEvent[] = [];
    let escapedStep: number | null = null;
    let landedStep: number | null = null;
    for (let step = 76; step <= 400; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      for (const event of session.drainEvents()) {
        events.push(event);
        if (event.type === 'firstJumpLanded') {
          landedStep = event.step;
        }
        if (event.type === 'pitEscaped') {
          escapedStep = event.step;
        }
      }
      if (snapshot.player.airborne) {
        expect(snapshot.player.inPit).toBe(true);
      }
      if (!snapshot.player.inPit) {
        break;
      }
    }

    // Landing occurs while still inside the wide gap, yet it is the same pit
    // process: no second pitFell. Escape is emitted once when clearing the right edge.
    expect(landedStep).not.toBeNull();
    expect(landedStep!).toBeLessThan(escapedStep!);
    expect(events.filter((event) => event.type === 'pitFell')).toEqual([]);
    expect(events.filter((event) => event.type === 'pitEscaped')).toHaveLength(1);
    expect(events.find((event) => event.type === 'firstJumpLanded')).toMatchObject({
      type: 'firstJumpLanded',
      step: landedStep,
      y: 0,
    });
    const final = session.getSnapshot();
    expect(final.player.inPit).toBe(false);
    expect(final.player.grounded).toBe(true);
    expect(final.player.y).toBe(0);
    expect(final.player.speed).toBe(8.0);
    expect(final.player.recovering).toBe(false);
    expect(final.phase).toBe('running');
    expect(final.score).toBe(Math.floor(final.distance));
  });
});

describe('Ticket 05 第一档模板通关脚本与无限安全拼接', () => {
  const tierOneTemplates = gameData.templates.filter((template) => template.tier === 1);

  it('每条第 1 档模板都能只用公开跳跃/下蹲输入脚本无受击通关，并可首尾重复延续三轮', () => {
    for (const template of tierOneTemplates) {
      const session = new GameSession({
        seed: 202601,
        tiers: TIER_ONE_TIERS,
        templateSequence: [template],
      });
      const { events, visits } = replayScriptOnSession(session, 3, [template]);
      const types = events.map((event) => event.type);
      expect(types.filter((type) => type === 'obstacleHit')).toEqual([]);
      expect(types.filter((type) => type === 'pitFell')).toEqual([]);
      expect(types.filter((type) => type === 'pitEscaped')).toEqual([]);
      expect(types.filter((type) => type === 'recoveryCompleted')).toEqual([]);
      expect(visits.length).toBeGreaterThanOrEqual(3);
      expect(visits.every((visit) => visit.id === template.id)).toBe(true);
      // Every obstacle class is exercised by the template script.
      expect(types.filter((type) => type === 'firstJumpStarted').length).toBeGreaterThan(0);
      expect(types.filter((type) => type === 'crouchStarted').length).toBeGreaterThan(0);
      if (template.obstacles.some((obstacle) => obstacle.kind === 'pit' && obstacle.width > 3)) {
        expect(types.filter((type) => type === 'doubleJumpStarted').length).toBeGreaterThanOrEqual(3);
      }
      const final = session.getSnapshot();
      expect(final.template.index).toBe(3);
      expect(final.distance).toBeGreaterThanOrEqual(template.lengthMeters * 3);
      expect(final.player.speed).toBe(8.0);
      expect(final.player.recovering).toBe(false);
      expect(final.player.inPit).toBe(false);
      expect(final.score).toBe(Math.floor(final.distance));
      expect(final.phase).toBe('running');
    }
  });

  it('第 1 档默认模板池按种子确定性地无限拼接，不立即重复且不同模板安全段拼接后脚本仍无伤', () => {
    const first = new GameSession({ seed: 20260219, tiers: TIER_ONE_TIERS });
    const second = new GameSession({ seed: 20260219, tiers: TIER_ONE_TIERS });
    const firstPlay = replayScriptOnSession(first, 5);
    const secondPlay = replayScriptOnSession(second, 5);
    expect(secondPlay.visits).toEqual(firstPlay.visits);
    expect(firstPlay.events).toEqual(secondPlay.events);
    expect(first.getSnapshot()).toEqual(second.getSnapshot());

    const visits = firstPlay.visits;
    expect(visits[0]!.id).toBe(tierOneTemplates[0]!.id);
    expect(visits.length).toBeGreaterThanOrEqual(5);
    const poolIds = new Set(tierOneTemplates.map((template) => template.id));
    for (let i = 0; i < visits.length; i += 1) {
      expect(poolIds.has(visits[i]!.id)).toBe(true);
      if (i > 0) {
        expect(visits[i]!.id).not.toBe(visits[i - 1]!.id);
        expect(visits[i]!.index).toBe(visits[i - 1]!.index + 1);
      }
    }
    // With the two-template tier-1 pool, seeded selection alternates both templates.
    expect(new Set(visits.map((visit) => visit.id)).size).toBe(tierOneTemplates.length);
    const types = firstPlay.events.map((event) => event.type);
    expect(types).not.toContain('obstacleHit');
    expect(types).not.toContain('pitFell');
    expect(types).not.toContain('pitEscaped');
    expect(first.getSnapshot().template.index).toBe(5);
    expect(first.getSnapshot().player.speed).toBe(8.0);
    expect(first.getSnapshot().score).toBe(Math.floor(first.getSnapshot().distance));
  });
});
