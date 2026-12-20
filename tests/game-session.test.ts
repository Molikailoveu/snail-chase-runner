import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { TierData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameSessionConfig } from '../src/game/session';
import { OPEN_TRACK } from './ticket10-fixtures';

/**
 * Ticket 10: the authored tier-1 pool now starts its first obstacle at 7.2 m,
 * so pure input / physics / determinism tests run on an obstacle-free track
 * injected through templateSequence. Tests that pass their own sequence keep it.
 */
function openSession(config: GameSessionConfig = {}): GameSession {
  return new GameSession({ templateSequence: [OPEN_TRACK], ...config });
}

describe('GameSession 自动奔跑骨架', () => {
  it('构造后即处于 running，累计距离与得分均为 0，默认为第 1 档 8.0 m/s', () => {
    const session = openSession();
    const snapshot = session.getSnapshot();

    expect(snapshot.phase).toBe('running');
    expect(snapshot.step).toBe(0);
    expect(snapshot.distance).toBe(0);
    expect(snapshot.score).toBe(0);
    expect(snapshot.tier).toBe(1);
    expect(snapshot.tierNormalSpeed).toBe(8.0);
    expect(snapshot.player.x).toBe(0);
    expect(snapshot.player.y).toBe(0);
    expect(snapshot.player.speed).toBe(8.0);
  });

  it('公开快照及其嵌套对象在运行时不可变', () => {
    const session = openSession();
    const snapshot = session.getSnapshot();

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.player)).toBe(true);
    expect(() => {
      (snapshot as unknown as { score: number }).score = 99;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.player as unknown as { speed: number }).speed = 1;
    }).toThrow(TypeError);
    expect(session.getSnapshot().score).toBe(0);
    expect(session.getSnapshot().player.speed).toBe(8.0);
  });

  it('每次 step() 精确推进 1/60 s：主角以第 1 档 8.0 m/s 自动向右奔跑', () => {
    const session = openSession();
    session.step();
    let snapshot = session.getSnapshot();

    expect(snapshot.step).toBe(1);
    expect(snapshot.distance).toBeCloseTo(8 / 60, 9);
    expect(snapshot.player.x).toBeCloseTo(8 / 60, 9);
    expect(snapshot.player.y).toBe(0);
    expect(snapshot.player.speed).toBe(8.0);
    expect(snapshot.tier).toBe(1);
    expect(snapshot.tierNormalSpeed).toBe(8.0);

    // Additional 29 steps complete 0.5 s, so at 8.0 m/s the player has run 4.0 m.
    for (let i = 0; i < 29; i += 1) {
      session.step();
    }
    snapshot = session.getSnapshot();

    expect(snapshot.step).toBe(30);
    expect(snapshot.distance).toBeCloseTo(4.0, 9);
    expect(snapshot.player.x).toBeCloseTo(4.0, 9);
    expect(snapshot.player.y).toBe(0);
  });

  it('得分从 0 开始，只在跨过完整米时加一：1 m 计 1 分', () => {
    const session = openSession();

    // At 8.0 m/s one step covers 2/15 m: 7 steps = 14/15 m, 8 steps = 16/15 m.
    for (let i = 0; i < 7; i += 1) {
      session.step();
    }
    let snapshot = session.getSnapshot();
    expect(snapshot.distance).toBeCloseTo(14 / 15, 9);
    expect(snapshot.score).toBe(0);

    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.distance).toBeCloseTo(16 / 15, 9);
    expect(snapshot.score).toBe(1);

    // 60 steps = 1 s at 8.0 m/s = 8.0 m = 8 points; no bonus for anything else.
    while (snapshot.step < 60) {
      session.step();
      snapshot = session.getSnapshot();
    }
    expect(snapshot.distance).toBeCloseTo(8.0, 9);
    expect(snapshot.score).toBe(8);
  });

  it('可注入累计距离初值，并对未取整距离向下取整计分', () => {
    const cases: ReadonlyArray<readonly [number, number]> = [
      [0.999, 0],
      [1.0, 1],
      [12.7, 12],
      [12.999, 12],
      [13.0, 13],
    ];

    for (const [initialDistance, expectedScore] of cases) {
      const session = openSession({ initialDistance });
      const snapshot = session.getSnapshot();

      expect(snapshot.step).toBe(0);
      expect(snapshot.distance).toBe(initialDistance);
      expect(snapshot.player.x).toBe(initialDistance);
      expect(snapshot.score).toBe(expectedScore);
    }
  });

  it('可注入玩家初速、档位、模板、测试模板序列与确定性种子', () => {
    const customTiers: readonly TierData[] = [
      { ...gameData.tiers[0], playerSpeed: 9.5 },
      { ...gameData.tiers[1], playerSpeed: 10.5 },
    ];
    const templates: readonly TrackTemplate[] = [
      {
        id: 'test-a',
        tier: 1,
        lengthMeters: 20,
        safeEntranceMeters: 0,
        safeExitMeters: 0,
        obstacles: [],
      },
      {
        id: 'test-b',
        tier: 2,
        lengthMeters: 20,
        safeEntranceMeters: 0,
        safeExitMeters: 0,
        obstacles: [],
      },
    ];
    const templateSequence: readonly TrackTemplate[] = [templates[1]!, templates[0]!];

    const session = openSession({
      seed: 20260101,
      initialDistance: 12.7,
      initialSpeed: 6.5,
      tiers: customTiers,
      startingTier: 2,
      templates,
      templateSequence,
    });

    const initial = session.getSnapshot();
    expect(initial.seed).toBe(20260101);
    expect(initial.tier).toBe(2);
    expect(initial.tierNormalSpeed).toBe(10.5);
    expect(initial.player.speed).toBe(6.5);
    expect(initial.distance).toBe(12.7);
    expect(initial.score).toBe(12);

    session.step();
    const after = session.getSnapshot();
    expect(after.step).toBe(1);
    expect(after.distance).toBeCloseTo(12.7 + 6.5 / 60, 9);
    expect(after.player.speed).toBe(6.5);
    expect(after.tierNormalSpeed).toBe(10.5);

    // Without an explicit initialSpeed the injected starting tier sets the pace.
    const tierPaced = openSession({ tiers: customTiers, startingTier: 2 }).getSnapshot();
    expect(tierPaced.tier).toBe(2);
    expect(tierPaced.tierNormalSpeed).toBe(10.5);
    expect(tierPaced.player.speed).toBe(10.5);
  });

  it('drainEvents() 可排空领域事件；自动奔跑骨架阶段没有事件', () => {
    const session = openSession();
    expect(session.drainEvents()).toEqual([]);

    session.step();

    expect(session.drainEvents()).toEqual([]);
    expect(session.drainEvents()).toEqual([]);
  });

  it('镜头沿赛道跟随主角，使其位于 16 m 逻辑画面的 40% 处', () => {
    const session = openSession();
    let snapshot = session.getSnapshot();
    expect(snapshot.cameraX).toBeCloseTo(-6.4, 9);

    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.cameraX).toBeCloseTo(snapshot.player.x - 6.4, 9);
    expect((snapshot.player.x - snapshot.cameraX) / 16).toBeCloseTo(0.4, 9);

    const advanced = openSession({ initialDistance: 20 }).getSnapshot();
    expect(advanced.cameraX).toBeCloseTo(13.6, 9);
    expect((advanced.player.x - advanced.cameraX) / 16).toBeCloseTo(0.4, 9);
  });

  it('相同配置、种子与模板序列的两个实例逐步产生完全相同的快照与事件', () => {
    const templates: readonly TrackTemplate[] = [
      {
        id: 'seeded-a',
        tier: 1,
        lengthMeters: 32,
        safeEntranceMeters: 0,
        safeExitMeters: 0,
        obstacles: [],
      },
      {
        id: 'seeded-b',
        tier: 1,
        lengthMeters: 40,
        safeEntranceMeters: 0,
        safeExitMeters: 0,
        obstacles: [],
      },
    ];
    const config = {
      seed: 987654321,
      initialDistance: 3.25,
      initialSpeed: 7.25,
      templates,
      templateSequence: [templates[1]!, templates[0]!],
    };
    const first = openSession(config);
    const second = openSession(config);

    for (let i = 0; i < 180; i += 1) {
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      expect(second.drainEvents()).toEqual(first.drainEvents());
    }

    expect(first.getSnapshot().step).toBe(180);
    expect(first.getSnapshot().distance).toBeCloseTo(3.25 + 7.25 * 3, 9);
  });
});

describe('Ticket 02 第一段跳：输入队列与公开状态', () => {
  it('pressJump 只入队，下一步才起跳；快照与事件暴露离地状态', () => {
    const session = openSession();
    session.pressJump();
    const queued = session.getSnapshot();

    expect(queued.step).toBe(0);
    expect(queued.player.y).toBe(0);
    expect(queued.player.verticalSpeed).toBe(0);
    expect(queued.player.grounded).toBe(true);
    expect(queued.player.airborne).toBe(false);
    expect(queued.player.jumpPhase).toBe('grounded');
    expect(queued.player.jumpDriveActive).toBe(false);
    expect(session.drainEvents()).toEqual([]);

    session.step();
    const first = session.getSnapshot();

    expect(first.step).toBe(1);
    expect(first.player.airborne).toBe(true);
    expect(first.player.grounded).toBe(false);
    expect(first.player.y).toBeGreaterThan(0);
    expect(first.player.verticalSpeed).toBeGreaterThan(0);
    expect(first.player.jumpPhase).toBe('holding');
    expect(first.player.jumpDriveActive).toBe(true);
    // At t = 1/60 s the effective hold is clamped to the 0.08 s lower bound.
    expect(first.player.jumpHoldSeconds).toBeCloseTo(0.08, 9);
    expect(first.player.jumpPeakHeight).toBeCloseTo(1.2, 9);

    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'firstJumpStarted',
      step: 1,
      x: 0,
      y: 0,
    });
    const started = events[0];
    if (started?.type === 'firstJumpStarted') {
      expect(started.verticalSpeed).toBeCloseTo(Math.sqrt(2 * 32 * 1.2), 9);
    } else {
      throw new Error('expected firstJumpStarted event');
    }
    expect(session.drainEvents()).toEqual([]);
  });

  it('自动重复与非新鲜按下不产生第二次起跳或改变轨迹', () => {
    const control = openSession();
    const noisy = openSession();
    control.pressJump();
    noisy.pressJump();
    for (let i = 0; i < 4; i += 1) {
      noisy.pressJump();
    }

    control.step();
    noisy.step();
    for (let i = 0; i < 6; i += 1) {
      noisy.pressJump();
      control.step();
      noisy.step();
      noisy.pressJump();
    }

    expect(noisy.getSnapshot()).toEqual(control.getSnapshot());
    expect(noisy.drainEvents().filter((event) => event.type === 'firstJumpStarted')).toHaveLength(1);
    expect(control.drainEvents().filter((event) => event.type === 'firstJumpStarted')).toHaveLength(1);
  });

  it('releaseJump 只入队，下一步才撤销按住驱动；未按下时的释放被忽略', () => {
    const session = openSession();
    session.releaseJump();
    session.step();
    let snapshot = session.getSnapshot();
    expect(snapshot.player.grounded).toBe(true);
    expect(snapshot.player.jumpDriveActive).toBe(false);
    expect(session.drainEvents()).toEqual([]);

    session.pressJump();
    for (let i = 0; i < 8; i += 1) {
      session.step();
    }
    const beforeRelease = session.getSnapshot();
    expect(beforeRelease.player.jumpDriveActive).toBe(true);

    session.releaseJump();
    expect(session.getSnapshot()).toEqual(beforeRelease);

    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.player.jumpDriveActive).toBe(false);
    expect(snapshot.player.jumpPhase).toBe('rising');
    expect(snapshot.player.verticalSpeed).toBeGreaterThan(0);
    expect(snapshot.player.verticalSpeed).toBeLessThan(beforeRelease.player.verticalSpeed);
  });
});

