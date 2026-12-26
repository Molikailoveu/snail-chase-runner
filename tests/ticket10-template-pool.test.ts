import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import { replayTemplateScript } from './ticket10-template-scripts';

const TIER_NUMBERS = [1, 2, 3, 4, 5] as const;

function poolFor(tier: number): readonly TrackTemplate[] {
  return gameData.templates.filter((template) => template.tier === tier);
}

function groupIdsOf(template: TrackTemplate): Set<string> {
  return new Set(
    template.obstacles.map((obstacle) => obstacle.groupId ?? `missing:${obstacle.id}`),
  );
}

function eventsOfTypes(
  events: readonly GameEvent[],
  types: readonly string[],
): GameEvent[] {
  return events.filter((event) => types.includes(event.type));
}

const UNWANTED_SCRIPT_EVENTS = [
  'obstacleHit',
  'pitFell',
  'pitEscaped',
  'recoveryCompleted',
  'caught',
  'fullStallTriggered',
] as const;

describe('Ticket 10 五档人工模板池数据契约', () => {
  it('每档至少 2 条、总计至少 10 条、id 唯一且每条都有显式同类障碍组', () => {
    let total = 0;
    for (const tier of TIER_NUMBERS) {
      const pool = poolFor(tier);
      expect(pool.length, `tier ${tier}`).toBeGreaterThanOrEqual(2);
      total += pool.length;
    }
    expect(total).toBeGreaterThanOrEqual(10);
    expect(total).toBe(gameData.templates.length);
    expect(new Set(gameData.templates.map((template) => template.id)).size).toBe(total);
    const obstacleIds = gameData.templates.flatMap((template) =>
      template.obstacles.map((obstacle) => obstacle.id),
    );
    expect(new Set(obstacleIds).size).toBe(obstacleIds.length);
    const itemIds = gameData.templates.flatMap((template) =>
      (template.items ?? []).map((item) => item.id),
    );
    expect(new Set(itemIds).size).toBe(itemIds.length);
    for (const template of gameData.templates) {
      expect(TIER_NUMBERS).toContain(template.tier);
      expect(template.lengthMeters).toBeGreaterThan(0);
      expect(template.safeEntranceMeters).toBeGreaterThan(0);
      expect(template.safeExitMeters).toBeGreaterThan(0);
      expect(template.safeEntranceMeters + template.safeExitMeters).toBeLessThan(
        template.lengthMeters,
      );
      expect(template.obstacles.length).toBeGreaterThan(0);
      expect(template.items?.length ?? 0).toBeGreaterThanOrEqual(1);

      const groups = new Map<string, string>();
      for (const obstacle of template.obstacles) {
        expect(typeof obstacle.groupId, `${obstacle.id} groupId`).toBe('string');
        expect((obstacle.groupId ?? '').length).toBeGreaterThan(0);
        const known = groups.get(obstacle.groupId!);
        if (known === undefined) {
          groups.set(obstacle.groupId!, obstacle.kind);
        } else {
          // A group is cleared by one crouch or one jump sequence, so its
          // members must all be the same kind of obstacle.
          expect(obstacle.kind, `${template.id} ${obstacle.groupId}`).toBe(known);
        }
      }
      expect(groups.size).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(gameData.templates.map((template) => template.tier))).toEqual(
      new Set(TIER_NUMBERS),
    );
  });

  it('每条模板都有入口/出口安全段、合法障碍几何，并各自覆盖低处障碍、高处障碍与深坑', () => {
    for (const template of gameData.templates) {
      const kinds = new Set<string>();
      for (const obstacle of template.obstacles) {
        kinds.add(obstacle.kind);
        expect(obstacle.width).toBeGreaterThan(0);
        expect(obstacle.x).toBeGreaterThanOrEqual(template.safeEntranceMeters - 1e-9);
        expect(obstacle.x + obstacle.width).toBeLessThanOrEqual(
          template.lengthMeters - template.safeExitMeters + 1e-9,
        );
        if (obstacle.kind === 'low') {
          expect(obstacle.height).toBeGreaterThan(gameData.player.crouchingHeight);
          expect(obstacle.height).toBeGreaterThan(0);
        } else if (obstacle.kind === 'high') {
          expect(obstacle.clearance).toBeGreaterThan(gameData.player.crouchingHeight);
          expect(obstacle.clearance).toBeLessThan(gameData.player.standingHeight);
          expect(obstacle.height).toBeGreaterThan(0);
        } else {
          expect(obstacle.width).toBeGreaterThan(0);
        }
      }
      expect(kinds, `${template.id} obstacle kinds`).toEqual(
        new Set(['low', 'high', 'pit']),
      );
      // Safe entrance really is the clear ground before the first hazard and
      // safe exit is the clear ground after the last one.
      const firstX = Math.min(...template.obstacles.map((obstacle) => obstacle.x));
      const lastEnd = Math.max(
        ...template.obstacles.map((obstacle) => obstacle.x + obstacle.width),
      );
      expect(template.safeEntranceMeters).toBeCloseTo(firstX, 9);
      expect(template.safeExitMeters).toBeCloseTo(template.lengthMeters - lastEnd, 9);
    }
  });

  it('每档模板池的实际障碍组密度达到该档设计间隔（相对频率偏差 < 1%）', () => {
    const tierOneSeconds = poolFor(1).reduce(
      (sum, template) => sum + template.lengthMeters / gameData.tiers[0]!.playerSpeed,
      0,
    );
    const tierOneGroups = poolFor(1).reduce(
      (sum, template) => sum + groupIdsOf(template).size,
      0,
    );
    const tierOneGroupsPerSecond = tierOneGroups / tierOneSeconds;

    for (const tier of TIER_NUMBERS) {
      const tierData = gameData.tiers[tier - 1]!;
      const pool = poolFor(tier);
      let seconds = 0;
      let groups = 0;
      for (const template of pool) {
        const templateSeconds = template.lengthMeters / tierData.playerSpeed;
        const templateGroups = groupIdsOf(template).size;
        // Each authored template alone sits within the rounding of both the
        // printed average interval and its frequency multiplier.
        const templateInterval = templateSeconds / templateGroups;
        expect(templateInterval).toBeCloseTo(
          tierData.obstacleGroupIntervalSeconds,
          2,
        );
        expect(2 / templateInterval).toBeCloseTo(tierData.obstacleFrequency, 2);
        seconds += templateSeconds;
        groups += templateGroups;
      }
      expect(seconds / groups).toBeCloseTo(tierData.obstacleGroupIntervalSeconds, 2);
      expect(2 / (seconds / groups)).toBeCloseTo(tierData.obstacleFrequency, 2);
      const relativeFrequency = (groups / seconds) / tierOneGroupsPerSecond;
      expect(
        Math.abs(relativeFrequency - tierData.obstacleFrequency),
        `tier ${tier} relative frequency ${relativeFrequency}`,
      ).toBeLessThan(tierData.obstacleFrequency * 0.01);
    }
  });

  it('分阶段加难：每档组数为 5/7/9/11/13，模板内 start-to-start 间距均匀且高档严格更短', () => {
    const expectedGroupCounts = [5, 7, 9, 11, 13] as const;
    const tierSpacing: Array<{ min: number; max: number; maxTime: number }> = [];
    for (const tier of TIER_NUMBERS) {
      const tierData = gameData.tiers[tier - 1]!;
      let tierMin = Number.POSITIVE_INFINITY;
      let tierMax = Number.NEGATIVE_INFINITY;
      let tierMaxTime = Number.NEGATIVE_INFINITY;
      for (const template of poolFor(tier)) {
        const startsByGroup = new Map<string, number[]>();
        for (const obstacle of template.obstacles) {
          const starts = startsByGroup.get(obstacle.groupId!) ?? [];
          starts.push(obstacle.x);
          startsByGroup.set(obstacle.groupId!, starts);
        }
        expect(startsByGroup.size, template.id).toBe(expectedGroupCounts[tier - 1]);
        const starts = [...startsByGroup.values()]
          .map((memberStarts) => Math.min(...memberStarts))
          .sort((a, b) => a - b);
        const gaps = starts
          .slice(1)
          .map((start, index) => start - starts[index]!);
        expect(Math.max(...gaps) - Math.min(...gaps), template.id).toBeLessThanOrEqual(0.002);
        const meanSpacing = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
        tierMin = Math.min(tierMin, meanSpacing);
        tierMax = Math.max(tierMax, meanSpacing);
        tierMaxTime = Math.max(tierMaxTime, meanSpacing / tierData.playerSpeed);
      }
      tierSpacing.push({ min: tierMin, max: tierMax, maxTime: tierMaxTime });
    }
    for (let index = 1; index < tierSpacing.length; index += 1) {
      const previous = tierSpacing[index - 1]!;
      const current = tierSpacing[index]!;
      expect(current.max, `tier ${index + 1} start spacing`).toBeLessThan(previous.min);
      expect(current.maxTime, `tier ${index + 1} reaction time`).toBeLessThan(
        previous.maxTime,
      );
    }
  });

  it('每档池整体覆盖减速与击退两类道具，总量大致各半，平均约每 10 秒一个', () => {
    let slowTotal = 0;
    let knockbackTotal = 0;
    let overallSeconds = 0;
    for (const template of gameData.templates) {
      const tierData = gameData.tiers[template.tier - 1]!;
      const itemCount = template.items?.length ?? 0;
      const perTemplateSeconds = template.lengthMeters / tierData.playerSpeed / itemCount;
      expect(perTemplateSeconds, `${template.id} seconds per item`).toBeGreaterThan(9);
      expect(perTemplateSeconds, `${template.id} seconds per item`).toBeLessThan(11);
    }
    for (const tier of TIER_NUMBERS) {
      const tierData = gameData.tiers[tier - 1]!;
      const pool = poolFor(tier);
      const poolItems = pool.flatMap((template) => template.items ?? []);
      const kinds = new Set(poolItems.map((item) => item.kind));
      expect(kinds, `tier ${tier} item kinds`).toEqual(new Set(['slow', 'knockback']));
      const slows = poolItems.filter((item) => item.kind === 'slow').length;
      const knockbacks = poolItems.filter((item) => item.kind === 'knockback').length;
      slowTotal += slows;
      knockbackTotal += knockbacks;
      const seconds = pool.reduce(
        (sum, template) => sum + template.lengthMeters / tierData.playerSpeed,
        0,
      );
      overallSeconds += seconds;
      const secondsPerItem = seconds / poolItems.length;
      expect(secondsPerItem, `tier ${tier} seconds per item`).toBeGreaterThan(9);
      expect(secondsPerItem, `tier ${tier} seconds per item`).toBeLessThan(11);
    }
    expect(slowTotal).toBe(knockbackTotal);
    expect(slowTotal).toBeGreaterThan(0);
    const totalItems = slowTotal + knockbackTotal;
    const secondsPerItem = overallSeconds / totalItems;
    expect(secondsPerItem).toBeGreaterThan(9);
    expect(secondsPerItem).toBeLessThan(11);
  });

  it('道具摆位与尺寸合法：区域内、场地内、id 唯一且每类都有可达的公开脚本', () => {
    for (const template of gameData.templates) {
      const items = template.items ?? [];
      expect(items.length).toBeGreaterThanOrEqual(1);
      const ids = new Set<string>();
      for (const item of items) {
        expect(item.id.length).toBeGreaterThan(0);
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);
        expect(['slow', 'knockback']).toContain(item.kind);
        expect(item.width).toBeGreaterThan(0);
        expect(item.height).toBeGreaterThan(0);
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width).toBeLessThanOrEqual(template.lengthMeters);
        expect(item.bottom).toBeGreaterThanOrEqual(0);
        expect(item.bottom + item.height).toBeLessThanOrEqual(gameData.world.height);
      }
    }
  });
});

