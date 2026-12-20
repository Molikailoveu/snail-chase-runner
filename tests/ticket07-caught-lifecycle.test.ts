import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { TierData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GameSnapshot } from '../src/game/session';

function emptyTemplate(id: string, lengthMeters = 2000): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles: [],
  };
}

function tierWithSnailSpeed(snailSpeed: number): TierData {
  return { ...gameData.tiers[0]!, snailSpeed };
}

function horizontalOverlap(snapshot: GameSnapshot): boolean {
  const p = snapshot.player.hitbox;
  const s = snapshot.snail.hitbox;
  return p.right >= s.left - 1e-9 && p.left <= s.right + 1e-9;
}

describe('Ticket 07 被追上：闭 AABB 接触与跃过', () => {
  it('闭 AABB 水平边界恰好贴合且垂直重叠时立即 caught，结束步的位移与整数得分保留', () => {
    // Player starts at 0.95 (score 0); the snail is 0.84 m ahead, so at t = 0
    // player.right (0.95 + 0.30) exactly touches snail.left (1.79 - 0.54).
    const session = new GameSession({
      templateSequence: [emptyTemplate('caught-boundary')],
      initialDistance: 0.95,
      initialChaseDistance: -0.84,
    });
    const before = session.getSnapshot();
    expect(before.phase).toBe('running');
    expect(before.score).toBe(0);
    expect(before.player.hitbox.right).toBeCloseTo(before.snail.hitbox.left, 12);
    expect(before.player.hitbox.bottom).toBeLessThanOrEqual(before.snail.hitbox.top);
    expect(before.player.hitbox.top).toBeGreaterThanOrEqual(before.snail.hitbox.bottom);

    session.step();
    const caught = session.getSnapshot();
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBe(1);
    expect(caught.distance).toBeCloseTo(0.95 + 8.0 / 60, 12);
    expect(caught.player.x).toBeCloseTo(caught.distance, 12);
    expect(caught.score).toBe(1);
    expect(caught.snail.x).toBeCloseTo(1.79 + 7.0 / 60, 12);
    expect(caught.chaseDistance).toBeCloseTo(-0.84 + 1.0 / 60, 12);
    expect(caught.player.speed).toBe(8.0);
    expect(caught.snail.speed).toBe(7.0);

    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['caught']);
    const [event] = events;
    if (event?.type !== 'caught') {
      throw new Error('expected caught event');
    }
    expect(event.step).toBe(1);
    expect(event.score).toBe(1);
    expect(event.x).toBeCloseTo(caught.player.x, 12);
    expect(event.y).toBeCloseTo(caught.player.y, 12);
    expect(event.snailX).toBeCloseTo(caught.snail.x, 12);
    expect(event.snailY).toBeCloseTo(caught.snail.y, 12);
  });

  it('仅水平投影重叠而垂直分离不结束：双方继续按各自速度运动，主角完整跃过并可在空中下蹲', () => {
    const session = new GameSession({
      tiers: [tierWithSnailSpeed(5.0)],
      templateSequence: [emptyTemplate('jump-over')],
      initialChaseDistance: -1.3,
    });
    session.pressJump();

    let overlapSteps = 0;
    let crouchedOverlapSteps = 0;
    for (let step = 1; step <= 80; step += 1) {
      if (step === 12) {
        session.pressCrouch();
      }
      session.step();
      if (step === 21) {
        session.releaseJump();
      }
      const snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(session.drainEvents().filter((event) => event.type === 'caught')).toEqual([]);

      if (horizontalOverlap(snapshot)) {
        overlapSteps += 1;
        // Only the horizontal projections overlap; the feet stay strictly above the snail top.
        expect(snapshot.player.hitbox.bottom).toBeGreaterThan(snapshot.snail.hitbox.top);
        expect(snapshot.player.airborne).toBe(true);
        expect(snapshot.player.speed).toBe(8.0);
        expect(snapshot.snail.speed).toBe(5.0);
        expect(snapshot.distance).toBeCloseTo((step * 8.0) / 60, 9);
        expect(snapshot.snail.x).toBeCloseTo(1.3 + (step * 5.0) / 60, 9);
        expect(snapshot.chaseDistance).toBeCloseTo(-1.3 + (step * 3.0) / 60, 9);
        expect(snapshot.score).toBe(Math.floor(snapshot.distance));
        expect(snapshot.step).toBe(step);
        if (snapshot.player.crouching) {
          crouchedOverlapSteps += 1;
          expect(snapshot.player.hitbox.height).toBeCloseTo(0.5, 12);
          expect(snapshot.player.hitbox.bottom).toBe(snapshot.player.y);
        }
      }
    }

    expect(overlapSteps).toBeGreaterThan(0);
    expect(crouchedOverlapSteps).toBeGreaterThan(0);
    const landed = session.getSnapshot();
    expect(landed.phase).toBe('running');
    expect(landed.step).toBe(80);
    expect(landed.player.grounded).toBe(true);
    expect(landed.player.crouching).toBe(false);
    // The whole jump carried the runner from the snail's left side to its right side.
    expect(landed.player.hitbox.left).toBeGreaterThan(landed.snail.hitbox.right);
    expect(landed.player.x - landed.snail.x).toBeGreaterThan(0.84);
    expect(landed.score).toBe(Math.floor(landed.distance));
    expect(landed.player.x).toBeCloseTo((80 * 8.0) / 60, 9);
    expect(landed.snail.x).toBeCloseTo(1.3 + (80 * 5.0) / 60, 9);
    expect(session.drainEvents()).toEqual([]);
  });

  it('从空中落到蜗牛顶面立即 caught：在自然落地前，下落途中越过顶边的那一步结束', () => {
    const session = new GameSession({
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [emptyTemplate('land-on-top')],
      initialChaseDistance: -4.0,
    });
    session.pressJump();

    let caughtSnapshot: GameSnapshot | null = null;
    let previousAbove: GameSnapshot | null = null;
    const events: GameEvent[] = [];
    for (let step = 1; step <= 40; step += 1) {
      if (step === 2) {
        session.releaseJump();
      }
      session.step();
      events.push(...session.drainEvents());
      const snapshot = session.getSnapshot();
      if (snapshot.phase === 'caught') {
        caughtSnapshot = snapshot;
        break;
      }
      if (horizontalOverlap(snapshot)) {
        expect(snapshot.player.hitbox.bottom).toBeGreaterThan(snapshot.snail.hitbox.top);
      }
      previousAbove = snapshot;
    }

    expect(events.some((event) => event.type === 'firstJumpLanded')).toBe(false);
    expect(events[events.length - 1]?.type).toBe('caught');
    expect(caughtSnapshot).not.toBeNull();
    const caught = caughtSnapshot!;
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBeLessThan(33); // natural short-jump landing is step 33
    expect(caught.player.airborne).toBe(true);
    expect(caught.player.verticalSpeed).toBeLessThan(0);
    expect(caught.player.y).toBeGreaterThan(0);
    expect(caught.player.hitbox.bottom).toBeLessThanOrEqual(caught.snail.hitbox.top);
    expect(horizontalOverlap(caught)).toBe(true);
    expect(previousAbove).not.toBeNull();
    expect(previousAbove!.phase).toBe('running');
    expect(horizontalOverlap(previousAbove!)).toBe(true);
    expect(previousAbove!.player.hitbox.bottom).toBeGreaterThan(
      previousAbove!.snail.hitbox.top,
    );
    expect(caught.step - previousAbove!.step).toBe(1);
  });

  it('上升途中在空中与蜗牛侧面接触立即 caught，冻结后保留空中动作状态', () => {
    const session = new GameSession({
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [emptyTemplate('midair-contact')],
      initialChaseDistance: -1.2,
    });
    session.pressJump();

    let caught: GameSnapshot | null = null;
    for (let step = 1; step <= 30; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      if (snapshot.phase === 'caught') {
        caught = snapshot;
        break;
      }
      // Before the contact step the horizontal projections are still apart.
      expect(snapshot.player.hitbox.right).toBeLessThan(snapshot.snail.hitbox.left);
    }
    expect(caught).not.toBeNull();
    expect(caught!.step).toBe(3);
    expect(caught!.player.airborne).toBe(true);
    expect(caught!.player.y).toBeGreaterThan(0);
    expect(caught!.player.verticalSpeed).toBeGreaterThan(0);
    expect(caught!.player.jumpType).toBe('first');
    expect(caught!.player.jumpPhase).toBe('holding');
    expect(horizontalOverlap(caught!)).toBe(true);
    expect(caught!.player.hitbox.bottom).toBeLessThanOrEqual(caught!.snail.hitbox.top);

    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['firstJumpStarted', 'caught']);
    expect(events[1]).toMatchObject({ type: 'caught', step: 3 });

    // Freeze keeps the whole airborne action state intact.
    session.pressJump();
    session.releaseJump();
    session.pressCrouch();
    for (let i = 0; i < 20; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(caught);
    expect(session.drainEvents()).toEqual([]);
  });

  it('下蹲收紧碰撞箱后与蜗牛侧面实际接触仍立即 caught', () => {
    const session = new GameSession({
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [emptyTemplate('crouch-contact')],
      initialChaseDistance: -0.86,
    });
    const before = session.getSnapshot();
    expect(before.player.hitbox.right).toBeLessThan(before.snail.hitbox.left);
    expect(before.phase).toBe('running');

    session.pressCrouch();
    session.step();
    const caught = session.getSnapshot();
    expect(caught.phase).toBe('caught');
    expect(caught.player.crouching).toBe(true);
    expect(caught.player.hitbox.height).toBeCloseTo(0.5, 12);
    expect(caught.player.hitbox.bottom).toBe(0);
    expect(caught.player.hitbox.top).toBeCloseTo(0.5, 12);
    expect(horizontalOverlap(caught)).toBe(true);
    expect(caught.player.hitbox.bottom).toBeLessThanOrEqual(caught.snail.hitbox.top);
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['crouchStarted', 'caught']);
  });

  it('主角静止（完全失速）时蜗牛主动追上并接触也立即 caught，位置按双方相对运动扫掠', () => {
    const session = new GameSession({
      templateSequence: [emptyTemplate('snail-overtakes')],
      initialSpeed: 0,
    });
    for (let step = 1; step <= 44; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.player.x).toBe(0);
      expect(snapshot.snail.x).toBeCloseTo(-6.0 + (7.0 * step) / 60, 9);
      expect(snapshot.snail.hitbox.right).toBeLessThan(snapshot.player.hitbox.left);
    }
    session.step(); // step 45: the moving snail's box reaches the stationary player
    const caught = session.getSnapshot();
    expect(caught.phase).toBe('caught');
    expect(caught.step).toBe(45);
    expect(caught.player.x).toBe(0);
    expect(caught.distance).toBe(0);
    expect(caught.score).toBe(0);
    expect(caught.player.speed).toBe(0);
    expect(caught.snail.x).toBeCloseTo(-6.0 + (7.0 * 45) / 60, 9);
    expect(caught.player.hitbox.right).toBeGreaterThanOrEqual(caught.snail.hitbox.left);
    expect(session.drainEvents().map((event) => event.type)).toEqual(['caught']);
  });
});