describe('Ticket 02 第一段跳：按住时长连续控制最高点', () => {
  const minHold = 0.08;
  const maxHold = 0.35;
  const minPeak = 1.2;
  const maxPeak = 3.0;
  const gravity = 32;

  /** Spec profile H(h) = 1.20 + 1.80 * (h - 0.08) / 0.27, clamped to [0.08, 0.35]. */
  function expectedPeak(holdSeconds: number): number {
    const clamped = Math.min(maxHold, Math.max(minHold, holdSeconds));
    return minPeak + ((maxPeak - minPeak) * (clamped - minHold)) / (maxHold - minHold);
  }

  function expectedA(peakHeight: number): number {
    return Math.sqrt((2 * peakHeight) / gravity);
  }

  it('按住期间每一步的高度、向上速度与目标最高点都沿连续轮廓变化，且不超过映射值', () => {
    const heldSteps = [1, 2, 3, 4, 5, 6, 7, 12, 13, 18, 20, 21];
    const peaks: number[] = [];

    for (const step of heldSteps) {
      const session = openSession();
      session.pressJump();
      for (let i = 0; i < step; i += 1) {
        session.step();
      }
      const snapshot = session.getSnapshot();
      const t = step / 60;
      const hold = Math.min(maxHold, Math.max(minHold, t));
      const peak = expectedPeak(hold);
      const a = expectedA(peak);

      expect(snapshot.player.airborne).toBe(true);
      expect(snapshot.player.jumpHoldSeconds).toBeCloseTo(hold, 9);
      expect(snapshot.player.jumpPeakHeight).toBeCloseTo(peak, 9);
      expect(snapshot.player.jumpPeakHeight).toBeLessThanOrEqual(peak + 1e-12);
      expect(snapshot.player.y).toBeCloseTo(peak - 16 * (a - t) ** 2, 9);
      expect(snapshot.player.y).toBeLessThanOrEqual(peak + 1e-9);
      expect(snapshot.player.verticalSpeed).toBeCloseTo(32 * (a - t), 9);
      expect(snapshot.player.jumpDriveActive).toBe(step < 21);
      expect(snapshot.player.jumpPhase).toBe(step < 21 ? 'holding' : 'rising');
      peaks.push(snapshot.player.jumpPeakHeight);
    }

    // Below 0.08 s the peak stays at the 1.20 m floor; from there it climbs strictly.
    expect(peaks.slice(0, 4)).toEqual([1.2, 1.2, 1.2, 1.2]);
    const intermediate = peaks.slice(4);
    for (let i = 1; i < intermediate.length; i += 1) {
      expect(intermediate[i]!).toBeGreaterThan(intermediate[i - 1]!);
    }
    expect(new Set(intermediate).size).toBe(intermediate.length);
    expect(intermediate.at(-1)).toBeCloseTo(3.0, 9);
  });

  it('0.08 s 下限与 0.35 s 上限取精确边界值，0.2 s 中点连续映射为 2.00 m', () => {
    const short = openSession();
    short.pressJump();
    short.step();
    short.releaseJump();
    short.step();
    const shortSnapshot = short.getSnapshot();
    expect(shortSnapshot.player.jumpHoldSeconds).toBeCloseTo(0.08, 9);
    expect(shortSnapshot.player.jumpPeakHeight).toBeCloseTo(1.2, 9);

    const exactMax = openSession();
    exactMax.pressJump();
    for (let i = 0; i < 21; i += 1) {
      exactMax.step();
    }
    const atMax = exactMax.getSnapshot();
    expect(atMax.player.jumpHoldSeconds).toBeCloseTo(0.35, 9);
    expect(atMax.player.jumpPeakHeight).toBeCloseTo(3.0, 9);
    expect(atMax.player.y).toBeCloseTo(2.889742261192856, 9);
    expect(atMax.player.verticalSpeed).toBeCloseTo(2.6564064605510183, 9);
    expect(atMax.player.jumpDriveActive).toBe(false);

    const midpoint = openSession();
    midpoint.pressJump();
    for (let i = 0; i < 12; i += 1) {
      midpoint.step();
    }
    const atMidpoint = midpoint.getSnapshot();
    expect(atMidpoint.player.jumpHoldSeconds).toBeCloseTo(0.2, 9);
    expect(atMidpoint.player.jumpPeakHeight).toBeCloseTo(2.0, 9);
  });

  it('按住超过 0.35 s 撤销驱动后不再增高，顶点不超过 3.00 m 并开始下落', () => {
    const session = openSession();
    session.pressJump();
    let maxSampledY = 0;
    let afterLimit: ReturnType<GameSession['getSnapshot']> | null = null;

    for (let step = 1; step <= 40; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      maxSampledY = Math.max(maxSampledY, snapshot.player.y);
      if (step === 22) {
        afterLimit = snapshot;
      }
      if (step === 30) {
        expect(snapshot.player.jumpPeakHeight).toBeCloseTo(3.0, 9);
        expect(snapshot.player.jumpHoldSeconds).toBeCloseTo(0.35, 9);
        expect(snapshot.player.jumpDriveActive).toBe(false);
        expect(snapshot.player.y).toBeLessThan(3.0);
        expect(snapshot.player.verticalSpeed).toBeLessThan(0);
        expect(snapshot.player.y).toBeCloseTo(3.0 - 16 * (expectedA(3.0) - 30 / 60) ** 2, 9);
      }
    }

    expect(afterLimit).not.toBeNull();
    expect(afterLimit!.step).toBe(22);
    expect(afterLimit!.player.jumpPeakHeight).toBeCloseTo(3.0, 9);
    expect(afterLimit!.player.jumpDriveActive).toBe(false);
    expect(afterLimit!.player.jumpPhase).toBe('rising');
    expect(afterLimit!.player.y).toBeCloseTo(2.9295712577575954, 9);
    expect(afterLimit!.player.verticalSpeed).toBeCloseTo(2.123073127217685, 9);
    expect(maxSampledY).toBeLessThanOrEqual(3.0);
    expect(maxSampledY).toBeGreaterThan(2.999);
  });
});

