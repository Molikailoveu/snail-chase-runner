import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ObstacleData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';

/**
 * A visible authored wall (one groupId) is one hit unit: its overlapping
 * member AABBs still render individually, but one continuous contact may
 * settle at most one ordinary hit / full stall. Templates without groupId
 * keep the old per-obstacle behaviour.
 */

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

function only<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Extract<GameEvent, { type: T }>[] {
  return events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
}

function advance(session: GameSession, steps: number, beforeStep?: (nextStep: number) => void): GameEvent[] {
  const events: GameEvent[] = [];
  for (let index = 0; index < steps; index += 1) {
    beforeStep?.(session.getSnapshot().step + 1);
    session.step();
    events.push(...session.drainEvents());
  }
  return events;
}

function templateWith(id: string, obstacles: readonly ObstacleData[]): TrackTemplate {
  return {
    id,
    tier: 1,
    lengthMeters: 400,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

function low(id: string, x: number, width = 0.2): ObstacleData {
  return { id, kind: 'low', x, width, height: 0.8 };
}

const weave = gameData.templates.find((template) => template.id === 'tier1-weave');
if (weave === undefined) {
  throw new Error('authored tier1-weave template is required');
}

describe('可见墙 = 一个受击单位', () => {
  it('authored 低处三连站立直接穿过整堵墙：只有一次 8→4 的 obstacleHit，30 步后回满，不触发 fullStall', () => {
    const session = new GameSession({
      templateSequence: [weave],
      initialChaseDistance: 1000,
    });
    const first = advance(session, 52);
    expect(only(first, 'obstacleHit')).toHaveLength(1);
    const hit = only(first, 'obstacleHit')[0]!;
    expect(hit).toMatchObject({
      type: 'obstacleHit',
      step: 52,
      obstacleId: 'tier1-weave-l1-1',
      obstacleKind: 'low',
      templateId: 'tier1-weave',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    const afterFirst = session.getSnapshot();
    expect(afterFirst.player.speed).toBe(4.0);
    expect(afterFirst.player.recovering).toBe(true);
    expect(afterFirst.player.fullStallUsedThisRecovery).toBe(false);

    // Continue through the other two overlapping members and past the wall.
    const rest = advance(session, 60);
    const all = [...first, ...rest];
    expect(only(all, 'obstacleHit')).toHaveLength(1);
    expect(only(all, 'fullStallTriggered')).toHaveLength(0);
    expect(only(all, 'recoveryCompleted').map((event) => event.step)).toEqual([82]);
    expect(only(rest, 'recoveryCompleted')[0]).toMatchObject({
      type: 'recoveryCompleted',
      step: 82,
      speed: 8.0,
    });
    const after = session.getSnapshot();
    expect(after.step).toBe(112);
    expect(after.player.speed).toBe(8.0);
    expect(after.player.recovering).toBe(false);
    expect(after.player.fullStallUsedThisRecovery).toBe(false);
    expect(after.player.x).toBeGreaterThan(10.4 + gameData.player.width / 2);

    // Every authored member is still its own obstacle snapshot for rendering.
    const rendered = new Map(
      after.obstacles
        .filter((obstacle) => obstacle.templateIndex === 0)
        .map((obstacle) => [obstacle.id, obstacle]),
    );
    for (const [id, x] of [
      ['tier1-weave-l1-1', 7.2],
      ['tier1-weave-l1-2', 8.2],
      ['tier1-weave-l1-3', 9.2],
    ] as const) {
      const member = rendered.get(id);
      expect(member, id).toBeDefined();
      expect(member).toMatchObject({ kind: 'low', templateId: 'tier1-weave', templateIndex: 0 });
      expect(member!.left).toBeCloseTo(x, 9);
      expect(member!.right).toBeCloseTo(x + 1.2, 9);
    }
  });

  it('authored 高处三连站立直接穿过整堵墙：只有一次 8→4 的 obstacleHit，不触发 fullStall', () => {
    // Skip past the earlier low group so the high wall is the first contact.
    const session = new GameSession({
      templateSequence: [weave],
      initialDistance: 15,
      initialChaseDistance: 1000,
    });
    const first = advance(session, 63);
    const hits = only(first, 'obstacleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      type: 'obstacleHit',
      step: 63,
      obstacleId: 'tier1-weave-h2-1',
      obstacleKind: 'high',
      templateId: 'tier1-weave',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    expect(session.getSnapshot().player).toMatchObject({
      speed: 4.0,
      recovering: true,
      fullStallUsedThisRecovery: false,
    });

    const rest = advance(session, 47);
    const all = [...first, ...rest];
    expect(only(all, 'obstacleHit')).toHaveLength(1);
    expect(only(all, 'fullStallTriggered')).toHaveLength(0);
    expect(only(all, 'recoveryCompleted').map((event) => event.step)).toEqual([93]);
    const after = session.getSnapshot();
    expect(after.step).toBe(110);
    expect(after.player.speed).toBe(8.0);
    expect(after.player.recovering).toBe(false);
    expect(after.player.x).toBeGreaterThan(25.8 + gameData.player.width / 2);

    const memberIds = after.obstacles
      .filter((obstacle) => obstacle.templateIndex === 0)
      .filter((obstacle) => obstacle.id.startsWith('tier1-weave-h2-'))
      .map((obstacle) => obstacle.id)
      .sort();
    expect(memberIds).toEqual([
      'tier1-weave-h2-1',
      'tier1-weave-h2-2',
      'tier1-weave-h2-3',
    ]);
  });

  it('同一 groupId 仅在同一模板实例内合并：相邻两个实例的同一堵墙各自可以再次受击', () => {
    const template: TrackTemplate = {
      ...templateWith('repeated-wall', [
        { id: 'wall-a', kind: 'low', x: 5, width: 1.0, height: 0.8, groupId: 'wall' },
        { id: 'wall-b', kind: 'low', x: 5.5, width: 1.0, height: 0.8, groupId: 'wall' },
      ]),
      lengthMeters: 20,
    };
    const session = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 1000,
    });
    const events = advance(session, 240);
    const hits = only(events, 'obstacleHit');
    expect(hits).toHaveLength(2);
    expect(hits.map((event) => event.obstacleId)).toEqual(['wall-a', 'wall-a']);
    expect(hits.map((event) => event.templateIndex)).toEqual([0, 1]);
    expect(hits.map((event) => event.speedBefore)).toEqual([8.0, 8.0]);
    expect(hits.map((event) => event.speedAfter)).toEqual([4.0, 4.0]);
    expect(only(events, 'fullStallTriggered')).toHaveLength(0);
    expect(only(events, 'recoveryCompleted').length).toBeGreaterThanOrEqual(2);
  });

  it('没有 groupId 的两块独立低障碍仍在恢复窗口内分别受击并触发 fullStall', () => {
    const template = templateWith('independent-lows', [
      low('solo-1', 10, 0.2),
      low('solo-2', 12, 0.4),
    ]);
    const session = new GameSession({
      templateSequence: [template],
      initialChaseDistance: 1000,
    });
    const events = advance(session, 96);
    const hits = only(events, 'obstacleHit');
    expect(hits.map((event) => [event.step, event.obstacleId, event.speedAfter])).toEqual([
      [73, 'solo-1', 4.0],
      [95, 'solo-2', 0.0],
    ]);
    const stalls = only(events, 'fullStallTriggered');
    expect(stalls).toHaveLength(1);
    expect(stalls[0]).toMatchObject({
      step: 95,
      obstacleId: 'solo-2',
      obstacleKind: 'low',
      speedAfter: 0,
    });
  });

  it('上升脚擦同组第一块、随后越过整组：仍然只有一次普通受击，扫掠与锁存不倒退', () => {
    const session = new GameSession({
      templateSequence: [weave],
      initialChaseDistance: 1000,
    });
    const upToHit = advance(session, 52, (nextStep) => {
      if (nextStep === 47) {
        session.pressJump();
      }
    });
    expect(eventTypes(upToHit).filter((type) => type !== 'snailCatchUpApplied')).toEqual([
      'firstJumpStarted',
      'obstacleHit',
    ]);
    const hits = only(upToHit, 'obstacleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      type: 'obstacleHit',
      step: 52,
      obstacleId: 'tier1-weave-l1-1',
      obstacleKind: 'low',
      templateId: 'tier1-weave',
      templateIndex: 0,
      speedBefore: 8.0,
      speedAfter: 4.0,
    });
    const player = session.getSnapshot().player;
    expect(player.airborne).toBe(true);
    expect(player.grounded).toBe(false);
    expect(player.verticalSpeed).toBeGreaterThan(0);
    expect(player.y).toBeGreaterThan(0);
    expect(player.y).toBeLessThan(0.8);
    expect(player.speed).toBe(4.0);
    expect(player.recovering).toBe(true);
    expect(player.fullStallUsedThisRecovery).toBe(false);

    // Clear the remaining two overlapping members and land before the next wall.
    const rest = advance(session, 88, (nextStep) => {
      if (nextStep === 63) {
        session.releaseJump();
      }
    });
    const all = [...upToHit, ...rest];
    expect(only(all, 'obstacleHit')).toHaveLength(1);
    expect(only(all, 'fullStallTriggered')).toHaveLength(0);
    expect(only(all, 'recoveryCompleted').map((event) => event.step)).toEqual([82]);
    const end = session.getSnapshot();
    expect(end.step).toBe(140);
    expect(end.player.grounded).toBe(true);
    expect(end.player.speed).toBe(8.0);
    expect(end.player.x).toBeGreaterThan(10.4 + gameData.player.width / 2);
    expect(end.player.x).toBeLessThan(23.6 - gameData.player.width / 2);
  });
});
