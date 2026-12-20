import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { ObstacleData, TierData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';

const DT = 1 / 60;

function makeTier(
  threshold: number,
  playerSpeed: number,
  snailSpeed: number,
  obstacleFrequency = 1,
  obstacleGroupIntervalSeconds = 2,
): TierData {
  return {
    threshold,
    playerSpeed,
    snailSpeed,
    obstacleFrequency,
    obstacleGroupIntervalSeconds,
  };
}

function emptyTrack(
  id: string,
  tier: number,
  lengthMeters: number,
  obstacles: readonly ObstacleData[] = [],
): TrackTemplate {
  return {
    id,
    tier,
    lengthMeters,
    safeEntranceMeters: 0,
    safeExitMeters: 0,
    obstacles,
  };
}

/** Two-tier setup: tier 2 (10 m/s) starts at 5 m; tier-1 templates are 10 m. */
const CROSS_TIERS: readonly TierData[] = [
  makeTier(0, 8, 7, 1, 2),
  makeTier(5, 10, 8.5, 1.25, 1.6),
];

function crossPool(): readonly TrackTemplate[] {
  return [
    emptyTrack('cross-t1-0', 1, 10, [
      { id: 'cross-low', kind: 'low', x: 8.8, width: 0.2, height: 0.8 },
    ]),
    emptyTrack('cross-t1-1', 1, 10),
    emptyTrack('cross-t2-0', 2, 12),
    emptyTrack('cross-t2-1', 2, 12),
    emptyTrack('cross-t2-2', 2, 12),
  ];
}

describe('Ticket 10 跨档模板池选择：保留当前模板，下一模板换池', () => {
  it('跨档时已开始的模板保留原 id、原档位标记与原障碍几何，直到它结束', () => {
    const pool = crossPool();
    const session = new GameSession({ seed: 7, tiers: CROSS_TIERS, templates: pool });
    expect(session.getSnapshot().template.id).toBe('cross-t1-0');
    expect(session.getSnapshot().template.tier).toBe(1);

    // Step 37 lands at 37 * 8 / 60 = 4.933 m: still tier 1 inside cross-t1-0.
    for (let step = 1; step <= 37; step += 1) {
      session.step();
      session.drainEvents();
    }
    const before = session.getSnapshot();
    expect(before.tier).toBe(1);
    expect(before.template.id).toBe('cross-t1-0');
    expect(before.template.index).toBe(0);
    expect(before.template.tier).toBe(1);
    const geometryBefore = before.obstacles.filter(
      (obstacle) => obstacle.templateIndex === 0,
    );
    expect(geometryBefore.filter((obstacle) => obstacle.templateId === 'cross-t1-0')).not.toEqual([]);

    session.step(); // step 38: distance 5.0667 -> tier 2, mid-template
    const after = session.getSnapshot();
    expect(after.tier).toBe(2);
    expect(after.tierNormalSpeed).toBe(10);
    expect(after.player.speed).toBe(10);
    // The current template was already started: geometry and its original
    // tier label do not change at the boundary.
    expect(after.template.id).toBe('cross-t1-0');
    expect(after.template.index).toBe(0);
    expect(after.template.tier).toBe(1);
    expect(after.template.startX).toBe(before.template.startX);
    expect(after.template.endX).toBe(before.template.endX);
    expect(after.template.offsetX).toBeCloseTo(before.template.offsetX + 8 * DT, 9);
    const geometryAfter = after.obstacles.filter(
      (obstacle) => obstacle.templateIndex === 0,
    );
    expect(geometryAfter).toEqual(geometryBefore);
    expect(after.template.endX).toBe(10);

    // Finish the old template: the next instance must come from tier 2's pool.
    const tierTwoIds = new Set(['cross-t2-0', 'cross-t2-1', 'cross-t2-2']);
    let nextVisit: { id: string; tier: number; index: number } | null = null;
    let previousId = 'cross-t1-0';
    for (let step = 39; step <= 400; step += 1) {
      session.step();
      session.drainEvents();
      const snapshot = session.getSnapshot();
      if (snapshot.template.id !== previousId) {
        nextVisit = {
          id: snapshot.template.id,
          tier: snapshot.template.tier,
          index: snapshot.template.index,
        };
        break;
      }
      // Until that moment the started template is still the tier-1 instance.
      expect(snapshot.template.id).toBe('cross-t1-0');
      expect(snapshot.template.tier).toBe(1);
      previousId = snapshot.template.id;
    }
    expect(nextVisit).not.toBeNull();
    expect(nextVisit!.index).toBe(1);
    expect(nextVisit!.tier).toBe(2);
    expect(tierTwoIds.has(nextVisit!.id)).toBe(true);
    expect(session.getSnapshot().tier).toBe(2);
  });

  it('模板恰与阈值同一步结束时，刚进入的下一条模板必须来自新档位池（而不是旧档待选预览）', () => {
    const tiers: readonly TierData[] = [makeTier(0, 8, 7), makeTier(10, 10, 8.5)];
    const templates: readonly TrackTemplate[] = [
      emptyTrack('end-t1-0', 1, 10),
      emptyTrack('end-t1-1', 1, 10),
      emptyTrack('end-t2-0', 2, 12),
      emptyTrack('end-t2-1', 2, 12),
    ];
    const session = new GameSession({ seed: 99, tiers, templates });
    expect(session.getSnapshot().template.id).toBe('end-t1-0');
    // 75 steps * 8 / 60 = 10.0: reaches the template end and the tier threshold together.
    for (let step = 1; step <= 74; step += 1) {
      session.step();
      session.drainEvents();
      expect(session.getSnapshot().tier).toBe(1);
      expect(session.getSnapshot().template.id).toBe('end-t1-0');
    }
    const events = (() => {
      session.step();
      return session.drainEvents();
    })();
    const snapshot = session.getSnapshot();
    expect(snapshot.distance).toBeCloseTo(10, 9);
    expect(snapshot.tier).toBe(2);
    expect(snapshot.template.index).toBe(1);
    expect(snapshot.template.tier).toBe(2);
    expect(snapshot.template.id === 'end-t2-0' || snapshot.template.id === 'end-t2-1').toBe(true);
    expect(snapshot.player.speed).toBe(10);
    expect(events.some((event) => event.type === 'tierAdvanced')).toBe(true);
  });

  it('注入的 templateSequence 仍然优先：跨档后仍按显式序列，不切换到新档池', () => {
    const pool = crossPool();
    const explicit = emptyTrack('explicit-only', 1, 10);
    const session = new GameSession({
      seed: 7,
      tiers: CROSS_TIERS,
      templates: pool,
      templateSequence: [explicit],
    });
    expect(session.getSnapshot().template.id).toBe('explicit-only');
    for (let step = 1; step <= 76; step += 1) {
      session.step();
      session.drainEvents();
      expect(session.getSnapshot().template.id).toBe('explicit-only');
    }
    const snapshot = session.getSnapshot();
    expect(snapshot.tier).toBe(2);
    expect(snapshot.template.index).toBe(1);
    expect(snapshot.template.tier).toBe(1);
    expect(snapshot.player.speed).toBe(10);
  });

  it('默认数据池也遵守跨档换池：从 149.96 m 出发，150 m 后当前档位模板不被替换，下一条来自第 2 档池', () => {
    const tierOneIds = new Set(
      gameData.templates.filter((template) => template.tier === 1).map((template) => template.id),
    );
    const tierTwoIds = new Set(
      gameData.templates.filter((template) => template.tier === 2).map((template) => template.id),
    );
    // Keep the snail far behind for this pool-selection probe: the runner is
    // deliberately passive and only needs to survive the rest of the started
    // template; whether it gets caught is covered by the natural-catch tests.
    const seeded = new GameSession({
      seed: 123456,
      initialDistance: 149.96,
      initialChaseDistance: 1000,
    });
    const started = seeded.getSnapshot();
    expect(started.tier).toBe(1);
    expect(tierOneIds.has(started.template.id)).toBe(true);
    const currentId = started.template.id;

    let boundaryStep = -1;
    for (let step = 1; step <= 60; step += 1) {
      const events = (() => {
        seeded.step();
        return seeded.drainEvents();
      })();
      if (events.some((event) => event.type === 'tierAdvanced')) {
        boundaryStep = step;
        break;
      }
    }
    expect(boundaryStep).toBeGreaterThan(0);
    const afterBoundary = seeded.getSnapshot();
    expect(afterBoundary.tier).toBe(2);
    expect(afterBoundary.template.id).toBe(currentId);
    expect(tierOneIds.has(afterBoundary.template.id)).toBe(true);

    // Run out the started tier-1 template, then confirm the next is tier-2.
    let previousId = currentId;
    let nextId: string | null = null;
    for (let step = 0; step < 2000; step += 1) {
      seeded.step();
      seeded.drainEvents();
      const snapshot = seeded.getSnapshot();
      if (snapshot.template.id !== previousId) {
        nextId = snapshot.template.id;
        expect(snapshot.template.tier).toBe(2);
        break;
      }
      previousId = snapshot.template.id;
    }
    expect(nextId).not.toBeNull();
    expect(tierTwoIds.has(nextId!)).toBe(true);
  });
});

describe('Ticket 10 种子选择：确定性、不立即重复、有限重抽', () => {
  function buildSeededWorld(poolSizes: readonly number[]): {
    readonly tiers: readonly TierData[];
    readonly templates: readonly TrackTemplate[];
  } {
    const tiers: readonly TierData[] = [
      makeTier(0, 8, 7, 1, 2),
      makeTier(12, 8.5, 7.5, 1.3413, 1.4911),
      makeTier(30, 9, 8, 1.7016, 1.1753),
      makeTier(55, 9.5, 8.5, 2.0952, 0.9545),
    ];
    const templates: TrackTemplate[] = [];
    const lengths = [7, 9, 11, 13, 15, 17, 19, 21, 23];
    poolSizes.forEach((count, tierIndex) => {
      for (let j = 0; j < count; j += 1) {
        templates.push(
          emptyTrack(
            `seed-t${tierIndex + 1}-${j}`,
            tierIndex + 1,
            lengths[j % lengths.length]! + tierIndex,
          ),
        );
      }
    });
    return { tiers, templates };
  }

  it('任意合法池大小 1..9：种子选择有限步继续；池多于一条时相邻实例不立即重复', () => {
    for (let size = 1; size <= 9; size += 1) {
      const world = buildSeededWorld([size]);
      const session = new GameSession({ seed: 20261010, ...world, startingTier: 1 });
      expect(session.getSnapshot().template.id).toBe('seed-t1-0');
      let previousInstanceIndex = -1;
      let previousTemplateId = '';
      const seen = new Set<string>();
      let visits = 0;
      for (let step = 0; step < 4000; step += 1) {
        session.step();
        session.drainEvents();
        const snapshot = session.getSnapshot();
        if (snapshot.template.index !== previousInstanceIndex) {
          expect(snapshot.template.index).toBe(previousInstanceIndex + 1);
          if (visits > 0 && size > 1) {
            expect(snapshot.template.id).not.toBe(previousTemplateId);
          }
          previousInstanceIndex = snapshot.template.index;
          previousTemplateId = snapshot.template.id;
          seen.add(snapshot.template.id);
          visits += 1;
        }
      }
      expect(visits).toBeGreaterThan(5);
      // Random selection over 4000 steps need not visit every one of nine
      // templates, but with a multi-template pool it must never be stuck on one.
      expect(seen.size).toBeGreaterThanOrEqual(Math.min(size, 2));
    }
  });

  it('多档位混合池 1/2/3 条：同种子同输入得到相同模板序列、快照与事件，相邻实例不重复', () => {
    for (const poolSizes of [
      [1, 1, 1, 1],
      [2, 2, 2, 2],
      [3, 2, 1, 3],
      [2, 3, 3, 2],
    ] as const) {
      const world = buildSeededWorld(poolSizes);
      const first = new GameSession({ seed: 424242, tiers: world.tiers, templates: world.templates });
      const second = new GameSession({ seed: 424242, tiers: world.tiers, templates: world.templates });
      const ids = new Set(world.templates.map((template) => template.id));
      const countByTier = (tier: number): number => poolSizes[tier - 1] ?? 0;

      const visits: Array<{ index: number; id: string; tier: number }> = [];
      let previousInstanceIndex = -1;
      let previousTemplateId = '';
      let previousVisitTier = 0;
      let previousVisitId = '';
      const eventsFirst: GameEvent[] = [];
      const eventsSecond: GameEvent[] = [];

      for (let step = 0; step < 1800; step += 1) {
        first.step();
        second.step();
        const snapshotFirst = first.getSnapshot();
        const snapshotSecond = second.getSnapshot();
        expect(snapshotSecond).toEqual(snapshotFirst);
        const drainedFirst = [...first.drainEvents()];
        const drainedSecond = [...second.drainEvents()];
        expect(drainedSecond).toEqual(drainedFirst);
        eventsFirst.push(...drainedFirst);
        eventsSecond.push(...drainedSecond);

        if (snapshotFirst.template.index !== previousInstanceIndex) {
          expect(snapshotFirst.template.index).toBe(previousInstanceIndex + 1);
          expect(ids.has(snapshotFirst.template.id)).toBe(true);
          if (visits.length > 0 && countByTier(previousVisitTier) > 1) {
            // The newly selected instance never equals the immediately
            // preceding one whenever its tier pool offers more than one choice.
            expect(snapshotFirst.template.id).not.toBe(previousVisitId);
          }
          visits.push({
            index: snapshotFirst.template.index,
            id: snapshotFirst.template.id,
            tier: snapshotFirst.template.tier,
          });
          previousInstanceIndex = snapshotFirst.template.index;
          previousTemplateId = snapshotFirst.template.id;
          previousVisitId = snapshotFirst.template.id;
          previousVisitTier = snapshotFirst.template.tier;
        }
        expect(snapshotFirst.template.id).toBe(previousTemplateId);
      }
      expect(second.getSnapshot()).toEqual(first.getSnapshot());
      expect(eventsSecond).toEqual(eventsFirst);
      expect(visits.length).toBeGreaterThan(8);
      expect(visits[0]!.id).toBe('seed-t1-0');
      // The run actually visited every tier of this injected world.
      expect(new Set(visits.map((visit) => visit.tier))).toEqual(new Set([1, 2, 3, 4]));
    }
  });

  it('不同种子也能确定性地选择不同模板顺序（三模板池），同一配置逐步一致', () => {
    const pool = [
      emptyTrack('three-a', 1, 5),
      emptyTrack('three-b', 1, 6),
      emptyTrack('three-c', 1, 7),
    ];
    const tiers = [makeTier(0, 8, 7)];
    const sequenceFor = (seed: number): string[] => {
      const session = new GameSession({ seed, tiers, templates: pool });
      const sequence = ['three-a'];
      let previous = 0;
      for (let step = 0; step < 1200; step += 1) {
        session.step();
        session.drainEvents();
        const snapshot = session.getSnapshot();
        if (snapshot.template.index !== previous) {
          sequence.push(snapshot.template.id);
          previous = snapshot.template.index;
        }
      }
      return sequence;
    };
    const one = sequenceFor(1);
    const oneAgain = sequenceFor(1);
    expect(oneAgain).toEqual(one);
    for (let i = 1; i < one.length; i += 1) {
      expect(one[i]).not.toBe(one[i - 1]);
    }
    const someOtherSeedDiffers = [2, 3, 4, 5, 6, 7, 8, 9, 10].some(
      (seed) => sequenceFor(seed).join(',') !== one.join(','),
    );
    expect(someOtherSeedDiffers).toBe(true);
  });
});