describe('Ticket 02 第一段跳：松开、弹道、落地与再次起跳', () => {
  const dt = 1 / 60;
  const gravity = 32;

  it('松开后不再获得向上驱动，保留当时向上速度并沿映射最高点的弹道落地', () => {
    const session = openSession();
    session.pressJump();
    for (let i = 0; i < 12; i += 1) {
      session.step();
    }

    const held = session.getSnapshot();
    expect(held.player.jumpDriveActive).toBe(true);
    expect(held.player.jumpHoldSeconds).toBeCloseTo(0.2, 9);
    expect(held.player.jumpPeakHeight).toBeCloseTo(2.0, 9);
    expect(held.player.y).toBeCloseTo(1.622741699796952, 9);
    expect(held.player.verticalSpeed).toBeCloseTo(4.913708498984761, 9);
    const startedEvents = session.drainEvents();
    expect(startedEvents).toHaveLength(1);
    expect(startedEvents[0]).toMatchObject({ type: 'firstJumpStarted', step: 1 });

    session.releaseJump();
    // The queued release does not change any observable state before the next step.
    expect(session.getSnapshot()).toEqual(held);

    session.step();
    const released = session.getSnapshot();
    // Ballistic from t = 0.2 s to t = 13/60 s with H = 2.0 m, A = sqrt(2 * 2 / 32).
    expect(released.step).toBe(13);
    expect(released.player.jumpDriveActive).toBe(false);
    expect(released.player.jumpPhase).toBe('rising');
    expect(released.player.y).toBeCloseTo(1.7001923970022537, 9);
    expect(released.player.verticalSpeed).toBeCloseTo(4.380375165651428, 9);
    // If the upward drive had continued, the runner would be higher and faster.
    expect(released.player.y).toBeLessThan(1.7673638340457223);
    expect(released.player.verticalSpeed).toBeLessThan(4.690397182775127);

    session.step();
    const next = session.getSnapshot();
    expect(next.player.y).toBeCloseTo(2.0 - 16 * (Math.sqrt(2 / 16) - 14 / 60) ** 2, 9);
    expect(next.player.verticalSpeed).toBeCloseTo(4.380375165651428 - gravity * dt, 9);
    expect(session.drainEvents()).toEqual([]);

    let maxSampledY = 0;
    let landed = false;
    let landingStep = 0;
    while (next.step < 100 && !landed) {
      session.step();
      const snapshot = session.getSnapshot();
      maxSampledY = Math.max(maxSampledY, snapshot.player.y);
      if (snapshot.player.grounded) {
        landed = true;
        landingStep = snapshot.step;
      }
    }

    expect(landed).toBe(true);
    // 2 * A = 0.70710678 s = 42.426 steps, so the fixed-step landing is step 43.
    expect(landingStep).toBe(43);
    // The apex never exceeds the mapped 2.00 m peak.
    expect(maxSampledY).toBeLessThanOrEqual(2.0);
    expect(maxSampledY).toBeGreaterThan(1.999);

    const final = session.getSnapshot();
    expect(final.player.grounded).toBe(true);
    expect(final.player.airborne).toBe(false);
    expect(final.player.y).toBe(0);
    expect(final.player.verticalSpeed).toBe(0);
    expect(final.player.jumpPhase).toBe('grounded');
    expect(final.player.jumpDriveActive).toBe(false);
    expect(final.player.jumpHoldSeconds).toBe(0);
    expect(final.player.jumpPeakHeight).toBe(0);
    expect(final.player.x).toBeCloseTo(43 * 8 * dt, 9);
    expect(final.score).toBe(Math.floor(final.distance));

    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'firstJumpLanded',
      step: 43,
      y: 0,
      holdSeconds: 0.2,
      peakHeight: 2.0,
    });
    expect(events[0]!.x).toBeCloseTo(43 * 8 * dt, 9);
  });

  it('短按与满按的完整弧线在第 1 档 8.0 m/s 下约为 4.4 m 与 6.93 m', () => {
    function runJump(holdSteps: number): {
      session: GameSession;
      landingStep: number;
      maxY: number;
      events: ReturnType<GameSession['drainEvents']>;
    } {
      const session = openSession();
      session.pressJump();
      for (let i = 0; i < holdSteps; i += 1) {
        session.step();
      }
      session.releaseJump();
      session.step();
      let maxY = 0;
      let landingStep = 0;
      for (let i = 0; i < 120; i += 1) {
        const snapshot = session.getSnapshot();
        maxY = Math.max(maxY, snapshot.player.y);
        if (snapshot.player.grounded) {
          landingStep = snapshot.step;
          break;
        }
        session.step();
      }
      return { session, landingStep, maxY, events: session.drainEvents() };
    }

    const short = runJump(4);
    const shortSnapshot = short.session.getSnapshot();
    expect(short.landingStep).toBe(33);
    expect(shortSnapshot.distance).toBeCloseTo(4.4, 9);
    expect(shortSnapshot.distance).toBeGreaterThanOrEqual(4.3);
    expect(shortSnapshot.distance).toBeLessThanOrEqual(4.5);
    expect(shortSnapshot.score).toBe(4);
    expect(short.maxY).toBeLessThanOrEqual(1.2);
    expect(short.maxY).toBeGreaterThan(1.199);
    expect(short.events.map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'firstJumpLanded',
    ]);
    expect(short.events[1]).toMatchObject({
      type: 'firstJumpLanded',
      step: 33,
      holdSeconds: 0.08,
      peakHeight: 1.2,
    });

    const long = runJump(21);
    const longSnapshot = long.session.getSnapshot();
    expect(long.landingStep).toBe(52);
    expect(longSnapshot.distance).toBeCloseTo((52 * 8) / 60, 9);
    expect(longSnapshot.distance).toBeCloseTo(6.933333333333334, 9);
    expect(longSnapshot.distance).toBeGreaterThanOrEqual(6.8);
    expect(longSnapshot.distance).toBeLessThanOrEqual(7.0);
    expect(longSnapshot.score).toBe(6);
    expect(long.maxY).toBeLessThanOrEqual(3.0);
    expect(long.maxY).toBeGreaterThan(2.999);
    expect(long.events[1]).toMatchObject({
      type: 'firstJumpLanded',
      step: 52,
      holdSeconds: 0.35,
      peakHeight: 3.0,
    });

    // Both fixed-step landings agree with the continuous 2A horizontal arc within one step.
    expect(shortSnapshot.distance).toBeCloseTo(8 * 2 * Math.sqrt(2 * 1.2 / 32), 1);
    expect(longSnapshot.distance).toBeCloseTo(8 * 2 * Math.sqrt(2 * 3.0 / 32), 1);
  });

  it('步内先按后松夹取到最短 0.08 s 下限并正常落地', () => {
    const session = openSession();
    session.pressJump();
    session.releaseJump();
    session.step();
    const first = session.getSnapshot();
    expect(first.player.airborne).toBe(true);
    expect(first.player.jumpDriveActive).toBe(false);
    expect(first.player.jumpHoldSeconds).toBeCloseTo(0.08, 9);
    expect(first.player.jumpPeakHeight).toBeCloseTo(1.2, 9);
    expect(first.player.y).toBeCloseTo(1.2 - 16 * (Math.sqrt(1.2 / 16) - dt) ** 2, 9);

    for (let i = 0; i < 40; i += 1) {
      if (session.getSnapshot().player.grounded) {
        break;
      }
      session.step();
    }
    const landed = session.getSnapshot();
    expect(landed.player.grounded).toBe(true);
    expect(landed.step).toBe(33);
    expect(landed.player.x).toBeCloseTo(4.4, 9);
  });

  it('按住跨过落地不会自动连跳，全部松开后必须新鲜按下才再次起跳', () => {
    const session = openSession();
    session.pressJump();
    let maxY = 0;
    let landedStep = 0;
    for (let step = 1; step <= 60; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      maxY = Math.max(maxY, snapshot.player.y);
      if (step === 52) {
        expect(snapshot.player.grounded).toBe(true);
        expect(snapshot.player.y).toBe(0);
        landedStep = step;
      }
      if (step > 52) {
        expect(snapshot.player.grounded).toBe(true);
        expect(snapshot.player.y).toBe(0);
        expect(snapshot.player.jumpPhase).toBe('grounded');
      }
    }

    expect(landedStep).toBe(52);
    expect(maxY).toBeLessThanOrEqual(3.0);
    let events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['firstJumpStarted', 'firstJumpLanded']);
    expect(events[1]).toMatchObject({ type: 'firstJumpLanded', step: 52 });
    expect(events.filter((event) => event.type === 'firstJumpStarted')).toHaveLength(1);

    // Releasing after landing is not a new press.
    session.releaseJump();
    session.step();
    expect(session.getSnapshot().step).toBe(61);
    expect(session.getSnapshot().player.grounded).toBe(true);
    expect(session.drainEvents()).toEqual([]);

    // Only a fresh press after the release starts the next jump (one step later).
    session.pressJump();
    expect(session.getSnapshot().player.grounded).toBe(true);
    session.step();
    const second = session.getSnapshot();
    expect(second.step).toBe(62);
    expect(second.player.airborne).toBe(true);
    expect(second.player.y).toBeGreaterThan(0);
    events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'firstJumpStarted',
      step: 62,
      x: 61 * 8 * dt,
    });

    // The second jump starts a fresh hold window; holding 12 steps maps to 2.00 m.
    for (let i = 0; i < 11; i += 1) {
      session.step();
    }
    expect(session.getSnapshot().player.jumpPeakHeight).toBeCloseTo(2.0, 9);
    expect(session.getSnapshot().player.jumpHoldSeconds).toBeCloseTo(0.2, 9);
  });

  it('二段跳已用尽后，腾空中的新鲜按下不生效且不缓冲到落地，落地同一步的按下也不会起跳', () => {
    // Ticket 03: an airborne fresh press now spends the one double jump. Consume it
    // first so the original no-buffer/no-auto-jump intent is still exercised when
    // the airborne period has no air jump remaining.
    const dt = 1 / 60;
    const session = openSession();
    session.pressJump();
    for (let i = 0; i < 4; i += 1) {
      session.step();
    }
    session.releaseJump();
    session.step(); // step 5: released, now in the short 1.20 m arc
    for (let i = 0; i < 3; i += 1) {
      session.step(); // through step 8, still rising
    }
    session.pressJump();
    session.step(); // step 9: fresh press spends this airborne period's only double jump
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(9);
    expect(snapshot.player.jumpType).toBe('double');
    expect(snapshot.player.doubleJumpsRemaining).toBe(0);
    session.releaseJump();
    session.step(); // step 10: release; the fixed double-jump arc is unaffected

    // Walk to the last airborne step of the double-jump arc: the following fixed
    // step integrates below ground level and is where the runner lands.
    let lastAirborne = snapshot;
    for (let i = 0; i < 120; i += 1) {
      snapshot = session.getSnapshot();
      lastAirborne = snapshot;
      expect(snapshot.player.airborne).toBe(true);
      expect(snapshot.player.doubleJumpsRemaining).toBe(0);
      const nextY =
        snapshot.player.y + snapshot.player.verticalSpeed * dt - 0.5 * 32 * dt * dt;
      if (nextY <= 0) {
        break;
      }
      session.step();
    }
    const landingStep = lastAirborne.step + 1;
    expect(lastAirborne.player.airborne).toBe(true);
    expect(lastAirborne.player.verticalSpeed).toBeLessThan(0);
    expect(lastAirborne.player.jumpType).toBe('double');

    // Fresh press queued while still airborne with no double jump left: it must not
    // change the snapshot before the next step, must not alter the arc, and must not
    // buffer into a jump on the landing step.
    session.pressJump();
    expect(session.getSnapshot()).toEqual(lastAirborne);
    session.step();
    const landed = session.getSnapshot();
    expect(landed.step).toBe(landingStep);
    expect(landed.player.grounded).toBe(true);
    expect(landed.player.airborne).toBe(false);
    expect(landed.player.y).toBe(0);
    expect(landed.player.verticalSpeed).toBe(0);
    expect(landed.player.jumpType).toBe('none');
    expect(landed.player.doubleJumpsRemaining).toBe(1);

    // The press stays held across landing: no auto jump, and repeated presses while
    // the logical jump key was never released remain non-fresh and do nothing.
    for (let i = 0; i < 10; i += 1) {
      session.pressJump();
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.player.grounded).toBe(true);
      expect(snapshot.player.y).toBe(0);
      expect(snapshot.player.jumpType).toBe('none');
    }

    let events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'doubleJumpStarted',
      'doubleJumpLanded',
    ]);
    expect(events[1]).toMatchObject({ type: 'doubleJumpStarted', step: 9 });
    expect(events[2]).toMatchObject({ type: 'doubleJumpLanded', step: landingStep, y: 0 });

    session.releaseJump();
    session.step();
    expect(session.getSnapshot().player.grounded).toBe(true);
    expect(session.drainEvents()).toEqual([]);

    session.pressJump();
    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.player.airborne).toBe(true);
    expect(snapshot.player.jumpType).toBe('first');
    expect(snapshot.player.doubleJumpsRemaining).toBe(1);
    events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'firstJumpStarted', step: snapshot.step });
  });
});

