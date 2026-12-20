import { describe, expect, it } from 'vitest';
import { gameData } from '../src/gameData';
import type { TierData } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GrowthGraceBandSnapshot } from '../src/game/session';
import {
  FIXED_STEP,
  slowItem,
  slowItemForStep,
  templateWithItems,
} from './ticket08-fixtures';

const DT = FIXED_STEP;
const EPS = 1e-9;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

function closedOverlap(a: Box, b: Box): boolean {
  return (
    a.left <= b.right + EPS &&
    a.right >= b.left - EPS &&
    a.bottom <= b.top + EPS &&
    a.top >= b.bottom - EPS
  );
}

function eventTypes(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.type);
}

function bandOverlapsPlayer(
  player: Box,
  band: GrowthGraceBandSnapshot,
): boolean {
  return band.regions.some((region) => closedOverlap(player, region));
}

function tierWithSnailSpeed(snailSpeed: number): TierData {
  return { ...gameData.tiers[0]!, snailSpeed };
}

describe('Ticket 08 成长宽限：几何区域、30 步独立计时与到期', () => {
  it('仅与未到期新增带重叠不结束：成长当步及随后 29 步安全，第 30 步末仍重叠立即 caught', () => {
    const tier = tierWithSnailSpeed(3.5); // slowed speed would be 3.5 - 3.5 = 0
    const growthSnailCenter = -0.89;
    const initialSnailX = growthSnailCenter - tier.snailSpeed * DT;
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('grace-still-overlap', [slowItem('grace-item', 0)]),
      ],
      initialSpeed: 0,
      initialChaseDistance: 0 - initialSnailX,
    });
    expect(session.getSnapshot().phase).toBe('running');

    session.step(); // step 1: pickup, slow (0 m/s), growth from 10% to 20%
    const first = session.getSnapshot();
    expect(eventTypes(session.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(first.phase).toBe('running');
    expect(first.step).toBe(1);
    expect(first.player.x).toBe(0);
    expect(first.snail.x).toBeCloseTo(growthSnailCenter, 9);
    expect(first.snail.speed).toBe(0); // 3.5 - 3.5, stationary for this whole test
    expect(first.snail.slowRemainingSteps).toBe(90);
    expect(first.snail.growthCount).toBe(1);
    expect(first.snail.hitbox.height).toBeCloseTo(1.8, 9);
    expect(first.snail.hitbox.width).toBeCloseTo(2.16, 9);

    const band = first.snail.graceBands[0]!;
    expect(band).toMatchObject({
      id: 1,
      createdStep: 1,
      remainingSteps: 30,
      remainingSeconds: 0.5,
      expired: false,
      fromHeightRatio: 0.1,
      toHeightRatio: 0.2,
    });
    const oldCore: Box = {
      left: first.snail.x - 0.54,
      right: first.snail.x + 0.54,
      bottom: 0,
      top: 0.9,
    };
    // Player box [-0.30, 0.30] x [0, 1.00]: clear of the old core, inside the
    // new 0.54 m side/top ring only.
    expect(closedOverlap(first.player.hitbox, oldCore)).toBe(false);
    expect(first.player.hitbox.left).toBeGreaterThan(oldCore.right);
    expect(bandOverlapsPlayer(first.player.hitbox, band)).toBe(true);

    for (let step = 2; step <= 30; step += 1) {
      session.step();
      const snapshot = session.getSnapshot();
      const events = session.drainEvents();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(events.some((event) => event.type === 'caught')).toBe(false);
      expect(events.some((event) => event.type === 'growthGraceEnded')).toBe(false);
      expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(31 - step);
      expect(snapshot.snail.growthCount).toBe(1);
      expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
        true,
      );
    }
    // After step 30 (growth step + 29 following steps): one protected step left.
    expect(session.getSnapshot().snail.graceBands[0]!.remainingSteps).toBe(1);

    // Step 31 = growth step + 30: protected during movement, but at step end
    // the band is lethal; the stationary overlapping player is caught.
    session.step();
    const caught = session.getSnapshot();
    const caughtEvents = session.drainEvents();
    expect(eventTypes(caughtEvents)).toEqual(['growthGraceEnded', 'caught']);
    expect(caughtEvents[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: true,
    });
    expect(caughtEvents[1]).toMatchObject({ type: 'caught', step: 31, score: 0 });
    expect(caught.step).toBe(31);
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.score).toBe(0);
    expect(caught.snail.growthCount).toBe(1);
    expect(caught.snail.graceBands[0]).toMatchObject({
      remainingSteps: 0,
      remainingSeconds: 0,
      expired: true,
    });
    expect(closedOverlap(caught.player.hitbox, caught.snail.hitbox)).toBe(true);

    const frozen = caught;
    session.pressJump();
    session.releaseJump();
    session.pressCrouch();
    for (let i = 0; i < 10; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });

  it('闭 AABB：贴合未到期新带的外边界仍受保护，到期步末同一贴合立即 caught', () => {
    const tier = tierWithSnailSpeed(3.5);
    const growthSnailCenter = -0.89;
    const initialSnailX = growthSnailCenter - tier.snailSpeed * DT;
    const playerX = growthSnailCenter + 1.08 + 0.3; // 0.49: player.left == full-box right
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('grace-outer-boundary', [
          slowItem('grace-outer-item', playerX - 0.1),
        ]),
      ],
      initialSpeed: 0,
      initialDistance: playerX,
      initialChaseDistance: playerX - initialSnailX,
    });
    session.step();
    const first = session.getSnapshot();
    expect(first.phase).toBe('running');
    expect(first.player.hitbox.left).toBeCloseTo(first.snail.hitbox.right, 12);
    expect(first.player.hitbox.left).toBeCloseTo(0.19, 12);
    expect(first.snail.x).toBeCloseTo(growthSnailCenter, 9);
    expect(bandOverlapsPlayer(first.player.hitbox, first.snail.graceBands[0]!)).toBe(
      true,
    );

    for (let step = 2; step <= 30; step += 1) {
      session.step();
      expect(session.getSnapshot().phase).toBe('running');
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    session.step();
    const caught = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual(['growthGraceEnded', 'caught']);
    expect(events[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      overlappedAtEnd: true,
    });
    expect(caught.phase).toBe('caught');
    expect(caught.player.hitbox.left).toBeCloseTo(caught.snail.hitbox.right, 12);
    expect(caught.snail.graceBands[0]!.expired).toBe(true);
  });

  it('闭 AABB：成长当步与旧核心边界恰好贴合即 caught（新带同时重叠也不豁免）；离开核心 1 mm 才只受宽限保护', () => {
    const tier = tierWithSnailSpeed(3.5);
    const growthSnailCenter = -0.84; // old core right edge = -0.3 == touching player.left
    const initialSnailX = growthSnailCenter - tier.snailSpeed * DT;

    const touching = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('core-boundary-touch', [slowItem('core-boundary-item', 0)]),
      ],
      initialSpeed: 0,
      initialChaseDistance: 0 - initialSnailX,
    });
    expect(touching.getSnapshot().phase).toBe('running');
    touching.step();
    const hitStep = touching.getSnapshot();
    const hitEvents = touching.drainEvents();
    expect(eventTypes(hitEvents)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
      'caught',
    ]);
    expect(hitStep.phase).toBe('caught');
    expect(hitStep.step).toBe(1);
    expect(hitStep.snail.growthCount).toBe(1);
    expect(hitStep.snail.x).toBeCloseTo(growthSnailCenter, 9);
    const oldCoreRight = hitStep.snail.x + (9 * 0.1 * gameData.snail.widthToHeight) / 2;
    expect(hitStep.player.hitbox.left).toBeCloseTo(oldCoreRight, 12);
    expect(hitStep.player.hitbox.left).toBeCloseTo(-0.3, 12);
    const touchingBand = hitStep.snail.graceBands[0]!;
    expect(touchingBand.remainingSteps).toBe(30);
    expect(bandOverlapsPlayer(hitStep.player.hitbox, touchingBand)).toBe(true);
    expect(closedOverlap(hitStep.player.hitbox, hitStep.snail.hitbox)).toBe(true);

    // Move the player 1 mm further away from the old core: the only overlap is
    // now with the new band, so the same growth step is safe.
    const gap = 0.001;
    const beside = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('core-boundary-gap', [slowItem('core-gap-item', gap - 0.1)]),
      ],
      initialSpeed: 0,
      initialDistance: gap,
      initialChaseDistance: gap - initialSnailX,
    });
    beside.step();
    const besideFirst = beside.getSnapshot();
    expect(eventTypes(beside.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(besideFirst.phase).toBe('running');
    expect(besideFirst.snail.x).toBeCloseTo(growthSnailCenter, 9);
    expect(besideFirst.player.hitbox.left).toBeCloseTo(-0.299, 12);
    const besideBand = besideFirst.snail.graceBands[0]!;
    const besideOldCore: Box = {
      left: besideFirst.snail.x - 0.54,
      right: besideFirst.snail.x + 0.54,
      bottom: 0,
      top: 0.9,
    };
    expect(closedOverlap(besideFirst.player.hitbox, besideOldCore)).toBe(false);
    expect(bandOverlapsPlayer(besideFirst.player.hitbox, besideBand)).toBe(true);
    for (let step = 2; step <= 30; step += 1) {
      beside.step();
      expect(beside.getSnapshot().phase).toBe('running');
      beside.drainEvents();
    }
    beside.step(); // step 31
    const besideCaught = beside.getSnapshot();
    const besideEvents = beside.drainEvents();
    expect(eventTypes(besideEvents)).toEqual(['growthGraceEnded', 'caught']);
    expect(besideEvents[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      overlappedAtEnd: true,
    });
    expect(besideCaught.phase).toBe('caught');
  });

  it('两次成长各自独立计时：旧带剩 20 步时新带仍是完整 30 步；只处于新带的玩家在旧带到期时安全、新带到期时才 caught', () => {
    const playerSpeed = 8.0;
    const tierSnailSpeed = 11.5; // slowed speed = 8.0 == player speed, so relative d stays 1.5 m
    const tier = tierWithSnailSpeed(tierSnailSpeed);
    const d = 1.5;
    const growthSnailX = playerSpeed * DT - d;
    const initialSnailX = growthSnailX - tier.snailSpeed * DT;
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('two-growth-bands', [
          slowItem('band1-item', 0),
          slowItemForStep('band2-item', 11, playerSpeed),
        ]),
      ],
      initialChaseDistance: 0 - initialSnailX,
    });

    session.step(); // step 1: first growth, 10% -> 20%
    let snapshot = session.getSnapshot();
    expect(eventTypes(session.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.x).toBeCloseTo(growthSnailX, 9);
    expect(snapshot.snail.speed).toBe(8.0);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.growthCount).toBe(1);
    expect(snapshot.snail.graceBands).toHaveLength(1);
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      id: 1,
      createdStep: 1,
      remainingSteps: 30,
      fromHeightRatio: 0.1,
      toHeightRatio: 0.2,
    });
    // The player is to the right of the whole 20% box at this moment.
    expect(snapshot.player.hitbox.left).toBeGreaterThan(snapshot.snail.hitbox.right);
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      false,
    );

    for (let step = 2; step <= 10; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.snail.growthCount).toBe(1);
      expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(31 - step);
      expect(snapshot.player.x - snapshot.snail.x).toBeCloseTo(d, 9);
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    expect(snapshot.step).toBe(10);
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(21);

    session.step(); // step 11: second growth, 20% -> 30%
    snapshot = session.getSnapshot();
    const eventsAt11 = session.drainEvents();
    expect(eventTypes(eventsAt11)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowRefreshed',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.step).toBe(11);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.speed).toBe(8.0);
    expect(snapshot.snail.graceBands).toHaveLength(2);
    // Old band: 30 - 10 elapsed steps = 20 steps left at the exact step the new
    // band starts a fresh 30; later growth neither refreshed nor deleted it.
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      id: 1,
      createdStep: 1,
      remainingSteps: 20,
      expired: false,
    });
    expect(snapshot.snail.graceBands[1]).toMatchObject({
      id: 2,
      createdStep: 11,
      remainingSteps: 30,
      expired: false,
    });
    expect(snapshot.snail.graceBands[1]!.fromHeightRatio).toBeCloseTo(0.2, 12);
    expect(snapshot.snail.graceBands[1]!.toHeightRatio).toBeCloseTo(0.3, 12);
    // The player's box [d - 0.3, d + 0.3] lies inside the newer right-side band
    // only: clear of both the older band and the old 20% core.
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      false,
    );
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[1]!)).toBe(
      true,
    );

    for (let step = 12; step <= 30; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      const events = session.drainEvents();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(events.some((event) => event.type === 'caught')).toBe(false);
      expect(events.some((event) => event.type === 'growthGraceEnded')).toBe(false);
      expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(31 - step);
      expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(41 - step);
      expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
        false,
      );
      expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[1]!)).toBe(
        true,
      );
    }
    expect(snapshot.step).toBe(30);
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(1);
    expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(11);

    session.step(); // step 31 = first growth + 30: only band 1 expires
    snapshot = session.getSnapshot();
    const eventsAt31 = session.drainEvents();
    expect(eventTypes(eventsAt31)).toEqual(['growthGraceEnded']);
    expect(eventsAt31[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: false,
    });
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      remainingSteps: 0,
      expired: true,
    });
    expect(snapshot.snail.graceBands[1]).toMatchObject({
      remainingSteps: 10,
      expired: false,
    });
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[1]!)).toBe(
      true,
    );

    for (let step = 32; step <= 40; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(snapshot.snail.graceBands[0]!.expired).toBe(true);
      expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(41 - step);
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    expect(snapshot.step).toBe(40);
    expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(1);

    session.step(); // step 41 = second growth + 30: the still-overlapping player is caught
    const caught = session.getSnapshot();
    const caughtEvents = session.drainEvents();
    expect(eventTypes(caughtEvents)).toEqual(['growthGraceEnded', 'caught']);
    expect(caughtEvents[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 41,
      bandId: 2,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: true,
    });
    expect(caughtEvents[1]).toMatchObject({ type: 'caught', step: 41, score: 5 });
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBe(41);
    expect(caught.snail.growthCount).toBe(2);
    expect(caught.snail.graceBands[0]!.remainingSteps).toBe(0);
    expect(caught.snail.graceBands[1]).toMatchObject({
      remainingSteps: 0,
      expired: true,
    });
    expect(caught.score).toBe(Math.floor(caught.distance));
    expect(caught.score).toBe(5);

    const frozen = caught;
    for (let i = 0; i < 5; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
  });

  it('旧带到期不受新带保护：同时重叠两块带的玩家在原定第 30 步旧带到期时立即 caught，尽管新带还剩 10 步', () => {
    const playerSpeed = 8.0;
    const tierSnailSpeed = 11.5; // slowed speed 8.0 -> relative d stays 1.2 m
    const tier = tierWithSnailSpeed(tierSnailSpeed);
    const d = 1.2;
    const growthSnailX = playerSpeed * DT - d;
    const initialSnailX = growthSnailX - tier.snailSpeed * DT;
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('overlapping-bands', [
          slowItem('overlap-band1-item', 0),
          slowItemForStep('overlap-band2-item', 11, playerSpeed),
        ]),
      ],
      initialChaseDistance: 0 - initialSnailX,
    });

    session.step(); // step 1: first growth 10% -> 20%
    let snapshot = session.getSnapshot();
    expect(eventTypes(session.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.growthCount).toBe(1);
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      true,
    );

    for (let step = 2; step <= 10; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.snail.growthCount).toBe(1);
      expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
        true,
      );
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }

    session.step(); // step 11: second growth 20% -> 30%; both bands overlap the player
    snapshot = session.getSnapshot();
    const eventsAt11 = session.drainEvents();
    expect(eventTypes(eventsAt11)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowRefreshed',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.growthCount).toBe(2);
    expect(snapshot.snail.graceBands[0]).toMatchObject({ remainingSteps: 20, expired: false });
    expect(snapshot.snail.graceBands[1]).toMatchObject({ remainingSteps: 30, expired: false });
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      true,
    );
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[1]!)).toBe(
      true,
    );

    for (let step = 12; step <= 30; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(31 - step);
      expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(41 - step);
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    expect(snapshot.step).toBe(30);
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(1);
    expect(snapshot.snail.graceBands[1]!.remainingSteps).toBe(11);

    session.step(); // step 31: old band expires at its original time
    const caught = session.getSnapshot();
    const eventsAt31 = session.drainEvents();
    expect(eventTypes(eventsAt31)).toEqual(['growthGraceEnded', 'caught']);
    expect(eventsAt31[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      remainingSteps: 0,
      overlappedAtEnd: true,
    });
    expect(eventsAt31[1]).toMatchObject({ type: 'caught', step: 31, score: 4 });
    expect(caught.phase).toBe('caught');
    expect(caught.step).toBe(31);
    expect(caught.snail.growthCount).toBe(2);
    expect(caught.snail.graceBands[0]).toMatchObject({ remainingSteps: 0, expired: true });
    // The newer band's grace is still active; it simply does not cover the
    // older area that just became permanently lethal.
    expect(caught.snail.graceBands[1]).toMatchObject({ remainingSteps: 10, expired: false });
    expect(caught.score).toBe(4);
  });

  it('成长当步与旧核心接触立即 caught：同 tick 拾取/减速/成长都不能撤回，步内已得分保留并冻结', () => {
    const tier = gameData.tiers[0]!;
    const playerSpeed = 8.0;
    const initialDistance = 0.95;
    const growthSnailX = 0.51; // old core spans [-0.03, 1.05] at growth time
    const initialSnailX = growthSnailX - tier.snailSpeed * DT;
    const session = new GameSession({
      templateSequence: [
        templateWithItems('core-on-growth-step', [slowItem('core-growth-item', 0.9)]),
      ],
      initialDistance,
      initialChaseDistance: initialDistance - initialSnailX,
    });

    const before = session.getSnapshot();
    expect(before.phase).toBe('running');
    expect(before.player.hitbox.left).toBeCloseTo(0.65, 12);
    expect(before.snail.hitbox.right).toBeCloseTo(initialSnailX + 0.54, 12);
    expect(before.snail.hitbox.right).toBeGreaterThan(before.player.hitbox.left);

    session.step(); // step 1: the item is picked and the snail grows, but the old core already overlaps
    const caught = session.getSnapshot();
    const events = session.drainEvents();
    expect(eventTypes(events)).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
      'caught',
    ]);
    expect(events[5]).toMatchObject({ type: 'caught', step: 1, score: 1 });
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBe(1);
    expect(caught.distance).toBeCloseTo(initialDistance + playerSpeed / 60, 12);
    expect(caught.score).toBe(1);
    // The same-tick pickup, slow and growth are recorded in the snapshot, but
    // the old-core contact still ends the run and freezes the step's score.
    expect(caught.items[0]).toMatchObject({ id: 'core-growth-item', picked: true, pickedAtStep: 1 });
    expect(caught.snail.growthCount).toBe(1);
    expect(caught.snail.heightRatio).toBeCloseTo(0.2, 12);
    expect(caught.snail.slowRemainingSteps).toBe(90);
    expect(caught.snail.speed).toBe(3.5);
    expect(caught.snail.graceBands).toHaveLength(1);
    expect(caught.snail.graceBands[0]!.remainingSteps).toBe(30);

    const frozen = caught;
    session.pressJump();
    session.releaseJump();
    session.pressCrouch();
    for (let i = 0; i < 10; i += 1) {
      session.step();
    }
    expect(session.getSnapshot()).toEqual(frozen);
    expect(session.drainEvents()).toEqual([]);
    expect(session.getSnapshot().score).toBe(1);
    expect(session.getSnapshot().step).toBe(1);
  });

  it('到期步在运动期间仍受保护：步首与带重叠、步末已离开的玩家不再被追溯 caught，带到期后仍保持运行', () => {
    const playerSpeed = 8.0;
    const tierSnailSpeed = 11.0; // slowed speed 7.5; relative drift per step 0.5 / 60
    const slowSpeed = tierSnailSpeed - gameData.slowItem.speedReduction;
    const tier = tierWithSnailSpeed(tierSnailSpeed);
    const drift = (playerSpeed - slowSpeed) * DT;
    const fullRight = (9 * 0.2 * gameData.snail.widthToHeight) / 2; // 1.08 m after growth 1
    // At the end of step 30, the player's left edge is 4 mm inside the grown
    // right edge. During step 31 it exits by a bit more than 4 mm.
    const relativeLeftAtEnd30 = fullRight - 0.004;
    const relativeLeftAtEnd1 = relativeLeftAtEnd30 - 29 * drift;
    const growthSnailX = 0;
    const playerXAtEnd1 = growthSnailX + relativeLeftAtEnd1 + gameData.player.width / 2;
    const initialDistance = playerXAtEnd1 - playerSpeed * DT;
    const initialSnailX = growthSnailX - tierSnailSpeed * DT;
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('expiry-leave', [
          slowItem('expiry-leave-item', initialDistance - 0.1),
        ]),
      ],
      initialDistance,
      initialSpeed: playerSpeed,
      initialChaseDistance: initialDistance - initialSnailX,
    });

    session.step(); // step 1: pickup + growth 10% -> 20%, slowed to 7.5 m/s
    let snapshot = session.getSnapshot();
    expect(eventTypes(session.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.x).toBeCloseTo(growthSnailX, 9);
    expect(snapshot.snail.speed).toBeCloseTo(slowSpeed, 12);
    expect(snapshot.snail.speed).toBe(7.5);
    expect(snapshot.snail.slowRemainingSteps).toBe(90);
    expect(snapshot.snail.growthCount).toBe(1);
    expect(snapshot.player.hitbox.left).toBeCloseTo(relativeLeftAtEnd1, 9);
    expect(snapshot.player.hitbox.left).toBeGreaterThan(0.54);
    expect(snapshot.player.hitbox.left).toBeLessThan(fullRight);
    const band = snapshot.snail.graceBands[0]!;
    expect(band.remainingSteps).toBe(30);
    expect(bandOverlapsPlayer(snapshot.player.hitbox, band)).toBe(true);
    expect(snapshot.player.hitbox.left).toBeGreaterThan(
      snapshot.snail.x + (9 * 0.1 * gameData.snail.widthToHeight) / 2,
    );

    for (let step = 2; step <= 30; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      const events = session.drainEvents();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(events.some((event) => event.type === 'caught')).toBe(false);
      expect(events.some((event) => event.type === 'growthGraceEnded')).toBe(false);
      expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(31 - step);
      expect(snapshot.player.x - snapshot.snail.x).toBeCloseTo(
        relativeLeftAtEnd1 + gameData.player.width / 2 + (step - 1) * drift,
        9,
      );
    }
    // Step 30 end: still 1 grace step left and the player still overlaps by 4 mm.
    expect(snapshot.step).toBe(30);
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(1);
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      true,
    );
    expect(snapshot.snail.hitbox.right - snapshot.player.hitbox.left).toBeCloseTo(0.004, 6);

    session.step(); // step 31: protected while moving through the band, then exits at the step end
    snapshot = session.getSnapshot();
    const eventsAt31 = session.drainEvents();
    expect(eventTypes(eventsAt31)).toEqual(['growthGraceEnded']);
    expect(eventsAt31[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: false,
    });
    expect(snapshot.phase).toBe('running');
    expect(snapshot.endReason).toBeNull();
    expect(snapshot.step).toBe(31);
    expect(snapshot.player.hitbox.left).toBeGreaterThan(snapshot.snail.hitbox.right);
    expect(snapshot.player.hitbox.left - snapshot.snail.hitbox.right).toBeCloseTo(0.004333, 6);
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      remainingSteps: 0,
      expired: true,
    });
    expect(snapshot.snail.growthCount).toBe(1);
    expect(snapshot.snail.slowRemainingSteps).toBe(60);

    // The run keeps going after safely leaving the expiring band.
    session.step();
    expect(session.getSnapshot().phase).toBe('running');
    expect(session.getSnapshot().step).toBe(32);
    expect(session.drainEvents()).toEqual([]);
  });

  it('宽限到期并入永久致命部分：到期时已离开则安全，之后成长后的完整碰撞箱按正常闭 AABB 接触判定（蜗牛靠近立即 caught）', () => {
    const tier = tierWithSnailSpeed(3.5); // slowed speed 0 => stationary during slow
    const growthSnailCenter = -1.39; // full 20% box right edge = -0.31, 1 cm left of a grounded player at x = 0
    const initialSnailX = growthSnailCenter - tier.snailSpeed * DT;
    const session = new GameSession({
      tiers: [tier],
      templateSequence: [
        templateWithItems('expired-lethal-again', [slowItem('expired-lethal-item', 0)]),
      ],
      initialSpeed: 0,
      initialChaseDistance: 0 - initialSnailX,
    });

    session.step(); // step 1: pickup, slow to 0, growth 10% -> 20%: player is outside the new band
    let snapshot = session.getSnapshot();
    expect(eventTypes(session.drainEvents())).toEqual([
      'itemPicked',
      'itemAutoHit',
      'slowStarted',
      'snailGrew',
      'growthGraceStarted',
    ]);
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.x).toBeCloseTo(growthSnailCenter, 9);
    expect(snapshot.snail.speed).toBe(0);
    expect(snapshot.snail.growthCount).toBe(1);
    expect(snapshot.snail.hitbox.right).toBeCloseTo(-0.31, 9);
    expect(snapshot.player.hitbox.left).toBeCloseTo(-0.3, 12);
    expect(snapshot.player.hitbox.left - snapshot.snail.hitbox.right).toBeCloseTo(0.01, 9);
    expect(bandOverlapsPlayer(snapshot.player.hitbox, snapshot.snail.graceBands[0]!)).toBe(
      false,
    );
    expect(closedOverlap(snapshot.player.hitbox, snapshot.snail.hitbox)).toBe(false);

    for (let step = 2; step <= 30; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(snapshot.snail.x).toBeCloseTo(growthSnailCenter, 9);
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    expect(snapshot.step).toBe(30);
    expect(snapshot.snail.graceBands[0]!.remainingSteps).toBe(1);

    session.step(); // step 31: band expires while the player is 1 cm clear => safe
    snapshot = session.getSnapshot();
    const eventsAt31 = session.drainEvents();
    expect(eventTypes(eventsAt31)).toEqual(['growthGraceEnded']);
    expect(eventsAt31[0]).toMatchObject({
      type: 'growthGraceEnded',
      step: 31,
      bandId: 1,
      remainingSteps: 0,
      remainingSeconds: 0,
      overlappedAtEnd: false,
    });
    expect(snapshot.phase).toBe('running');
    expect(snapshot.snail.graceBands[0]).toMatchObject({
      remainingSteps: 0,
      expired: true,
    });
    expect(snapshot.snail.x).toBeCloseTo(growthSnailCenter, 9);
    expect(snapshot.player.hitbox.left - snapshot.snail.hitbox.right).toBeCloseTo(0.01, 9);

    // Steps 32..91: still running with snapshot.snail.speed 0 while slowed; at
    // step 91 the slow timer expires (movement of step 91 still uses 0 m/s).
    for (let step = 32; step <= 91; step += 1) {
      session.step();
      snapshot = session.getSnapshot();
      expect(snapshot.phase).toBe('running');
      expect(snapshot.step).toBe(step);
      expect(snapshot.snail.x).toBeCloseTo(growthSnailCenter, 9);
      expect(session.drainEvents().some((event) => event.type === 'caught')).toBe(false);
    }
    expect(snapshot.step).toBe(91);
    expect(snapshot.snail.slowRemainingSteps).toBe(0);
    expect(snapshot.snail.speed).toBe(3.5);
    expect(snapshot.snail.x).toBeCloseTo(growthSnailCenter, 9);

    // Step 92: now moving at 3.5 m/s, the full grown box reaches the player.
    // The contact is with the area added by growth, which expired at step 31;
    // the old 10% core is still far away, so this proves expired bands are lethal.
    session.step();
    const caught = session.getSnapshot();
    const eventsAt92 = session.drainEvents();
    expect(eventTypes(eventsAt92)).toEqual(['caught']);
    expect(eventsAt92[0]).toMatchObject({ type: 'caught', step: 92, score: 0 });
    expect(caught.phase).toBe('caught');
    expect(caught.endReason).toBe('caught');
    expect(caught.step).toBe(92);
    expect(caught.score).toBe(0);
    expect(caught.snail.growthCount).toBe(1);
    expect(caught.snail.speed).toBe(3.5);
    expect(caught.snail.x).toBeCloseTo(growthSnailCenter + 3.5 * DT, 9);
    expect(caught.snail.graceBands[0]!.expired).toBe(true);
    const oldCoreRight = caught.snail.x + (9 * 0.1 * gameData.snail.widthToHeight) / 2;
    expect(oldCoreRight).toBeLessThan(caught.player.hitbox.left - 0.1);
    expect(closedOverlap(caught.player.hitbox, caught.snail.hitbox)).toBe(true);
  });
});
