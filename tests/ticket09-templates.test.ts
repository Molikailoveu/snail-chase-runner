import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import { replayTemplateScript } from './ticket10-template-scripts';

function tierOnePool() {
  return gameData.templates.filter((template) => template.tier === 1);
}

describe('Ticket 09 第一档模板的击退道具与两类配比（Ticket 10 的池级摆位）', () => {
  it('第一档池整体含减速与击退两类道具、数量各半且几何合法；每条模板至少一个道具', () => {
    const templates = tierOnePool();
    expect(templates.length).toBeGreaterThanOrEqual(2);
    let slowTotal = 0;
    let knockbackTotal = 0;
    for (const template of templates) {
      const items = template.items ?? [];
      // Ticket 10 spreads the pickups over the pool: each template carries one
      // aerial item, and the two tier-1 templates alternate slow / knockback.
      expect(items.length).toBeGreaterThanOrEqual(1);
      const slows = items.filter((item) => item.kind === 'slow');
      const knockbacks = items.filter((item) => item.kind === 'knockback');
      slowTotal += slows.length;
      knockbackTotal += knockbacks.length;
      const ids = new Set(items.map((item) => item.id));
      expect(ids.size).toBe(items.length);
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
    const total = slowTotal + knockbackTotal;
    expect(total).toBeGreaterThanOrEqual(2);
    expect(Math.abs(slowTotal - knockbackTotal)).toBeLessThanOrEqual(1);
    expect(slowTotal).toBeGreaterThanOrEqual(total * 0.4);
    expect(knockbackTotal).toBeGreaterThanOrEqual(total * 0.4);
    expect(templates.some((template) => (template.items ?? []).some((item) => item.kind === 'slow'))).toBe(true);
    expect(templates.some((template) => (template.items ?? []).some((item) => item.kind === 'knockback'))).toBe(true);
  });

  it('默认会话公开当前模板道具的未拾取状态、类型与不可变快照', () => {
    const session = new GameSession();
    const snapshot = session.getSnapshot();
    const currentItems = snapshot.items.filter((item) => item.templateIndex === 0);
    const firstTemplate = tierOnePool()[0]!;
    const expectedKinds = new Set((firstTemplate.items ?? []).map((item) => item.kind));
    expect(expectedKinds.size).toBeGreaterThan(0);
    expect(new Set(currentItems.map((item) => item.kind))).toEqual(expectedKinds);
    expect(currentItems).toHaveLength((firstTemplate.items ?? []).length);
    for (const item of currentItems) {
      expect(item.picked).toBe(false);
      expect(item.pickedAtStep).toBeNull();
    }
    // The whole tier-1 pool exposes both item families (from the two templates).
    const poolKinds = new Set(
      tierOnePool().flatMap((template) => (template.items ?? []).map((item) => item.kind)),
    );
    expect(poolKinds).toEqual(new Set(['slow', 'knockback']));

    expect(Object.isFrozen(snapshot.items)).toBe(true);
    expect(currentItems.every((item) => Object.isFrozen(item))).toBe(true);
    expect(() => {
      (snapshot.items as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.knockbackLastHitStep).toBeNull();
    expect(snapshot.snail.knockbackLastDistance).toBe(0);
    expect(snapshot.snail.nextKnockbackDistance).toBe(4.0);
    expect(snapshot.snail.growthCount).toBe(0);
  });

  it('第一档每条模板的摆位道具都能被公开输入无伤拾取：自动命中、击退首击 4.0 m 并成长', () => {
    const templates = tierOnePool();
    for (const template of templates) {
      const items = template.items ?? [];
      expect(items.length).toBeGreaterThanOrEqual(1);
      const { events } = replayTemplateScript({
        templateSequence: [template],
        stopInstanceIndex: 1,
        session: { seed: 202601 },
      });
      const types = events.map((event) => event.type);
      expect(types).not.toContain('obstacleHit');
      expect(types).not.toContain('pitFell');
      expect(types).not.toContain('pitEscaped');
      const picked = events.filter((event) => event.type === 'itemPicked');
      expect(picked).toHaveLength(items.length);
      expect(new Set(picked.map((event) => event.itemId))).toEqual(
        new Set(items.map((item) => item.id)),
      );

      const knockbacks = events.filter((event) => event.type === 'knockbackApplied');
      const knockbackItems = items.filter((item) => item.kind === 'knockback');
      expect(knockbacks).toHaveLength(knockbackItems.length);
      if (knockbackItems.length > 0) {
        // A single first knockback pickup on a tier-1 template is always the
        // full 4.0 m hit: no earlier knockback hit exists in this fresh run.
        expect(knockbacks[0]).toMatchObject({
          type: 'knockbackApplied',
          itemId: knockbackItems[0]!.id,
          distance: 4.0,
          previousDistance: null,
          stepsSinceLastHit: null,
          decayed: false,
          windowReset: false,
        });
      }
      const slowEvents = events.filter(
        (event) => event.type === 'slowStarted' || event.type === 'slowRefreshed',
      );
      expect(slowEvents).toHaveLength(
        items.filter((item) => item.kind === 'slow').length,
      );
      const grew = events.filter((event) => event.type === 'snailGrew');
      expect(grew).toHaveLength(items.length);
      expect(grew.map((event) => event.growthCount)).toEqual(
        items.map((_, index) => index + 1),
      );
      expect(events.filter((event) => event.type === 'growthGraceStarted')).toHaveLength(
        items.length,
      );
    }
  });

  it('加入击退道具后第一档两条模板仍能被公开输入脚本无伤通关三轮，道具每轮都由脚本拾取', () => {
    const templates = tierOnePool();
    for (const template of templates) {
      const items = template.items ?? [];
      const { events, session } = replayTemplateScript({
        templateSequence: [template],
        stopInstanceIndex: 3,
        session: { seed: 202601, tiers: [gameData.tiers[0]!] },
      });
      const types = events.map((event) => event.type);
      expect(types).not.toContain('obstacleHit');
      expect(types).not.toContain('pitFell');
      expect(types).not.toContain('pitEscaped');
      expect(types).not.toContain('recoveryCompleted');
      expect(events.filter((event) => event.type === 'itemPicked')).toHaveLength(
        items.length * 3,
      );
      if (items.some((item) => item.kind === 'knockback')) {
        const knockbacks = events.filter((event) => event.type === 'knockbackApplied');
        expect(knockbacks).toHaveLength(3);
        // Pickups on tier 1 are one 80 m template apart (10 s at 8 m/s), far
        // beyond the 1.2 s combo window: every hit is back to the full 4.0 m.
        expect(
          knockbacks.map((event) =>
            event.type === 'knockbackApplied' ? event.distance : 0,
          ),
        ).toEqual([4.0, 4.0, 4.0]);
      }
      const final = session.getSnapshot();
      expect(final.template.index).toBe(3);
      expect(final.phase).toBe('running');
      expect(final.player.speed).toBe(8.0);
      expect(final.player.recovering).toBe(false);
      expect(final.player.inPit).toBe(false);
      // Three traversals pick each item three times: the 10% base plus one
      // 10-point growth step per hit.
      const growthCount = items.length * 3;
      expect(final.snail.growthCount).toBe(growthCount);
      expect(final.snail.heightRatio).toBeCloseTo(0.1 + 0.1 * growthCount, 12);
    }
  });
});