describe('Ticket 02 第一段跳：速度缩放、计分、并集输入与确定性', () => {
  const dt = 1 / 60;

  it('其他前进速度下横向距离按实际速度线性缩放，垂直弧线不变且计分只由距离决定', () => {
    function measure(speed: number, holdSteps: number): {
      landingStep: number;
      x: number;
      score: number;
      maxY: number;
    } {
      const session = openSession({ initialSpeed: speed });
      session.pressJump();
      for (let i = 0; i < holdSteps; i += 1) {
        session.step();
      }
      session.releaseJump();
      session.step();
      let maxY = 0;
      for (let i = 0; i < 120; i += 1) {
        const snapshot = session.getSnapshot();
        maxY = Math.max(maxY, snapshot.player.y);
        if (snapshot.player.grounded) {
          return {
            landingStep: snapshot.step,
            x: snapshot.player.x,
            score: snapshot.score,
            maxY,
          };
        }
        session.step();
      }
      throw new Error('runner did not land');
    }

    for (const holdSteps of [4, 21]) {
      const results = [4, 8, 10].map((speed) => ({ speed, ...measure(speed, holdSteps) }));
      const first = results[0]!;
      for (const result of results) {
        expect(result.landingStep).toBe(first.landingStep);
        expect(result.maxY).toBeCloseTo(first.maxY, 9);
        expect(result.x).toBeCloseTo(result.speed * result.landingStep * dt, 9);
        expect(result.x / result.speed).toBeCloseTo(first.landingStep * dt, 9);
        expect(result.score).toBe(Math.floor(result.x));
      }
    }

    // At the normal 8.0 m/s pace the same fixed-step arcs are 4.4 m and 6.9333 m.
    expect(measure(8, 4).x).toBeCloseTo(4.4, 9);
    expect(measure(8, 21).x).toBeCloseTo((52 * 8) / 60, 9);
  });

  it('跳跃不改变同一步的前进距离与得分（没有额外奖励或扣分）', () => {
    const jumper = openSession({ initialDistance: 12.7 });
    const runner = openSession({ initialDistance: 12.7 });
    jumper.pressJump();
    for (let i = 0; i < 60; i += 1) {
      if (i === 12) {
        jumper.releaseJump();
      }
      jumper.step();
      runner.step();
      expect(jumper.getSnapshot().distance).toBeCloseTo(runner.getSnapshot().distance, 9);
      expect(jumper.getSnapshot().score).toBe(runner.getSnapshot().score);
    }
    expect(jumper.getSnapshot().distance).toBeCloseTo(12.7 + 8.0, 9);
    expect(jumper.getSnapshot().score).toBe(20);
  });

  it('快照与事件在起跳、空中与落地全过程保持不可变，事件仅在发生步产生', () => {
    const session = openSession();
    session.pressJump();
    session.step();
    const inAir = session.getSnapshot();
    expect(Object.isFrozen(inAir)).toBe(true);
    expect(Object.isFrozen(inAir.player)).toBe(true);
    expect(() => {
      (inAir.player as unknown as { y: number }).y = 99;
    }).toThrow(TypeError);
    expect(() => {
      (inAir.player as unknown as { verticalSpeed: number }).verticalSpeed = 99;
    }).toThrow(TypeError);

    const events = session.drainEvents();
    expect(Object.isFrozen(events)).toBe(true);
    expect(Object.isFrozen(events[0])).toBe(true);
    expect(() => {
      (events[0] as unknown as { step: number }).step = 99;
    }).toThrow(TypeError);

    for (let i = 0; i < 20; i += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    expect(session.getSnapshot().player.airborne).toBe(true);
  });

  it('同配置、种子与含长短跳的输入序列逐步产生完全相同的快照与事件', () => {
    const config = {
      seed: 424242,
      initialDistance: 3.25,
      initialSpeed: 8.5,
    };
    const first = openSession(config);
    const second = openSession(config);
    const pressBefore = new Set([1, 50, 110]);
    const releaseBefore = new Set([13, 71, 116]);

    for (let step = 1; step <= 180; step += 1) {
      if (pressBefore.has(step)) {
        first.pressJump();
        second.pressJump();
      }
      if (releaseBefore.has(step)) {
        first.releaseJump();
        second.releaseJump();
      }
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      expect(second.drainEvents()).toEqual(first.drainEvents());
    }

    const finalSnapshot = first.getSnapshot();
    expect(finalSnapshot.step).toBe(180);
    expect(finalSnapshot.distance).toBeCloseTo(3.25 + 8.5 * 3, 9);
    expect(finalSnapshot.player.grounded).toBe(true);
  });

  it('跳跃键并集语义下的公开调用序列：重复按下忽略，只有全部松开才结束按住', () => {
    const session = openSession();
    // Space goes down: the host maps the fresh logical press to pressJump().
    session.pressJump();
    session.step();
    const afterSpace = session.getSnapshot();
    expect(afterSpace.player.jumpDriveActive).toBe(true);

    // ArrowUp goes down while Space is still held: the logical union is not fresh.
    session.pressJump();
    for (let i = 0; i < 10; i += 1) {
      session.step();
    }
    const held = session.getSnapshot();
    expect(held.player.jumpDriveActive).toBe(true);
    expect(held.player.jumpHoldSeconds).toBeCloseTo(11 * dt, 9);
    expect(session.drainEvents().filter((event) => event.type === 'firstJumpStarted')).toHaveLength(1);

    // Space is released while ArrowUp is still held: not all keys are up, so no
    // releaseJump() is sent and the hold profile keeps running (19 steps held).
    for (let i = 0; i < 8; i += 1) {
      session.step();
    }
    const stillHeld = session.getSnapshot();
    expect(stillHeld.step).toBe(19);
    expect(stillHeld.player.jumpDriveActive).toBe(true);
    const peakAt19 = 1.2 + (1.8 * (19 * dt - 0.08)) / 0.27;
    expect(stillHeld.player.jumpPeakHeight).toBeCloseTo(peakAt19, 9);
    expect(stillHeld.player.jumpPeakHeight).toBeLessThan(3.0);

    // ArrowUp is finally released: all keys are up, so releaseJump() ends the drive
    // at the current 19/60 s hold (one step later, as all inputs are queued).
    session.releaseJump();
    expect(session.getSnapshot().player.jumpDriveActive).toBe(true);
    session.step();
    const released = session.getSnapshot();
    expect(released.step).toBe(20);
    expect(released.player.jumpDriveActive).toBe(false);
    expect(released.player.jumpPhase).toBe('rising');
    expect(released.player.jumpHoldSeconds).toBeCloseTo(19 * dt, 9);
    expect(released.player.jumpPeakHeight).toBeCloseTo(peakAt19, 9);
  });
});

describe('Ticket 03 固定二段跳：触发、公开状态与事件', () => {
  const dt = 1 / 60;
  const gravity = 32;

  it('上升中新鲜按下只在下一步触发二段跳：垂直速度替换为向上 8.0 m/s，快照与独立事件可辨', () => {
    const session = openSession();
    const initial = session.getSnapshot();
    expect(initial.player.jumpType).toBe('none');
    expect(initial.player.doubleJumpsRemaining).toBe(1);

    session.pressJump();
    session.step(); // step 1: first jump starts
    session.drainEvents();
    session.releaseJump();
    session.step(); // step 2: release processed, now on the short 1.20 m arc
    for (let i = 0; i < 6; i += 1) {
      session.step(); // through step 8
    }

    const before = session.getSnapshot();
    expect(before.step).toBe(8);
    expect(before.player.airborne).toBe(true);
    expect(before.player.jumpType).toBe('first');
    expect(before.player.jumpPhase).toBe('rising');
    expect(before.player.jumpDriveActive).toBe(false);
    expect(before.player.verticalSpeed).toBeGreaterThan(0);
    expect(before.player.doubleJumpsRemaining).toBe(1);

    session.pressJump();
    // Queued input is not observable until the next step.
    expect(session.getSnapshot()).toEqual(before);
    expect(session.drainEvents()).toEqual([]);

    session.step(); // step 9: the fresh press takes effect
    const after = session.getSnapshot();
    expect(after.step).toBe(9);
    expect(after.player.airborne).toBe(true);
    expect(after.player.grounded).toBe(false);
    expect(after.player.jumpType).toBe('double');
    expect(after.player.jumpPhase).toBe('rising');
    expect(after.player.jumpDriveActive).toBe(false);
    expect(after.player.doubleJumpsRemaining).toBe(0);
    expect(after.player.speed).toBe(8.0);
    // Trigger replaces vertical velocity with +8.0 m/s at the trigger height,
    // then the step integrates under 32 m/s^2 gravity.
    expect(after.player.verticalSpeed).toBeCloseTo(8.0 - gravity * dt, 9);
    expect(after.player.y).toBeCloseTo(
      before.player.y + 8.0 * dt - 0.5 * gravity * dt * dt,
      9,
    );
    expect(after.player.x).toBeCloseTo(before.player.x + 8.0 * dt, 9);
    expect(Object.isFrozen(after)).toBe(true);
    expect(Object.isFrozen(after.player)).toBe(true);
    expect(() => {
      (after.player as unknown as { doubleJumpsRemaining: number }).doubleJumpsRemaining = 1;
    }).toThrow(TypeError);

    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(Object.isFrozen(events)).toBe(true);
    expect(Object.isFrozen(events[0])).toBe(true);
    expect(events[0]).toMatchObject({
      type: 'doubleJumpStarted',
      step: 9,
      x: before.player.x,
      y: before.player.y,
    });
    if (events[0]?.type === 'doubleJumpStarted') {
      expect(events[0].verticalSpeed).toBeCloseTo(8.0, 9);
    } else {
      throw new Error('expected doubleJumpStarted event');
    }
    expect(session.drainEvents()).toEqual([]);
  });
});

describe('Ticket 03 固定二段跳：固定参考轨迹与按住无关', () => {
  const dt = 1 / 60;
  const gravity = 32;

  it('上升中与下落中触发都替换为向上 8.0 m/s，并沿参考弧线 +1.0 m、0.25 s 到顶、0.50 s 回触发高度', () => {
    for (const triggerAtStep of [9, 25]) {
      const session = openSession();
      session.pressJump();
      session.step(); // step 1: first jump starts
      session.releaseJump();
      session.step(); // step 2: release processed, now on the short 1.20 m arc
      while (session.getSnapshot().step < triggerAtStep - 1) {
        session.step();
      }

      const pending = session.getSnapshot();
      expect(pending.player.airborne).toBe(true);
      expect(pending.player.jumpType).toBe('first');
      expect(pending.player.jumpPeakHeight).toBeCloseTo(1.2, 9);
      expect(pending.player.doubleJumpsRemaining).toBe(1);
      if (triggerAtStep === 9) {
        expect(pending.player.verticalSpeed).toBeGreaterThan(0); // rising
      } else {
        expect(pending.player.verticalSpeed).toBeLessThan(0); // falling
      }
      const triggerY = pending.player.y;
      expect(triggerY).toBeGreaterThan(0);
      session.drainEvents();

      session.pressJump();
      session.step(); // trigger step; tau = dt has elapsed by the snapshot
      const relativeHeights: number[] = [];
      for (let k = 1; k <= 30; k += 1) {
        if (k > 1) {
          session.step();
        }
        const snapshot = session.getSnapshot();
        const tau = k * dt;
        expect(snapshot.step).toBe(triggerAtStep + k - 1);
        expect(snapshot.player.airborne).toBe(true);
        expect(snapshot.player.jumpType).toBe('double');
        expect(snapshot.player.doubleJumpsRemaining).toBe(0);
        // Independent projectile reference from the spec: y0 + v0*tau - g*tau^2/2,
        // v = v0 - g*tau with v0 = 8.0 m/s and g = 32 m/s^2.
        expect(snapshot.player.y).toBeCloseTo(
          triggerY + 8.0 * tau - 0.5 * gravity * tau * tau,
          9,
        );
        expect(snapshot.player.verticalSpeed).toBeCloseTo(8.0 - gravity * tau, 9);
        relativeHeights.push(snapshot.player.y - triggerY);
      }

      // 0.25 s (15 fixed steps) after the trigger: +1.0 m, momentarily at rest.
      expect(relativeHeights[14]).toBeCloseTo(1.0, 9);
      // 0.50 s (30 fixed steps) after the trigger: back at the trigger height, falling at 8.0 m/s.
      expect(relativeHeights[29]).toBeCloseTo(0, 9);
      for (const relativeHeight of relativeHeights) {
        expect(relativeHeight).toBeLessThanOrEqual(1.0 + 1e-9);
      }
      expect(Math.max(...relativeHeights)).toBeGreaterThan(0.999);

      const returned = session.getSnapshot();
      expect(returned.player.verticalSpeed).toBeCloseTo(-8.0, 9);
      // Still airborne above the ground: returning to the trigger height is not landing.
      expect(returned.player.airborne).toBe(true);
      expect(returned.player.jumpType).toBe('double');
      expect(returned.player.doubleJumpsRemaining).toBe(0);
      const events = session.drainEvents();
      expect(events.map((event) => event.type)).toEqual(['doubleJumpStarted']);
    }
  });

  it('二段跳不受按住时长影响：点按、持续按住与用后反复按都得到相同轨迹与落地步', () => {
    function run(style: 'tap' | 'hold' | 'mash'): {
      history: Array<ReturnType<GameSession['getSnapshot']>>;
      eventTypes: string[];
    } {
      const session = openSession();
      session.pressJump();
      session.step(); // step 1
      session.releaseJump();
      session.step(); // step 2
      while (session.getSnapshot().step < 24) {
        session.step(); // through step 24, falling on the short arc
      }
      const pending = session.getSnapshot();
      expect(pending.player.verticalSpeed).toBeLessThan(0);
      session.drainEvents();

      session.pressJump();
      session.step(); // step 25: double jump trigger
      if (style === 'tap') {
        session.releaseJump(); // point release: effective from step 26
      }
      const history: Array<ReturnType<GameSession['getSnapshot']>> = [
        session.getSnapshot(),
      ];
      const eventTypes: string[] = [];
      for (let i = 0; i < 120; i += 1) {
        if (style === 'mash') {
          // Repeated fresh presses after the one air jump is spent are ignored.
          session.releaseJump();
          session.pressJump();
        }
        session.step();
        const snapshot = session.getSnapshot();
        history.push(snapshot);
        eventTypes.push(...session.drainEvents().map((event) => event.type));
        if (snapshot.player.grounded) {
          break;
        }
      }
      return { history, eventTypes };
    }

    const tap = run('tap');
    const hold = run('hold');
    const mash = run('mash');

    expect(tap.history.at(-1)!.player.grounded).toBe(true);
    expect(tap.history.length).toBeGreaterThan(30);
    expect(hold.history).toEqual(tap.history);
    expect(mash.history).toEqual(tap.history);
    expect(hold.eventTypes).toEqual(tap.eventTypes);
    expect(mash.eventTypes).toEqual(tap.eventTypes);
    expect(tap.eventTypes).toEqual(['doubleJumpStarted', 'doubleJumpLanded']);

    const final = tap.history.at(-1)!;
    expect(final.player.grounded).toBe(true);
    expect(final.player.jumpType).toBe('none');
    expect(final.player.doubleJumpsRemaining).toBe(1);
    expect(final.player.y).toBe(0);
    expect(final.player.verticalSpeed).toBe(0);
  });

  it('短按与长按第一段跳之后的二段跳都固定：相对触发高度 +1.0 m、0.25 s 到顶、0.50 s 回触发高度', () => {
    function measure(holdSteps: number): {
      triggerY: number;
      firstHold: number;
      firstPeak: number;
      relative: Array<{ dy: number; verticalSpeed: number }>;
      maxRise: number;
    } {
      const session = openSession();
      session.pressJump();
      for (let i = 0; i < holdSteps; i += 1) {
        session.step();
      }
      session.releaseJump();
      while (session.getSnapshot().step < 28) {
        session.step(); // release processed; through step 28, falling on both arcs
      }
      const pending = session.getSnapshot();
      expect(pending.player.airborne).toBe(true);
      expect(pending.player.jumpType).toBe('first');
      expect(pending.player.verticalSpeed).toBeLessThan(0);
      const triggerY = pending.player.y;
      session.drainEvents();

      session.pressJump();
      session.step(); // step 29: double jump trigger
      const relative: Array<{ dy: number; verticalSpeed: number }> = [];
      let maxY = triggerY;
      for (let k = 1; k <= 30; k += 1) {
        if (k > 1) {
          session.step();
        }
        const snapshot = session.getSnapshot();
        expect(snapshot.player.jumpType).toBe('double');
        relative.push({
          dy: snapshot.player.y - triggerY,
          verticalSpeed: snapshot.player.verticalSpeed,
        });
        maxY = Math.max(maxY, snapshot.player.y);
      }
      return {
        triggerY,
        firstHold: pending.player.jumpHoldSeconds,
        firstPeak: pending.player.jumpPeakHeight,
        relative,
        maxRise: maxY - triggerY,
      };
    }

    const short = measure(4);
    const long = measure(21);

    // The first jumps really are different variable-height jumps.
    expect(short.firstHold).toBeCloseTo(0.08, 9);
    expect(long.firstHold).toBeCloseTo(0.35, 9);
    expect(short.firstPeak).toBeCloseTo(1.2, 9);
    expect(long.firstPeak).toBeCloseTo(3.0, 9);
    expect(long.triggerY).toBeGreaterThan(short.triggerY + 1.5);

    // The air jump that follows each of them is the same fixed arc.
    for (let k = 0; k < 30; k += 1) {
      expect(short.relative[k]!.dy).toBeCloseTo(long.relative[k]!.dy, 9);
      expect(short.relative[k]!.verticalSpeed).toBeCloseTo(
        long.relative[k]!.verticalSpeed,
        9,
      );
    }
    for (const result of [short, long]) {
      expect(result.relative[14]!.dy).toBeCloseTo(1.0, 9);
      expect(result.relative[14]!.verticalSpeed).toBeCloseTo(0, 9);
      expect(result.relative[29]!.dy).toBeCloseTo(0, 9);
      expect(result.relative[29]!.verticalSpeed).toBeCloseTo(-8.0, 9);
      expect(result.maxRise).toBeLessThanOrEqual(1.0 + 1e-9);
      expect(result.maxRise).toBeGreaterThan(0.999);
    }
  });
});

describe('Ticket 03 固定二段跳：次数上限、落地重置、水平延续与确定性', () => {
  const dt = 1 / 60;

  it('每次腾空仅一次：用后持续按住或反复新鲜按下都无效，落地重置后下一次腾空可再次使用', () => {
    function runFlight(extraPresses: boolean): {
      session: GameSession;
      history: Array<ReturnType<GameSession['getSnapshot']>>;
      eventTypes: string[];
      doubleStartedSteps: number[];
    } {
      const session = openSession();
      session.pressJump();
      session.step(); // step 1
      session.releaseJump();
      session.step(); // step 2
      while (session.getSnapshot().step < 24) {
        session.step();
      }
      session.drainEvents();
      session.pressJump();
      session.step(); // step 25: double jump trigger

      const history: Array<ReturnType<GameSession['getSnapshot']>> = [
        session.getSnapshot(),
      ];
      const eventTypes: string[] = [];
      const doubleStartedSteps: number[] = [];
      for (let i = 0; i < 120; i += 1) {
        if (extraPresses && session.getSnapshot().player.airborne) {
          // Release first so the following press is genuinely fresh; once the one
          // air jump is spent this must be inert for the rest of the airborne period.
          session.releaseJump();
          session.pressJump();
        }
        session.step();
        const snapshot = session.getSnapshot();
        history.push(snapshot);
        for (const event of session.drainEvents()) {
          eventTypes.push(event.type);
          if (event.type === 'doubleJumpStarted') {
            doubleStartedSteps.push(event.step);
          }
        }
        if (snapshot.player.grounded) {
          break;
        }
      }
      return { session, history, eventTypes, doubleStartedSteps };
    }

    const control = runFlight(false);
    const noisy = runFlight(true);

    expect(noisy.history).toEqual(control.history);
    expect(noisy.eventTypes).toEqual(control.eventTypes);
    expect(control.eventTypes).toEqual(['doubleJumpStarted', 'doubleJumpLanded']);
    expect(control.doubleStartedSteps).toEqual([25]);
    expect(noisy.doubleStartedSteps).toEqual([25]);

    const landed = noisy.history.at(-1)!;
    expect(landed.player.grounded).toBe(true);
    expect(landed.player.y).toBe(0);
    expect(landed.player.jumpType).toBe('none');
    expect(landed.player.doubleJumpsRemaining).toBe(1);

    // A new airborne period after landing has its one double jump available again.
    const session = noisy.session;
    session.releaseJump();
    session.step(); // clears the held jump key while grounded
    session.drainEvents();
    session.pressJump();
    session.step(); // new ground first jump
    let snapshot = session.getSnapshot();
    expect(snapshot.player.jumpType).toBe('first');
    expect(snapshot.player.doubleJumpsRemaining).toBe(1);
    session.releaseJump();
    session.step(); // release processed, now on the short arc
    for (let i = 0; i < 6; i += 1) {
      session.step(); // still rising
    }
    const beforeSecondAirJump = session.getSnapshot();
    expect(beforeSecondAirJump.player.airborne).toBe(true);
    expect(beforeSecondAirJump.player.verticalSpeed).toBeGreaterThan(0);
    expect(beforeSecondAirJump.player.doubleJumpsRemaining).toBe(1);
    session.drainEvents();

    session.pressJump();
    session.step();
    snapshot = session.getSnapshot();
    expect(snapshot.player.jumpType).toBe('double');
    expect(snapshot.player.doubleJumpsRemaining).toBe(0);
    expect(snapshot.player.y).toBeCloseTo(
      beforeSecondAirJump.player.y + 8.0 * dt - 16.0 * dt * dt,
      9,
    );
    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'doubleJumpStarted', step: snapshot.step });
  });

  it('落到地面重置二段跳后，地面第一段跳仍由按住时长连续控制且不会变成固定轨迹', () => {
    function landAfterDouble(): GameSession {
      const session = openSession();
      session.pressJump();
      session.step();
      session.releaseJump();
      session.step();
      while (session.getSnapshot().step < 24) {
        session.step();
      }
      session.pressJump();
      session.step(); // double jump
      session.releaseJump();
      session.step();
      let guard = 0;
      while (!session.getSnapshot().player.grounded && guard < 120) {
        session.step();
        guard += 1;
      }
      expect(session.getSnapshot().player.grounded).toBe(true);
      expect(session.getSnapshot().player.doubleJumpsRemaining).toBe(1);
      session.drainEvents();
      return session;
    }

    function groundJump(holdSteps: number): {
      maxY: number;
      stepsToLand: number;
      final: ReturnType<GameSession['getSnapshot']>;
      eventTypes: string[];
      jumpTypes: string[];
    } {
      const session = landAfterDouble();
      const groundedStep = session.getSnapshot().step;
      session.pressJump();
      let maxY = 0;
      const jumpTypes: string[] = [];
      for (let i = 0; i < holdSteps; i += 1) {
        session.step();
        const snapshot = session.getSnapshot();
        maxY = Math.max(maxY, snapshot.player.y);
        jumpTypes.push(snapshot.player.jumpType);
        expect(snapshot.player.doubleJumpsRemaining).toBe(1);
      }
      session.releaseJump();
      let stepsToLand = 0;
      for (let i = 0; i < 120; i += 1) {
        session.step();
        const snapshot = session.getSnapshot();
        maxY = Math.max(maxY, snapshot.player.y);
        if (snapshot.player.grounded) {
          stepsToLand = snapshot.step - groundedStep;
          jumpTypes.push(snapshot.player.jumpType);
          break;
        }
        jumpTypes.push(snapshot.player.jumpType);
        expect(snapshot.player.doubleJumpsRemaining).toBe(1);
      }
      const final = session.getSnapshot();
      const eventTypes = session.drainEvents().map((event) => event.type);
      return { maxY, stepsToLand, final, eventTypes, jumpTypes };
    }

    const short = groundJump(4);
    const long = groundJump(21);

    expect(short.eventTypes).toEqual(['firstJumpStarted', 'firstJumpLanded']);
    expect(long.eventTypes).toEqual(['firstJumpStarted', 'firstJumpLanded']);
    expect(short.stepsToLand).toBe(33);
    expect(long.stepsToLand).toBe(52);
    // Different held durations produce different arcs: the ground jump is still variable.
    expect(short.maxY).toBeLessThanOrEqual(1.2);
    expect(short.maxY).toBeGreaterThan(1.199);
    expect(long.maxY).toBeLessThanOrEqual(3.0);
    expect(long.maxY).toBeGreaterThan(2.999);
    expect(long.maxY).toBeGreaterThan(short.maxY + 1.5);
    for (const result of [short, long]) {
      expect(result.jumpTypes.slice(0, -1).every((type) => type === 'first')).toBe(true);
      expect(result.jumpTypes.at(-1)).toBe('none');
      expect(result.final.player.grounded).toBe(true);
      expect(result.final.player.jumpType).toBe('none');
      expect(result.final.player.doubleJumpsRemaining).toBe(1);
      expect(result.final.player.jumpPeakHeight).toBe(0);
    }
  });

  it('二段跳只替换垂直速度：水平按当时前进速度自然延续，滞空轨迹不随速度缩放而计分仍取整数距离', () => {
    function measure(speed: number): {
      triggerY: number;
      triggerStep: number;
      landingStep: number;
      distance: number;
      score: number;
    } {
      const session = openSession({ initialDistance: 12.7, initialSpeed: speed });
      session.pressJump();
      session.step();
      session.releaseJump();
      session.step();
      while (session.getSnapshot().step < 24) {
        session.step();
      }
      const pending = session.getSnapshot();
      const triggerStep = pending.step + 1;
      const triggerY = pending.player.y;
      const triggerX = pending.player.x;

      session.pressJump();
      let landed: ReturnType<GameSession['getSnapshot']> | null = null;
      let stepsAfterTrigger = 0;
      for (let i = 0; i < 120; i += 1) {
        session.step();
        const snapshot = session.getSnapshot();
        expect(snapshot.player.speed).toBe(speed);
        expect(snapshot.player.airborne || snapshot.player.grounded).toBe(true);
        if (snapshot.player.grounded) {
          landed = snapshot;
          break;
        }
        expect(snapshot.player.jumpType).toBe('double');
        stepsAfterTrigger += 1;
      }
      expect(landed).not.toBeNull();
      const final = landed!;
      // The first snapshot after the trigger step already includes one step of flight.
      expect(final.distance - triggerX).toBeCloseTo(speed * (stepsAfterTrigger + 1) * dt, 9);
      expect(final.player.x).toBeCloseTo(final.distance, 9);
      expect(final.score).toBe(Math.floor(final.distance));
      return {
        triggerY,
        triggerStep,
        landingStep: final.step,
        distance: final.distance,
        score: final.score,
      };
    }

    const results = [5.0, 8.0, 11.2].map((speed) => ({ speed, ...measure(speed) }));
    const first = results[0]!;
    for (const result of results) {
      expect(result.triggerY).toBeCloseTo(first.triggerY, 9);
      expect(result.triggerStep).toBe(first.triggerStep);
      expect(result.landingStep).toBe(first.landingStep);
      expect(result.distance - 12.7).toBeCloseTo(
        (result.speed * result.landingStep) / 60,
        9,
      );
    }
    expect(results.map((result) => result.score)).toEqual([17, 20, 23]);
    expect(first.landingStep).toBe(60);
    expect(first.triggerStep).toBe(25);
  });

  it('相同配置与含二段跳、用后重复按下、落地再起跳的输入序列逐步产生完全相同的快照与事件', () => {
    const config = { seed: 314159, initialDistance: 3.25, initialSpeed: 8.5 };
    const first = openSession(config);
    const second = openSession(config);
    const pressBefore = new Set([1, 20, 24, 70, 91, 95]);
    const releaseBefore = new Set([8, 21, 25, 88, 92, 96]);
    const eventTypes: string[] = [];
    const doubleJumpSteps: number[] = [];

    for (let step = 1; step <= 180; step += 1) {
      if (pressBefore.has(step)) {
        first.pressJump();
        second.pressJump();
      }
      if (releaseBefore.has(step)) {
        first.releaseJump();
        second.releaseJump();
      }
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      const firstEvents = first.drainEvents();
      const secondEvents = second.drainEvents();
      expect(secondEvents).toEqual(firstEvents);
      for (const event of firstEvents) {
        eventTypes.push(event.type);
        if (event.type === 'doubleJumpStarted') {
          doubleJumpSteps.push(event.step);
        }
      }
    }

    expect(eventTypes).toEqual([
      'firstJumpStarted',
      'doubleJumpStarted',
      'doubleJumpLanded',
      'firstJumpStarted',
      'doubleJumpStarted',
      'doubleJumpLanded',
    ]);
    expect(doubleJumpSteps).toEqual([20, 91]);
    expect(eventTypes.filter((type) => type === 'firstJumpStarted')).toHaveLength(2);

    const final = first.getSnapshot();
    expect(final.step).toBe(180);
    expect(final.distance).toBeCloseTo(3.25 + 8.5 * 3, 9);
    expect(final.player.grounded).toBe(true);
    expect(final.player.jumpType).toBe('none');
    expect(final.player.doubleJumpsRemaining).toBe(1);
    expect(final.player.jumpPeakHeight).toBe(0);
  });
});

