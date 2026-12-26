/**
 * The single art-resource boundary for the game. Every runtime picture is a
 * local PNG imported here; Vite emits and fingerprints each URL at build time.
 * Nothing here is fetched from the network while the game runs.
 *
 * Sources, authors and the two derived snail frames are recorded in
 * ART_CREDITS.md at the repository root.
 */
import backgroundUrl from './assets/bg_meadow.png';
import bushUrl from './assets/bush.png';
import chainUrl from './assets/chain.png';
import cloud1Url from './assets/cloud1.png';
import cloud2Url from './assets/cloud2.png';
import cloud3Url from './assets/cloud3.png';
import fireballUrl from './assets/fireball.png';
import grassFillUrl from './assets/grass_fill.png';
import grassLeftUrl from './assets/grass_left.png';
import grassMidUrl from './assets/grass_mid.png';
import grassRightUrl from './assets/grass_right.png';
import heroDuckUrl from './assets/hero_duck.png';
import heroHurtUrl from './assets/hero_hurt.png';
import heroJumpUrl from './assets/hero_jump.png';
import heroWalk01Url from './assets/hero_walk01.png';
import heroWalk02Url from './assets/hero_walk02.png';
import heroWalk03Url from './assets/hero_walk03.png';
import heroWalk04Url from './assets/hero_walk04.png';
import heroWalk05Url from './assets/hero_walk05.png';
import heroWalk06Url from './assets/hero_walk06.png';
import heroWalk07Url from './assets/hero_walk07.png';
import heroWalk08Url from './assets/hero_walk08.png';
import heroWalk09Url from './assets/hero_walk09.png';
import heroWalk10Url from './assets/hero_walk10.png';
import heroWalk11Url from './assets/hero_walk11.png';
import lavaFlowUrl from './assets/lava_flow.png';
import lavaTopUrl from './assets/lava_top.png';
import plantPurpleUrl from './assets/plant_purple.png';
import plantUrl from './assets/plant.png';
import shroomTallUrl from './assets/shroom_tall_red.png';
import shroomTinyUrl from './assets/shroom_tiny_red.png';
import snailWalkUrl from './assets/snail_walk.png';
import snailUrl from './assets/snail.png';
import snowballUrl from './assets/snowball_big.png';
import weightUrl from './assets/weight_chained.png';

/** key -> Vite-imported URL. Every drawable in the game goes through this table. */
export const artManifest = {
  background: backgroundUrl,
  cloud1: cloud1Url,
  cloud2: cloud2Url,
  cloud3: cloud3Url,
  grassMid: grassMidUrl,
  grassLeft: grassLeftUrl,
  grassRight: grassRightUrl,
  grassFill: grassFillUrl,
  lavaTop: lavaTopUrl,
  lavaFlow: lavaFlowUrl,
  chain: chainUrl,
  weight: weightUrl,
  shroomTall: shroomTallUrl,
  shroomTiny: shroomTinyUrl,
  heroWalk01: heroWalk01Url,
  heroWalk02: heroWalk02Url,
  heroWalk03: heroWalk03Url,
  heroWalk04: heroWalk04Url,
  heroWalk05: heroWalk05Url,
  heroWalk06: heroWalk06Url,
  heroWalk07: heroWalk07Url,
  heroWalk08: heroWalk08Url,
  heroWalk09: heroWalk09Url,
  heroWalk10: heroWalk10Url,
  heroWalk11: heroWalk11Url,
  heroJump: heroJumpUrl,
  heroDuck: heroDuckUrl,
  heroHurt: heroHurtUrl,
  snowball: snowballUrl,
  fireball: fireballUrl,
  plant: plantUrl,
  plantPurple: plantPurpleUrl,
  bush: bushUrl,
  snail: snailUrl,
  snailWalk: snailWalkUrl,
} as const;

export type ArtKey = keyof typeof artManifest;

/** The sequential walk loop, in playback order. */
export const HERO_WALK_FRAMES: readonly ArtKey[] = [
  'heroWalk01',
  'heroWalk02',
  'heroWalk03',
  'heroWalk04',
  'heroWalk05',
  'heroWalk06',
  'heroWalk07',
  'heroWalk08',
  'heroWalk09',
  'heroWalk10',
  'heroWalk11',
];

/**
 * Alpha-bounds (source pixels) for pictures whose PNG has transparent padding.
 * Drawing through these keeps the visible silhouette aligned with the snapshot
 * AABB instead of the padded image box (weight bottom, mushroom top, etc.).
 */
export interface ArtCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const ART_CONTENT_CROP: Readonly<Partial<Record<ArtKey, ArtCrop>>> = {
  chain: { x: 26, y: 0, width: 18, height: 69 },
  weight: { x: 2, y: 0, width: 66, height: 70 },
  shroomTall: { x: 12, y: 29, width: 44, height: 41 },
  shroomTiny: { x: 14, y: 40, width: 39, height: 30 },
  snowball: { x: 0, y: 0, width: 70, height: 69 },
  fireball: { x: 23, y: 23, width: 22, height: 24 },
  plant: { x: 19, y: 32, width: 32, height: 38 },
  plantPurple: { x: 8, y: 43, width: 54, height: 27 },
  bush: { x: 0, y: 0, width: 120, height: 60 },
  heroJump: { x: 0, y: 0, width: 67, height: 94 },
  heroDuck: { x: 0, y: 0, width: 69, height: 71 },
  heroHurt: { x: 0, y: 0, width: 69, height: 92 },
  heroWalk01: { x: 5, y: 1, width: 66, height: 92 },
  heroWalk02: { x: 6, y: 0, width: 66, height: 92 },
  heroWalk03: { x: 0, y: 0, width: 72, height: 92 },
  heroWalk04: { x: 0, y: 0, width: 71, height: 92 },
  heroWalk05: { x: 0, y: 2, width: 71, height: 92 },
  heroWalk06: { x: 0, y: 3, width: 70, height: 92 },
  heroWalk07: { x: 0, y: 4, width: 70, height: 92 },
  heroWalk08: { x: 3, y: 4, width: 67, height: 93 },
  heroWalk09: { x: 3, y: 4, width: 67, height: 93 },
  heroWalk10: { x: 4, y: 4, width: 66, height: 92 },
  heroWalk11: { x: 4, y: 2, width: 67, height: 93 },
};