describe('Ticket 10 每模板公开输入脚本：三轮无伤且不被追上', () => {
  for (const template of gameData.templates) {
    it(`${template.id}（第 ${template.tier} 档）仅用跳跃/下蹲脚本三轮通关`, () => {
      const tierData = gameData.tiers[template.tier - 1]!;
      const { events, visits, session } = replayTemplateScript({
        templateSequence: [template],
        stopInstanceIndex: 3,
        session: { seed: 1010, tiers: [tierData] },
      });

      expect(visits).toEqual([
        { index: 0, id: template.id },
        { index: 1, id: template.id },
        { index: 2, id: template.id },
      ]);
      expect(eventsOfTypes(events, UNWANTED_SCRIPT_EVENTS)).toEqual([]);

      // Every one of the three obstacle kinds was actually exercised, and the
      // low-obstacle combos needed the fixed air jump (a normal player input).
      const count = (type: string): number =>
        events.filter((event) => event.type === type).length;
      expect(count('firstJumpStarted')).toBeGreaterThan(0);
      expect(count('doubleJumpStarted')).toBeGreaterThan(0);
      expect(count('crouchStarted')).toBeGreaterThan(0);

      // Every authored pickup on this template is swept by the script on each
      // traversal: pickups and their automatic hits really happen.
      const itemIds = (template.items ?? []).map((item) => item.id);
      const picked = events.filter((event) => event.type === 'itemPicked');
      expect(picked).toHaveLength(itemIds.length * 3);
      expect(new Set(picked.map((event) => event.itemId))).toEqual(new Set(itemIds));
      const hit = events.filter(
        (event) => event.type === 'itemAutoHit',
      );
      expect(hit).toHaveLength(itemIds.length * 3);
      const slowItems = (template.items ?? []).filter((item) => item.kind === 'slow');
      const knockbackItems = (template.items ?? []).filter(
        (item) => item.kind === 'knockback',
      );
      expect(count('slowStarted') + count('slowRefreshed')).toBeGreaterThanOrEqual(
        slowItems.length * 3,
      );
      expect(count('knockbackApplied')).toBe(knockbackItems.length * 3);
      expect(count('snailGrew')).toBeGreaterThanOrEqual(itemIds.length * 3);

      const final = session.getSnapshot();
      expect(final.step).toBeGreaterThan(0);
      expect(final.template.index).toBe(3);
      expect(final.template.id).toBe(template.id);
      expect(final.phase).toBe('running');
      expect(final.endReason).toBeNull();
      expect(final.player.speed).toBe(tierData.playerSpeed);
      expect(final.player.recovering).toBe(false);
      expect(final.player.inPit).toBe(false);
      expect(final.template.tier).toBe(template.tier);
      // Three clean traversals: no speed loss, no time lost to recovery.
      // The helper stops at the snapshot whose template.index has just become
      // 3, i.e. the step that crossed the third template boundary: distance is
      // the boundary plus at most one normal-speed step.
      expect(final.distance).toBeGreaterThanOrEqual(template.lengthMeters * 3 - 1e-9);
      expect(final.distance).toBeLessThan(
        template.lengthMeters * 3 + tierData.playerSpeed * (1 / 60) + 1e-9,
      );
      expect(final.score).toBe(Math.floor(final.distance));
      expect(final.chaseDistance).toBeGreaterThan(0);
      expect(final.template.startX).toBeCloseTo(template.lengthMeters * 3, 9);
      expect(final.template.endX).toBeCloseTo(template.lengthMeters * 4, 9);
    });
  }

  it('任意有序模板对（含同模板重复）的安全段拼接都能被公开脚本无伤连续通过', () => {
    for (const tier of TIER_NUMBERS) {
      const tierData = gameData.tiers[tier - 1]!;
      const pool = poolFor(tier);
      for (const first of pool) {
        for (const second of pool) {
          const gapMeters = first.safeExitMeters + second.safeEntranceMeters;
          // At least a full second of clear, hazard-free ground between the
          // last hazard of one template and the first hazard of the next.
          expect(
            gapMeters / tierData.playerSpeed,
            `${first.id} -> ${second.id} safe gap`,
          ).toBeGreaterThanOrEqual(1.0);

          const { events, visits, session } = replayTemplateScript({
            templateSequence: [first, second],
            stopInstanceIndex: 4,
            session: { seed: 1010, tiers: [tierData] },
          });
          expect(visits.map((visit) => visit.id)).toEqual([
            first.id,
            second.id,
            first.id,
            second.id,
          ]);
          expect(
            eventsOfTypes(events, UNWANTED_SCRIPT_EVENTS),
            `${first.id} -> ${second.id}`,
          ).toEqual([]);
          const final = session.getSnapshot();
          expect(final.phase).toBe('running');
          expect(final.player.speed).toBe(tierData.playerSpeed);
          expect(final.template.index).toBe(4);
        }
      }
    }
  });
});