describe('Ticket 03 固定二段跳：新鲜按下与步内顺序', () => {
  const dt = 1 / 60;

  it('二段跳必须来自先松开再按下的新鲜逻辑按下：按住期间的 pressJump 不触发也不中断第一段', () => {
    const session = openSession();
    session.pressJump();
    session.step(); // step 1: first jump starts, logical key held
    for (let step = 2; step <= 10; step += 1) {
      session.pressJump(); // still held: non-fresh duplicate press
      session.step();
      const snapshot = session.getSnapshot();
      expect(snapshot.player.jumpType).toBe('first');
      expect(snapshot.player.doubleJumpsRemaining).toBe(1);
      expect(snapshot.player.jumpDriveActive).toBe(true);
      expect(snapshot.player.jumpHoldSeconds).toBeCloseTo(Math.max(0.08, step * dt), 9);
    }
    expect(session.getSnapshot().step).toBe(10);
    expect(
      session.drainEvents().filter((event) => event.type === 'doubleJumpStarted'),
    ).toEqual([]);

    session.releaseJump();
    session.step(); // step 11: release processed; first arc continues with +v
    let snapshot = session.getSnapshot();
    expect(snapshot.player.jumpType).toBe('first');
    expect(snapshot.player.jumpDriveActive).toBe(false);
    expect(snapshot.player.doubleJumpsRemaining).toBe(1);
    expect(snapshot.player.airborne).toBe(true);
    expect(snapshot.player.verticalSpeed).toBeGreaterThan(0);

    session.pressJump(); // fresh press after the release
    session.step(); // step 12
    snapshot = session.getSnapshot();
    expect(snapshot.player.jumpType).toBe('double');
    expect(snapshot.player.doubleJumpsRemaining).toBe(0);
    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'doubleJumpStarted', step: 12 });
  });

  it('在原第一段跳将落地的下一步触发二段跳：输入先于推进生效，不先落地也不产生落地事件', () => {
    const session = openSession();
    session.pressJump();
    session.step(); // step 1
    session.releaseJump();
    session.step(); // step 2: release processed, on the short 1.20 m arc
    while (session.getSnapshot().step < 32) {
      session.step();
    }
    const pending = session.getSnapshot();
    expect(pending.step).toBe(32);
    expect(pending.player.airborne).toBe(true);
    expect(pending.player.jumpType).toBe('first');
    expect(pending.player.verticalSpeed).toBeLessThan(0);
    const triggerY = pending.player.y;
    expect(triggerY).toBeGreaterThan(0);
    expect(triggerY).toBeLessThan(0.2);
    session.drainEvents();

    session.pressJump();
    session.step(); // step 33: the first jump's planned landing step, now a double jump
    let snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(33);
    expect(snapshot.player.airborne).toBe(true);
    expect(snapshot.player.grounded).toBe(false);
    expect(snapshot.player.jumpType).toBe('double');
    expect(snapshot.player.doubleJumpsRemaining).toBe(0);
    expect(snapshot.player.verticalSpeed).toBeCloseTo(8.0 - 32.0 * dt, 9);
    expect(snapshot.player.y).toBeCloseTo(triggerY + 8.0 * dt - 16.0 * dt * dt, 9);
    let events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual(['doubleJumpStarted']);
    expect(events[0]).toMatchObject({ type: 'doubleJumpStarted', step: 33, y: triggerY });

    for (let k = 2; k <= 15; k += 1) {
      session.step();
    }
    snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(47);
    expect(snapshot.player.y).toBeCloseTo(triggerY + 1.0, 9);
    expect(snapshot.player.verticalSpeed).toBeCloseTo(0, 9);
    expect(snapshot.player.airborne).toBe(true);
    expect(session.drainEvents()).toEqual([]);
  });
});