describe('Ticket 07 结束状态：冻结、事件与独立作用', () => {
  it('结束后所有输入与 step 均冻结状态：位置、速度、得分、计时、动作、蜗牛和事件不变', () => {
    const session = new GameSession({
      templateSequence: [emptyTemplate('frozen-run')],
      initialDistance: 0.95,
      initialChaseDistance: -0.84,
    });
    session.step();
    const frozen = session.getSnapshot();
    expect(frozen.phase).toBe('caught');
    const firstDrain = session.drainEvents();
    expect(firstDrain.map((event) => event.type)).toEqual(['caught']);
    expect(session.drainEvents()).toEqual([]);

    session.pressJump();
    session.releaseJump();
    session.pressCrouch();
    for (let i = 0; i < 30; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.getSnapshot().step).toBe(1);
    expect(session.getSnapshot().score).toBe(1);
    expect(session.getSnapshot().player).toEqual(frozen.player);
    expect(session.getSnapshot().snail).toEqual(frozen.snail);
    expect(session.drainEvents()).toEqual([]);
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });

  it('相同配置与输入可重复产生同一 caught 步、快照与事件；新实例完全回到初始奔跑态', () => {
    const config = {
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [emptyTemplate('deterministic-catch')],
      initialChaseDistance: -4.0,
    };

    const play = (): { snapshot: GameSnapshot; events: GameEvent[] } => {
      const session = new GameSession(config);
      const events: GameEvent[] = [];
      session.pressJump();
      session.step();
      events.push(...session.drainEvents());
      session.releaseJump();
      for (let i = 0; i < 60; i += 1) {
        session.step();
        events.push(...session.drainEvents());
        if (session.getSnapshot().phase === 'caught') {
          break;
        }
      }
      return { snapshot: session.getSnapshot(), events };
    };

    const first = play();
    const second = play();
    expect(first.snapshot.phase).toBe('caught');
    expect(second.snapshot).toEqual(first.snapshot);
    expect(second.events).toEqual(first.events);
    expect(first.events[first.events.length - 1]?.type).toBe('caught');
    expect(first.snapshot.step).toBeLessThan(33);

    const fresh = new GameSession(config);
    const freshSnapshot = fresh.getSnapshot();
    expect(freshSnapshot).toMatchObject({
      phase: 'running',
      endReason: null,
      step: 0,
      distance: 0,
      score: 0,
    });
    expect(freshSnapshot.snail.x).toBeCloseTo(4.0, 12);
    expect(freshSnapshot.snail.y).toBe(0);
    expect(freshSnapshot.snail.speed).toBe(0);
    expect(freshSnapshot.snail.heightRatio).toBeCloseTo(0.1, 12);
    expect(freshSnapshot.snail.growthCount).toBe(0);
    expect(freshSnapshot.player.y).toBe(0);
    expect(freshSnapshot.player.grounded).toBe(true);
    expect(freshSnapshot.player.speed).toBe(8.0);
    expect(fresh.drainEvents()).toEqual([]);
  });

  it('被追上只由蜗牛碰撞箱接触决定：障碍受击独立结算也不能阻止同一步 caught', () => {
    const obstacleAtStart: TrackTemplate = {
      id: 'snail-and-low',
      tier: 1,
      lengthMeters: 200,
      safeEntranceMeters: 0,
      safeExitMeters: 0,
      obstacles: [{ id: 'low-at-start', kind: 'low', x: 0.05, width: 0.2, height: 0.8 }],
    };
    const caughtSession = new GameSession({
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [obstacleAtStart],
      initialChaseDistance: -0.85,
    });
    caughtSession.step();
    const caught = caughtSession.getSnapshot();
    expect(caught.phase).toBe('caught');
    expect(caught.player.recovering).toBe(true);
    expect(caught.player.speed).toBe(4.0);
    expect(caught.player.hitbox.height).toBeCloseTo(1.0, 12);
    const events = caughtSession.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['obstacleHit', 'caught']);
    expect(events[0]).toMatchObject({ obstacleId: 'low-at-start', speedBefore: 8.0, speedAfter: 4.0 });
    expect(events[1]).toMatchObject({ type: 'caught', step: 1 });

    // Once frozen, even the pending recovery must not advance or emit events.
    for (let i = 0; i < 5; i += 1) {
      caughtSession.step();
    }
    expect(caughtSession.getSnapshot()).toEqual(caught);
    expect(caughtSession.drainEvents()).toEqual([]);

    // The same obstacle hit without any snail contact stays running, only slowed.
    const obstacleOnly = new GameSession({
      tiers: [tierWithSnailSpeed(0)],
      templateSequence: [obstacleAtStart],
      initialChaseDistance: 100,
    });
    obstacleOnly.step();
    const running = obstacleOnly.getSnapshot();
    expect(running.phase).toBe('running');
    expect(running.player.recovering).toBe(true);
    expect(running.player.speed).toBe(4.0);
    expect(obstacleOnly.drainEvents().map((event) => event.type)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
    ]);
  });
});