describe('Ticket 10 分阶段难度：低档宽松，高档密集，默认无输入在高档被追上', () => {
  it('默认配置从开局不做任何输入：最终在 tier 5 被追上并结算', () => {
    const session = new GameSession();
    const events: GameEvent[] = [];
    let caught: GameEvent | null = null;
    let steps = 0;
    while (session.getSnapshot().phase === 'running' && steps < 12000) {
      session.step();
      steps += 1;
      const stepEvents = session.drainEvents();
      events.push(...stepEvents);
      const caughtNow = stepEvents.find((event) => event.type === 'caught');
      if (caughtNow !== undefined) {
        caught = caughtNow;
        break;
      }
    }
    expect(caught).not.toBeNull();
    expect(caught!.type).toBe('caught');
    const final = session.getSnapshot();
    expect(final.phase).toBe('caught');
    expect(final.endReason).toBe('caught');
    expect(final.step).toBe(steps);
    expect(final.tier).toBe(5);
    expect(steps).toBeGreaterThan(5000);
    expect(steps).toBeLessThan(10000);
    expect(final.distance).toBeGreaterThan(900);
    expect(final.distance).toBeLessThan(1500);
    expect(final.score).toBe(Math.floor(final.distance));
    expect(caught!.score).toBe(final.score);
    expect(final.template.index).toBeGreaterThan(0);
    expect(eventsOfTypes(events, ['caught'])).toHaveLength(1);
    expect(events[events.length - 1]?.type).toBe('caught');

    // The passive catch is the natural consequence of the denser high tiers:
    // real hits and offscreen catch-ups happen, all four tier advances precede
    // the catch, and the run is never ended inside the forgiving low tiers.
    expect(eventsOfTypes(events, ['tierAdvanced']).map((event) => event.step)).toHaveLength(4);
    expect(
      eventsOfTypes(events, ['tierAdvanced']).every((event) => event.step < caught!.step),
    ).toBe(true);
    expect(events.some((event) => event.type === 'obstacleHit')).toBe(true);
    expect(events.some((event) => event.type === 'pitFell')).toBe(true);
    expect(events.some((event) => event.type === 'snailCatchUpApplied')).toBe(true);
    expect(events.filter((event) => event.type === 'caught').every((event) => event.step > 5000)).toBe(true);

    // Caught freezes the run: no more input, stepping or events.
    const frozen = session.getSnapshot();
    session.pressJump();
    session.pressCrouch();
    session.step();
    session.step();
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  }, 20000);

  it('每条模板在自身档位下完全不输入：首条模板长度内均不会被提前秒杀，且仍真实受击/掉坑', () => {
    for (const template of gameData.templates) {
      const tierData = gameData.tiers[template.tier - 1]!;
      const session = new GameSession({
        templateSequence: [template],
        tiers: [tierData],
      });
      const events: GameEvent[] = [];
      let caughtAtStep = -1;
      let steps = 0;
      while (
        session.getSnapshot().phase === 'running' &&
        session.getSnapshot().template.index === 0 &&
        steps < 5000
      ) {
        session.step();
        steps += 1;
        const stepEvents = session.drainEvents();
        events.push(...stepEvents);
        if (stepEvents.some((event) => event.type === 'caught')) {
          caughtAtStep = steps;
          break;
        }
      }
      expect(caughtAtStep, template.id).toBe(-1);
      const snapshot = session.getSnapshot();
      expect(snapshot.phase, template.id).toBe('running');
      expect(snapshot.template.index, template.id).toBeGreaterThanOrEqual(1);
      expect(snapshot.distance, template.id).toBeGreaterThanOrEqual(template.lengthMeters);
      expect(snapshot.score).toBe(Math.floor(snapshot.distance));
      expect(events.some((event) => event.type === 'obstacleHit'), template.id).toBe(true);
      expect(events.some((event) => event.type === 'pitFell'), template.id).toBe(true);
    }
  });

  it('最密的 T5 两条模板在自身档位下完全不输入会最终被追上（逐档加难的高档结果）', () => {
    for (const template of gameData.templates.filter((candidate) => candidate.tier === 5)) {
      const tierData = gameData.tiers[template.tier - 1]!;
      const session = new GameSession({
        templateSequence: [template],
        tiers: [tierData],
      });
      let caughtAtStep = -1;
      let caught: GameEvent | null = null;
      let steps = 0;
      while (session.getSnapshot().phase === 'running' && steps < 5000) {
        session.step();
        steps += 1;
        for (const event of session.drainEvents()) {
          if (event.type === 'caught') {
            caught = event;
            caughtAtStep = steps;
          }
        }
      }
      expect(caughtAtStep, template.id).toBeGreaterThan(0);
      expect(caught, template.id).not.toBeNull();
      const snapshot = session.getSnapshot();
      expect(snapshot.phase, template.id).toBe('caught');
      expect(snapshot.endReason, template.id).toBe('caught');
      expect(snapshot.distance, template.id).toBeGreaterThan(template.lengthMeters);
      expect(snapshot.distance, template.id).toBeLessThan(600);
      expect(snapshot.score).toBe(Math.floor(snapshot.distance));
    }
  });

  it('默认配置同种子同输入（无输入）的两局逐步快照与事件一致，并在同一步被追上', () => {
    const first = new GameSession({ seed: 20261010 });
    const second = new GameSession({ seed: 20261010 });
    let firstCaught = -1;
    let secondCaught = -1;
    for (let step = 1; step <= 12000; step += 1) {
      first.step();
      second.step();
      const firstSnapshot = first.getSnapshot();
      const secondSnapshot = second.getSnapshot();
      expect(secondSnapshot).toEqual(firstSnapshot);
      const firstEvents = [...first.drainEvents()];
      const secondEvents = [...second.drainEvents()];
      expect(secondEvents).toEqual(firstEvents);
      if (firstEvents.some((event) => event.type === 'caught')) firstCaught = step;
      if (secondEvents.some((event) => event.type === 'caught')) secondCaught = step;
      if (firstCaught >= 0 || secondCaught >= 0) break;
    }
    expect(firstCaught).toBeGreaterThan(0);
    expect(secondCaught).toBe(firstCaught);
    expect(first.getSnapshot().phase).toBe('caught');
    expect(second.getSnapshot()).toEqual(first.getSnapshot());
  }, 20000);
});