describe('Ticket 04 定时下蹲：开始、碰撞箱与公开状态', () => {
  const dt = 1 / 60;

  it('pressCrouch 只入队，下一步立即进入下蹲；碰撞箱收紧一半且宽与底边不变，发出 crouchStarted', () => {
    const session = openSession({ initialDistance: 12.7 });
    const initial = session.getSnapshot();

    expect(initial.player.crouching).toBe(false);
    expect(initial.player.crouchRemainingSeconds).toBe(0);
    expect(initial.player.hitbox.height).toBe(1.0);
    expect(initial.player.hitbox.width).toBe(0.6);
    expect(initial.player.hitbox.bottom).toBe(0);
    expect(initial.player.hitbox.top).toBe(1.0);
    expect(initial.player.hitbox.left).toBeCloseTo(12.7 - 0.3, 9);
    expect(initial.player.hitbox.right).toBeCloseTo(12.7 + 0.3, 9);
    expect(Object.isFrozen(initial.player.hitbox)).toBe(true);

    session.pressCrouch();
    // A queued crouch press changes nothing until the next fixed step.
    expect(session.getSnapshot()).toEqual(initial);
    expect(session.drainEvents()).toEqual([]);

    session.step();
    const crouched = session.getSnapshot();

    expect(crouched.step).toBe(1);
    expect(crouched.distance).toBeCloseTo(12.7 + 8.0 * dt, 9);
    expect(crouched.score).toBe(12);
    expect(crouched.player.crouching).toBe(true);
    expect(crouched.player.crouchRemainingSeconds).toBeCloseTo(0.6, 9);
    expect(crouched.player.grounded).toBe(true);
    expect(crouched.player.airborne).toBe(false);
    expect(crouched.player.jumpType).toBe('none');
    expect(crouched.player.doubleJumpsRemaining).toBe(1);
    expect(crouched.player.speed).toBe(8.0);
    expect(crouched.player.hitbox.width).toBe(0.6);
    expect(crouched.player.hitbox.height).toBe(0.5);
    expect(crouched.player.hitbox.bottom).toBe(0);
    expect(crouched.player.hitbox.top).toBe(0.5);
    expect(crouched.player.hitbox.left).toBeCloseTo(crouched.player.x - 0.3, 9);
    expect(crouched.player.hitbox.right).toBeCloseTo(crouched.player.x + 0.3, 9);
    expect(crouched.player.hitbox.width).toBe(initial.player.hitbox.width);
    expect(crouched.player.hitbox.bottom).toBe(initial.player.hitbox.bottom);
    expect(Object.isFrozen(crouched)).toBe(true);
    expect(Object.isFrozen(crouched.player)).toBe(true);
    expect(Object.isFrozen(crouched.player.hitbox)).toBe(true);

    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(Object.isFrozen(events)).toBe(true);
    expect(Object.isFrozen(events[0])).toBe(true);
    expect(events[0]).toMatchObject({
      type: 'crouchStarted',
      step: 1,
      x: 12.7,
      y: 0,
      durationSeconds: 0.6,
    });
    expect(session.drainEvents()).toEqual([]);
  });

  it('从生效步起精确持续 36 个固定步，到时自动起身并发出 crouchEnded', () => {
    const session = openSession();
    session.pressCrouch();
    session.step(); // step 1: the crouch starts with the full 36 steps remaining.

    expect(session.getSnapshot().step).toBe(1);
    expect(session.getSnapshot().player.crouching).toBe(true);
    expect(session.getSnapshot().player.crouchRemainingSeconds).toBeCloseTo(36 / 60, 9);
    expect(session.drainEvents().map((event) => event.type)).toEqual(['crouchStarted']);

    // The snapshot after step k (2 <= k <= 36) has 37 - k steps left: step 36
    // still shows a full 0.60 s crouch interval and a tightened hitbox.
    for (let step = 2; step <= 36; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      expect(snapshot.step).toBe(step);
      expect(snapshot.player.crouching).toBe(true);
      expect(snapshot.player.crouchRemainingSeconds).toBeCloseTo((37 - step) / 60, 9);
      expect(snapshot.player.hitbox.height).toBe(0.5);
      expect(snapshot.player.hitbox.top).toBeCloseTo(0.5, 9);
      expect(session.drainEvents()).toEqual([]);
    }
    expect(session.getSnapshot().player.crouchRemainingSeconds).toBeCloseTo(1 / 60, 9);

    // One more running fixed step reaches zero: the 37th step is natural expiry,
    // so the crouch was active for exactly 36 fixed steps.
    session.step();
    const stood = session.getSnapshot();
    expect(stood.step).toBe(37);
    expect(stood.player.crouching).toBe(false);
    expect(stood.player.crouchRemainingSeconds).toBe(0);
    expect(stood.player.hitbox.height).toBe(1.0);
    expect(stood.player.hitbox.top).toBeCloseTo(1.0, 9);
    expect(stood.player.grounded).toBe(true);
    expect(stood.player.jumpType).toBe('none');
    expect(stood.player.doubleJumpsRemaining).toBe(1);
    expect(stood.distance).toBeCloseTo((37 * 8) / 60, 9);
    expect(stood.score).toBe(Math.floor(stood.distance));

    const events = session.drainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'crouchEnded',
      step: 37,
      x: stood.distance,
      y: 0,
    });

    // Standing does not re-enter a crouch by itself.
    session.step();
    expect(session.getSnapshot().step).toBe(38);
    expect(session.getSnapshot().player.crouching).toBe(false);
    expect(session.drainEvents()).toEqual([]);
  });

  it('持续按住、松开或再次按下不延长、重置或叠加；自然起身后新的按下才以完整 36 步再次进入', () => {
    const control = openSession();
    const noisy = openSession();
    control.pressCrouch();
    noisy.pressCrouch();
    // Duplicate keydowns queued in the same step must not stack or replace the timer.
    noisy.pressCrouch();
    noisy.pressCrouch();

    const controlEvents: string[] = [];
    const noisyEvents: string[] = [];
    const pressAgainBefore = new Set([2, 3, 4, 10, 18, 25, 35, 36, 37]);

    for (let step = 1; step <= 60; step += 1) {
      if (step > 1 && pressAgainBefore.has(step)) {
        // A fresh ArrowDown down/up/down during the fixed interval, including just
        // before the expiry step, is still not a new crouch.
        noisy.pressCrouch();
      }
      control.step();
      noisy.step();
      expect(noisy.getSnapshot()).toEqual(control.getSnapshot());
      const controlDrained = control.drainEvents();
      const noisyDrained = noisy.drainEvents();
      expect(noisyDrained).toEqual(controlDrained);
      controlEvents.push(...controlDrained.map((event) => `${event.type}@${event.step}`));
      noisyEvents.push(...noisyDrained.map((event) => `${event.type}@${event.step}`));
    }

    expect(controlEvents).toEqual(['crouchStarted@1', 'crouchEnded@37']);
    expect(noisyEvents).toEqual(controlEvents);
    expect(noisy.getSnapshot().player.crouching).toBe(false);
    expect(noisy.getSnapshot().player.crouchRemainingSeconds).toBe(0);

    // Only a press after the natural expiry starts a new, full-duration crouch.
    noisy.pressCrouch();
    expect(noisy.getSnapshot().player.crouching).toBe(false);
    noisy.step();
    const reentered = noisy.getSnapshot();
    expect(reentered.step).toBe(61);
    expect(reentered.player.crouching).toBe(true);
    expect(reentered.player.crouchRemainingSeconds).toBeCloseTo(0.6, 9);
    expect(reentered.player.hitbox.height).toBe(0.5);
    expect(noisy.drainEvents()).toHaveLength(1);
    expect(noisy.drainEvents()).toEqual([]);
  });
});

