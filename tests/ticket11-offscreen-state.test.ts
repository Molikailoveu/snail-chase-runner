import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameSessionConfig, GameSnapshot } from '../src/game/session';
import { slowItemForStep, templateWithItems } from './ticket08-fixtures';
import { OPEN_TRACK } from './ticket10-fixtures';

const VIEW_WIDTH = gameData.world.width;
const INITIAL_SNAIL_HALF_WIDTH =
  (gameData.world.height * gameData.snail.initialHeightRatio * gameData.snail.widthToHeight) / 2;
/** Player-centre lead at which the initial closed snail AABB first sits at the view's left edge. */
const LEFT_EDGE_CHASE_DISTANCE =
  VIEW_WIDTH * gameData.camera.playerScreenRatio + INITIAL_SNAIL_HALF_WIDTH;

function openSession(config: GameSessionConfig = {}): GameSession {
  return new GameSession({ templateSequence: [OPEN_TRACK], ...config });
}

describe('Ticket 11 离屏判定的公开快照状态', () => {
  it('蜗牛仍在镜头内（含正好跨住左缘）时不算整只离屏', () => {
    const initial = openSession().getSnapshot();
    expect(initial.cameraX).toBeCloseTo(-6.4, 9);
    // The initial small snail is still in view near the left edge (its body is
    // slightly clipped by the frame), so it must be drawn directly, not offscreen.
    expect(initial.snail.hitbox.right).toBeGreaterThan(initial.cameraX);
    expect(initial.snail.hitbox.right).toBeLessThan(initial.cameraX + VIEW_WIDTH);
    expect(initial.snail.fullyOffscreenLeft).toBe(false);
    expect(initial.snail.offscreenLeftGap).toBeLessThan(0);
    expect(initial.snail.offscreenLeftGap).toBeCloseTo(
      initial.cameraX - initial.snail.hitbox.right,
      9,
    );

    // Snail centre on the view's left edge: the closed AABB straddles the edge.
    const straddling = openSession({ initialChaseDistance: 6.4 }).getSnapshot();
    expect(straddling.snail.x).toBeCloseTo(straddling.cameraX, 9);
    expect(straddling.snail.hitbox.left).toBeLessThan(straddling.cameraX);
    expect(straddling.snail.hitbox.right).toBeGreaterThan(straddling.cameraX);
    expect(straddling.snail.fullyOffscreenLeft).toBe(false);
    expect(straddling.snail.offscreenLeftGap).toBeLessThan(0);
  });

  it('右缘恰好到达镜头左缘时判为整只离屏；继续远离时公开差距单调增大', () => {
    const session = openSession({ initialChaseDistance: LEFT_EDGE_CHASE_DISTANCE });
    const before = session.getSnapshot();
    expect(before.snail.hitbox.right).toBeCloseTo(before.cameraX, 12);
    expect(before.snail.fullyOffscreenLeft).toBe(true);
    expect(before.snail.offscreenLeftGap).toBeCloseTo(0, 12);

    let previousGap = before.snail.offscreenLeftGap;
    let previousChase = before.chaseDistance;
    for (let index = 0; index < 90; index += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.snail.fullyOffscreenLeft).toBe(true);
      expect(snapshot.snail.hitbox.right).toBeLessThan(snapshot.cameraX);
      expect(snapshot.snail.offscreenLeftGap).toBeGreaterThan(0);
      expect(snapshot.snail.offscreenLeftGap).toBeCloseTo(
        snapshot.cameraX - snapshot.snail.hitbox.right,
        12,
      );
      expect(snapshot.snail.offscreenLeftGap).toBeGreaterThan(previousGap);
      expect(snapshot.chaseDistance).toBeGreaterThan(previousChase);
      previousGap = snapshot.snail.offscreenLeftGap;
      previousChase = snapshot.chaseDistance;
    }
    // 90 steps at the tier-1 normal relative speed close to 1.5 m of extra gap.
    expect(previousGap).toBeCloseTo(1.5, 9);
  });

  it('从左侧远处连续回近：差距逐步缩小，跨过边界后立即是部分在屏的直接可见状态', () => {
    const session = openSession({
      initialChaseDistance: 12,
      initialSpeed: 0,
      initialSnailSpeed: 7,
    });
    let snapshot = session.getSnapshot();
    expect(snapshot.snail.fullyOffscreenLeft).toBe(true);
    expect(snapshot.snail.offscreenLeftGap).toBeGreaterThan(0);
    let previousGap = snapshot.snail.offscreenLeftGap;
    let lastOffscreen: GameSnapshot | null = null;
    let firstPartiallyVisible: GameSnapshot | null = null;

    for (let step = 1; step <= 48; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.snail.offscreenLeftGap).toBeLessThan(previousGap);
      expect(snapshot.snail.offscreenLeftGap).toBeCloseTo(
        snapshot.cameraX - snapshot.snail.hitbox.right,
        12,
      );
      if (snapshot.snail.fullyOffscreenLeft) {
        expect(snapshot.snail.offscreenLeftGap).toBeGreaterThanOrEqual(0);
        expect(snapshot.snail.hitbox.right).toBeLessThanOrEqual(snapshot.cameraX);
        expect(firstPartiallyVisible).toBeNull();
        lastOffscreen = snapshot;
      } else if (firstPartiallyVisible === null) {
        firstPartiallyVisible = snapshot;
        expect(snapshot.snail.offscreenLeftGap).toBeLessThan(0);
        expect(snapshot.snail.hitbox.left).toBeLessThan(snapshot.cameraX);
        expect(snapshot.snail.hitbox.right).toBeGreaterThan(snapshot.cameraX);
      }
      previousGap = snapshot.snail.offscreenLeftGap;
    }

    expect(lastOffscreen).not.toBeNull();
    expect(firstPartiallyVisible).not.toBeNull();
    // The boundary is crossed in one ordinary fixed step: no jump in the public gap.
    expect(firstPartiallyVisible!.step).toBe(lastOffscreen!.step + 1);
    expect(
      lastOffscreen!.snail.offscreenLeftGap - firstPartiallyVisible!.snail.offscreenLeftGap,
    ).toBeCloseTo((7 / 60), 9);
  });

  it('蜗牛成长后按更宽的完整 AABB 判定：中心已越过左缘但右缘仍在屏内时不算离屏', () => {
    const session = new GameSession({
      templateSequence: [
        templateWithItems('ticket11-growth-boundary', [slowItemForStep('ticket11-grown-slow', 1)]),
      ],
      initialChaseDistance: LEFT_EDGE_CHASE_DISTANCE,
    });
    const before = session.getSnapshot();
    expect(before.snail.fullyOffscreenLeft).toBe(true);

    session.step();
    const events = session.drainEvents();
    expect(events.some((event) => event.type === 'snailGrew')).toBe(true);

    const after = session.getSnapshot();
    expect(after.snail.growthCount).toBe(1);
    expect(after.snail.hitbox.width).toBeCloseTo(before.snail.hitbox.width * 2, 9);
    expect(after.snail.x).toBeLessThan(after.cameraX);
    expect(after.snail.hitbox.right).toBeGreaterThan(after.cameraX);
    expect(after.snail.hitbox.left).toBeLessThan(after.cameraX);
    expect(after.snail.fullyOffscreenLeft).toBe(false);
    expect(after.snail.offscreenLeftGap).toBeLessThan(0);
    expect(after.snail.offscreenLeftGap).toBeCloseTo(
      after.cameraX - after.snail.hitbox.right,
      12,
    );
  });
});
