import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent } from '../src/game/session';
import {
  TIER1_PLAYER_SPEED,
  contactX,
  slowItemForStep,
  templateWithItems,
} from './ticket08-fixtures';
import { replayTemplateScript } from './ticket10-template-scripts';

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('Ticket 08 第一档模板的减速道具拾取点', () => {
  it('每条第一档模板都声明至少一个合法减速道具区域，默认快照公开未拾取状态', () => {
    const templates = gameData.templates.filter((template) => template.tier === 1);
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const template of templates) {
      const items = template.items ?? [];
      expect(items.length).toBeGreaterThanOrEqual(1);
      // Ticket 10 spreads one aerial pickup per template and alternates the
      // two item families across the tier-1 pool; the pool-level check below
      // still requires both a slow and a knockback pickup overall.
      for (const item of items) {
        expect(item.id.length).toBeGreaterThan(0);
        expect(['slow', 'knockback']).toContain(item.kind);
        expect(item.width).toBeGreaterThan(0);
        expect(item.height).toBeGreaterThan(0);
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width).toBeLessThanOrEqual(template.lengthMeters);
        expect(item.bottom).toBeGreaterThanOrEqual(0);
        expect(item.bottom + item.height).toBeLessThanOrEqual(gameData.world.height);
      }
    }

    const poolItems = templates.flatMap((template) => template.items ?? []);
    expect(poolItems.some((item) => item.kind === 'slow')).toBe(true);
    expect(poolItems.some((item) => item.kind === 'knockback')).toBe(true);
    expect(poolItems.filter((item) => item.kind === 'slow')).toHaveLength(
      poolItems.filter((item) => item.kind === 'knockback').length,
    );

    const fresh = new GameSession();
    const snapshot = fresh.getSnapshot();
    const firstTemplate = templates[0]!;
    const firstItem = firstTemplate.items![0]!;
    const itemSnapshot = snapshot.items.find(
      (item) => item.templateId === firstTemplate.id && item.id === firstItem.id,
    );
    expect(itemSnapshot).toBeDefined();
    expect(itemSnapshot).toMatchObject({
      id: firstItem.id,
      kind: 'slow',
      templateId: firstTemplate.id,
      templateIndex: 0,
      left: firstItem.x,
      right: firstItem.x + firstItem.width,
      bottom: firstItem.bottom,
      top: firstItem.bottom + firstItem.height,
      width: firstItem.width,
      height: firstItem.height,
      picked: false,
      pickedAtStep: null,
    });
    expect(Object.isFrozen(snapshot.items)).toBe(true);
    expect(Object.isFrozen(itemSnapshot)).toBe(true);
    expect(() => {
      (snapshot.items as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      (itemSnapshot as unknown as { picked: boolean }).picked = true;
    }).toThrow(TypeError);
  });

  it('每条第一档模板的摆位道具都能被公开输入脚本实际拾取并自动命中', () => {
    const templates = gameData.templates.filter((template) => template.tier === 1);
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const template of templates) {
      const items = template.items ?? [];
      expect(items.length).toBeGreaterThanOrEqual(1);
      const { events, session } = replayTemplateScript({
        templateSequence: [template],
        stopInstanceIndex: 1,
        session: { seed: 202601 },
      });
      expect(events.some((event) => event.type === 'obstacleHit')).toBe(false);
      expect(events.some((event) => event.type === 'pitFell')).toBe(false);
      expect(events.some((event) => event.type === 'pitEscaped')).toBe(false);
      const picked = events.filter((event) => event.type === 'itemPicked');
      expect(new Set(picked.map((event) => event.itemId))).toEqual(
        new Set(items.map((item) => item.id)),
      );
      expect(picked).toHaveLength(items.length);
      expect(events.filter((event) => event.type === 'itemAutoHit')).toHaveLength(
        items.length,
      );
      for (const item of items) {
        if (item.kind === 'slow') {
          expect(events.some((event) => event.type === 'slowStarted')).toBe(true);
        } else {
          expect(events.some((event) => event.type === 'knockbackApplied')).toBe(true);
        }
      }
      const final = session.getSnapshot();
      expect(final.phase).toBe('running');
      expect(final.snail.growthCount).toBe(items.length);
      expect(final.template.index).toBe(1);
    }
  });
});