describe('Ticket 04 定时下蹲：跳跃取消与地面起跳', () => {
  const dt = 1 / 60;
  const gravity = 32;

  it('地面下蹲中新鲜按下跳跃：同一步取消下蹲、恢复站立碰撞箱并按第一段长短跳起跳', () => {
    const session = openSession({ initialDistance: 12.7 });
    session.pressCrouch();
    session.step(); // step 1: crouch starts
    for (let i = 0; i < 4; i += 1) {
      session.step(); // through step 5: crouched, 32 of 36 steps remain
    }
    const before = session.getSnapshot();
    expect(before.step).toBe(5);
    expect(before.player.grounded).toBe(true);
    expect(before.player.crouching).toBe(true);
    expect(before.player.crouchRemainingSeconds).toBeCloseTo(32 / 60, 9);
    expect(before.player.hitbox.height).toBe(0.5);
    session.drainEvents();

    session.pressJump();
    // The jump press only joins the queue until the next step.
    expect(session.getSnapshot()).toEqual(before);
    expect(session.drainEvents()).toEqual([]);

    session.step(); // step 6: cancel and first jump take effect before movement
    const jumped = session.getSnapshot();
    const minPeak = 1.2;
    const a = Math.sqrt((2 * minPeak) / gravity);
    expect(jumped.step).toBe(6);
    expect(jumped.distance).toBeCloseTo(12.7 + (6 * 8) / 60, 9);
    expect(jumped.player.airborne).toBe(true);
    expect(jumped.player.grounded).toBe(false);
    expect(jumped.player.crouching).toBe(false);
    expect(jumped.player.crouchRemainingSeconds).toBe(0);
    expect(jumped.player.jumpType).toBe('first');
    expect(jumped.player.jumpPhase).toBe('holding');
    expect(jumped.player.jumpDriveActive).toBe(true);
    expect(jumped.player.jumpHoldSeconds).toBeCloseTo(0.08, 9);
    expect(jumped.player.jumpPeakHeight).toBeCloseTo(minPeak, 9);
    expect(jumped.player.doubleJumpsRemaining).toBe(1);
    expect(jumped.player.verticalSpeed).toBeCloseTo(gravity * (a - dt), 9);
    expect(jumped.player.y).toBeCloseTo(minPeak - 16 * (a - dt) ** 2, 9);
    expect(jumped.player.hitbox.width).toBe(0.6);
    expect(jumped.player.hitbox.height).toBe(1.0);
    expect(jumped.player.hitbox.bottom).toBeCloseTo(jumped.player.y, 9);
    expect(jumped.player.hitbox.top).toBeCloseTo(jumped.player.y + 1.0, 9);

    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'crouchCancelledByJump',
      'firstJumpStarted',
    ]);
    expect(events[0]).toMatchObject({
      type: 'crouchCancelledByJump',
      step: 6,
      x: before.player.x,
      y: 0,
    });
    expect(events[1]).toMatchObject({
      type: 'firstJumpStarted',
      step: 6,
      x: before.player.x,
      y: 0,
    });
    if (events[1]?.type === 'firstJumpStarted') {
      expect(events[1].verticalSpeed).toBeCloseTo(Math.sqrt(2 * gravity * minPeak), 9);
    } else {
      throw new Error('expected firstJumpStarted');
    }
    expect(events.every((event) => Object.isFrozen(event))).toBe(true);
    expect(session.drainEvents()).toEqual([]);

    // The crouch transition still starts an ordinary variable-height first jump:
    // holding through 12 airborne steps maps to the 0.20 s / 2.00 m midpoint.
    for (let i = 0; i < 11; i += 1) {
      session.step();
    }
    const held = session.getSnapshot();
    expect(held.step).toBe(17);
    expect(held.player.jumpType).toBe('first');
    expect(held.player.crouching).toBe(false);
    expect(held.player.hitbox.height).toBe(1.0);
    expect(held.player.jumpHoldSeconds).toBeCloseTo(0.2, 9);
    expect(held.player.jumpPeakHeight).toBeCloseTo(2.0, 9);
    expect(held.player.doubleJumpsRemaining).toBe(1);
    expect(session.drainEvents()).toEqual([]);
  });
});

describe('Ticket 04 定时下蹲：空中蜷身不改轨迹', () => {
  function runAirCrouch(triggerStep: number): {
    landingStep: number;
    controlApexY: number;
    crouchedApexY: number;
    controlApexStep: number;
    crouchedApexStep: number;
    controlEvents: string[];
    crouchedEvents: string[];
  } {
    const control = openSession({ initialDistance: 12.7 });
    const crouched = openSession({ initialDistance: 12.7 });
    let controlApexY = 0;
    let crouchedApexY = 0;
    let controlApexStep = 0;
    let crouchedApexStep = 0;
    let landingStep: number | null = null;

    function trackApex(): void {
      const c = control.getSnapshot();
      const d = crouched.getSnapshot();
      if (c.player.y > controlApexY) {
        controlApexY = c.player.y;
        controlApexStep = c.step;
      }
      if (d.player.y > crouchedApexY) {
        crouchedApexY = d.player.y;
        crouchedApexStep = d.step;
      }
    }

    control.pressJump();
    crouched.pressJump();
    control.step(); // step 1: first jump starts
    crouched.step();
    trackApex();
    control.releaseJump();
    crouched.releaseJump();
    control.step(); // step 2: released, short arc
    crouched.step();
    trackApex();
    while (control.getSnapshot().step < triggerStep - 1) {
      control.step();
      crouched.step();
      trackApex();
    }

    const before = control.getSnapshot();
    expect(before.step).toBe(triggerStep - 1);
    expect(before.player.airborne).toBe(true);
    expect(crouched.getSnapshot()).toEqual(before);
    control.drainEvents();
    crouched.drainEvents();

    crouched.pressCrouch();
    // The crouch press is queued, so even the air trigger changes nothing yet.
    expect(crouched.getSnapshot()).toEqual(before);
    expect(crouched.drainEvents()).toEqual([]);

    const controlEvents: string[] = [];
    const crouchedEvents: string[] = [];
    const expiryStep = triggerStep + 36;

    for (let step = triggerStep; step <= expiryStep; step += 1) {
      control.step();
      crouched.step();
      const c = control.getSnapshot();
      const d = crouched.getSnapshot();
      const cp = c.player;
      const dp = d.player;
      trackApex();

      expect(d.step).toBe(step);
      expect(c.step).toBe(step);
      // Every movement fact is tick-for-tick identical to the untouched flight.
      expect({
        step: d.step,
        distance: d.distance,
        score: d.score,
        tier: d.tier,
        x: dp.x,
        y: dp.y,
        speed: dp.speed,
        verticalSpeed: dp.verticalSpeed,
        grounded: dp.grounded,
        airborne: dp.airborne,
        jumpType: dp.jumpType,
        jumpPhase: dp.jumpPhase,
        jumpDriveActive: dp.jumpDriveActive,
        jumpHoldSeconds: dp.jumpHoldSeconds,
        jumpPeakHeight: dp.jumpPeakHeight,
        doubleJumpsRemaining: dp.doubleJumpsRemaining,
      }).toEqual({
        step: c.step,
        distance: c.distance,
        score: c.score,
        tier: c.tier,
        x: cp.x,
        y: cp.y,
        speed: cp.speed,
        verticalSpeed: cp.verticalSpeed,
        grounded: cp.grounded,
        airborne: cp.airborne,
        jumpType: cp.jumpType,
        jumpPhase: cp.jumpPhase,
        jumpDriveActive: cp.jumpDriveActive,
        jumpHoldSeconds: cp.jumpHoldSeconds,
        jumpPeakHeight: cp.jumpPeakHeight,
        doubleJumpsRemaining: cp.doubleJumpsRemaining,
      });

      expect(dp.hitbox.width).toBe(cp.hitbox.width);
      expect(dp.hitbox.left).toBeCloseTo(cp.hitbox.left, 12);
      expect(dp.hitbox.right).toBeCloseTo(cp.hitbox.right, 12);
      expect(dp.hitbox.bottom).toBeCloseTo(cp.hitbox.bottom, 12);
      if (step < expiryStep) {
        expect(dp.crouching).toBe(true);
        expect(dp.crouchRemainingSeconds).toBeCloseTo((expiryStep - step) / 60, 9);
        expect(cp.crouching).toBe(false);
        expect(cp.hitbox.height).toBe(1.0);
        expect(dp.hitbox.height).toBe(0.5);
        expect(dp.hitbox.top).toBeCloseTo(dp.y + 0.5, 9);
        expect(dp.hitbox.top).toBeCloseTo(cp.hitbox.top - 0.5, 9);
        expect(dp.hitbox.left).toBeCloseTo(dp.x - 0.3, 9);
        expect(dp.hitbox.right).toBeCloseTo(dp.x + 0.3, 9);
      } else {
        // The 36-step timer expires at the same fixed step even after landing.
        expect(dp.crouching).toBe(false);
        expect(dp.crouchRemainingSeconds).toBe(0);
        expect(dp.hitbox).toEqual(cp.hitbox);
      }

      if (landingStep === null && cp.grounded) {
        expect(dp.grounded).toBe(true);
        landingStep = step;
      }
      controlEvents.push(...control.drainEvents().map((event) => `${event.type}@${event.step}`));
      crouchedEvents.push(...crouched.drainEvents().map((event) => `${event.type}@${event.step}`));
    }

    expect(landingStep).not.toBeNull();
    return {
      landingStep: landingStep!,
      controlApexY,
      crouchedApexY,
      controlApexStep,
      crouchedApexStep,
      controlEvents,
      crouchedEvents,
    };
  }

  it('上升中与下落中新鲜按下都立即下蹲；逐 tick 速度、高度、顶点步和落地步不变，只有顶边收紧', () => {
    for (const triggerStep of [9, 25]) {
      const result = runAirCrouch(triggerStep);

      expect(result.landingStep).toBe(33);
      expect(result.controlApexY).toBeCloseTo(1.2, 2);
      expect(result.crouchedApexY).toBe(result.controlApexY);
      expect(result.crouchedApexStep).toBe(result.controlApexStep);
      expect(result.controlEvents).toEqual(['firstJumpLanded@33']);
      expect(result.crouchedEvents).toEqual([
        `crouchStarted@${triggerStep}`,
        'firstJumpLanded@33',
        `crouchEnded@${triggerStep + 36}`,
      ]);
    }
  });
});

