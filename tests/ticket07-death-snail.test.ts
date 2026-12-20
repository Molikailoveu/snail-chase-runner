import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';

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

describe('Ticket 07 死亡蜗牛：初始状态与公开快照', () => {
  it('初始高度 0.90 m、宽 1.08 m、底边贴地、中心在玩家后方 6.0 m，当前速度 7.0 m/s', () => {
    const session = new GameSession({ templateSequence: [emptyTemplate('snail-initial')] });
    const snapshot = session.getSnapshot();

    expect(snapshot.phase).toBe('running');
    expect(snapshot.endReason).toBeNull();

    const height = gameData.world.height * gameData.snail.initialHeightRatio;
    expect(height).toBeCloseTo(0.9, 12);
    const width = height * gameData.snail.widthToHeight;
    expect(width).toBeCloseTo(1.08, 12);

    const snail = snapshot.snail;
    expect(snail.x).toBeCloseTo(snapshot.player.x - 6.0, 12);
    expect(snail.x).toBeCloseTo(-6.0, 12);
    expect(snail.y).toBe(0);
    expect(snail.speed).toBe(7.0);
    expect(snail.heightRatio).toBeCloseTo(0.1, 12);
    expect(snail.growthCount).toBe(0);

    expect(snail.hitbox.width).toBeCloseTo(width, 12);
    expect(snail.hitbox.height).toBeCloseTo(height, 12);
    expect(snail.hitbox.left).toBeCloseTo(snail.x - width / 2, 12);
    expect(snail.hitbox.right).toBeCloseTo(snail.x + width / 2, 12);
    expect(snail.hitbox.bottom).toBe(0);
    expect(snail.hitbox.top).toBeCloseTo(height, 12);

    expect(snapshot.chaseDistance).toBeCloseTo(6.0, 12);
    expect(snapshot.chaseDistance).toBeCloseTo(snapshot.player.x - snail.x, 12);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.snail)).toBe(true);
    expect(Object.isFrozen(snapshot.snail.hitbox)).toBe(true);
    expect(() => {
      (snapshot.snail as unknown as { x: number }).x = 99;
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.snail.hitbox as unknown as { left: number }).left = 99;
    }).toThrow(TypeError);
  });

  it('每一步蜗牛按 7.0 m/s 前进，追逐距离按速度差增长且等于玩家中心减蜗牛中心', () => {
    const session = new GameSession({ templateSequence: [emptyTemplate('snail-motion')] });
    for (let i = 0; i < 60; i += 1) {
      session.step();
    }
    const snapshot = session.getSnapshot();
    expect(snapshot.step).toBe(60);
    expect(snapshot.player.x).toBeCloseTo(8.0, 12);
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + 7.0, 12);
    expect(snapshot.snail.speed).toBe(7.0);
    expect(snapshot.chaseDistance).toBeCloseTo(7.0, 12);
    expect(snapshot.chaseDistance).toBeCloseTo(snapshot.player.x - snapshot.snail.x, 12);
    expect(snapshot.phase).toBe('running');
    expect(session.drainEvents()).toEqual([]);
  });

  it('长时间安全奔跑后蜗牛离开镜头左侧仍在赛道坐标中：不截断、不钳制、继续前进', () => {
    // Pin tier 1 so this long watch of unbounded chase distance is not mixed
    // with the ticket-10 tier progression (which changes both normal speeds).
    const session = new GameSession({
      templateSequence: [emptyTemplate('snail-offscreen')],
      tiers: [gameData.tiers[0]!],
    });
    const steps = 6000; // 100 s
    for (let i = 0; i < steps; i += 1) {
      session.step();
    }
    const snapshot = session.getSnapshot();
    expect(snapshot.phase).toBe('running');
    expect(snapshot.step).toBe(steps);
    expect(snapshot.player.x).toBeCloseTo((8.0 * steps) / 60, 9);
    expect(snapshot.snail.x).toBeCloseTo(-6.0 + (7.0 * steps) / 60, 9);
    expect(snapshot.chaseDistance).toBeCloseTo(6.0 + steps / 60, 9);
    expect(snapshot.chaseDistance).toBeGreaterThan(gameData.world.width);
    expect(snapshot.snail.x).toBeGreaterThan(gameData.world.width);
    expect(snapshot.snail.x - snapshot.cameraX).toBeLessThan(0);
    expect(snapshot.cameraX).toBeCloseTo(
      snapshot.player.x - gameData.world.width * gameData.camera.playerScreenRatio,
      9,
    );

    session.step();
    const after = session.getSnapshot();
    expect(after.snail.x).toBeCloseTo(snapshot.snail.x + 7.0 / 60, 9);
    expect(after.chaseDistance).toBeCloseTo(snapshot.chaseDistance + 1.0 / 60, 9);
    expect(after.snail.x).toBeGreaterThan(snapshot.snail.x);
  });

  it('蜗牛初速读取所在档位；公开配置可注入初始追逐距离与初速，且允许负追逐距离', () => {
    const tierTwo = new GameSession({
      tiers: gameData.tiers,
      startingTier: 2,
      templateSequence: [emptyTemplate('snail-tier-two')],
    }).getSnapshot();
    expect(tierTwo.tier).toBe(2);
    expect(tierTwo.snail.speed).toBe(gameData.tiers[1]!.snailSpeed);
    expect(tierTwo.snail.speed).toBe(7.8);

    const customTier = { ...gameData.tiers[0]!, snailSpeed: 3.25 };
    const custom = new GameSession({
      tiers: [customTier],
      templateSequence: [emptyTemplate('snail-custom-tier')],
    }).getSnapshot();
    expect(custom.snail.speed).toBe(3.25);

    const injected = new GameSession({
      templateSequence: [emptyTemplate('snail-injected')],
      initialDistance: 10,
      initialChaseDistance: -2.5,
      initialSnailSpeed: 0.5,
    });
    let snapshot = injected.getSnapshot();
    expect(snapshot.snail.x).toBeCloseTo(12.5, 12);
    expect(snapshot.chaseDistance).toBeCloseTo(-2.5, 12);
    expect(snapshot.snail.speed).toBe(0.5);
    expect(snapshot.snail.y).toBe(0);
    expect(snapshot.player.x).toBeCloseTo(10, 12);

    injected.step();
    snapshot = injected.getSnapshot();
    expect(snapshot.snail.x).toBeCloseTo(12.5 + 0.5 / 60, 12);
    expect(snapshot.chaseDistance).toBeCloseTo(-2.5 + (8.0 - 0.5) / 60, 12);
  });

  it('初始追逐距离没有上限：很远的蜗牛位置被完整保留并随奔跑继续拉开', () => {
    const session = new GameSession({
      templateSequence: [emptyTemplate('snail-far')],
      initialChaseDistance: 1000,
    });
    const before = session.getSnapshot();
    expect(before.snail.x).toBeCloseTo(-1000, 12);
    expect(before.chaseDistance).toBe(1000);

    for (let i = 0; i < 120; i += 1) {
      session.step();
    }
    const after = session.getSnapshot();
    expect(after.chaseDistance).toBeCloseTo(1002, 9);
    expect(after.snail.x).toBeCloseTo(-1000 + 14, 9);
  });
});
