import { ART_CONTENT_CROP, HERO_WALK_FRAMES, getArt } from './art';
import type { ArtKey } from './art';
import { offscreenAtmosphereIntensity } from './atmosphere';
import { gameData } from './gameData';
import type { GameSnapshot, ItemSnapshot, ObstacleSnapshot } from './game/session';

/**
 * Canvas 2D presentation of the current public snapshot.
 *
 * The renderer only reads the snapshot and the preloaded art library. Every
 * character, obstacle, pickup, terrain tile, lava tile and backdrop is a local
 * PNG from src/art; code only paints light, shadow, particles and feedback
 * lines around those pictures. Nothing here writes back to the simulation.
 */

const TAU = Math.PI * 2;

/** Metres of soil shown below the gameplay line y = 0. */
const GROUND_DEPTH = 1.25;
/** Metres covered by one Kenney terrain tile (70 px source). */
const TILE = 1.0;
/** Metres per vertical chain link in the hanging-weight obstacle. */
const CHAIN_LINK = 0.8;

/** Fixed air-jump flight time derived from its launch speed and gravity. */
const DOUBLE_JUMP_AIR_TIME_SECONDS =
  (2 * gameData.jump.doubleJumpSpeed) / gameData.jump.gravity;

// ---------------------------------------------------------------- primitives

function hash01(seed: number): number {
  let x = Math.imul(seed ^ (seed >>> 15), 2246822519);
  x = Math.imul(x ^ (x >>> 13), 3266489907);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}

/** Soft four-point sparkle used only as a light accent. */
function sparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color = 'rgba(255,255,255,0.92)',
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const reach = i % 2 === 0 ? radius : radius * 0.28;
    const px = Math.cos(angle) * reach;
    const py = Math.sin(angle) * reach;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

interface SpriteOptions {
  readonly flipX?: boolean;
}

/**
 * Draws an upright picture bottom-anchored at (centerX, bottomY) in the y-up
 * world. When the manifest has alpha-bounds for the key, only those bounds are
 * mapped to the requested rectangle, so the visible silhouette (not the PNG's
 * transparent padding) is what lines up with the snapshot geometry.
 */
function drawSpriteBottom(
  ctx: CanvasRenderingContext2D,
  key: ArtKey,
  centerX: number,
  bottomY: number,
  width: number,
  height: number,
  options: SpriteOptions = {},
): void {
  const image = getArt()[key];
  const crop = ART_CONTENT_CROP[key];
  const sx = crop?.x ?? 0;
  const sy = crop?.y ?? 0;
  const sw = crop?.width ?? image.naturalWidth;
  const sh = crop?.height ?? image.naturalHeight;
  ctx.save();
  ctx.translate(centerX, bottomY);
  if (options.flipX === true) {
    ctx.scale(-1, 1);
  }
  ctx.translate(-width / 2, height);
  ctx.scale(1, -1);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  ctx.restore();
}

/** Draws an upright tile with its top-left at (x, topY) in the y-up world. */
function drawTile(
  ctx: CanvasRenderingContext2D,
  key: ArtKey,
  x: number,
  topY: number,
  width: number,
  height: number,
): void {
  const image = getArt()[key];
  ctx.save();
  // Crisp pixel-grid tiles: nearest sampling keeps the 70 px tile edges
  // seamless at fractional screen scales (bilinear clamps at each tile edge).
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x, topY);
  ctx.scale(1, -1);
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();
}

const tilePatterns = new Map<ArtKey, CanvasPattern>();

/**
 * Repeating pattern for a terrain tile. Filling whole rows with a pattern
 * (instead of stamping 70 px images one by one) keeps the repeat continuous
 * across tile edges at any fractional screen scale, so no seam or hairline
 * appears on the soil rows.
 */
function tilePattern(ctx: CanvasRenderingContext2D, key: ArtKey): CanvasPattern {
  const cached = tilePatterns.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const pattern = ctx.createPattern(getArt()[key], 'repeat');
  if (pattern === null) {
    throw new Error(`Unable to create terrain pattern for ${key}`);
  }
  tilePatterns.set(key, pattern);
  return pattern;
}

/** Fills a horizontal band [left,right] with world-aligned repeating tile art. */
function fillTileRow(
  ctx: CanvasRenderingContext2D,
  key: ArtKey,
  left: number,
  right: number,
  topY: number,
  cameraX: number,
): void {
  const image = getArt()[key];
  const pattern = tilePattern(ctx, key);
  const sx = TILE / image.naturalWidth;
  const sy = TILE / image.naturalHeight;
  const phase = wrap(-cameraX, TILE);
  pattern.setTransform(new DOMMatrix([sx, 0, 0, -sy, phase, topY]));
  ctx.fillStyle = pattern;
  ctx.fillRect(left, topY - TILE, right - left, TILE);
}

/** Draws a picture rotated around its centre in world space. */
function drawSpriteCentered(
  ctx: CanvasRenderingContext2D,
  key: ArtKey,
  centerX: number,
  centerY: number,
  height: number,
  rotation = 0,
): void {
  const image = getArt()[key];
  const crop = ART_CONTENT_CROP[key];
  const aspect =
    crop !== undefined ? crop.width / crop.height : image.naturalWidth / image.naturalHeight;
  const width = height * aspect;
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(rotation);
  drawSpriteBottom(ctx, key, 0, -height / 2, width, height);
  ctx.restore();
}

/** Width / height of the visible (cropped) picture. */
function artAspect(key: ArtKey): number {
  const crop = ART_CONTENT_CROP[key];
  if (crop !== undefined) {
    return crop.width / crop.height;
  }
  const image = getArt()[key];
  return image.naturalWidth / image.naturalHeight;
}

/**
 * World-space rectangle currently visible through the canvas clip, in metres
 * with y pointing up. Height-limited frames (16:9 and wider) expose the full
 * 10.25 m height with any width beyond 16 m as extra meadow at the sides;
 * width-limited (narrow/tall) frames expose the full 16 m and extra sky or
 * backdrop above and below the logical field.
 */
interface ViewBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

// ---------------------------------------------------------------- entry point