describe('Ticket 08 扫掠拾取与自动命中', () => {
  it('首次扫掠接触同一步拾取并移除：自动命中、只拾取一次，快照公开已拾取状态且不可变', () => {
    const hitStep = 5;
    const item = slowItemForStep('pick-once', hitStep);
    const session = new GameSession({
      templateSequence: [templateWithItems('pick-once-template', [item])],
    });

    for (let i = 0; i < hitStep - 1; i += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    const before = session.getSnapshot();
    expect(before.step).toBe(hitStep - 1);
    const beforeCurrent = before.items.filter((item) => item.templateIndex === 0);
    expect(beforeCurrent).toHaveLength(1);
    expect(beforeCurrent[0]).toMatchObject({
      id: 'pick-once',
      kind: 'slow',
      templateId: 'pick-once-template',
      templateIndex: 0,
      left: item.x,
      right: item.x + item.width,
      bottom: item.bottom,
      top: item.bottom + item.height,
      width: item.width,
      height: item.height,
      picked: false,
      pickedAtStep: null,
    });
    expect(before.snail.slowRemainingSteps).toBe(0);
    expect(before.snail.slowRemainingSeconds).toBe(0);
    expect(before.snail.growthCount).toBe(0);
    expect(before.snail.graceBands).toEqual([]);
    expect(Object.isFrozen(before.items)).toBe(true);
    expect(Object.isFrozen(before.items[0])).toBe(true);

    session.step();
    const hit = session.getSnapshot();
    const events = session.drainEvents();
    expect(events.map((event) => event.type)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    const picked = events[0]!;
    expect(picked).toMatchObject({
      type: 'itemPicked',
      step: hitStep,
      itemId: 'pick-once',
      itemKind: 'slow',
      templateId: 'pick-once-template',
      templateIndex: 0,
    });
    if (picked.type !== 'itemPicked') {
      throw new Error('expected itemPicked');
    }
    expect(picked.x).toBeCloseTo(hit.player.x, 12);
    expect(picked.y).toBeCloseTo(hit.player.y, 12);

    const autoHit = events[1]!;
    if (autoHit.type !== 'itemAutoHit') {
      throw new Error('expected itemAutoHit');
    }
    expect(autoHit).toMatchObject({
      step: hitStep,
      itemId: 'pick-once',
      itemKind: 'slow',
      templateId: 'pick-once-template',
      templateIndex: 0,
    });
    expect(autoHit.snailX).toBeCloseTo(hit.snail.x, 12);
    expect(autoHit.snailY).toBe(0);

    const slowStarted = events[2]!;
    expect(slowStarted).toMatchObject({
      type: 'slowStarted',
      step: hitStep,
      remainingSteps: 90,
      remainingSeconds: 1.5,
      snailSpeed: 3.5,
    });

    const grew = events[3]!;
    if (grew.type !== 'snailGrew') {
      throw new Error('expected snailGrew');
    }
    expect(grew).toMatchObject({
      step: hitStep,
      itemId: 'pick-once',
      growthCount: 1,
      heightRatio: 0.2,
      height: 1.8,
      width: 2.16,
    });
    expect(grew.hitbox).toEqual(hit.snail.hitbox);
    expect(Object.isFrozen(grew.hitbox)).toBe(true);

    const graceStarted = events[4]!;
    if (graceStarted.type !== 'growthGraceStarted') {
      throw new Error('expected growthGraceStarted');
    }
    expect(graceStarted).toMatchObject({
      step: hitStep,
      bandId: 1,
      growthCount: 1,
      remainingSteps: 30,
      remainingSeconds: 0.5,
    });
    expect(graceStarted.regions).toHaveLength(3);
    const regionArea = graceStarted.regions.reduce(
      (sum, region) => sum + region.width * region.height,
      0,
    );
    // New box (2.16 x 1.8) minus the previous 0.90 m box (1.08 x 0.90).
    expect(regionArea).toBeCloseTo(2.16 * 1.8 - 1.08 * 0.9, 9);
    expect(Object.isFrozen(graceStarted.regions)).toBe(true);
    expect(Object.isFrozen(graceStarted.regions[0])).toBe(true);

    const hitCurrent = hit.items.filter((item) => item.templateIndex === 0);
    expect(hitCurrent).toHaveLength(1);
    expect(hitCurrent[0]).toMatchObject({ picked: true, pickedAtStep: hitStep });
    expect(hit.snail.slowRemainingSteps).toBe(90);
    expect(hit.snail.slowRemainingSeconds).toBe(1.5);
    expect(hit.snail.speed).toBe(3.5);
    expect(hit.snail.growthCount).toBe(1);
    expect(hit.snail.graceBands).toHaveLength(1);
    const band = hit.snail.graceBands[0]!;
    expect(band).toMatchObject({
      id: 1,
      createdStep: hitStep,
      remainingSteps: 30,
      remainingSeconds: 0.5,
      expired: false,
      fromHeightRatio: 0.1,
      toHeightRatio: 0.2,
    });
    expect(Object.isFrozen(hit)).toBe(true);
    expect(Object.isFrozen(hit.snail)).toBe(true);
    expect(Object.isFrozen(hit.snail.graceBands)).toBe(true);
    expect(Object.isFrozen(band)).toBe(true);
    expect(Object.isFrozen(band.regions)).toBe(true);
    expect(Object.isFrozen(band.regions[0])).toBe(true);
    expect(() => {
      (hit.snail as unknown as { slowRemainingSteps: number }).slowRemainingSteps = 0;
    }).toThrow(TypeError);
    expect(() => {
      (band as unknown as { remainingSteps: number }).remainingSteps = 0;
    }).toThrow(TypeError);
    expect(() => {
      (band.regions[0] as unknown as { left: number }).left = 0;
    }).toThrow(TypeError);

    // Score stays purely distance-based: picking and hitting grant no bonus.
    expect(hit.score).toBe(Math.floor(hit.distance));
    expect(hit.score).toBe(Math.floor((TIER1_PLAYER_SPEED * hitStep) / 60));

    // Further running never picks the same item again.
    for (let step = hitStep + 1; step <= hitStep + 20; step += 1) {
      session.step();
      const later = session.getSnapshot();
      const laterEvents = session.drainEvents();
      expect(laterEvents.some((event) => event.type === 'itemPicked')).toBe(false);
      expect(laterEvents.some((event) => event.type === 'itemAutoHit')).toBe(false);
      const laterCurrent = later.items.filter((item) => item.templateIndex === 0);
      expect(laterCurrent).toHaveLength(1);
      expect(laterCurrent[0]).toMatchObject({ picked: true, pickedAtStep: hitStep });
      expect(later.snail.growthCount).toBe(1);
      expect(later.snail.graceBands).toHaveLength(1);
    }
  });

  it('同 tick 多个道具按首次接触先后逐个结算，两个都生效：各成长一档、各得一块独立保护带', () => {
    const hitStep = 3;
    const x0 = (TIER1_PLAYER_SPEED * (hitStep - 1)) / 60;
    // Both first contacts fall inside step 3, at t = 0.15 and t = 0.60.
    const near = { ...slowItemForStep('near-item', hitStep), x: x0 + 0.3 + 0.02 };
    const far = { ...slowItemForStep('far-item', hitStep), x: x0 + 0.3 + 0.08 };
    // Declared far-first to prove resolution follows first contact, not array order.
    const session = new GameSession({
      templateSequence: [templateWithItems('two-items', [far, near])],
    });
    for (let i = 0; i < hitStep - 1; i += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    session.step();
    const snapshot = session.getSnapshot();
    const events = session.drainEvents();

    expect(events.map((event) => event.type)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
      'itemPicked',
      'itemAutoHit',
      'slowRefreshed',
      'snailGrew',
      'growthGraceStarted',
    ]);
    const pickedIds = events
      .filter((event) => event.type === 'itemPicked')
      .map((event) => event.itemId);
    expect(pickedIds).toEqual(['near-item', 'far-item']);
    const grewCounts = events
      .filter((event) => event.type === 'snailGrew')
      .map((event) => event.growthCount);
    expect(grewCounts).toEqual([1, 2]);
    const bandIds = events
      .filter((event) => event.type === 'growthGraceStarted')
      .map((event) => ({ bandId: event.bandId, remainingSteps: event.remainingSteps }));
    expect(bandIds).toEqual([
      { bandId: 1, remainingSteps: 30 },
      { bandId: 2, remainingSteps: 30 },
    ]);

    const currentItems = snapshot.items.filter((item) => item.templateIndex === 0);
    expect(currentItems).toHaveLength(2);
    expect(currentItems.every((item) => item.picked)).toBe(true);
    expect(currentItems.every((item) => item.pickedAtStep === hitStep)).toBe(true);
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.heightRatio).toBeCloseTo(0.3, 12);
    expect(snapshot.snail.hitbox.height).toBeCloseTo(2.7, 9);
    expect(snapshot.snail.hitbox.width).toBeCloseTo(3.24, 9);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      id: 1,
      createdStep: hitStep,
      remainingSteps: 30,
      fromHeightRatio: 0.1,
      toHeightRatio: 0.2,
    });
    expect(snapshot.snail.graceBands[1]).toMatchObject({
      id: 2,
      createdStep: hitStep,
      remainingSteps: 30,
    });
    expect(snapshot.snail.graceBands[1]!.fromHeightRatio).toBeCloseTo(0.2, 12);
    expect(snapshot.snail.graceBands[1]!.toHeightRatio).toBeCloseTo(0.3, 12);
  });

  it('屏内、屏外与极远距离都在同一 tick 自动命中：不等待飞行动画，也不检查距离', () => {
    const scenarios = [
      { label: 'on-screen', initialChaseDistance: 6.0 },
      { label: 'far ahead off-screen right', initialChaseDistance: -500 },
      { label: 'far behind off-screen left', initialChaseDistance: 1000 },
    ];
    for (const scenario of scenarios) {
      const hitStep = 3;
      const session = new GameSession({
        templateSequence: [
          templateWithItems(`anywhere-${scenario.label}`, [
            slowItemForStep('anywhere-item', hitStep),
          ]),
        ],
        initialChaseDistance: scenario.initialChaseDistance,
      });
      for (let i = 0; i < hitStep - 1; i += 1) {
        session.step();
        expect(session.drainEvents()).toEqual([]);
      }
      session.step();
      const snapshot = session.getSnapshot();
      const events = session.drainEvents();
      expect(eventTypes(events)).toEqual([
        'itemPicked',
        'itemAutoHit',
        'slowStarted',
        'snailGrew',
        'growthGraceStarted',
      ]);
      expect(snapshot.step).toBe(hitStep);
      expect(snapshot.snail.slowRemainingSteps).toBe(90);
      expect(snapshot.snail.speed).toBe(3.5);
      expect(snapshot.snail.growthCount).toBe(1);
    }
  });

  it('没有库存、手动投掷或冷却：不需要任何额外输入，连续两步的拾取都立即生效', () => {
    const session = new GameSession({
      templateSequence: [
        templateWithItems('no-cooldown', [
          slowItemForStep('first-item', 3),
          slowItemForStep('second-item', 4),
        ]),
      ],
    });
    for (let i = 0; i < 2; i += 1) {
      session.step();
      expect(session.drainEvents()).toEqual([]);
    }
    session.step();
    let events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(session.getSnapshot().snail.growthCount).toBe(1);

    // Only step() is called: no throw/press/inventory action and no cooldown delay.
    session.step();
    events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowRefreshed',
      'snailGrew',
      'growthGraceStarted',
    ]);
    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(4);
    const currentItems = snapshot.items.filter((item) => item.templateIndex === 0);
    expect(currentItems).toHaveLength(2);
    expect(currentItems.every((item) => item.picked)).toBe(true);
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    // Band 1 paid one step (30 -> 29); the band created this step still has 30.
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(29);
    expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(30);

    // The second item's box sat at contactX(4); the first remained consumed.
    expect(contactX(4)).toBeCloseTo(TIER1_PLAYER_SPEED * 3.5 * (1 / 60) + 0.3, 12);
  });
});
