import { offscreenAtmosphereIntensity } from './atmosphere';
import { gameData } from './gameData';
import type {
  GameSnapshot,
  HighObstacleSnapshot,
  ItemSnapshot,
  LowObstacleSnapshot,
  ObstacleSnapshot,
  PitObstacleSnapshot,
} from './game/session';

/**
 * Canvas 2D presentation of the current public snapshot.
 * The renderer only reads the snapshot and never writes back to the simulation.
 */

const TAU = Math.PI * 2;

/** Fixed air-jump flight time derived from its launch speed and gravity. */
const DOUBLE_JUMP_AIR_TIME_SECONDS =
  (2 * gameData.jump.doubleJumpSpeed) / gameData.jump.gravity;

/** [x in logical metres, y in logical metres, radius, alpha] */
const STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.8, 8.3, 0.032, 0.85],
  [1.9, 6.1, 0.026, 0.55],
  [2.7, 7.4, 0.038, 0.75],
  [4.1, 5.3, 0.022, 0.5],
  [5.2, 8.6, 0.04, 0.9],
  [6.0, 6.8, 0.024, 0.55],
  [7.3, 7.9, 0.03, 0.7],
  [8.4, 5.8, 0.02, 0.45],
  [9.1, 8.1, 0.034, 0.8],
  [10.6, 6.7, 0.024, 0.6],
  [11.4, 8.5, 0.028, 0.7],
  [13.0, 5.4, 0.022, 0.45],
  [14.2, 7.6, 0.034, 0.8],
  [15.1, 6.2, 0.024, 0.55],
  [15.7, 8.4, 0.028, 0.7],
];

export function drawGame(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const { width, height } = ctx.canvas;
  if (width <= 0 || height <= 0) {
    return;
  }

  const world = gameData.world;

  // Letterbox surround: the logical field keeps its 16:9 shape at every window size.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#060916';
  ctx.fillRect(0, 0, width, height);

  const scale = Math.min(width / world.width, height / world.height);
  const left = (width - world.width * scale) / 2;
  const top = (height - world.height * scale) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, world.width * scale, world.height * scale);
  ctx.clip();

  // Logical metres with y pointing up. View x = world x - cameraX.
  ctx.setTransform(scale, 0, 0, -scale, left, top + world.height * scale);

  drawSky(ctx, snapshot.cameraX);
  drawHills(ctx, snapshot.cameraX);
  drawGround(ctx, snapshot.cameraX, snapshot.obstacles);
  drawObstacles(ctx, snapshot);
  drawItems(ctx, snapshot);
  drawSnail(ctx, snapshot);
  drawGraceBands(ctx, snapshot);
  drawSnailSlowAura(ctx, snapshot);
  drawSnailKnockbackImpact(ctx, snapshot);
  drawRunner(ctx, snapshot);
  drawAutoThrows(ctx, snapshot);
  drawRecoveryFeedback(ctx, snapshot);
  drawOffscreenPressure(ctx, snapshot);
  drawCaughtAtmosphere(ctx, snapshot);

  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Snapshot-only edge pressure for a death snail whose entire AABB is left of
 * the view. It shares the public offscreen gap with the host's ambience, so
 * picture and sound rise together as the snail nears the left edge. Only soft
 * tone washes and a corner vignette are drawn: no numbers, bars or words, and
 * the bright hazards, items, poses and glows stay readable in the centre.
 */
function drawOffscreenPressure(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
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

  // Purple-black pressure rolling in from the left edge where the snail hides.
  const leftWash = ctx.createLinearGradient(0, 0, world.width, 0);
  leftWash.addColorStop(0, `rgba(48, 8, 58, ${(0.26 * intensity).toFixed(3)})`);
  leftWash.addColorStop(0.34, `rgba(38, 12, 56, ${(0.13 * intensity).toFixed(3)})`);
  leftWash.addColorStop(1, 'rgba(24, 10, 40, 0)');
  ctx.fillStyle = leftWash;
  ctx.fillRect(0, 0, world.width, world.height);

  // Sickly green sliver echoing the snail's own aura, kept close to the edge.
  const sliverWidth = Math.min(2.8, world.width * 0.18);
  const sliver = ctx.createLinearGradient(0, 0, sliverWidth, 0);
  sliver.addColorStop(0, `rgba(104, 255, 192, ${(0.13 * intensity).toFixed(3)})`);
  sliver.addColorStop(1, 'rgba(104, 255, 192, 0)');
  ctx.fillStyle = sliver;
  ctx.fillRect(0, 0, sliverWidth, world.height);

  // Corner vignette focused away from the runner's central play area.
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
  vignette.addColorStop(0, 'rgba(9, 4, 20, 0)');
  vignette.addColorStop(0.62, `rgba(9, 4, 20, ${(0.1 * intensity).toFixed(3)})`);
  vignette.addColorStop(1, `rgba(8, 3, 18, ${(0.36 * intensity).toFixed(3)})`);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, world.width, world.height);

  ctx.restore();
}

function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}