export function drawGame(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const { width, height } = ctx.canvas;
  if (width <= 0 || height <= 0) {
    return;
  }

  const world = gameData.world;
  // Throws with a clear message if the host ignored the preload contract;
  // it never silently paints an empty frame.
  getArt();

  // The logical field stays 16 m x 9 m and is never cropped: GROUND_DEPTH more
  // metres of soil are shown below y = 0 by zooming the whole view uniformly.
  const viewHeight = world.height + GROUND_DEPTH;
  const scale = Math.min(width / world.width, height / viewHeight);
  const left = (width - world.width * scale) / 2;
  const top = (height - viewHeight * scale) / 2;
  const groundScreenY = top + world.height * scale;
  // World-space x range actually visible on the canvas. The 16 m field always
  // fits horizontally; wider frames reveal extra meadow on both sides.
  const viewMinX = -left / scale;
  const viewMaxX = viewMinX + width / scale;
  const view: ViewBounds = {
    minX: viewMinX,
    maxX: viewMaxX,
    minY: (groundScreenY - height) / scale,
    maxY: groundScreenY / scale,
  };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#c8edf6';
  ctx.fillRect(0, 0, width, height);

  drawBackdrop(ctx, snapshot.cameraX, snapshot.step, width, height, groundScreenY, scale);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  // Logical metres with y pointing up. View x = world x - cameraX.
  ctx.setTransform(scale, 0, 0, -scale, left, top + world.height * scale);

  drawGround(ctx, snapshot, viewMinX, viewMaxX);
  drawPitLight(ctx, snapshot);
  drawGroundDecor(ctx, snapshot, viewMinX, viewMaxX);
  drawObstacles(ctx, snapshot);
  drawItems(ctx, snapshot);
  drawSnailCatchUpRush(ctx, snapshot);
  drawSnail(ctx, snapshot);
  drawGraceBands(ctx, snapshot);
  drawSnailSlowAura(ctx, snapshot);
  drawSnailKnockbackImpact(ctx, snapshot);
  drawRunner(ctx, snapshot);
  drawAutoThrows(ctx, snapshot);
  drawRecoveryFeedback(ctx, snapshot);
  drawOffscreenPressure(ctx, snapshot, view);
  drawCaughtAtmosphere(ctx, snapshot, view);

  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------------------------------------------------------------- backdrop

/**
 * Sunny meadow sky. The real Kenney backdrop plate is cover-fitted so its
 * painted horizon lands on the gameplay ground line; the plate sways on a
 * low-speed parallax and real cloud sprites drift across the upper sky.
 */
function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  step: number,
  width: number,
  height: number,
  groundScreenY: number,
  scale: number,
): void {
  const art = getArt();
  const plate = art.background;
  const horizonSrc = plate.naturalHeight * 0.625;
  const belowSrc = plate.naturalHeight - horizonSrc;
  // Extra width headroom lets the plate sway without ever exposing a side.
  const plateScale = Math.max(
    (width * 1.12) / plate.naturalWidth,
    groundScreenY / (horizonSrc * 0.97),
    (height - groundScreenY) / (belowSrc * 0.97),
  );
  const plateW = plate.naturalWidth * plateScale;
  const sway = -Math.sin(cameraX * 0.045) * width * 0.035;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    plate,
    (width - plateW) / 2 + sway,
    groundScreenY - horizonSrc * plateScale,
    plateW,
    plate.naturalHeight * plateScale,
  );
  ctx.restore();

  // Warm morning sun in the upper-left and a thin honey haze over the horizon.
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const reach = Math.max(width, height) * 0.62;
  const sun = ctx.createRadialGradient(
    width * 0.1,
    height * 0.04,
    0,
    width * 0.1,
    height * 0.04,
    reach,
  );
  sun.addColorStop(0, 'rgba(255,250,214,0.46)');
  sun.addColorStop(0.32, 'rgba(255,241,184,0.16)');
  sun.addColorStop(0.68, 'rgba(255,232,164,0.04)');
  sun.addColorStop(1, 'rgba(255,228,150,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, width, height);

  const hazeTop = groundScreenY - Math.max(60, height * 0.22);
  const haze = ctx.createLinearGradient(0, hazeTop, 0, groundScreenY);
  haze.addColorStop(0, 'rgba(255,249,224,0)');
  haze.addColorStop(1, 'rgba(255,249,224,0.15)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, hazeTop, width, Math.max(0, groundScreenY - hazeTop));
  ctx.restore();

  // Real cloud PNGs drift slowly left with camera progress and wrap around.
  const clouds = [
    { key: 'cloud1', x: 0.1, y: 0.07, w: 0.16, speed: 0.55, alpha: 0.92 },
    { key: 'cloud2', x: 0.56, y: 0.03, w: 0.18, speed: 0.4, alpha: 0.88 },
    { key: 'cloud3', x: 0.82, y: 0.17, w: 0.13, speed: 0.7, alpha: 0.82 },
    { key: 'cloud1', x: 0.36, y: 0.2, w: 0.11, speed: 0.85, alpha: 0.62 },
  ] as const;
  ctx.save();
  for (const cloud of clouds) {
    const image = art[cloud.key];
    const cloudW = width * cloud.w;
    const cloudH = cloudW * (image.naturalHeight / image.naturalWidth);
    const span = width + cloudW;
    const shift = cameraX * scale * 0.04 * cloud.speed + step * 0.012 * cloud.speed;
    const cloudX = wrap(cloud.x * span - shift, span) - cloudW;
    const cloudY = Math.max(
      height * 0.012,
      Math.min(height * cloud.y, groundScreenY - cloudH - height * 0.03),
    );
    ctx.globalAlpha = cloud.alpha;
    ctx.drawImage(image, cloudX, cloudY, cloudW, cloudH);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- ground

interface GroundSpan {
  readonly start: number;
  readonly end: number;
}

function groundSpans(
  pits: readonly Extract<ObstacleSnapshot, { kind: 'pit' }>[],
  cameraX: number,
  viewMin: number,
  viewMax: number,
): GroundSpan[] {
  const spans: GroundSpan[] = [];
  let cursor = viewMin;
  const gaps = pits
    .map((pit) => ({ left: pit.left - cameraX, right: pit.right - cameraX }))
    .filter((gap) => gap.right > viewMin && gap.left < viewMax)
    .sort((a, b) => a.left - b.left);
  for (const gap of gaps) {
    const left = Math.max(viewMin, gap.left);
    const right = Math.min(viewMax, gap.right);
    if (right <= cursor) {
      continue;
    }
    if (left > cursor) {
      spans.push({ start: cursor, end: left });
    }
    cursor = Math.max(cursor, right);
  }
  if (cursor < viewMax) {
    spans.push({ start: cursor, end: viewMax });
  }
  return spans;
}

function drawGround(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  viewMinX: number,
  viewMaxX: number,
): void {
  const { cameraX, obstacles, step } = snapshot;
  const pits = obstacles.filter(
    (obstacle): obstacle is Extract<ObstacleSnapshot, { kind: 'pit' }> =>
      obstacle.kind === 'pit',
  );
  const spans = groundSpans(pits, cameraX, viewMinX, viewMaxX);

  for (const span of spans) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(span.start, -GROUND_DEPTH, span.end - span.start, GROUND_DEPTH);
    ctx.clip();

    // Soil rows under the grassy top row. The pattern is phase-locked to the
    // world grid, so it scrolls with the camera instead of shimmering.
    for (let topY = -TILE; topY > -GROUND_DEPTH; topY -= TILE) {
      fillTileRow(ctx, 'grassFill', span.start, span.end, topY, cameraX);
    }

    fillTileRow(ctx, 'grassMid', span.start, span.end, 0, cameraX);

    // A rounded Kenney edge tile finishes every real cliff lip. Viewport
    // edges are not cliffs, so only edges that fall inside the view get one.
    if (span.start > viewMinX + 0.0001) {
      drawTile(ctx, 'grassLeft', span.start, 0, TILE, TILE);
    }
    if (span.end < viewMaxX - 0.0001) {
      drawTile(ctx, 'grassRight', span.end - TILE, 0, TILE, TILE);
    }
    ctx.restore();
  }

  for (const pit of pits) {
    drawPit(ctx, pit, cameraX, step);
  }
}

/** Small decorative PNG tufts placed on safe ground, tied to world positions. */
function drawGroundDecor(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  viewMinX: number,
  viewMaxX: number,
): void {
  const { cameraX, obstacles, items } = snapshot;
  const cell = 1.15;
  const first = Math.floor((cameraX + viewMinX) / cell) - 1;
  const last = Math.ceil((cameraX + viewMaxX) / cell) + 1;
  for (let index = first; index <= last; index += 1) {
    const pick = hash01(index * 2654435761 + 97);
    if (pick < 0.42) {
      continue;
    }
    const worldX = index * cell + (hash01(index * 7919 + 13) - 0.5) * 0.5;
    const viewX = worldX - cameraX;
    if (viewX < viewMinX - 0.6 || viewX > viewMaxX + 0.6) {
      continue;
    }
    let blocked = false;
    for (const obstacle of obstacles) {
      if (worldX > obstacle.left - 0.55 && worldX < obstacle.right + 0.55) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (const item of items) {
        if (worldX > item.left - 0.4 && worldX < item.right + 0.4) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) {
      continue;
    }
    const kind = hash01(index * 15485863 + 5);
    const flip = hash01(index * 31 + 3) > 0.5;
    if (kind < 0.5) {
      drawSpriteBottom(ctx, 'plant', viewX, 0.01, 0.34, 0.4, { flipX: flip });
    } else if (kind < 0.8) {
      drawSpriteBottom(ctx, 'bush', viewX, 0.01, 0.68, 0.34);
    } else {
      drawSpriteBottom(ctx, 'plantPurple', viewX, 0.01, 0.44, 0.22, { flipX: flip });
    }
  }
}

// ---------------------------------------------------------------- pit + lava

function drawPit(
  ctx: CanvasRenderingContext2D,
  pit: Extract<ObstacleSnapshot, { kind: 'pit' }>,
  cameraX: number,
  step: number,
): void {
  const left = pit.left - cameraX;
  const right = pit.right - cameraX;
  const width = right - left;
  ctx.save();
  // The opening is exactly the logical gap [left, right]: no warning stripe,
  // lip block or lava tile is allowed to narrow or widen the visible gap.
  ctx.beginPath();
  ctx.rect(left, -GROUND_DEPTH, width, GROUND_DEPTH);
  ctx.clip();

  // Warm cavity: honey-red at the rim, glowing orange toward the lava. It is
  // deliberately never a purple-black abyss.
  const cavity = ctx.createLinearGradient(0, 0, 0, -GROUND_DEPTH);
  cavity.addColorStop(0, '#7a2a18');
  cavity.addColorStop(0.3, '#b34318');
  cavity.addColorStop(0.62, '#f07a20');
  cavity.addColorStop(0.86, '#ffb63a');
  cavity.addColorStop(1, '#ffe07a');
  ctx.fillStyle = cavity;
  ctx.fillRect(left, -GROUND_DEPTH, width, GROUND_DEPTH);

  // Warm bounce light pooling at the bottom of the crack.
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const bounce = ctx.createRadialGradient(
    (left + right) / 2,
    -0.95,
    0.05,
    (left + right) / 2,
    -0.95,
    Math.max(1.4, width * 0.62),
  );
  bounce.addColorStop(0, 'rgba(255,224,120,0.78)');
  bounce.addColorStop(0.45, 'rgba(255,154,52,0.34)');
  bounce.addColorStop(1, 'rgba(255,120,30,0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(left, -GROUND_DEPTH, width, GROUND_DEPTH);
  ctx.restore();

  // Inner side walls catch less light, which gives the pit its depth while
  // staying in the warm red-brown family.
  const leftWall = ctx.createLinearGradient(left, 0, left + 0.34, 0);
  leftWall.addColorStop(0, 'rgba(72,22,12,0.62)');
  leftWall.addColorStop(1, 'rgba(72,22,12,0)');
  ctx.fillStyle = leftWall;
  ctx.fillRect(left, -GROUND_DEPTH, 0.34, GROUND_DEPTH);
  const rightWall = ctx.createLinearGradient(right, 0, right - 0.34, 0);
  rightWall.addColorStop(0, 'rgba(72,22,12,0.62)');
  rightWall.addColorStop(1, 'rgba(72,22,12,0)');
  ctx.fillStyle = rightWall;
  ctx.fillRect(right - 0.34, -GROUND_DEPTH, 0.34, GROUND_DEPTH);

  // Animated-looking lava from two real Kenney tiles: a flat bright flow sheet
  // behind, then wave-topped lava in front. Both only slide by a few pixels.
  const bob = Math.sin(step * 0.07) * 0.025;
  const slide = Math.sin(step * 0.045 + 1.3) * 0.07;
  const flowTop = -0.7 + bob * 0.5;
  for (let x = left - TILE + slide * 0.5; x < right; x += TILE) {
    drawTile(ctx, 'lavaFlow', x, flowTop, TILE, TILE);
  }
  const topY = -0.24 + bob;
  for (let x = left - TILE + slide; x < right; x += TILE) {
    drawTile(ctx, 'lavaTop', x, topY, TILE, TILE);
  }

  // Hot surface sheen so the lava reads as the brightest part of the frame.
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const sheen = ctx.createLinearGradient(0, -0.62, 0, -GROUND_DEPTH);
  sheen.addColorStop(0, 'rgba(255,236,150,0.34)');
  sheen.addColorStop(0.5, 'rgba(255,180,60,0.12)');
  sheen.addColorStop(1, 'rgba(255,140,30,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(left, -GROUND_DEPTH, width, GROUND_DEPTH - 0.62);
  ctx.restore();

  // Embers and sparks rise from the lava, deterministic in step and pit x.
  const seedBase = Math.round(pit.left * 97);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let index = 0; index < 14; index += 1) {
    const h1 = hash01(seedBase + index * 1013 + 7);
    const h2 = hash01(index * 7919 + seedBase * 3 + 11);
    const rise = wrap(step * 0.012 + h1 * 1.7 + index * 0.21, 1);
    const ex =
      left + (0.06 + h2 * 0.88) * width + Math.sin(step * 0.05 + index * 1.3) * 0.04;
    const ey = -0.58 + rise * 0.56;
    const alpha = (1 - rise) * 0.9;
    const radius = 0.018 + 0.022 * h2;
    if (index % 3 === 0) {
      const flare = ctx.createRadialGradient(ex, ey, 0, ex, ey, radius * 4.2);
      flare.addColorStop(0, `rgba(255,236,150,${(alpha * 0.7).toFixed(3)})`);
      flare.addColorStop(1, 'rgba(255,160,50,0)');
      ctx.fillStyle = flare;
      ctx.beginPath();
      ctx.arc(ex, ey, radius * 4.2, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(255,244,190,${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, ey, radius, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // A few warm glints just under the grassy lips.
  sparkle(ctx, left + 0.12, -0.16, 0.075, 'rgba(255,232,160,0.85)');
  sparkle(ctx, right - 0.16, -0.24, 0.06, 'rgba(255,232,160,0.78)');
  sparkle(ctx, left + 0.28, -0.38, 0.045, 'rgba(255,246,205,0.7)');

  ctx.restore();
}

/** Additive orange bounce that licks the grass lips around every visible pit. */
function drawPitLight(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const worldWidth = gameData.world.width;
  for (const obstacle of snapshot.obstacles) {
    if (obstacle.kind !== 'pit') {
      continue;
    }
    const left = obstacle.left - snapshot.cameraX;
    const right = obstacle.right - snapshot.cameraX;
    if (right < -2 || left > worldWidth + 2) {
      continue;
    }
    const cx = (left + right) / 2;
    const radius = Math.max(1.8, (right - left) * 0.62);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.translate(cx, -0.35);
    ctx.scale(1, 0.5);
    const glow = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius);
    glow.addColorStop(0, 'rgba(255,214,110,0.42)');
    glow.addColorStop(0.42, 'rgba(255,158,58,0.24)');
    glow.addColorStop(0.74, 'rgba(255,132,40,0.08)');
    glow.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- obstacles

function drawObstacles(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const worldWidth = gameData.world.width;
  const margin = 1.0;
  for (const obstacle of snapshot.obstacles) {
    if (obstacle.kind === 'pit') {
      continue;
    }
    const viewLeft = obstacle.left - snapshot.cameraX;
    const viewRight = obstacle.right - snapshot.cameraX;
    if (viewRight < -margin || viewLeft > worldWidth + margin) {
      continue;
    }
    if (obstacle.kind === 'low') {
      drawLowObstacle(ctx, obstacle, viewLeft);
    } else {
      drawHighObstacle(ctx, obstacle, viewLeft);
    }
  }
}

/**
 * A low obstacle member is a dense red-mushroom thicket filling its closed
 * collision box. Two overlapping sprites per 1.2 m member cover the full width
 * and reach just under the 0.8 m top without ever painting a taller silhouette.
 */
function drawLowObstacle(
  ctx: CanvasRenderingContext2D,
  obstacle: Extract<ObstacleSnapshot, { kind: 'low' }>,
  viewLeft: number,
): void {
  const { width, height } = obstacle;
  const mirror = hash01(Math.round(obstacle.left * 1000) + 911) > 0.5;
  const tallH = Math.min(height * 0.99, width * 0.74 / artAspect('shroomTall'));
  const tallW = tallH * artAspect('shroomTall');
  const tinyH = Math.min(height * 0.68, width * 0.62 / artAspect('shroomTiny'));
  const tinyW = tinyH * artAspect('shroomTiny');

  // Soft mossy contact shade glues the thicket to the ground line.
  ctx.save();
  ctx.fillStyle = 'rgba(24, 76, 38, 0.26)';
  ctx.beginPath();
  ctx.ellipse(viewLeft + width / 2, 0.025, width * 0.58, 0.075, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  const tallCenter = mirror
    ? viewLeft + width - width * 0.015 - tallW / 2
    : viewLeft + width * 0.015 + tallW / 2;
  const tinyCenter = mirror
    ? viewLeft + width * 0.012 + tinyW / 2
    : viewLeft + width - width * 0.012 - tinyW / 2;
  drawSpriteBottom(ctx, 'shroomTall', tallCenter, 0.005, tallW, tallH, { flipX: mirror });
  drawSpriteBottom(ctx, 'shroomTiny', tinyCenter, 0.012, tinyW, tinyH);
}

/**
 * A high obstacle member hangs a real iron chain from the world top and a
 * heavy chained weight at the bottom, with the weight's visible bottom pixel
 * row placed exactly on obstacle.bottom (the crouch clearance line).
 */
function drawHighObstacle(
  ctx: CanvasRenderingContext2D,
  obstacle: Extract<ObstacleSnapshot, { kind: 'high' }>,
  viewLeft: number,
): void {
  const { width, bottom } = obstacle;
  const top = Math.min(gameData.world.height + CHAIN_LINK, obstacle.top);
  if (!(top > bottom)) {
    return;
  }
  const centerX = viewLeft + width / 2;

  // Soft contact shadow below the hanging weight and a warm halo behind it.
  ctx.save();
  ctx.fillStyle = 'rgba(22, 78, 44, 0.14)';
  ctx.beginPath();
  ctx.ellipse(centerX, 0.02, width * 0.5, 0.06, 0, 0, TAU);
  ctx.fill();
  const haloY = bottom + width * 0.5;
  const haloRadius = width * 1.9;
  const halo = ctx.createRadialGradient(centerX, haloY, width * 0.12, centerX, haloY, haloRadius);
  halo.addColorStop(0, 'rgba(255,210,132,0.26)');
  halo.addColorStop(0.5, 'rgba(255,186,106,0.11)');
  halo.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(centerX, haloY, haloRadius, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Chain links: alpha-trimmed 18x69 px link repeated from the top downward.
  const chainH = CHAIN_LINK;
  const chainW = chainH * artAspect('chain');
  const weightW = width * 0.98;
  const weightH = weightW / artAspect('weight');
  let chainTop = top;
  while (chainTop > bottom + weightH * 0.28) {
    const tileBottom = Math.max(bottom + weightH * 0.28, chainTop - chainH);
    drawSpriteBottom(ctx, 'chain', centerX, tileBottom, chainW, chainTop - tileBottom);
    chainTop = tileBottom;
  }

  drawSpriteBottom(ctx, 'weight', centerX, bottom, weightW, weightH);
}

// ---------------------------------------------------------------- pickups

/** Track pickups currently available; picked ones vanish from the track immediately. */
function drawItems(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const worldWidth = gameData.world.width;
  for (const item of snapshot.items) {
    if (item.picked) {
      continue;
    }
    const viewLeft = item.left - snapshot.cameraX;
    if (item.right - snapshot.cameraX < -0.5 || viewLeft > worldWidth + 0.5) {
      continue;
    }
    switch (item.kind) {
      case 'slow':
        drawSlowItem(ctx, item, viewLeft, snapshot.step);
        break;
      case 'knockback':
        drawKnockbackItem(ctx, item, viewLeft, snapshot.step);
        break;
      default: {
        const exhaustive: never = item.kind;
        void exhaustive;
        break;
      }
    }
  }
}

/** Icy blue slow pickup: the real snowBallBig sprite over a breathing blue halo. */
function drawSlowItem(
  ctx: CanvasRenderingContext2D,
  item: ItemSnapshot,
  viewLeft: number,
  step: number,
): void {
  const cx = viewLeft + item.width / 2;
  const cy = item.bottom + item.height / 2;
  const box = Math.min(item.width, item.height);
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.12);
  const bob = Math.sin(step * 0.09) * 0.03;
  const haloRadius = box * (1.42 + pulse * 0.14);

  ctx.save();
  ctx.translate(cx, cy);

  // Cold breathing halo keeps the pale snow sprite legible on the bright sky.
  const halo = ctx.createRadialGradient(0, 0, box * 0.06, 0, 0, haloRadius);
  halo.addColorStop(0, `rgba(92, 196, 255, ${(0.7 + pulse * 0.14).toFixed(3)})`);
  halo.addColorStop(0.42, 'rgba(54, 150, 245, 0.3)');
  halo.addColorStop(0.75, 'rgba(40, 120, 230, 0.1)');
  halo.addColorStop(1, 'rgba(40, 110, 220, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, TAU);
  ctx.fill();

  // Soft icy-blue core behind the snowball PNG, then the real sprite itself.
  const core = ctx.createRadialGradient(-box * 0.06, box * 0.05, box * 0.03, 0, 0, box * 0.43);
  core.addColorStop(0, 'rgba(214, 246, 255, 0.96)');
  core.addColorStop(0.62, 'rgba(92, 190, 244, 0.92)');
  core.addColorStop(1, 'rgba(26, 112, 190, 0.86)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, box * 0.41, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(235, 252, 255, 0.82)';
  ctx.lineWidth = 0.026;
  ctx.stroke();

  // Dashed frost ring around the icon.
  ctx.save();
  ctx.strokeStyle = `rgba(240, 253, 255, ${(0.55 + pulse * 0.25).toFixed(3)})`;
  ctx.lineWidth = 0.024;
  ctx.setLineDash([0.055, 0.085]);
  ctx.lineDashOffset = -step * 0.02;
  ctx.beginPath();
  ctx.arc(0, 0, box * 0.56, 0, TAU);
  ctx.stroke();
  ctx.restore();

  drawSpriteCentered(ctx, 'snowball', 0, bob, box * 0.8, Math.sin(step * 0.055) * 0.15);

  sparkle(ctx, -box * 0.62, -box * 0.52, 0.075, 'rgba(236, 252, 255, 0.95)');
  sparkle(ctx, box * 0.66, -box * 0.37, 0.052, 'rgba(236, 252, 255, 0.9)');
  sparkle(ctx, box * 0.5, box * 0.59, 0.04, 'rgba(220, 248, 255, 0.82)');
  ctx.restore();
}

/** Fiery orange knockback pickup: the real fireball sprite over a warm halo. */
function drawKnockbackItem(
  ctx: CanvasRenderingContext2D,
  item: ItemSnapshot,
  viewLeft: number,
  step: number,
): void {
  const cx = viewLeft + item.width / 2;
  const cy = item.bottom + item.height / 2;
  const box = Math.min(item.width, item.height);
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.16 + 1.2);
  const bob = Math.sin(step * 0.1 + 0.8) * 0.03;
  const haloRadius = box * (1.42 + pulse * 0.16);

  ctx.save();
  ctx.translate(cx, cy);

  const halo = ctx.createRadialGradient(0, 0, box * 0.06, 0, 0, haloRadius);
  halo.addColorStop(0, `rgba(255, 178, 74, ${(0.7 + pulse * 0.15).toFixed(3)})`);
  halo.addColorStop(0.42, 'rgba(255, 116, 42, 0.32)');
  halo.addColorStop(0.75, 'rgba(225, 78, 28, 0.1)');
  halo.addColorStop(1, 'rgba(215, 70, 24, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, TAU);
  ctx.fill();

  // Deeper orange-red core lets the fireball PNG separate from the pale sky.
  const core = ctx.createRadialGradient(-box * 0.06, box * 0.05, box * 0.03, 0, 0, box * 0.43);
  core.addColorStop(0, 'rgba(255, 205, 112, 0.98)');
  core.addColorStop(0.55, 'rgba(255, 118, 38, 0.95)');
  core.addColorStop(1, 'rgba(186, 46, 20, 0.9)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, box * 0.41, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 238, 190, 0.86)';
  ctx.lineWidth = 0.026;
  ctx.stroke();

  drawSpriteCentered(ctx, 'fireball', 0, bob, box * 0.84, Math.sin(step * 0.075 + 0.6) * 0.14);

  sparkle(ctx, -box * 0.62, -box * 0.5, 0.07, 'rgba(255, 246, 206, 0.96)');
  sparkle(ctx, box * 0.62, -box * 0.36, 0.05, 'rgba(255, 232, 170, 0.92)');
  sparkle(ctx, box * 0.52, box * 0.56, 0.04, 'rgba(255, 224, 160, 0.86)');
  ctx.restore();
}

// ---------------------------------------------------------------- runner

function drawRunner(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const { player } = snapshot;
  const viewX = player.x - snapshot.cameraX;
  const footY = player.y;
  const airborne = player.airborne;
  const doubleJump = player.jumpType === 'double';
  // Snapshot-only clock for the fixed air jump: v = v0 - g * age.
  const doubleJumpAge = doubleJump
    ? (gameData.jump.doubleJumpSpeed - player.verticalSpeed) / gameData.jump.gravity
    : 0;

  // Soft contact shadow stays on the ground and tightens while the runner is in the air.
  const lift = Math.max(0, footY);
  const shadowScale = Math.max(0.35, 1 - lift * 0.16);
  ctx.save();
  ctx.fillStyle = `rgba(22, 74, 46, ${(0.34 * shadowScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(viewX + 0.02, 0.028, 0.36 * shadowScale, 0.058 * shadowScale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (airborne) {
    drawJumpArc(ctx, snapshot, viewX);
  }

  ctx.save();
  ctx.translate(viewX, footY);

  if (doubleJump) {
    // Mint burst and a fast full twirl: only the fixed double jump shows this.
    drawDoubleJumpBurst(ctx, snapshot.step, doubleJumpAge);
    if (!player.crouching) {
      const twirl =
        Math.min(1, Math.max(0, doubleJumpAge / DOUBLE_JUMP_AIR_TIME_SECONDS)) * TAU;
      ctx.translate(0, 0.5);
      ctx.rotate(twirl);
      ctx.translate(0, -0.5);
    }
  }

  if (player.jumpDriveActive) {
    drawHoldDrive(ctx, snapshot);
  }

  if (player.crouching) {
    // Kenney's dedicated duck pose; the visual height follows the tightened box.
    const crouchHeight =
      0.54 * (player.hitbox.height / gameData.player.crouchingHeight);
    drawSpriteBottom(ctx, 'heroDuck', 0, 0, crouchHeight * artAspect('heroDuck'), crouchHeight);
    ctx.restore();
    return;
  }

  if (player.recovering && !airborne) {
    // Hurt face for ordinary recovery, faster complete-stall shake for the
    // full-stall variant; both stay bottom-anchored to the same foot line.
    const fullStall = player.fullStallUsedThisRecovery;
    const shake = Math.sin(snapshot.step * (fullStall ? 1.65 : 0.9));
    ctx.translate(0, 0.2);
    ctx.rotate((fullStall ? -0.16 : -0.06) + shake * (fullStall ? 0.055 : 0.02));
    ctx.translate(0, -0.2);
    const height = 1.0 * (fullStall ? 0.94 : 0.98);
    drawSpriteBottom(ctx, 'heroHurt', 0, 0, height * artAspect('heroHurt'), height);
    ctx.restore();
    return;
  }

  if (airborne) {
    const height = 1.05;
    drawSpriteBottom(ctx, 'heroJump', 0, 0, height * artAspect('heroJump'), height);
    ctx.restore();
    return;
  }

  // Grounded run: the 11 Kenney walk frames advance with real distance, so the
  // stride slows naturally during recovery and freezes when the run freezes.
  const frameIndex = Math.floor(Math.max(0, snapshot.distance) * 3) % HERO_WALK_FRAMES.length;
  const frameKey = HERO_WALK_FRAMES[frameIndex] ?? 'heroWalk01';
  const height = 1.0;
  drawSpriteBottom(ctx, frameKey, 0, 0, height * artAspect(frameKey), height);
  ctx.restore();
}

// ---------------------------------------------------------------- snail

/**
 * Death snail: the real two-frame Kenney snail (purple shell derived by hue
 * shift), mirrored to chase right and stretched over the closed hitbox so its
 * visible body grows with hitbox growth. A mint aura and drifting motes stay
 * derived from snapshot values, so they freeze on caught just like the body.
 */
function drawSnail(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const { snail } = snapshot;
  const box = snail.hitbox;
  const viewCenter = snail.x - snapshot.cameraX;
  const world = gameData.world;
  const haloRadius = Math.max(box.width, box.height) * 2.2;
  if (
    box.right - snapshot.cameraX < -haloRadius ||
    box.left - snapshot.cameraX > world.width + haloRadius
  ) {
    return;
  }

  const h = box.height;
  const w = box.width;
  const base = box.bottom;
  const step = snapshot.step;
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.11);

  ctx.save();

  // Mint-aqua aura, breathing with simulated time.
  const glowRadius = Math.max(w, h) * (1.8 + pulse * 0.24);
  const glow = ctx.createRadialGradient(
    viewCenter,
    base + h * 0.5,
    h * 0.08,
    viewCenter,
    base + h * 0.5,
    glowRadius,
  );
  glow.addColorStop(0, `rgba(116, 255, 220, ${(0.34 + pulse * 0.12).toFixed(3)})`);
  glow.addColorStop(0.45, 'rgba(74, 218, 198, 0.17)');
  glow.addColorStop(1, 'rgba(56, 190, 180, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(viewCenter, base + h * 0.5, glowRadius, glowRadius * 0.82, 0, 0, TAU);
  ctx.fill();

  // Contact shadow keeps the body glued to the baseline.
  ctx.fillStyle = 'rgba(22, 72, 46, 0.38)';
  ctx.beginPath();
  ctx.ellipse(viewCenter - w * 0.03, base + h * 0.035, w * 0.5, h * 0.085, 0, 0, TAU);
  ctx.fill();

  const frameKey: ArtKey = Math.floor(step / 9) % 2 === 0 ? 'snail' : 'snailWalk';
  const bob = Math.sin(step * 0.21) * h * 0.012;
  drawSpriteBottom(ctx, frameKey, viewCenter, base + bob, w, h, { flipX: true });

  // Pale mint motes rise over the shell (render-only, frozen with the step).
  for (let index = 0; index < 4; index += 1) {
    const phase = step * 0.035 + index * 0.27;
    const rise = wrap(phase, 1);
    const moteX = viewCenter + Math.sin(phase * TAU) * w * 0.22 + (index - 1.5) * w * 0.08;
    const moteY = base + h * (0.45 + rise * 0.4);
    ctx.fillStyle = `rgba(222, 255, 238, ${(0.5 * (1 - rise)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(moteX, moteY, Math.max(0.012, h * 0.025 * (1 - rise * 0.5)), 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

// ---------------------------------------------------------------- effects

/**
 * Snapshot-only offscreen catch-up rush: teal-mint airflow at the left edge,
 * speed lines and fading wake ghosts trailing the real snail position.
 */
function drawSnailCatchUpRush(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
): void {
  const state = snapshot.snail.catchUp;
  if (state === null) {
    return;
  }
  const progress = Math.max(0, Math.min(1, state.progress));
  const eased = progress * progress * (3 - 2 * progress);
  const envelope = state.active ? 1 - eased : 0;
  if (envelope <= 0.001) {
    return;
  }
  const world = gameData.world;
  const box = snapshot.snail.hitbox;
  const w = box.width;
  const h = box.height;
  const base = box.bottom;
  const step = snapshot.step;
  const centerX = snapshot.snail.x - snapshot.cameraX;
  const centerY = base + h * 0.46;
  const rush = Math.min(1, 0.6 + Math.min(0.4, state.plannedDistance / 8));
  const strength = envelope * rush;

  ctx.save();

  // Air pulled in at the left edge.
  const ribbonWidth = Math.min(
    world.width * 0.3,
    Math.max(1.8, w * 1.6) + progress * Math.min(2.2, w * 1.5),
  );
  const ribbon = ctx.createLinearGradient(0, 0, ribbonWidth, 0);
  ribbon.addColorStop(0, `rgba(52, 206, 188, ${(0.2 * strength).toFixed(3)})`);
  ribbon.addColorStop(0.36, `rgba(84, 214, 194, ${(0.12 * strength).toFixed(3)})`);
  ribbon.addColorStop(1, 'rgba(84, 196, 190, 0)');
  ctx.fillStyle = ribbon;
  ctx.fillRect(0, 0, ribbonWidth, world.height);

  // Fast horizontal ribbons streaming in from the left edge toward the right.
  const span = Math.min(world.width * 0.38, Math.max(2.4, w * 2.4));
  const bandHeight = Math.min(world.height * 0.44, Math.max(1.2, h * 1.1));
  ctx.lineCap = 'round';
  for (let index = 0; index < 8; index += 1) {
    const travel = wrap(progress * 1.8 + index * 0.173, 1);
    const headX = 0.06 + travel * span;
    const length =
      (0.3 + (1 - progress) * 0.7) *
      (1 - index * 0.055) *
      Math.max(0.8, Math.min(1.5, w));
    const tailX = Math.max(0, headX - length);
    if (headX - tailX <= 0.04) {
      continue;
    }
    const phase = wrap(index * 0.618 + step * 0.011, 1);
    const y = 0.15 + phase * bandHeight;
    const alpha = (0.18 + 0.28 * (1 - travel)) * strength * (index % 2 === 0 ? 1 : 0.68);
    if (alpha <= 0.004) {
      continue;
    }
    const lineWidth = Math.max(0.016, Math.min(0.04, h * 0.026));
    ctx.strokeStyle = `rgba(26, 114, 108, ${Math.min(0.55, alpha * 0.9).toFixed(3)})`;
    ctx.lineWidth = lineWidth * 2.1;
    ctx.beginPath();
    ctx.moveTo(tailX, y);
    ctx.lineTo(headX, y);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 248, 206, ${Math.min(0.9, alpha * 1.6).toFixed(3)})`;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(tailX, y);
    ctx.lineTo(headX, y);
    ctx.stroke();
  }

  // Small right-pointing chevrons near the left edge.
  const chevronSpan = Math.min(1.8, world.width * 0.14);
  for (let index = 0; index < 3; index += 1) {
    const cx =
      0.28 +
      index * chevronSpan * 0.55 +
      progress * Math.min(1.4, w * 1.7);
    const cy = 0.34 + index * Math.max(0.18, Math.min(0.34, h * 0.3));
    const size = Math.max(0.08, Math.min(0.16, h * 0.14));
    const alpha = (0.34 - index * 0.07) * strength;
    if (alpha <= 0.005) {
      continue;
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(20, 104, 100, ${Math.min(0.6, alpha * 1.2).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.025, size * 0.5);
    ctx.beginPath();
    ctx.moveTo(cx - size, cy + size);
    ctx.lineTo(cx + size * 0.45, cy);
    ctx.lineTo(cx - size, cy - size);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 244, 190, ${Math.min(0.95, alpha * 1.9).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.022, size * 0.34);
    ctx.beginPath();
    ctx.moveTo(cx - size, cy + size);
    ctx.lineTo(cx + size * 0.45, cy);
    ctx.lineTo(cx - size, cy - size);
    ctx.stroke();
  }

  // Soft mint wake ghosts behind the current actual body.
  const ghostStep = Math.max(0.13, Math.min(0.62, w * 0.34));
  for (let index = 1; index <= 4; index += 1) {
    const ghostX = centerX - ghostStep * index * (0.5 + progress * 0.9);
    if (ghostX < -w * 2.2 || ghostX > world.width + w * 2.2) {
      continue;
    }
    const radius = Math.max(w, h) * (0.52 - index * 0.055);
    const alpha = (0.19 - index * 0.03) * strength;
    if (alpha <= 0.004) {
      continue;
    }
    const ghost = ctx.createRadialGradient(
      ghostX,
      centerY,
      radius * 0.08,
      ghostX,
      centerY,
      radius,
    );
    ghost.addColorStop(0, `rgba(120, 240, 216, ${alpha.toFixed(3)})`);
    ghost.addColorStop(0.55, `rgba(78, 208, 192, ${(alpha * 0.58).toFixed(3)})`);
    ghost.addColorStop(1, 'rgba(66, 180, 180, 0)');
    ctx.fillStyle = ghost;
    ctx.beginPath();
    ctx.ellipse(ghostX, centerY, radius, radius * 0.72, 0, 0, TAU);
    ctx.fill();
  }

  // A short forward-leaning wake hugging the body's trailing side.
  if (centerX > -w * 1.8 && centerX < world.width + w * 1.8) {
    const wakeWidth = Math.max(0.25, w * (0.55 + progress * 1.45));
    const wake = ctx.createLinearGradient(
      centerX - wakeWidth,
      centerY,
      centerX,
      centerY,
    );
    wake.addColorStop(0, 'rgba(92, 220, 196, 0)');
    wake.addColorStop(1, `rgba(190, 255, 226, ${(0.24 * strength).toFixed(3)})`);
    ctx.fillStyle = wake;
    ctx.beginPath();
    ctx.ellipse(
      centerX - wakeWidth * 0.42,
      centerY,
      wakeWidth * 0.72,
      h * 0.32,
      0,
      0,
      TAU,
    );
    ctx.fill();
  }

  ctx.restore();
}

/** Mint-gold shimmer over still-protected growth strips, tied to world geometry. */
function drawGraceBands(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const active = snapshot.snail.graceBands.filter((band) => band.remainingSteps > 0);
  if (active.length === 0) {
    return;
  }
  const box = snapshot.snail.hitbox;
  const world = gameData.world;
  const margin = Math.max(box.width, box.height) * 1.5 + 1;
  if (box.right - snapshot.cameraX < -margin || box.left - snapshot.cameraX > world.width + margin) {
    return;
  }
  const pulse = 0.5 + 0.5 * Math.sin(snapshot.step * 0.2);
  for (const band of active) {
    for (const region of band.regions) {
      ctx.fillStyle = `rgba(80, 224, 178, ${(0.17 + 0.07 * pulse).toFixed(3)})`;
      ctx.fillRect(
        region.left - snapshot.cameraX,
        region.bottom,
        region.width,
        region.height,
      );
    }
  }
  ctx.save();
  // A deeper mint under-stroke keeps the pale dashed frame readable on grass,
  // sky and the purple shell alike.
  ctx.strokeStyle = `rgba(12, 104, 88, ${(0.5 + 0.16 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.075;
  ctx.strokeRect(
    box.left - snapshot.cameraX,
    box.bottom + 0.02,
    box.width,
    Math.max(0, box.height - 0.04),
  );
  ctx.setLineDash([0.18, 0.14]);
  ctx.lineDashOffset = -((snapshot.step * 0.025) % 1000);
  ctx.strokeStyle = `rgba(255, 250, 222, ${(0.7 + 0.24 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.04;
  ctx.strokeRect(
    box.left - snapshot.cameraX,
    box.bottom + 0.02,
    box.width,
    Math.max(0, box.height - 0.04),
  );
  ctx.restore();
}

/** Icy-blue slow feedback: stronger blue aura, doubled dashed ring, frost crystals. */
function drawSnailSlowAura(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
): void {
  const { snail } = snapshot;
  if (snail.slowRemainingSteps <= 0) {
    return;
  }
  const box = snail.hitbox;
  const viewCenter = snail.x - snapshot.cameraX;
  const world = gameData.world;
  const margin = Math.max(box.width, box.height) * 1.6 + 1;
  if (box.right - snapshot.cameraX < -margin || box.left - snapshot.cameraX > world.width + margin) {
    return;
  }
  const step = snapshot.step;
  const w = box.width;
  const h = box.height;
  const base = box.bottom;
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.32);

  ctx.save();

  const radius = Math.max(w, h) * (1.15 + pulse * 0.08) + 0.35;
  const aura = ctx.createRadialGradient(
    viewCenter,
    base + h * 0.5,
    Math.min(w, h) * 0.15,
    viewCenter,
    base + h * 0.5,
    radius,
  );
  aura.addColorStop(0, `rgba(70, 172, 255, ${(0.32 + pulse * 0.09).toFixed(3)})`);
  aura.addColorStop(0.55, 'rgba(46, 130, 246, 0.17)');
  aura.addColorStop(1, 'rgba(38, 110, 236, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.ellipse(viewCenter, base + h * 0.5, radius, radius * 0.85, 0, 0, TAU);
  ctx.fill();

  // Solid icy-blue under-stroke plus a bright dashed ring on the closed box.
  ctx.save();
  ctx.strokeStyle = `rgba(20, 104, 200, ${(0.5 + pulse * 0.22).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.045, Math.max(w, h) * 0.022);
  ctx.strokeRect(
    box.left - snapshot.cameraX,
    box.bottom,
    box.width,
    box.height,
  );
  ctx.setLineDash([Math.max(0.12, h * 0.09), Math.max(0.08, h * 0.06)]);
  ctx.lineDashOffset = -((step * Math.max(0.12, h * 0.03)) % 1000);
  ctx.strokeStyle = `rgba(232, 251, 255, ${(0.7 + pulse * 0.24).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.025, Math.max(w, h) * 0.012);
  ctx.strokeRect(
    box.left - snapshot.cameraX,
    box.bottom,
    box.width,
    box.height,
  );
  ctx.restore();

  // Six-armed frost crystals drift down inside the body box.
  for (let i = 0; i < 5; i += 1) {
    const phase = wrap(step * 0.02 + i * 0.173, 1);
    const fx = viewCenter + Math.sin(phase * TAU * 1.5 + i) * w * 0.28;
    const fy = base + h * (0.92 - phase * 0.78);
    const r = Math.max(0.02, Math.min(w, h) * 0.024);
    ctx.strokeStyle = `rgba(226, 250, 255, ${(0.8 * (1 - phase)).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.014, r * 0.5);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let k = 0; k < 3; k += 1) {
      const angle = (k * Math.PI) / 3;
      ctx.moveTo(fx - Math.cos(angle) * r, fy - Math.sin(angle) * r);
      ctx.lineTo(fx + Math.cos(angle) * r, fy + Math.sin(angle) * r);
    }
    ctx.stroke();
  }

  ctx.restore();
}

const AUTO_THROW_VISUAL_STEPS = 14;

/**
 * Render-only auto-throw: the picked real icon flies from its pickup spot to
 * the snail with a spinning flight, glow, trail and pickup burst ring.
 */
function drawAutoThrows(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const step = snapshot.step;
  const worldWidth = gameData.world.width;
  for (const item of snapshot.items) {
    if (!item.picked || item.pickedAtStep === null) {
      continue;
    }
    const age = step - item.pickedAtStep;
    if (age < 0 || age >= AUTO_THROW_VISUAL_STEPS) {
      continue;
    }
    const progress = age / AUTO_THROW_VISUAL_STEPS;
    const fromX = (item.left + item.right) / 2 - snapshot.cameraX;
    const fromY = (item.bottom + item.top) / 2;
    if (fromX < -2 || fromX > worldWidth + 2) {
      continue;
    }

    // Pickup burst ring remains visible at the track spot.
    const isKnockback = item.kind === 'knockback';
    ctx.save();
    const burstRadius = Math.min(item.width, item.height) * (0.55 + progress * 1.7);
    ctx.strokeStyle = isKnockback
      ? `rgba(255, 146, 50, ${(0.86 * (1 - progress)).toFixed(3)})`
      : `rgba(34, 144, 228, ${(0.82 * (1 - progress)).toFixed(3)})`;
    ctx.lineWidth = 0.055;
    ctx.beginPath();
    ctx.arc(fromX, fromY, burstRadius, 0, TAU);
    ctx.stroke();
    ctx.restore();

    const targetX = snapshot.snail.x - snapshot.cameraX;
    const targetY = snapshot.snail.hitbox.bottom + snapshot.snail.hitbox.height * 0.52;
    const arcLift = Math.sin(progress * Math.PI) * 0.22;
    const x = fromX + (targetX - fromX) * progress;
    const y = fromY + (targetY - fromY) * progress + arcLift;
    if (x < -2 || x > worldWidth + 2) {
      continue;
    }

    ctx.save();
    const glowRadius = 0.52;
    const glow = ctx.createRadialGradient(x, y, 0.02, x, y, glowRadius);
    if (isKnockback) {
      glow.addColorStop(0, 'rgba(255, 232, 150, 0.92)');
      glow.addColorStop(0.4, 'rgba(255, 136, 40, 0.52)');
      glow.addColorStop(1, 'rgba(240, 92, 24, 0)');
    } else {
      glow.addColorStop(0, 'rgba(222, 248, 255, 0.9)');
      glow.addColorStop(0.4, 'rgba(64, 170, 255, 0.5)');
      glow.addColorStop(1, 'rgba(36, 120, 240, 0)');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, glowRadius, 0, TAU);
    ctx.fill();

    // Short trailing streak shows the automatic throw direction.
    const trailProgress = Math.max(0, progress - 0.3);
    const trailX = fromX + (targetX - fromX) * trailProgress;
    const trailY =
      fromY + (targetY - fromY) * trailProgress + Math.sin(trailProgress * Math.PI) * 0.22;
    ctx.strokeStyle = isKnockback
      ? `rgba(255, 130, 38, ${(0.82 * (1 - progress * 0.5)).toFixed(3)})`
      : `rgba(36, 138, 232, ${(0.78 * (1 - progress * 0.5)).toFixed(3)})`;
    ctx.lineWidth = 0.085;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(trailX, trailY);
    ctx.lineTo(x, y);
    ctx.stroke();

    // The real snowball / fireball PNG spins in flight.
    const spin = progress * TAU * (isKnockback ? -1.15 : 1.2);
    drawSpriteCentered(
      ctx,
      isKnockback ? 'fireball' : 'snowball',
      x,
      y,
      isKnockback ? 0.36 : 0.34,
      spin,
    );
    ctx.restore();
  }
}

const KNOCKBACK_IMPACT_VISUAL_STEPS = 16;

/** Warm shock rings and recoil chevrons trailing off the snail's leading edge. */
function drawSnailKnockbackImpact(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
): void {
  const { snail } = snapshot;
  if (snail.knockbackLastHitStep === null) {
    return;
  }
  const age = snapshot.step - snail.knockbackLastHitStep;
  if (age < 0 || age >= KNOCKBACK_IMPACT_VISUAL_STEPS) {
    return;
  }
  const box = snail.hitbox;
  const world = gameData.world;
  const centerX = snail.x - snapshot.cameraX;
  const centerY = box.bottom + box.height / 2;
  const size = Math.max(box.width, box.height);
  const margin = size * 1.4 + 1.5;
  if (centerX + margin < 0 || centerX - margin > world.width) {
    return;
  }
  const progress = age / KNOCKBACK_IMPACT_VISUAL_STEPS;
  const fade = 1 - progress;
  const strength = Math.max(
    0.25,
    Math.min(1, snail.knockbackLastDistance / gameData.knockbackItem.fullDistance),
  );
  const alphaScale = fade * strength;

  ctx.save();

  const flashRadius = Math.max(box.width, box.height) * (0.95 + progress * 0.3);
  const flash = ctx.createRadialGradient(
    centerX,
    centerY,
    Math.min(box.width, box.height) * 0.08,
    centerX,
    centerY,
    flashRadius,
  );
  flash.addColorStop(0, `rgba(255, 226, 146, ${(0.36 * alphaScale).toFixed(3)})`);
  flash.addColorStop(0.5, `rgba(255, 124, 42, ${(0.22 * alphaScale).toFixed(3)})`);
  flash.addColorStop(1, 'rgba(220, 72, 26, 0)');
  ctx.fillStyle = flash;
  ctx.beginPath();
  ctx.ellipse(centerX, centerY, flashRadius, flashRadius * 0.85, 0, 0, TAU);
  ctx.fill();

  const ringWidth = Math.max(0.03, Math.min(box.width, box.height) * 0.035);
  for (let i = 0; i < 2; i += 1) {
    const ringProgress = Math.min(1, progress + i * 0.22);
    const ringAlpha = (0.86 - i * 0.3) * fade * strength;
    if (ringAlpha <= 0.01) {
      continue;
    }
    ctx.strokeStyle = `rgba(255, 132, 36, ${ringAlpha.toFixed(3)})`;
    ctx.lineWidth = ringWidth * (1 - i * 0.35);
    ctx.beginPath();
    ctx.ellipse(
      centerX,
      centerY,
      box.width * (0.55 + ringProgress * 0.55),
      box.height * (0.55 + ringProgress * 0.4),
      0,
      0,
      TAU,
    );
    ctx.stroke();
  }

  // Recoil chevrons point left, trailing off the snail's right edge.
  const chevron = Math.max(0.12, Math.min(box.height * 0.16, 0.75));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i += 1) {
    const drift = progress * (chevron * 1.6 + box.width * 0.06);
    const tipX = centerX + box.width * 0.5 + chevron * (0.45 + i * 0.85) + drift;
    const tipY = centerY + (i - 1) * chevron * 1.55;
    ctx.strokeStyle = `rgba(190, 72, 20, ${(0.5 * fade * strength).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.055, chevron * 0.45);
    ctx.beginPath();
    ctx.moveTo(tipX + chevron * 0.62, tipY + chevron * 0.72);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX + chevron * 0.62, tipY - chevron * 0.72);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 246, 210, ${(0.9 * fade * strength).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.035, chevron * 0.26);
    ctx.beginPath();
    ctx.moveTo(tipX + chevron * 0.62, tipY + chevron * 0.72);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX + chevron * 0.62, tipY - chevron * 0.72);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Fills the whole visible world rect (already inside the canvas clip) so a
 * full-screen wash reaches every canvas edge at any aspect ratio instead of
 * stopping at a fixed inset from the logical field.
 */
function fillView(ctx: CanvasRenderingContext2D, view: ViewBounds): void {
  ctx.fillRect(view.minX, view.minY, view.maxX - view.minX, view.maxY - view.minY);
}

/** Warm dusk wash over the frozen field once the runner has been caught. */
function drawCaughtAtmosphere(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  view: ViewBounds,
): void {
  if (snapshot.phase !== 'caught') {
    return;
  }
  const world = gameData.world;
  ctx.save();
  const wash = ctx.createRadialGradient(
    world.width * 0.42,
    world.height * 0.46,
    1.2,
    world.width * 0.42,
    world.height * 0.46,
    world.width * 0.62,
  );
  wash.addColorStop(0, 'rgba(255, 166, 104, 0.04)');
  wash.addColorStop(0.6, 'rgba(184, 78, 72, 0.2)');
  wash.addColorStop(1, 'rgba(68, 28, 52, 0.5)');
  ctx.fillStyle = wash;
  fillView(ctx, view);
  ctx.restore();
}

/**
 * Snapshot-only feedback that separates an ordinary slow from a full stall:
 * ordinary slowdown is a low warm-amber drag glow with short slip lines;
 * full stall is a deeper crimson pool with a broken cold halo, longer streaks
 * and a radial burst at the zero-speed hit moment. No HUD or numeric value is
 * drawn here.
 */
function drawRecoveryFeedback(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const { player } = snapshot;
  if (!player.recovering) {
    return;
  }
  const viewX = player.x - snapshot.cameraX;
  const footY = player.y;
  const fullStall = player.fullStallUsedThisRecovery;
  const pulse = 0.5 + 0.5 * Math.sin(snapshot.step * (fullStall ? 0.9 : 0.55));

  ctx.save();
  ctx.translate(viewX, footY);

  if (!fullStall) {
    const glow = ctx.createRadialGradient(-0.12, 0.06, 0.02, -0.12, 0.06, 0.62);
    glow.addColorStop(0, 'rgba(255, 186, 72, 0.48)');
    glow.addColorStop(0.55, 'rgba(255, 128, 44, 0.2)');
    glow.addColorStop(1, 'rgba(255, 128, 44, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(-0.14, 0.07, 0.68, 0.2, 0, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 148, 32, ${(0.62 + 0.24 * pulse).toFixed(3)})`;
    ctx.lineWidth = 0.048;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i += 1) {
      const y = 0.16 + i * 0.16;
      const drift = ((snapshot.step + i * 3) % 6) * 0.018;
      ctx.beginPath();
      ctx.moveTo(-0.22 - drift, y);
      ctx.lineTo(-0.52 - drift - i * 0.05, y + 0.02);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const pool = ctx.createRadialGradient(-0.16, 0.08, 0.03, -0.16, 0.08, 1.0);
  pool.addColorStop(0, 'rgba(255, 66, 92, 0.62)');
  pool.addColorStop(0.45, 'rgba(214, 42, 112, 0.4)');
  pool.addColorStop(1, 'rgba(116, 28, 88, 0)');
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.ellipse(-0.18, 0.08, 1.05, 0.28, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 110, 108, ${(0.65 + 0.28 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.055;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    const y = 0.08 + i * 0.075;
    ctx.beginPath();
    ctx.moveTo(-0.25, y);
    ctx.quadraticCurveTo(-0.6 - i * 0.08, y + 0.06, -0.82 - i * 0.12, y - 0.015);
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(255, 170, 156, ${(0.55 + 0.32 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.04;
  for (let i = 0; i < 4; i += 1) {
    const y = 0.22 + i * 0.16;
    const drift = ((snapshot.step + i * 5) % 7) * 0.03;
    ctx.beginPath();
    ctx.moveTo(-0.3 - drift, y);
    ctx.lineTo(-0.76 - drift - i * 0.08, y + 0.04);
    ctx.stroke();
  }

  const radius = 0.52 + pulse * 0.07;
  ctx.strokeStyle = `rgba(26, 150, 204, ${(0.62 + 0.26 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.05;
  for (let i = 0; i < 3; i += 1) {
    const start = -0.5 + i * (TAU / 3) + pulse * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0.5, radius, start, start + 0.72);
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(255, 90, 100, ${(0.62 + 0.3 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.038;
  for (let i = 0; i < 3; i += 1) {
    const start = 0.3 + i * (TAU / 3) - pulse * 0.1;
    ctx.beginPath();
    ctx.arc(0, 0.5, radius - 0.075, start, start + 0.5);
    ctx.stroke();
  }

  if (player.speed === 0) {
    ctx.strokeStyle = 'rgba(255, 246, 224, 0.92)';
    ctx.lineWidth = 0.05;
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * TAU) / 8 + 0.22;
      const inner = 0.62;
      const outer = 0.95 + (i % 2) * 0.12;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, 0.5 + Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, 0.5 + Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 246, 226, 0.92)';
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * TAU) / 8 + 0.6;
      const r = 0.76 + (i % 3) * 0.07;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * r, 0.5 + Math.sin(angle) * r);
      ctx.lineTo(
        Math.cos(angle + 0.11) * (r + 0.13),
        0.5 + Math.sin(angle + 0.11) * (r + 0.13),
      );
      ctx.lineTo(
        Math.cos(angle - 0.08) * (r + 0.11),
        0.5 + Math.sin(angle - 0.08) * (r + 0.11),
      );
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Render-only dotted prediction of the remaining ballistic arc (reads snapshot only). */
function drawJumpArc(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot, viewX: number): void {
  const player = snapshot.player;
  const gravity = gameData.jump.gravity;
  const startY = player.y;
  const startVy = player.verticalSpeed;
  const discriminant = startVy * startVy + 2 * gravity * startY;
  if (!(discriminant > 0) || !(player.speed > 0)) {
    return;
  }
  const airTime = (startVy + Math.sqrt(discriminant)) / gravity;
  if (!(airTime > 0)) {
    return;
  }

  const samples = 20;
  ctx.save();
  ctx.setLineDash([0.045, 0.13]);
  ctx.lineWidth = 0.04;
  ctx.lineCap = 'round';
  ctx.strokeStyle =
    player.jumpType === 'double'
      ? 'rgba(20, 142, 188, 0.68)'
      : player.jumpDriveActive
        ? 'rgba(238, 140, 20, 0.78)'
        : 'rgba(226, 142, 28, 0.58)';
  ctx.beginPath();
  for (let i = 0; i <= samples; i += 1) {
    const tau = (airTime * i) / samples;
    const x = viewX + player.speed * tau;
    const y = Math.max(0, startY + startVy * tau - 0.5 * gravity * tau * tau);
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/** Warm gold upward chevrons below the feet while the hold profile is still driving. */
function drawHoldDrive(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const pulse = 0.5 + 0.5 * Math.sin(snapshot.step * 0.55);
  ctx.save();
  ctx.strokeStyle = `rgba(255, 152, 28, ${(0.68 + 0.3 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 2; i += 1) {
    const base = -0.09 - i * 0.12 - pulse * 0.04;
    ctx.beginPath();
    ctx.moveTo(-0.2, base);
    ctx.lineTo(0, base + 0.1);
    ctx.lineTo(0.2, base);
    ctx.stroke();
  }
  ctx.restore();
}

/** Cool mint-cyan shock ring, dashed halo and downward chevrons for the air jump. */
function drawDoubleJumpBurst(
  ctx: CanvasRenderingContext2D,
  step: number,
  ageSeconds: number,
): void {
  const progress = Math.min(
    1,
    Math.max(0, ageSeconds / DOUBLE_JUMP_AIR_TIME_SECONDS),
  );
  ctx.save();
  ctx.strokeStyle = `rgba(14, 148, 172, ${(0.86 - 0.34 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.arc(0, 0.5, 0.58 + progress * 0.42, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 252, 228, ${(0.84 - 0.36 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.036;
  ctx.setLineDash([0.14, 0.1]);
  ctx.beginPath();
  ctx.arc(0, 0.5, 0.36 + progress * 0.3, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Concentric downward chevrons below the feet, unlike the warm first-jump drive.
  ctx.strokeStyle = `rgba(10, 142, 166, ${(0.8 - 0.3 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.052;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const drift = (step % 7) * 0.004;
  for (let i = 0; i < 2; i += 1) {
    const base = -0.1 - i * 0.12 - drift;
    ctx.beginPath();
    ctx.moveTo(-0.2, base);
    ctx.lineTo(0, base - 0.1);
    ctx.lineTo(0.2, base);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Snapshot-only edge pressure for a death snail whose entire AABB is left of
 * the view. It shares the public offscreen gap with the host's ambience, so
 * picture and sound rise together as the snail nears the left edge. The wash
 * is a warm dusk wash with a mint sliver and a soft teal edge vignette: still
 * clearly an edge cue on the bright meadow, never a purple-black screen and
 * never a grey sheet over the whole view.
 */
function drawOffscreenPressure(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  view: ViewBounds,
): void {
  if (snapshot.phase !== 'running') {
    return;
  }
  const intensity = offscreenAtmosphereIntensity(snapshot);
  if (intensity <= 0) {
    return;
  }
  const world = gameData.world;
  ctx.save();

  // The warm glow is screened in so pressure warms the picture instead of
  // greying the blue sky down; only the soft outer vignette is allowed to darken.
  ctx.globalCompositeOperation = 'screen';
  const leftWash = ctx.createLinearGradient(0, 0, world.width, 0);
  leftWash.addColorStop(0, `rgba(255, 170, 76, ${(0.22 * intensity).toFixed(3)})`);
  leftWash.addColorStop(0.22, `rgba(255, 158, 66, ${(0.08 * intensity).toFixed(3)})`);
  leftWash.addColorStop(0.5, 'rgba(255, 150, 60, 0)');
  ctx.fillStyle = leftWash;
  fillView(ctx, view);

  // Mint sliver echoing the snail's aura, kept close to the edge.
  const sliverWidth = Math.min(2.8, world.width * 0.18);
  const sliver = ctx.createLinearGradient(0, 0, sliverWidth, 0);
  sliver.addColorStop(0, `rgba(88, 232, 202, ${(0.36 * intensity).toFixed(3)})`);
  sliver.addColorStop(1, 'rgba(88, 232, 202, 0)');
  ctx.fillStyle = sliver;
  ctx.fillRect(view.minX, view.minY, sliverWidth - view.minX, view.maxY - view.minY);

  ctx.globalCompositeOperation = 'source-over';
  const centreX = world.width * 0.58;
  const centreY = world.height * 0.5;
  const vignette = ctx.createRadialGradient(
    centreX,
    centreY,
    world.height * 0.24,
    centreX,
    centreY,
    world.height * 0.86,
  );
  vignette.addColorStop(0, 'rgba(14, 58, 74, 0)');
  vignette.addColorStop(0.62, `rgba(14, 58, 74, ${(0.06 * intensity).toFixed(3)})`);
  vignette.addColorStop(1, `rgba(12, 50, 68, ${(0.26 * intensity).toFixed(3)})`);
  ctx.fillStyle = vignette;
  fillView(ctx, view);

  ctx.restore();
}