describe('Ticket 04 定时下蹲：空中取消与固定二段跳', () => {
  const dt = 1 / 60;
  const gravity = 32;

  it('空中下蹲且有剩余二段跳时按跳：同一步取消并恢复站立碰撞箱，消耗二段跳并按固定二段跳起跳', () => {
    const control = openSession({ initialDistance: 12.7 });
    const crouched = openSession({ initialDistance: 12.7 });
    control.pressJump();
    crouched.pressJump();
    control.step();
    crouched.step();
    control.releaseJump();
    crouched.releaseJump();
    control.step();
    crouched.step();
    while (control.getSnapshot().step < 8) {
      control.step();
      crouched.step();
    }
    control.drainEvents();
    crouched.drainEvents();

    // Step 9: the testing run enters a crouch while rising on the first jump.
    crouched.pressCrouch();
    crouched.step();
    control.step();
    const airborneCrouch = crouched.getSnapshot();
    expect(airborneCrouch.step).toBe(9);
    expect(airborneCrouch.player.airborne).toBe(true);
    expect(airborneCrouch.player.jumpType).toBe('first');
    expect(airborneCrouch.player.verticalSpeed).toBeGreaterThan(0);
    expect(airborneCrouch.player.doubleJumpsRemaining).toBe(1);
    expect(airborneCrouch.player.crouching).toBe(true);
    expect(airborneCrouch.player.crouchRemainingSeconds).toBeCloseTo(0.6, 9);
    expect(airborneCrouch.player.hitbox.height).toBe(0.5);
    expect(crouched.drainEvents().map((event) => event.type)).toEqual(['crouchStarted']);
    expect(control.drainEvents()).toEqual([]);

    // Step 10: a fresh jump press in the air cancels the crouch and starts the
    // one available fixed air jump.
    control.pressJump();
    crouched.pressJump();
    expect(crouched.getSnapshot()).toEqual(airborneCrouch);
    expect(crouched.drainEvents()).toEqual([]);
    control.step();
    crouched.step();

    const trigger = airborneCrouch;
    const controlAfter = control.getSnapshot();
    const crouchedAfter = crouched.getSnapshot();
    expect(crouchedAfter.step).toBe(10);
    expect(crouchedAfter.player.airborne).toBe(true);
    expect(crouchedAfter.player.grounded).toBe(false);
    expect(crouchedAfter.player.crouching).toBe(false);
    expect(crouchedAfter.player.crouchRemainingSeconds).toBe(0);
    expect(crouchedAfter.player.jumpType).toBe('double');
    expect(crouchedAfter.player.jumpDriveActive).toBe(false);
    expect(crouchedAfter.player.doubleJumpsRemaining).toBe(0);
    expect(crouchedAfter.player.speed).toBe(8.0);
    expect(crouchedAfter.player.y).toBeCloseTo(
      trigger.player.y + 8.0 * dt - 0.5 * gravity * dt * dt,
      9,
    );
    expect(crouchedAfter.player.verticalSpeed).toBeCloseTo(8.0 - gravity * dt, 9);
    expect(crouchedAfter.player.hitbox.width).toBe(0.6);
    expect(crouchedAfter.player.hitbox.height).toBe(1.0);
    expect(crouchedAfter.player.hitbox.bottom).toBeCloseTo(crouchedAfter.player.y, 9);
    expect(crouchedAfter.player.hitbox.top).toBeCloseTo(crouchedAfter.player.y + 1.0, 9);
    // Across the trigger, the crouched runner has become exactly the untouched
    // fixed-double-jump baseline: same position, velocities, timer state and hitbox.
    expect(crouchedAfter).toEqual(controlAfter);

    const controlEvents = control.drainEvents().map((event) => `${event.type}@${event.step}`);
    const crouchedEvents = [...crouched.drainEvents()];
    expect(controlEvents).toEqual(['doubleJumpStarted@10']);
    expect(crouchedEvents.map((event) => `${event.type}@${event.step}`)).toEqual([
      'crouchCancelledByJump@10',
      'doubleJumpStarted@10',
    ]);
    expect(crouchedEvents[0]).toMatchObject({
      type: 'crouchCancelledByJump',
      step: 10,
      x: trigger.player.x,
      y: trigger.player.y,
    });
    expect(crouchedEvents[1]).toMatchObject({
      type: 'doubleJumpStarted',
      step: 10,
      x: trigger.player.x,
      y: trigger.player.y,
    });
    if (crouchedEvents[1]?.type === 'doubleJumpStarted') {
      expect(crouchedEvents[1].verticalSpeed).toBeCloseTo(8.0, 9);
    } else {
      throw new Error('expected doubleJumpStarted');
    }

    let landingStep: number | null = null;
    for (let i = 0; i < 120; i += 1) {
      control.step();
      crouched.step();
      const c = control.getSnapshot();
      const d = crouched.getSnapshot();
      expect(d).toEqual(c);
      controlEvents.push(...control.drainEvents().map((event) => `${event.type}@${event.step}`));
      crouchedEvents.push(...crouched.drainEvents());
      if (d.player.grounded) {
        landingStep = d.step;
        break;
      }
    }

    expect(landingStep).not.toBeNull();
    const final = crouched.getSnapshot();
    expect(final.player.grounded).toBe(true);
    expect(final.player.y).toBe(0);
    expect(final.player.verticalSpeed).toBe(0);
    expect(final.player.jumpType).toBe('none');
    expect(final.player.doubleJumpsRemaining).toBe(1);
    expect(final.player.crouching).toBe(false);
    expect(final.player.hitbox.height).toBe(1.0);
    expect(controlEvents).toEqual([
      'doubleJumpStarted@10',
      `doubleJumpLanded@${landingStep}`,
    ]);
    expect(crouchedEvents.map((event) => `${event.type}@${event.step}`)).toEqual([
      'crouchCancelledByJump@10',
      'doubleJumpStarted@10',
      `doubleJumpLanded@${landingStep}`,
    ]);
  });

  it('空中下蹲且已无二段跳时按跳无效：不取消、不起跳、不重置计时也不缓冲到落地，直到自然到时', () => {
    const control = openSession({ initialDistance: 12.7 });
    const noisy = openSession({ initialDistance: 12.7 });
    control.pressJump();
    noisy.pressJump();
    control.step(); // step 1: first jump
    noisy.step();
    control.releaseJump();
    noisy.releaseJump();
    control.step(); // step 2: released short arc
    noisy.step();
    while (control.getSnapshot().step < 24) {
      control.step();
      noisy.step();
    }
    control.pressJump();
    noisy.pressJump();
    control.step(); // step 25: fixed double jump consumes the only air jump
    noisy.step();
    control.releaseJump();
    noisy.releaseJump();
    control.step(); // step 26
    noisy.step();
    control.step(); // step 27
    noisy.step();
    control.pressCrouch();
    noisy.pressCrouch();
    control.step(); // step 28: crouch in the air after the double jump is spent
    noisy.step();

    const crouchStart = noisy.getSnapshot();
    expect(control.getSnapshot()).toEqual(crouchStart);
    expect(crouchStart.step).toBe(28);
    expect(crouchStart.player.airborne).toBe(true);
    expect(crouchStart.player.jumpType).toBe('double');
    expect(crouchStart.player.doubleJumpsRemaining).toBe(0);
    expect(crouchStart.player.crouching).toBe(true);
    expect(crouchStart.player.hitbox.height).toBe(0.5);
    expect(control.drainEvents().map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'doubleJumpStarted',
      'crouchStarted',
    ]);
    expect(noisy.drainEvents().map((event) => event.type)).toEqual([
      'firstJumpStarted',
      'doubleJumpStarted',
      'crouchStarted',
    ]);

    const controlEvents: string[] = [];
    const noisyEvents: string[] = [];
    // Fresh presses while still airborne with no air jump left, including the
    // last airborne step (its following step lands) and a purely held press.
    const pressBefore = new Set([29, 36, 48, 55, 60]);
    const releaseBefore = new Set([30, 37, 49, 56, 61]);

    for (let step = 29; step <= 64; step += 1) {
      const before = noisy.getSnapshot();
      expect(control.getSnapshot()).toEqual(before);
      if (pressBefore.has(step)) {
        expect(before.player.airborne).toBe(true);
        expect(before.player.doubleJumpsRemaining).toBe(0);
        expect(before.player.crouching).toBe(true);
        expect(before.player.crouchRemainingSeconds).toBeGreaterThan(0);
        noisy.pressJump();
        // An ignored press is still only queued: nothing changes before the step.
        expect(noisy.getSnapshot()).toEqual(before);
        expect(noisy.drainEvents()).toEqual([]);
      }
      if (releaseBefore.has(step)) {
        noisy.releaseJump();
      }

      control.step();
      noisy.step();
      const c = control.getSnapshot();
      const d = noisy.getSnapshot();
      expect(d).toEqual(c);

      if (pressBefore.has(step)) {
        // The invalid press neither cancels the crouch nor restarts its 36-step
        // timer: exactly one ordinary fixed step was consumed.
        expect(d.player.crouching).toBe(true);
        const beforeRemaining = (64 - (step - 1)) / 60;
        expect(before.player.crouchRemainingSeconds).toBeCloseTo(beforeRemaining, 9);
        expect(d.player.crouchRemainingSeconds).toBeCloseTo(beforeRemaining - dt, 9);
        if (d.player.airborne) {
          expect(d.player.jumpType).toBe(before.player.jumpType);
        } else {
          // The press on the last airborne step is still ignored; only the normal
          // double-jump landing changes jumpType on this step.
          expect(step).toBe(60);
          expect(d.player.grounded).toBe(true);
          expect(before.player.jumpType).toBe('double');
          expect(d.player.jumpType).toBe('none');
        }
      }

      controlEvents.push(...control.drainEvents().map((event) => `${event.type}@${event.step}`));
      noisyEvents.push(...noisy.drainEvents().map((event) => `${event.type}@${event.step}`));
    }

    expect(controlEvents).toEqual(['doubleJumpLanded@60', 'crouchEnded@64']);
    expect(noisyEvents).toEqual(controlEvents);
    const final = noisy.getSnapshot();
    expect(final.step).toBe(64);
    expect(final.player.grounded).toBe(true);
    expect(final.player.airborne).toBe(false);
    expect(final.player.y).toBe(0);
    expect(final.player.verticalSpeed).toBe(0);
    expect(final.player.jumpType).toBe('none');
    expect(final.player.doubleJumpsRemaining).toBe(1);
    expect(final.player.crouching).toBe(false);
    expect(final.player.crouchRemainingSeconds).toBe(0);
    expect(final.player.hitbox).toEqual(control.getSnapshot().player.hitbox);
    expect(final.player.hitbox.height).toBe(1.0);

    // The expired timer had no pending press buffered behind it: a step without
    // new input stays on the ground, and only a later fresh press can jump.
    noisy.step();
    expect(noisy.getSnapshot().step).toBe(65);
    expect(noisy.getSnapshot().player.grounded).toBe(true);
    expect(noisy.getSnapshot().player.jumpType).toBe('none');
    expect(noisy.drainEvents()).toEqual([]);
    noisy.pressJump();
    noisy.step();
    expect(noisy.getSnapshot().player.jumpType).toBe('first');
    expect(noisy.drainEvents().map((event) => event.type)).toEqual(['firstJumpStarted']);
  });
});

describe('Ticket 04 定时下蹲：计分与确定性', () => {
  it('地面反复下蹲与自然起身不改变自动奔跑、未取整距离和整数得分，不产生分数奖励', () => {
    const runner = openSession({ initialDistance: 12.7 });
    const croucher = openSession({ initialDistance: 12.7 });
    croucher.pressCrouch();

    for (let step = 1; step <= 120; step += 1) {
      if (step === 38 || step === 80) {
        croucher.pressCrouch(); // start another full crouch after standing back up
      }
      runner.step();
      croucher.step();
      const running = runner.getSnapshot();
      const crouching = croucher.getSnapshot();

      expect(crouching.distance).toBe(running.distance);
      expect(crouching.player.x).toBe(running.player.x);
      expect(crouching.score).toBe(running.score);
      expect(crouching.score).toBe(Math.floor(crouching.distance / 1.0));
      expect(Number.isInteger(crouching.score)).toBe(true);
      expect(crouching.score).toBe(Math.floor((12.7 + (step * 8.0) / 60) / 1.0));
    }

    const final = croucher.getSnapshot();
    expect(final.step).toBe(120);
    expect(final.distance).toBeCloseTo(12.7 + 16.0, 9);
    expect(final.score).toBe(28);
    // The third crouch (started at step 80) lasts through step 115 and expires at 116.
    expect(final.player.crouching).toBe(false);
    expect(final.player.hitbox.height).toBe(1.0);
  });

  it('相同配置下含空中下蹲、无效跳跃、重复按键、取消与自然到时的输入序列逐步确定性一致', () => {
    const config = { seed: 271828, initialDistance: 3.25, initialSpeed: 8.5 };
    const first = openSession(config);
    const second = openSession(config);
    const pressJumpBefore = new Set([1, 8, 15, 47, 55, 62]);
    const releaseJumpBefore = new Set([2, 9, 16, 48, 56, 63]);
    const pressCrouchBefore = new Set([12, 25, 60]);
    const firstEvents: string[] = [];

    for (let step = 1; step <= 180; step += 1) {
      if (pressJumpBefore.has(step)) {
        first.pressJump();
        second.pressJump();
      }
      if (releaseJumpBefore.has(step)) {
        first.releaseJump();
        second.releaseJump();
      }
      if (pressCrouchBefore.has(step)) {
        first.pressCrouch();
        second.pressCrouch();
      }
      first.step();
      second.step();
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      const firstDrained = first.drainEvents();
      const secondDrained = second.drainEvents();
      expect(secondDrained).toEqual(firstDrained);
      firstEvents.push(...firstDrained.map((event) => `${event.type}@${event.step}`));
    }

    expect(firstEvents).toEqual([
      'firstJumpStarted@1',
      'doubleJumpStarted@8',
      'crouchStarted@12',
      'doubleJumpLanded@43',
      'crouchCancelledByJump@47',
      'firstJumpStarted@47',
      'doubleJumpStarted@55',
      'crouchStarted@60',
      'doubleJumpLanded@90',
      'crouchEnded@96',
    ]);
    expect(firstEvents.filter((event) => event.startsWith('crouchStarted@'))).toHaveLength(2);
    expect(firstEvents.filter((event) => event.startsWith('crouchCancelledByJump@'))).toHaveLength(1);
    expect(firstEvents.filter((event) => event.startsWith('crouchEnded@'))).toHaveLength(1);

    const final = first.getSnapshot();
    expect(final.step).toBe(180);
    expect(final.distance).toBeCloseTo(3.25 + 8.5 * 3, 9);
    expect(final.player.grounded).toBe(true);
    expect(final.player.crouching).toBe(false);
    expect(final.player.crouchRemainingSeconds).toBe(0);
    expect(final.player.jumpType).toBe('none');
    expect(final.player.doubleJumpsRemaining).toBe(1);
    expect(final.player.hitbox.height).toBe(1.0);
  });
});