function drawSky(ctx: CanvasRenderingContext2D, cameraX: number): void {
  const world = gameData.world;
  const sky = ctx.createLinearGradient(0, world.height, 0, 0);
  sky.addColorStop(0, '#0a0e2a');
  sky.addColorStop(0.42, '#2a2353');
  sky.addColorStop(0.72, '#7e3f63');
  sky.addColorStop(0.9, '#e27a63');
  sky.addColorStop(1, '#ffbf7a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, world.width, world.height);

  ctx.fillStyle = '#fff4d6';
  for (const [starX, starY, radius, alpha] of STARS) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(wrap(starX - cameraX * 0.012, world.width), starY, radius, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const sunX = 12.4 - cameraX * 0.006;
  const sunY = 2.35;
  if (sunX > -3 && sunX < world.width + 3) {
    const halo = ctx.createRadialGradient(sunX, sunY, 0.1, sunX, sunY, 2.5);
    halo.addColorStop(0, 'rgba(255, 225, 160, 0.9)');
    halo.addColorStop(0.35, 'rgba(255, 176, 108, 0.35)');
    halo.addColorStop(1, 'rgba(255, 150, 100, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 2.5, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#ffe6ae';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 0.62, 0, TAU);
    ctx.fill();

    // Retro horizontal bands across the low sun.
    ctx.save();
    ctx.beginPath();
    ctx.arc(sunX, sunY, 0.62, 0, TAU);
    ctx.clip();
    ctx.fillStyle = 'rgba(126, 63, 99, 0.72)';
    for (let band = 0; band < 4; band += 1) {
      ctx.fillRect(sunX - 0.8, sunY - 0.26 + band * 0.17, 1.6, 0.04 + band * 0.012);
    }
    ctx.restore();
  }
}

interface HillLayer {
  readonly parallax: number;
  readonly color: string;
  readonly height: (worldX: number) => number;
}

const HILL_LAYERS: readonly HillLayer[] = [
  {
    parallax: 0.1,
    color: '#27224d',
    height: (worldX) =>
      1.75 + 0.95 * (0.5 + 0.5 * Math.sin(worldX * 0.62)) + 0.35 * Math.sin(worldX * 1.55 + 0.7),
  },
  {
    parallax: 0.22,
    color: '#1b1839',
    height: (worldX) =>
      0.95 + 0.72 * (0.5 + 0.5 * Math.sin(worldX * 1.02 + 1.3)) + 0.22 * Math.sin(worldX * 2.4 + 0.4),
  },
  {
    parallax: 0.42,
    color: '#13122c',
    height: (worldX) =>
      0.32 + 0.42 * (0.5 + 0.5 * Math.sin(worldX * 1.7 + 2.2)) + 0.13 * Math.sin(worldX * 3.6),
  },
];

function drawHills(ctx: CanvasRenderingContext2D, cameraX: number): void {
  const width = gameData.world.width;
  for (const layer of HILL_LAYERS) {
    const offset = cameraX * layer.parallax;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= width + 0.001; x += 0.2) {
      ctx.lineTo(x, Math.max(0.05, layer.height(x + offset)));
    }
    ctx.lineTo(width, 0);
    ctx.closePath();
    ctx.fillStyle = layer.color;
    ctx.fill();
  }
}

function hash01(seed: number): number {
  let x = Math.imul(seed ^ (seed >>> 15), 2246822519);
  x = Math.imul(x ^ (x >>> 13), 3266489917);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

interface GroundSpan {
  readonly start: number;
  readonly end: number;
}

function groundSpans(pits: readonly PitObstacleSnapshot[], cameraX: number): GroundSpan[] {
  const width = gameData.world.width;
  const spans: GroundSpan[] = [];
  let cursor = 0;
  const gaps = pits
    .map((pit) => ({ left: pit.left - cameraX, right: pit.right - cameraX }))
    .filter((gap) => gap.right > 0 && gap.left < width)
    .sort((a, b) => a.left - b.left);
  for (const gap of gaps) {
    const left = Math.max(0, Math.min(width, gap.left));
    const right = Math.max(0, Math.min(width, gap.right));
    if (left > cursor) {
      spans.push({ start: cursor, end: left });
    }
    cursor = Math.max(cursor, right);
  }
  if (cursor < width) {
    spans.push({ start: cursor, end: width });
  }
  return spans;
}

function inGap(x: number, pits: readonly PitObstacleSnapshot[], cameraX: number): boolean {
  return pits.some((pit) => {
    const left = pit.left - cameraX;
    const right = pit.right - cameraX;
    return x >= left - 0.04 && x <= right + 0.04;
  });
}

function drawGround(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  obstacles: readonly ObstacleSnapshot[],
): void {
  const width = gameData.world.width;
  const left = cameraX;
  const right = cameraX + width;
  const pits = obstacles.filter(
    (obstacle): obstacle is PitObstacleSnapshot => obstacle.kind === 'pit',
  );
  const spans = groundSpans(pits, cameraX);

  // A soft dark band just above y = 0 makes the baseline read as a floor.
  const ground = ctx.createLinearGradient(0, 0.32, 0, 0);
  ground.addColorStop(0, 'rgba(15, 19, 45, 0)');
  ground.addColorStop(1, '#141229');
  ctx.fillStyle = ground;
  for (const span of spans) {
    ctx.fillRect(span.start, 0, span.end - span.start, 0.32);
  }

  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffcf7d';
  ctx.lineWidth = 0.035;
  for (const span of spans) {
    ctx.beginPath();
    ctx.moveTo(span.start, 0.018);
    ctx.lineTo(span.end, 0.018);
    ctx.stroke();
  }

  // Low grass tufts; their pattern is fixed to world positions and scrolls with the camera.
  const cell = 0.5;
  for (let i = Math.floor(left / cell) - 1; i <= Math.ceil(right / cell) + 1; i += 1) {
    const viewX = i * cell - left;
    if (viewX < -0.4 || viewX > width + 0.4 || inGap(viewX, pits, cameraX)) {
      continue;
    }
    const hash = hash01(i * 7919 + 17);
    if (hash < 0.35) {
      continue;
    }
    const height = 0.05 + hash * 0.1;
    const lean = (hash01(i * 104729 + 3) - 0.5) * 0.08;
    ctx.strokeStyle = 'rgba(124, 196, 148, 0.55)';
    ctx.lineWidth = 0.022;
    ctx.beginPath();
    ctx.moveTo(viewX, 0.02);
    ctx.quadraticCurveTo(viewX + lean * 0.5, 0.02 + height * 0.6, viewX + lean, 0.02 + height);
    ctx.stroke();
  }

  // One tick per metre (taller every 5 m): an unambiguous, scrolling position reference.
  for (let metre = Math.floor(left) - 1; metre <= Math.ceil(right) + 1; metre += 1) {
    const x = metre - left;
    if (x < -0.1 || x > width + 0.1 || inGap(x, pits, cameraX)) {
      continue;
    }
    const major = ((metre % 5) + 5) % 5 === 0;
    ctx.strokeStyle = major ? 'rgba(255, 236, 190, 0.75)' : 'rgba(255, 222, 170, 0.32)';
    ctx.lineWidth = major ? 0.04 : 0.026;
    ctx.beginPath();
    ctx.moveTo(x, 0.02);
    ctx.lineTo(x, major ? 0.3 : 0.14);
    ctx.stroke();
  }

  for (const pit of pits) {
    drawPit(ctx, pit, cameraX);
  }
}

function drawPit(ctx: CanvasRenderingContext2D, pit: PitObstacleSnapshot, cameraX: number): void {
  const width = gameData.world.width;
  const left = pit.left - cameraX;
  const right = pit.right - cameraX;
  if (right <= 0 || left >= width) {
    return;
  }
  const clippedLeft = Math.max(0, left);
  const clippedRight = Math.min(width, right);
  ctx.save();
  ctx.beginPath();
  ctx.rect(clippedLeft, 0, Math.max(0, clippedRight - clippedLeft), 0.52);
  ctx.clip();

  // The abyss rises slightly above the baseline so the break in the ground
  // reads clearly; only the ground itself is ever collidable.
  const abyss = ctx.createLinearGradient(0, 0.52, 0, 0);
  abyss.addColorStop(0, 'rgba(9, 6, 22, 0)');
  abyss.addColorStop(0.3, 'rgba(9, 6, 22, 0.72)');
  abyss.addColorStop(0.62, '#080616');
  abyss.addColorStop(1, '#010108');
  ctx.fillStyle = abyss;
  ctx.fillRect(left, 0, right - left, 0.52);

  // Jagged hazard lip along both edges of the gap.
  ctx.fillStyle = '#ff8a5c';
  for (const edge of [left, right]) {
    const dir = edge === left ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(edge, 0.24);
    ctx.lineTo(edge + dir * 0.16, 0.24);
    ctx.lineTo(edge, 0.04);
    ctx.closePath();
    ctx.fill();
  }

  // Ember glints deep in the gap.
  ctx.strokeStyle = 'rgba(255, 125, 92, 0.42)';
  ctx.lineWidth = 0.022;
  ctx.lineCap = 'round';
  for (let i = 1; i <= 3; i += 1) {
    const x = left + ((right - left) * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x - 0.07, 0.1);
    ctx.lineTo(x, 0.045);
    ctx.lineTo(x + 0.07, 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawObstacles(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const worldWidth = gameData.world.width;
  for (const obstacle of snapshot.obstacles) {
    if (obstacle.kind === 'pit') {
      continue;
    }
    const viewLeft = obstacle.left - snapshot.cameraX;
    const viewRight = obstacle.right - snapshot.cameraX;
    if (viewRight < -0.5 || viewLeft > worldWidth + 0.5) {
      continue;
    }
    if (obstacle.kind === 'low') {
      drawLowObstacle(ctx, obstacle, viewLeft);
    } else {
      drawHighObstacle(ctx, obstacle, viewLeft);
    }
  }
}

function drawLowObstacle(
  ctx: CanvasRenderingContext2D,
  obstacle: LowObstacleSnapshot,
  viewLeft: number,
): void {
  const { width, height } = obstacle;
  // Solid crimson barrier occupying the full ground box [left,right] x [0,height].
  const body = ctx.createLinearGradient(0, 0, 0, height);
  body.addColorStop(0, '#ff8a5c');
  body.addColorStop(0.28, '#e04458');
  body.addColorStop(1, '#711e3e');
  ctx.save();
  ctx.beginPath();
  ctx.rect(viewLeft, 0, width, height);
  ctx.clip();
  ctx.fillStyle = body;
  ctx.fillRect(viewLeft, 0, width, height);

  // Diagonal warning stripes stay inside the closed collision rectangle.
  ctx.strokeStyle = 'rgba(255, 224, 150, 0.6)';
  ctx.lineWidth = 0.09;
  for (let x = viewLeft - height; x <= viewLeft + width + height; x += 0.3) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + height, height);
    ctx.stroke();
  }
  ctx.restore();

  // Bright top lip makes the jump-over height legible.
  ctx.fillStyle = '#ffe08a';
  ctx.fillRect(viewLeft, Math.max(0, height - 0.075), width, 0.075);
  ctx.strokeStyle = 'rgba(255, 243, 214, 0.9)';
  ctx.lineWidth = 0.028;
  ctx.strokeRect(viewLeft, 0, width, height);
}

function drawHighObstacle(
  ctx: CanvasRenderingContext2D,
  obstacle: HighObstacleSnapshot,
  viewLeft: number,
): void {
  const { width } = obstacle;
  const bottom = obstacle.bottom;
  const top = Math.min(gameData.world.height, obstacle.top);
  const height = top - bottom;
  if (!(height > 0)) {
    return;
  }
  // Hanging steel-violet slab from the top edge; its lower edge is the clearance.
  const body = ctx.createLinearGradient(0, top, 0, bottom);
  body.addColorStop(0, '#11142f');
  body.addColorStop(0.55, '#1b3c57');
  body.addColorStop(1, '#2b7b88');
  ctx.fillStyle = body;
  ctx.fillRect(viewLeft, bottom, width, height);

  // Panel seams reinforce that this obstacle hangs from above.
  ctx.strokeStyle = 'rgba(120, 230, 240, 0.22)';
  ctx.lineWidth = 0.03;
  for (const fraction of [0.33, 0.66]) {
    const x = viewLeft + width * fraction;
    ctx.beginPath();
    ctx.moveTo(x, bottom + 0.12);
    ctx.lineTo(x, top);
    ctx.stroke();
  }
  for (let y = bottom + 0.9; y < top; y += 1.4) {
    ctx.beginPath();
    ctx.moveTo(viewLeft, y);
    ctx.lineTo(viewLeft + width, y);
    ctx.stroke();
  }

  // Bright cyan underside marks the crouch-under opening.
  ctx.fillStyle = '#7cf2f3';
  ctx.fillRect(viewLeft, bottom, width, 0.085);
  ctx.fillStyle = 'rgba(124, 242, 243, 0.35)';
  ctx.fillRect(viewLeft + 0.08, bottom + 0.085, width - 0.16, 0.055);

  // Small downward hazard notches stay inside the solid box.
  ctx.fillStyle = 'rgba(255, 224, 150, 0.72)';
  for (let i = 0; i < 3; i += 1) {
    const cx = viewLeft + (width * (i + 0.5)) / 3;
    ctx.beginPath();
    ctx.moveTo(cx - 0.075, bottom + 0.2);
    ctx.lineTo(cx + 0.075, bottom + 0.2);
    ctx.lineTo(cx, bottom + 0.11);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(184, 247, 252, 0.72)';
  ctx.lineWidth = 0.028;
  ctx.strokeRect(viewLeft, bottom, width, height);
}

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

/**
 * Icy-blue slow pickup: a frosted diamond with a six-armed snow crystal and a
 * breathing cyan halo, clearly distinct from the warm/crimson hazards.
 */
function drawSlowItem(
  ctx: CanvasRenderingContext2D,
  item: ItemSnapshot,
  viewLeft: number,
  step: number,
): void {
  const cx = viewLeft + item.width / 2;
  const cy = item.bottom + item.height / 2;
  const size = Math.min(item.width, item.height) * 0.5;
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.12);

  ctx.save();
  ctx.translate(cx, cy);

  // Cold halo that breathes with simulated time.
  const haloRadius = size * (2.0 + pulse * 0.25);
  const halo = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, haloRadius);
  halo.addColorStop(0, `rgba(140, 232, 255, ${(0.46 + pulse * 0.16).toFixed(3)})`);
  halo.addColorStop(0.45, 'rgba(74, 168, 255, 0.2)');
  halo.addColorStop(1, 'rgba(40, 110, 230, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, TAU);
  ctx.fill();

  // Frosted diamond body inside the item's closed pickup box.
  const diamond = ctx.createLinearGradient(0, size, 0, -size);
  diamond.addColorStop(0, '#123f73');
  diamond.addColorStop(0.48, '#2a8bd0');
  diamond.addColorStop(1, '#d9fbff');
  ctx.fillStyle = diamond;
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(size * 0.72, 0);
  ctx.lineTo(0, -size);
  ctx.lineTo(-size * 0.72, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(206, 247, 255, 0.95)';
  ctx.lineWidth = Math.max(0.022, size * 0.07);
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Six-armed snow crystal.
  const arm = size * 0.62;
  ctx.strokeStyle = 'rgba(236, 252, 255, 0.95)';
  ctx.lineWidth = Math.max(0.02, size * 0.065);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 3; i += 1) {
    const angle = (i * Math.PI) / 3 + step * 0.004;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    ctx.moveTo(-dx * arm, -dy * arm);
    ctx.lineTo(dx * arm, dy * arm);
    for (const direction of [1, -1]) {
      const tipX = dx * arm * direction;
      const tipY = dy * arm * direction;
      const baseX = tipX - dx * arm * 0.34 * direction;
      const baseY = tipY - dy * arm * 0.34 * direction;
      for (const side of [1, -1]) {
        const branchAngle = angle + (side * Math.PI) / 3;
        ctx.moveTo(baseX, baseY);
        ctx.lineTo(
          baseX + Math.cos(branchAngle) * arm * 0.26 * direction,
          baseY + Math.sin(branchAngle) * arm * 0.26 * direction,
        );
      }
    }
  }
  ctx.stroke();

  ctx.fillStyle = '#f2feff';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.025, size * 0.11), 0, TAU);
  ctx.fill();
  ctx.restore();
}

/**
 * Fiery-orange impact pickup: a left-pointing, hex-shouldered ram with two
 * bright chevrons and an amber halo. It is intentionally angular and warm,
 * clearly distinct from the icy-blue diamond/snowflake slow pickup.
 */
function drawKnockbackItem(
  ctx: CanvasRenderingContext2D,
  item: ItemSnapshot,
  viewLeft: number,
  step: number,
): void {
  const cx = viewLeft + item.width / 2;
  const cy = item.bottom + item.height / 2;
  const size = Math.min(item.width, item.height) * 0.5;
  const halfHeight = size * 0.86;
  const halfWidth = size * 0.95;
  const pulse = 0.5 + 0.5 * Math.sin(step * 0.16 + 1.2);

  ctx.save();
  ctx.translate(cx, cy);

  // Hot amber halo that breathes with simulated time.
  const haloRadius = size * (2.0 + pulse * 0.3);
  const halo = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, haloRadius);
  halo.addColorStop(0, `rgba(255, 186, 92, ${(0.46 + pulse * 0.16).toFixed(3)})`);
  halo.addColorStop(0.45, 'rgba(255, 118, 60, 0.22)');
  halo.addColorStop(1, 'rgba(210, 60, 40, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, TAU);
  ctx.fill();

  // Angular ram body inside the pickup box, with its point facing left.
  const body = ctx.createLinearGradient(-halfWidth, 0, halfWidth, 0);
  body.addColorStop(0, '#fff0b0');
  body.addColorStop(0.32, '#ffb347');
  body.addColorStop(0.72, '#e75b2c');
  body.addColorStop(1, '#8e1f2e');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-halfWidth, 0);
  ctx.lineTo(-halfWidth * 0.34, halfHeight);
  ctx.lineTo(halfWidth * 0.58, halfHeight);
  ctx.lineTo(halfWidth, halfHeight * 0.45);
  ctx.lineTo(halfWidth, -halfHeight * 0.45);
  ctx.lineTo(halfWidth * 0.58, -halfHeight);
  ctx.lineTo(-halfWidth * 0.34, -halfHeight);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 246, 214, 0.95)';
  ctx.lineWidth = Math.max(0.022, size * 0.07);
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Two bold left-pointing chevrons read as "knockback" rather than "slow".
  ctx.strokeStyle = 'rgba(255, 249, 232, 0.96)';
  ctx.lineWidth = Math.max(0.028, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 2; i += 1) {
    const shaft = size * (0.46 - i * 0.42);
    ctx.beginPath();
    ctx.moveTo(shaft + size * 0.34, -size * 0.34);
    ctx.lineTo(shaft - size * 0.2, 0);
    ctx.lineTo(shaft + size * 0.34, size * 0.34);
    ctx.stroke();
  }

  // Short speed streaks behind the ram, still inside the pickup box.
  ctx.strokeStyle = `rgba(255, 214, 140, ${(0.5 + pulse * 0.3).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.018, size * 0.05);
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    const y = (i - 1) * size * 0.3;
    ctx.beginPath();
    ctx.moveTo(halfWidth + size * 0.04, y);
    ctx.lineTo(halfWidth + size * 0.24, y);
    ctx.stroke();
  }

  ctx.restore();
}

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

  // Contact shadow stays on the ground and tightens while the runner is in the air.
  const lift = Math.max(0, footY);
  const shadowScale = Math.max(0.35, 1 - lift * 0.16);
  ctx.save();
  ctx.fillStyle = `rgba(6, 7, 20, ${(0.45 * shadowScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(viewX + 0.03, 0.03, 0.4 * shadowScale, 0.05 * shadowScale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (airborne) {
    drawJumpArc(ctx, snapshot, viewX);
  }

  ctx.save();
  ctx.translate(viewX, footY);

  if (doubleJump) {
    // Cool burst and a fast full twirl: only the fixed double jump shows this.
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

  // Recovering from a hit changes the pose: a mild backward lean for an ordinary
  // slowdown, and a lower, visibly shaking crouch for a full-stall recovery. Only
  // grounded standing poses are tilted so airborne arcs and the crouch hitbox
  // keep their established silhouettes.
  if (player.recovering && !airborne && !player.crouching) {
    const fullStall = player.fullStallUsedThisRecovery;
    const shake = Math.sin(snapshot.step * (fullStall ? 1.65 : 0.9));
    ctx.rotate((fullStall ? -0.16 : -0.055) + shake * (fullStall ? 0.045 : 0.016));
    ctx.scale(1, fullStall ? 0.9 : 0.97);
  }

  if (player.crouching) {
    drawCrouchedRunner(ctx, player.airborne, player.hitbox.height);
    ctx.restore();
    return;
  }

  const phase = snapshot.distance * 2.6;
  const flutter = Math.sin(phase * 0.5) * 0.045;

  // Scarf trailing behind the runner.
  ctx.strokeStyle = '#ff6f61';
  ctx.lineWidth = 0.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.08, 0.76);
  ctx.quadraticCurveTo(-0.3, 0.8 + flutter, -0.52, 0.71 - flutter);
  ctx.stroke();

  if (airborne) {
    if (doubleJump) {
      drawDoubleJumpLeg(ctx, 0);
      drawDoubleJumpLeg(ctx, 1);
    } else {
      drawAirLeg(ctx, player.verticalSpeed, 0);
      drawAirLeg(ctx, player.verticalSpeed, 1);
    }
  } else {
    drawLeg(ctx, phase, 0);
    drawLeg(ctx, phase + Math.PI, 1);
    drawArm(ctx, phase + Math.PI);
  }

  // Torso and shorts.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.roundRect(-0.2, 0.38, 0.4, 0.4, 0.12);
  ctx.fill();
  ctx.fillStyle = '#ff8c5a';
  ctx.beginPath();
  ctx.roundRect(-0.2, 0.38, 0.4, 0.12, 0.08);
  ctx.fill();

  if (airborne) {
    if (doubleJump) {
      drawDoubleJumpArm(ctx, 0);
      drawDoubleJumpArm(ctx, 1);
    } else {
      drawAirArm(ctx, player.verticalSpeed, 0);
      drawAirArm(ctx, player.verticalSpeed, 1);
    }
  } else {
    drawArm(ctx, phase);
  }

  // Head with a dark hair cap; total visual height stays within the 1 m standing box.
  ctx.fillStyle = '#ffe0b8';
  ctx.beginPath();
  ctx.arc(0.06, 0.885, 0.115, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#2b2140';
  ctx.beginPath();
  ctx.arc(0.05, 0.905, 0.115, Math.PI * 0.05, Math.PI * 1.12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1d1730';
  ctx.beginPath();
  ctx.arc(0.11, 0.9, 0.018, 0, TAU);
  ctx.fill();

  ctx.restore();
}

/**
 * Death snail: a small grounded body whose visible silhouette stays inside the
 * closed hitbox from the public snapshot, wrapped in a breathing sickly glow.
 * Every detail derives from snapshot values, so the glow freezes with a caught
 * run while the renderer never touches rule state or clamps the snail onscreen.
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

  // Sickly green aura, strongest around the shell and breathing with simulated time.
  const glowRadius = Math.max(w, h) * (1.9 + pulse * 0.25);
  const glow = ctx.createRadialGradient(
    viewCenter,
    base + h * 0.5,
    h * 0.08,
    viewCenter,
    base + h * 0.5,
    glowRadius,
  );
  glow.addColorStop(0, `rgba(158, 255, 208, ${(0.38 + pulse * 0.16).toFixed(3)})`);
  glow.addColorStop(0.45, 'rgba(108, 240, 190, 0.17)');
  glow.addColorStop(1, 'rgba(72, 200, 180, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(viewCenter, base + h * 0.5, glowRadius, glowRadius * 0.82, 0, 0, TAU);
  ctx.fill();

  // Cold contact shadow keeps the body glued to the baseline.
  ctx.fillStyle = 'rgba(4, 8, 18, 0.5)';
  ctx.beginPath();
  ctx.ellipse(viewCenter - w * 0.04, base + h * 0.03, w * 0.5, h * 0.08, 0, 0, TAU);
  ctx.fill();

  ctx.translate(viewCenter, base);

  // Slime foot: the widest part of the body, inside the hitbox.
  ctx.fillStyle = '#1d4a4c';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.16, w * 0.48, h * 0.16, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(133, 255, 204, 0.55)';
  ctx.lineWidth = Math.max(0.014, h * 0.025);
  ctx.beginPath();
  ctx.ellipse(0, h * 0.16, w * 0.48, h * 0.16, 0, Math.PI * 0.05, Math.PI * 0.95);
  ctx.stroke();

  // Shell spiral with a cold inner glint.
  const shellX = -w * 0.06;
  const shellY = h * 0.53;
  const shellRadius = h * 0.36;
  const shell = ctx.createRadialGradient(
    shellX - shellRadius * 0.35,
    shellY + shellRadius * 0.35,
    shellRadius * 0.08,
    shellX,
    shellY,
    shellRadius,
  );
  shell.addColorStop(0, '#9df5d0');
  shell.addColorStop(0.3, '#3d9a94');
  shell.addColorStop(0.68, '#1b3f5d');
  shell.addColorStop(1, '#0c1730');
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.arc(shellX, shellY, shellRadius, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 255, 226, 0.8)';
  ctx.lineWidth = Math.max(0.016, h * 0.032);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(160, 255, 215, 0.62)';
  ctx.lineWidth = Math.max(0.012, h * 0.026);
  ctx.beginPath();
  const spiralSamples = 32;
  for (let i = 0; i <= spiralSamples; i += 1) {
    const progress = i / spiralSamples;
    const angle = progress * TAU * 1.7;
    const radius = shellRadius * (0.12 + progress * 0.72);
    const px = shellX + Math.cos(angle) * radius;
    const py = shellY + Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.stroke();

  // Head and eye stalks reaching up inside the box; the glints are the unmistakable glow.
  ctx.fillStyle = '#2d6d61';
  ctx.beginPath();
  ctx.ellipse(w * 0.31, h * 0.33, w * 0.15, h * 0.2, -0.18, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#5fc9a6';
  ctx.lineWidth = Math.max(0.028, h * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.3, h * 0.42);
  ctx.lineTo(w * 0.3, h * 0.71);
  ctx.moveTo(w * 0.38, h * 0.4);
  ctx.lineTo(w * 0.43, h * 0.64);
  ctx.stroke();

  const eyePulse = 0.75 + 0.25 * pulse;
  ctx.fillStyle = `rgba(222, 255, 230, ${eyePulse.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(w * 0.3, h * 0.735, h * 0.055, 0, TAU);
  ctx.arc(w * 0.43, h * 0.665, h * 0.047, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#0b2428';
  ctx.beginPath();
  ctx.arc(w * 0.31, h * 0.735, h * 0.022, 0, TAU);
  ctx.arc(w * 0.438, h * 0.665, h * 0.019, 0, TAU);
  ctx.fill();

  // Motes of green light drift upward from the shell (render-only; frozen with the step).
  for (let i = 0; i < 4; i += 1) {
    const phase = step * 0.035 + i * 0.27;
    const rise = ((phase % 1) + 1) % 1;
    const moteX = shellX + Math.sin(phase * TAU) * w * 0.22 + (i - 1.5) * w * 0.08;
    // Motes stay inside the closed visible body box so they scale/settle with growth.
    const moteY = h * 0.62 + rise * h * 0.3;
    ctx.fillStyle = `rgba(164, 255, 205, ${(0.5 * (1 - rise)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(moteX, moteY, Math.max(0.012, h * 0.025 * (1 - rise * 0.5)), 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Subtle mint shimmer over still-protected growth strips. It is attached to the
 * snail's world geometry (not a HUD bar) and disappears once each band expires.
 */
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
      ctx.fillStyle = `rgba(150, 255, 220, ${(0.035 + 0.03 * pulse).toFixed(3)})`;
      ctx.fillRect(
        region.left - snapshot.cameraX,
        region.bottom,
        region.width,
        region.height,
      );
    }
  }
  ctx.save();
  ctx.setLineDash([0.18, 0.14]);
  ctx.lineDashOffset = -((snapshot.step * 0.025) % 1000);
  ctx.strokeStyle = `rgba(164, 255, 225, ${(0.18 + 0.12 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.035;
  ctx.strokeRect(
    box.left - snapshot.cameraX,
    box.bottom + 0.02,
    box.width,
    Math.max(0, box.height - 0.04),
  );
  ctx.restore();
}

/**
 * Cold blue slow feedback layered over the sickly green snail glow: an icy
 * aura, a dashed frost ring hugging the complete hitbox, and drifting snow
 * crystals. It scales with the same hitbox as the body and only reads snapshot.
 */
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
  aura.addColorStop(0, `rgba(108, 210, 255, ${(0.22 + pulse * 0.08).toFixed(3)})`);
  aura.addColorStop(0.55, 'rgba(72, 150, 255, 0.12)');
  aura.addColorStop(1, 'rgba(48, 110, 255, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.ellipse(viewCenter, base + h * 0.5, radius, radius * 0.85, 0, 0, TAU);
  ctx.fill();

  // Icy dashed ring on the closed collision box: the same geometry used for rules.
  ctx.save();
  ctx.setLineDash([Math.max(0.12, h * 0.09), Math.max(0.08, h * 0.06)]);
  ctx.lineDashOffset = -((step * Math.max(0.12, h * 0.03)) % 1000);
  ctx.strokeStyle = `rgba(150, 235, 255, ${(0.45 + pulse * 0.25).toFixed(3)})`;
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
    const phase = (((step * 0.02 + i * 0.173) % 1) + 1) % 1;
    const fx = viewCenter + Math.sin(phase * TAU * 1.5 + i) * w * 0.28;
    const fy = base + h * (0.92 - phase * 0.78);
    const r = Math.max(0.02, Math.min(w, h) * 0.022);
    ctx.strokeStyle = `rgba(205, 246, 255, ${(0.7 * (1 - phase)).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.012, r * 0.45);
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
 * Render-only auto-throw: a picked item launches a cyan comet from its pickup
 * spot toward the snail, with a pickup ring at the original spot. The actual
 * hit, slow and growth already happened on the pickup step; this never blocks
 * or delays any rule and only derives its motion from public snapshot fields.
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

    // Pickup burst ring remains visible at the track spot even if the snail is
    // off-screen and the comet leaves the view immediately.
    const isKnockback = item.kind === 'knockback';
    ctx.save();
    const burstRadius = Math.min(item.width, item.height) * (0.55 + progress * 1.7);
    ctx.strokeStyle = isKnockback
      ? `rgba(255, 176, 86, ${(0.7 * (1 - progress)).toFixed(3)})`
      : `rgba(170, 242, 255, ${(0.68 * (1 - progress)).toFixed(3)})`;
    ctx.lineWidth = 0.05;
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
    const glowRadius = 0.5;
    const glow = ctx.createRadialGradient(x, y, 0.02, x, y, glowRadius);
    if (isKnockback) {
      glow.addColorStop(0, 'rgba(255, 242, 202, 0.9)');
      glow.addColorStop(0.4, 'rgba(255, 150, 74, 0.44)');
      glow.addColorStop(1, 'rgba(210, 62, 40, 0)');
    } else {
      glow.addColorStop(0, 'rgba(206, 248, 255, 0.85)');
      glow.addColorStop(0.4, 'rgba(104, 208, 255, 0.4)');
      glow.addColorStop(1, 'rgba(64, 140, 255, 0)');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, glowRadius, 0, TAU);
    ctx.fill();

    // Short trailing streak shows the automatic leftward throw direction.
    const trailProgress = Math.max(0, progress - 0.3);
    const trailX = fromX + (targetX - fromX) * trailProgress;
    const trailY =
      fromY + (targetY - fromY) * trailProgress + Math.sin(trailProgress * Math.PI) * 0.22;
    ctx.strokeStyle = isKnockback
      ? `rgba(255, 168, 92, ${(0.6 * (1 - progress * 0.5)).toFixed(3)})`
      : `rgba(140, 228, 255, ${(0.55 * (1 - progress * 0.5)).toFixed(3)})`;
    ctx.lineWidth = 0.085;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(trailX, trailY);
    ctx.lineTo(x, y);
    ctx.stroke();

    ctx.fillStyle = isKnockback ? '#fff2cf' : '#e9fcff';
    ctx.beginPath();
    ctx.arc(x, y, 0.12, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = isKnockback
      ? 'rgba(255, 132, 60, 0.95)'
      : 'rgba(112, 214, 255, 0.9)';
    ctx.lineWidth = 0.04;
    ctx.stroke();
    ctx.restore();
  }
}

const KNOCKBACK_IMPACT_VISUAL_STEPS = 16;

/**
 * Snapshot-only knockback feedback: a warm shock ring and recoil chevrons
 * trailing off the snail's leading edge show the instant backward push. It
 * scales with the grown hitbox, freezes with a caught run, and never alters
 * rule state or draws a HUD value.
 */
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

  // Warm flash localized on the snail body, matching the knockback item family.
  const flashRadius = Math.max(box.width, box.height) * (0.95 + progress * 0.3);
  const flash = ctx.createRadialGradient(
    centerX,
    centerY,
    Math.min(box.width, box.height) * 0.08,
    centerX,
    centerY,
    flashRadius,
  );
  flash.addColorStop(0, `rgba(255, 232, 168, ${(0.3 * alphaScale).toFixed(3)})`);
  flash.addColorStop(0.5, `rgba(255, 138, 66, ${(0.16 * alphaScale).toFixed(3)})`);
  flash.addColorStop(1, 'rgba(220, 72, 46, 0)');
  ctx.fillStyle = flash;
  ctx.beginPath();
  ctx.ellipse(centerX, centerY, flashRadius, flashRadius * 0.85, 0, 0, TAU);
  ctx.fill();

  // Expanding shock rings hug the complete grown box.
  const ringWidth = Math.max(0.03, Math.min(box.width, box.height) * 0.035);
  for (let i = 0; i < 2; i += 1) {
    const ringProgress = Math.min(1, progress + i * 0.22);
    const ringAlpha = (0.7 - i * 0.28) * fade * strength;
    if (ringAlpha <= 0.01) {
      continue;
    }
    ctx.strokeStyle = `rgba(255, 188, 100, ${ringAlpha.toFixed(3)})`;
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

  // Recoil chevrons point left, trailing off the snail's right edge as the
  // body is pushed back along the track.
  const chevron = Math.max(0.12, Math.min(box.height * 0.16, 0.75));
  ctx.strokeStyle = `rgba(255, 244, 210, ${(0.82 * fade * strength).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.035, chevron * 0.26);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i += 1) {
    const drift = progress * (chevron * 1.6 + box.width * 0.06);
    const tipX = centerX + box.width * 0.5 + chevron * (0.45 + i * 0.85) + drift;
    const tipY = centerY + (i - 1) * chevron * 1.55;
    ctx.beginPath();
    ctx.moveTo(tipX + chevron * 0.62, tipY + chevron * 0.72);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX + chevron * 0.62, tipY - chevron * 0.72);
    ctx.stroke();
  }

  ctx.restore();
}

/** A cold crimson wash over the frozen field once the runner has been caught. */
function drawCaughtAtmosphere(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
): void {
  if (snapshot.phase !== 'caught') {
    return;
  }
  const world = gameData.world;
  const wash = ctx.createRadialGradient(
    world.width * 0.4,
    world.height * 0.48,
    1.2,
    world.width * 0.4,
    world.height * 0.48,
    world.width * 0.62,
  );
  wash.addColorStop(0, 'rgba(120, 20, 46, 0.04)');
  wash.addColorStop(0.6, 'rgba(74, 12, 40, 0.2)');
  wash.addColorStop(1, 'rgba(20, 4, 22, 0.58)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, world.width, world.height);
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
    const glow = ctx.createRadialGradient(-0.12, 0.06, 0.02, -0.12, 0.06, 0.55);
    glow.addColorStop(0, 'rgba(255, 196, 110, 0.34)');
    glow.addColorStop(0.55, 'rgba(255, 143, 92, 0.16)');
    glow.addColorStop(1, 'rgba(255, 143, 92, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(-0.14, 0.07, 0.62, 0.18, 0, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 214, 140, ${(0.38 + 0.22 * pulse).toFixed(3)})`;
    ctx.lineWidth = 0.04;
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

  const pool = ctx.createRadialGradient(-0.16, 0.08, 0.03, -0.16, 0.08, 0.95);
  pool.addColorStop(0, 'rgba(255, 90, 104, 0.5)');
  pool.addColorStop(0.45, 'rgba(143, 46, 116, 0.32)');
  pool.addColorStop(1, 'rgba(72, 26, 96, 0)');
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.ellipse(-0.18, 0.08, 1.0, 0.26, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 123, 122, ${(0.42 + 0.26 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.045;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    const y = 0.08 + i * 0.075;
    ctx.beginPath();
    ctx.moveTo(-0.25, y);
    ctx.quadraticCurveTo(-0.6 - i * 0.08, y + 0.06, -0.82 - i * 0.12, y - 0.015);
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(255, 180, 162, ${(0.4 + 0.3 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.034;
  for (let i = 0; i < 4; i += 1) {
    const y = 0.22 + i * 0.16;
    const drift = ((snapshot.step + i * 5) % 7) * 0.03;
    ctx.beginPath();
    ctx.moveTo(-0.3 - drift, y);
    ctx.lineTo(-0.76 - drift - i * 0.08, y + 0.04);
    ctx.stroke();
  }

  const radius = 0.52 + pulse * 0.07;
  ctx.strokeStyle = `rgba(185, 241, 255, ${(0.48 + 0.22 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.04;
  for (let i = 0; i < 3; i += 1) {
    const start = -0.5 + i * (TAU / 3) + pulse * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0.5, radius, start, start + 0.72);
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(255, 99, 112, ${(0.42 + 0.25 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.032;
  for (let i = 0; i < 3; i += 1) {
    const start = 0.3 + i * (TAU / 3) - pulse * 0.1;
    ctx.beginPath();
    ctx.arc(0, 0.5, radius - 0.075, start, start + 0.5);
    ctx.stroke();
  }

  if (player.speed === 0) {
    ctx.strokeStyle = 'rgba(255, 233, 207, 0.85)';
    ctx.lineWidth = 0.045;
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * TAU) / 8 + 0.22;
      const inner = 0.62;
      const outer = 0.95 + (i % 2) * 0.12;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, 0.5 + Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, 0.5 + Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 242, 227, 0.84)';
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

/**
 * Low runner silhouette. The snapshot's tightened hitbox height scales the pose,
 * so the visible body stays inside the same top edge used for collision.
 */
function drawCrouchedRunner(
  ctx: CanvasRenderingContext2D,
  airborne: boolean,
  hitboxHeight: number,
): void {
  const designHeight = gameData.player.crouchingHeight;
  ctx.save();
  ctx.scale(1, hitboxHeight / designHeight);

  // Scarf stays tucked close so the whole silhouette respects the low box.
  ctx.strokeStyle = '#ff6f61';
  ctx.lineWidth = 0.085;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.04, 0.29);
  ctx.quadraticCurveTo(-0.14, 0.36, -0.24, 0.3);
  ctx.stroke();

  if (airborne) {
    // Knees to the chest and feet tucked up: visibly different from a grounded squat.
    drawCrouchedLeg(ctx, -0.045, 0.235, -0.19, 0.315, -0.075, 0.155, '#33457d');
    drawCrouchedLeg(ctx, 0.06, 0.235, 0.205, 0.3, 0.09, 0.145, '#29386a');
  } else {
    // Grounded squat: knees out and feet still on the baseline.
    drawCrouchedLeg(ctx, -0.055, 0.215, -0.22, 0.165, -0.105, 0.03, '#33457d');
    drawCrouchedLeg(ctx, 0.06, 0.21, 0.205, 0.13, 0.09, 0.03, '#29386a');
  }

  // Compressed torso, shorts and a low tuck.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.roundRect(-0.19, 0.105, 0.38, 0.195, 0.095);
  ctx.fill();
  ctx.fillStyle = '#ff8c5a';
  ctx.beginPath();
  ctx.roundRect(-0.19, 0.105, 0.38, 0.08, 0.06);
  ctx.fill();

  // Arms wrap around the folded knees.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (airborne) {
    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(-0.03, 0.25);
    ctx.lineTo(-0.17, 0.17);
    ctx.lineTo(0.02, 0.17);
    ctx.stroke();
    ctx.strokeStyle = '#d9963c';
    ctx.beginPath();
    ctx.moveTo(0.05, 0.25);
    ctx.lineTo(0.18, 0.2);
    ctx.lineTo(0.17, 0.16);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(0.04, 0.25);
    ctx.lineTo(0.18, 0.18);
    ctx.lineTo(0.2, 0.11);
    ctx.stroke();
    ctx.strokeStyle = '#d9963c';
    ctx.beginPath();
    ctx.moveTo(-0.02, 0.24);
    ctx.lineTo(0.11, 0.16);
    ctx.lineTo(0.16, 0.1);
    ctx.stroke();
  }

  // Head tucked low; the hair cap and eye remain inside the 0.50 m pose.
  ctx.fillStyle = '#ffe0b8';
  ctx.beginPath();
  ctx.arc(0.09, 0.345, 0.09, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#2b2140';
  ctx.beginPath();
  ctx.arc(0.08, 0.36, 0.09, Math.PI * 0.05, Math.PI * 1.12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1d1730';
  ctx.beginPath();
  ctx.arc(0.14, 0.35, 0.017, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawCrouchedLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  kneeX: number,
  kneeY: number,
  footX: number,
  footY: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY);
  ctx.stroke();

  ctx.strokeStyle = '#f8f3e7';
  ctx.lineWidth = 0.065;
  ctx.beginPath();
  ctx.moveTo(footX - 0.018, footY);
  ctx.lineTo(footX + 0.1, footY);
  ctx.stroke();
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
  ctx.lineWidth = 0.034;
  ctx.lineCap = 'round';
  ctx.strokeStyle =
    player.jumpType === 'double'
      ? 'rgba(124, 236, 255, 0.42)'
      : player.jumpDriveActive
        ? 'rgba(255, 218, 130, 0.55)'
        : 'rgba(255, 230, 180, 0.32)';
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

/** Warm upward chevrons below the feet while the hold profile is still driving. */
function drawHoldDrive(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot): void {
  const pulse = 0.5 + 0.5 * Math.sin(snapshot.step * 0.55);
  ctx.save();
  ctx.strokeStyle = `rgba(255, 214, 120, ${(0.45 + 0.35 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.04;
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

/** Cool shock ring, dashed halo and downward chevrons exclusive to the air jump. */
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
  ctx.strokeStyle = `rgba(124, 236, 255, ${(0.82 - 0.5 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(0, 0.5, 0.58 + progress * 0.42, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = `rgba(214, 250, 255, ${(0.62 - 0.36 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.03;
  ctx.setLineDash([0.14, 0.1]);
  ctx.beginPath();
  ctx.arc(0, 0.5, 0.36 + progress * 0.3, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Concentric downward chevrons below the feet, unlike the warm first-jump drive.
  ctx.strokeStyle = `rgba(124, 236, 255, ${(0.6 - 0.25 * progress).toFixed(3)})`;
  ctx.lineWidth = 0.045;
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

/** Tucked legs of the fixed air jump. */
function drawDoubleJumpLeg(ctx: CanvasRenderingContext2D, variant: number): void {
  const hipX = variant === 0 ? -0.07 : 0.07;
  const hipY = 0.44;
  const kneeX = hipX + (variant === 0 ? 0.14 : -0.14);
  const kneeY = 0.3;
  const footX = variant === 0 ? -0.03 : 0.03;
  const footY = 0.39;

  ctx.strokeStyle = variant === 0 ? '#33457d' : '#29386a';
  ctx.lineWidth = 0.105;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY);
  ctx.stroke();

  ctx.strokeStyle = '#f8f3e7';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(footX - 0.02, footY);
  ctx.lineTo(footX + (variant === 0 ? 0.11 : -0.11), footY);
  ctx.stroke();
}

/** Raised, open arms of the fixed air jump. */
function drawDoubleJumpArm(ctx: CanvasRenderingContext2D, variant: number): void {
  const shoulderX = variant === 0 ? -0.05 : 0.03;
  const shoulderY = 0.72;
  const elbowX = shoulderX + (variant === 0 ? -0.2 : 0.22);
  const elbowY = 0.84;
  const handX = elbowX + (variant === 0 ? -0.08 : 0.1);
  const handY = 0.96;

  ctx.strokeStyle = variant === 0 ? '#d9963c' : '#ffb84d';
  ctx.lineWidth = 0.085;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
}

function drawAirLeg(ctx: CanvasRenderingContext2D, verticalSpeed: number, variant: number): void {
  const rising = Math.max(-1, Math.min(1, verticalSpeed / 7));
  const hipX = variant === 0 ? -0.07 : 0.07;
  const hipY = 0.44;
  const kneeX = hipX + (variant === 0 ? -0.1 : 0.16);
  const kneeY = 0.26 + rising * 0.03;
  const footX = kneeX + (variant === 0 ? 0.08 : -0.1);
  const footY = 0.11 - rising * 0.03;

  ctx.strokeStyle = variant === 0 ? '#33457d' : '#29386a';
  ctx.lineWidth = 0.105;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY);
  ctx.stroke();

  ctx.strokeStyle = '#f8f3e7';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(footX - 0.02, footY);
  ctx.lineTo(footX + 0.11, footY);
  ctx.stroke();
}

function drawAirArm(ctx: CanvasRenderingContext2D, verticalSpeed: number, variant: number): void {
  const rising = Math.max(-1, Math.min(1, verticalSpeed / 7));
  const shoulderX = variant === 0 ? -0.05 : 0.03;
  const shoulderY = 0.72;
  const elbowX = shoulderX + (variant === 0 ? -0.13 : 0.16) + rising * 0.02;
  const elbowY = 0.66 + rising * 0.09 - (variant === 0 ? 0.04 : 0);
  const handX = elbowX + (variant === 0 ? -0.11 : 0.1);
  const handY = elbowY + 0.12 - rising * 0.08;

  ctx.strokeStyle = variant === 0 ? '#d9963c' : '#ffb84d';
  ctx.lineWidth = 0.085;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
}

function drawLeg(ctx: CanvasRenderingContext2D, phase: number, variant: number): void {
  const swing = Math.sin(phase);
  const lift = Math.max(0, Math.cos(phase));
  const footX = swing * 0.25;
  const footY = 0.025 + lift * 0.14;
  const kneeX = footX * 0.55 + 0.05;
  const kneeY = 0.23 + lift * 0.03;

  ctx.strokeStyle = variant === 0 ? '#33457d' : '#29386a';
  ctx.lineWidth = 0.105;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0.44);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY);
  ctx.stroke();

  ctx.strokeStyle = '#f8f3e7';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(footX - 0.02, footY);
  ctx.lineTo(footX + 0.11, footY);
  ctx.stroke();
}

function drawArm(ctx: CanvasRenderingContext2D, phase: number): void {
  const swing = Math.sin(phase);
  const shoulderX = 0.02;
  const shoulderY = 0.72;
  const elbowX = shoulderX + swing * 0.11 + 0.05;
  const elbowY = 0.58;
  const handX = elbowX + swing * 0.16 + 0.06;
  const handY = 0.56 + Math.abs(swing) * 0.08;

  ctx.strokeStyle = '#ffb84d';
  ctx.lineWidth = 0.085;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
}
