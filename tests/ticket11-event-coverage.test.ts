import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ObstacleData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { slowItemForStep } from './ticket08-fixtures';
import { knockbackItemForStep } from './ticket09-fixtures';
import { OPEN_TRACK } from './ticket10-fixtures';

/**
 * Ticket 11's host audio maps each event type to a distinct sound. These tests
 * stay on the single public GameSession seam and prove every type that the
 * host can receive is actually reachable through ordinary public inputs,
 * config and fixed steps.
 */

function obstacleTrack(id: string, obstacles: readonly ObstacleData[]): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters: 2000,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

function stepInto(session: GameSession, events: GameEvent[]): readonly GameEvent[] {
  session.step();
  const drained = session.drainEvents();
  events.push(...drained);
  return drained;
}

function runSteps(session: GameSession, events: GameEvent[], count: number): void {
  for (let index = 0; index < count; index += 1) {
    stepInto(session, events);
  }
}

function collectMovementEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const session = new GameSession({ templateSequence: [OPEN_TRACK], initialChaseDistance: 1000 });

  // First jump then the fixed double jump; let the double jump land.
  session.pressJump();
  stepInto(session, events);
  session.releaseJump();
  stepInto(session, events);
  session.pressJump();
  stepInto(session, events);
  session.releaseJump();
  stepInto(session, events);
  runSteps(session, events, 90);

  // A fresh short first jump that lands without using the double jump.
  session.pressJump();
  stepInto(session, events);
  session.releaseJump();
  stepInto(session, events);
  runSteps(session, events, 60);

  // Crouch held to its natural timer expiry.
  session.pressCrouch();
  stepInto(session, events);
  runSteps(session, events, 40);

  // Crouch cancelled by a jump on the next step.
  session.pressCrouch();
  stepInto(session, events);
  session.pressJump();
  stepInto(session, events);
  session.releaseJump();
  stepInto(session, events);
  runSteps(session, events, 40);

  return events;
}

function collectLowHazardEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const template = obstacleTrack('ticket11-low-fullstall', [
    { id: 'ticket11-low-1', kind: 'low', x: 10, width: 0.2, height: 0.8 },
    { id: 'ticket11-low-2', kind: 'low', x: 10.9, width: 0.2, height: 0.8 },
  ]);
  const session = new GameSession({
    templateSequence: [template],
    initialChaseDistance: 1000,
  });
  runSteps(session, events, 160);
  return events;
}

function collectHighHazardEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const template = obstacleTrack('ticket11-high', [
    { id: 'ticket11-high-1', kind: 'high', x: 10, width: 0.8, clearance: 0.75, height: 8.25 },
  ]);
  const session = new GameSession({
    templateSequence: [template],
    initialChaseDistance: 1000,
  });
  runSteps(session, events, 120);
  return events;
}

function collectPitEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const template = obstacleTrack('ticket11-pit', [
    { id: 'ticket11-pit-1', kind: 'pit', x: 10, width: 2.0 },
  ]);
  const session = new GameSession({
    templateSequence: [template],
    initialChaseDistance: 1000,
  });
  runSteps(session, events, 160);
  return events;
}

function collectOffscreenCatchUpEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const template = obstacleTrack('ticket11-catchup', [
    { id: 'ticket11-catchup-low', kind: 'low', x: 10, width: 0.2, height: 0.8 },
  ]);
  const session = new GameSession({
    templateSequence: [template],
    initialChaseDistance: 1000,
  });
  runSteps(session, events, 73);
  return events;
}

function collectItemEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const session = new GameSession({
    templateSequence: [
      {
        id: 'ticket11-items-single',
        tier: 1,
        lengthMeters: 2000,
        safeEntranceMeters: 0,
        safeExitMeters: 0,
        obstacles: [],
        items: [
          slowItemForStep('ticket11-slow-1', 2),
          slowItemForStep('ticket11-slow-2', 20),
          knockbackItemForStep('ticket11-knockback-1', 60),
        ],
      },
    ],
    initialChaseDistance: 1000,
  });
  runSteps(session, events, 118);
  return events;
}

function collectTierEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const session = new GameSession({ templateSequence: [OPEN_TRACK], initialDistance: 149.9 });
  runSteps(session, events, 2);
  return events;
}

function collectCaughtEvents(): GameEvent[] {
  const events: GameEvent[] = [];
  const session = new GameSession({
    templateSequence: [OPEN_TRACK],
    initialChaseDistance: 0,
    initialSpeed: 0,
    initialSnailSpeed: 0,
  });
  stepInto(session, events);
  expect(session.getSnapshot().phase).toBe('caught');
  return events;
}

function only<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Extract<GameEvent, { type: T }>[] {
  return events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
}

describe('Ticket 11 公开领域事件可触发全部音效来源', () => {
  it('跳跃、二段跳、下蹲、下蹲自然结束与跳跃取消都由真实事件区分', () => {
    const events = collectMovementEvents();
    expect(only(events, 'firstJumpStarted').length).toBeGreaterThanOrEqual(3);
    expect(only(events, 'firstJumpLanded')).toHaveLength(2);
    expect(only(events, 'doubleJumpStarted')).toHaveLength(1);
    expect(only(events, 'doubleJumpLanded')).toHaveLength(1);
    expect(only(events, 'crouchStarted')).toHaveLength(2);
    expect(only(events, 'crouchEnded')).toHaveLength(1);
    const cancelled = only(events, 'crouchCancelledByJump');
    expect(cancelled).toHaveLength(1);
    // The natural end belongs to the first crouch; the cancellation to the second.
    const naturalEnd = only(events, 'crouchEnded')[0]!;
    expect(cancelled[0]!.step).toBeGreaterThan(naturalEnd.step);
    const cancellingStep = events.filter(
      (event) => event.step === cancelled[0]!.step && event.type === 'crouchCancelledByJump',
    );
    expect(cancellingStep).toHaveLength(1);
    expect(
      events.some(
        (event) => event.step === cancelled[0]!.step && event.type === 'firstJumpStarted',
      ),
    ).toBe(true);
  });

  it('低处与高处障碍分别产生 obstacleHit，连续失误产生 fullStallTriggered，恢复产生 recoveryCompleted', () => {
    const lowEvents = collectLowHazardEvents();
    const lowHits = only(lowEvents, 'obstacleHit');
    expect(lowHits).toHaveLength(2);
    expect(lowHits.map((event) => event.obstacleKind)).toEqual(['low', 'low']);
    expect(lowHits.map((event) => event.obstacleId)).toEqual([
      'ticket11-low-1',
      'ticket11-low-2',
    ]);
    // First hit is an ordinary slowdown (8 -> 4); the second independent hit
    // while still recovering triggers the full stall (speed goes to zero).
    expect(lowHits[0]).toMatchObject({ step: 73, speedBefore: 8.0, speedAfter: 4.0 });
    expect(lowHits[1]).toMatchObject({ obstacleId: 'ticket11-low-2', speedAfter: 0 });
    const stalls = only(lowEvents, 'fullStallTriggered');
    expect(stalls).toHaveLength(1);
    expect(stalls[0]).toMatchObject({
      step: 84,
      obstacleId: 'ticket11-low-2',
      obstacleKind: 'low',
      speedAfter: 0,
    });
    const recoveries = only(lowEvents, 'recoveryCompleted');
    expect(recoveries.length).toBeGreaterThanOrEqual(1);
    expect(recoveries[0]).toMatchObject({ step: 144, speed: 8.0 });

    const highEvents = collectHighHazardEvents();
    const highHits = only(highEvents, 'obstacleHit');
    expect(highHits).toHaveLength(1);
    expect(highHits[0]).toMatchObject({
      step: 73,
      obstacleKind: 'high',
      obstacleId: 'ticket11-high-1',
    });
  });

  it('深坑产生 pitFell 与 pitEscaped；两者与障碍 hit 是可区分的真实事件类型', () => {
    const events = collectPitEvents();
    const fell = only(events, 'pitFell');
    const escaped = only(events, 'pitEscaped');
    expect(fell).toHaveLength(1);
    expect(escaped).toHaveLength(1);
    expect(fell[0]).toMatchObject({
      step: 73,
      obstacleId: 'ticket11-pit-1',
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(escaped[0]!.step).toBeGreaterThan(fell[0]!.step);
    expect(escaped[0]!.obstacleId).toBe('ticket11-pit-1');
    expect(only(events, 'obstacleHit')).toHaveLength(0);
    // This isolated pit run is an ordinary slowdown, not a full stall.
    expect(only(events, 'fullStallTriggered')).toHaveLength(0);
    expect(only(events, 'recoveryCompleted')).toHaveLength(1);
  });

  it('离屏实际减速受击启动缓动追赶 snailCatchUpApplied，紧跟对应 obstacleHit 之后且不被 fullStall 重复结算', () => {
    const events = collectOffscreenCatchUpEvents();
    const catchUps = only(events, 'snailCatchUpApplied');
    expect(catchUps).toHaveLength(1);
    expect(catchUps[0]).toMatchObject({
      type: 'snailCatchUpApplied',
      step: 73,
      source: 'obstacleHit',
      obstacleId: 'ticket11-catchup-low',
      obstacleKind: 'low',
      templateId: 'ticket11-catchup',
      templateIndex: 0,
      ratio: 0.5,
      durationSteps: 30,
      minChaseDistance: 6.4,
    });
    expect(catchUps[0]!.chaseDistanceBefore).toBeGreaterThan(1000);
    expect(catchUps[0]!.projectedChaseDistanceBefore).toBeCloseTo(
      catchUps[0]!.chaseDistanceBefore,
      9,
    );
    expect(catchUps[0]!.targetChaseDistance).toBeCloseTo(
      catchUps[0]!.chaseDistanceBefore * 0.5,
      9,
    );
    expect(catchUps[0]!.plannedDistanceClosed).toBeCloseTo(
      catchUps[0]!.chaseDistanceBefore - catchUps[0]!.targetChaseDistance,
      9,
    );
    expect(catchUps[0]!.totalPendingDistance).toBeCloseTo(
      catchUps[0]!.plannedDistanceClosed,
      9,
    );
    expect(catchUps[0]!.snailXTarget - catchUps[0]!.snailXBefore).toBeCloseTo(
      catchUps[0]!.totalPendingDistance,
      9,
    );
    expect(events.map((event) => event.type).slice(0, 2)).toEqual([
      'obstacleHit',
      'snailCatchUpApplied',
    ]);
    expect(only(events, 'fullStallTriggered')).toHaveLength(0);
  });

  it('拾取、自动命中、减速开始/刷新/结束、击退、成长与宽限结束按步发生且互不混淆', () => {
    const events = collectItemEvents();
    const picked = only(events, 'itemPicked');
    const autoHits = only(events, 'itemAutoHit');
    expect(picked).toHaveLength(3);
    expect(autoHits).toHaveLength(3);
    expect(picked.map((event) => event.step)).toEqual([2, 20, 60]);
    expect(autoHits.map((event) => event.step)).toEqual([2, 20, 60]);
    expect(autoHits.map((event) => event.itemKind)).toEqual(['slow', 'slow', 'knockback']);

    const slowStarted = only(events, 'slowStarted');
    const slowRefreshed = only(events, 'slowRefreshed');
    const slowEnded = only(events, 'slowEnded');
    expect(slowStarted).toHaveLength(1);
    expect(slowRefreshed).toHaveLength(1);
    expect(slowEnded).toHaveLength(1);
    expect(slowStarted[0]).toMatchObject({
      step: 2,
      itemId: 'ticket11-slow-1',
      remainingSteps: 90,
      snailSpeed: 3.5,
    });
    expect(slowRefreshed[0]).toMatchObject({
      step: 20,
      itemId: 'ticket11-slow-2',
      remainingSteps: 90,
      snailSpeed: 3.5,
    });
    expect(slowEnded[0]).toMatchObject({ step: 110, snailSpeed: 7.0 });
    expect(
      new Set([slowStarted[0]!.type, slowRefreshed[0]!.type, slowEnded[0]!.type]).size,
    ).toBe(3);

    const knockback = only(events, 'knockbackApplied');
    expect(knockback).toHaveLength(1);
    expect(knockback[0]).toMatchObject({
      step: 60,
      itemId: 'ticket11-knockback-1',
      distance: 4.0,
    });

    const grew = only(events, 'snailGrew');
    const graceStarted = only(events, 'growthGraceStarted');
    const graceEnded = only(events, 'growthGraceEnded');
    expect(grew.map((event) => event.step)).toEqual([2, 20, 60]);
    expect(grew.map((event) => event.growthCount)).toEqual([1, 2, 3]);
    grew.forEach((event, index) => {
      expect(event.heightRatio).toBeCloseTo(0.1 * (index + 2), 12);
    });
    expect(graceStarted.map((event) => event.step)).toEqual([2, 20, 60]);
    expect(graceStarted.map((event) => event.remainingSteps)).toEqual([30, 30, 30]);
    expect(graceEnded.map((event) => event.bandId).sort()).toEqual([1, 2, 3]);
    expect(graceEnded.every((event) => event.remainingSteps === 0)).toBe(true);
  });

  it('升档与被追上分别由 tierAdvanced 与 caught 事件表达', () => {
    const tierEvents = collectTierEvents();
    const advanced = only(tierEvents, 'tierAdvanced');
    expect(advanced).toHaveLength(1);
    expect(advanced[0]).toMatchObject({
      step: 1,
      fromTier: 1,
      tier: 2,
      tierNormalSpeed: 8.8,
      snailNormalSpeed: 7.8,
    });

    const caughtEvents = collectCaughtEvents();
    expect(caughtEvents.map((event) => event.type)).toEqual(['caught']);
    expect(caughtEvents[0]).toMatchObject({ type: 'caught', step: 1, score: 0 });
  });

  it('上述公开场景合起来覆盖 GameEvent 联合的每一种类型，并且默认音量数据为 80% / 50%', () => {
    const everyEventType: { readonly [K in GameEvent['type']]: true } = {
      firstJumpStarted: true,
      firstJumpLanded: true,
      doubleJumpStarted: true,
      doubleJumpLanded: true,
      crouchStarted: true,
      crouchEnded: true,
      crouchCancelledByJump: true,
      obstacleHit: true,
      pitFell: true,
      pitEscaped: true,
      fullStallTriggered: true,
      snailCatchUpApplied: true,
      recoveryCompleted: true,
      itemPicked: true,
      itemAutoHit: true,
      slowStarted: true,
      slowRefreshed: true,
      slowEnded: true,
      knockbackApplied: true,
      snailGrew: true,
      growthGraceStarted: true,
      growthGraceEnded: true,
      tierAdvanced: true,
      caught: true,
    };
    const allEventTypes = Object.keys(everyEventType) as GameEvent['type'][];
    expect(allEventTypes).toHaveLength(24);

    const events = [
      ...collectMovementEvents(),
      ...collectLowHazardEvents(),
      ...collectHighHazardEvents(),
      ...collectPitEvents(),
      ...collectOffscreenCatchUpEvents(),
      ...collectItemEvents(),
      ...collectTierEvents(),
      ...collectCaughtEvents(),
    ];
    const observed = new Set(events.map((event) => event.type));
    expect([...observed].sort()).toEqual([...allEventTypes].sort());

    // Tuning defaults the host audio buses read; no UI volume controls are added.
    expect(gameData.audio).toEqual({ sfxVolume: 0.8, musicVolume: 0.5 });
  });
});
