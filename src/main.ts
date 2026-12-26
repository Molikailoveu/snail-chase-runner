import './styles.css';
import { preloadArt } from './art';
import { GameAudio } from './audio';
import { gameData } from './gameData';
import { GameSession } from './game/session';
import type { GameSnapshot } from './game/session';
import { drawGame } from './renderer';

/**
 * Browser host: start and result overlays, local best score, keyboard/pointer
 * activation, fixed-step requestAnimationFrame clock, and Canvas presentation.
 * All game rules live in GameSession; this file only reads snapshots, drains
 * events and calls public actions.
 */

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Page is missing required element #${id}`);
  }
  return element as T;
}

const stage = requireElement<HTMLDivElement>('stage');
const canvas = requireElement<HTMLCanvasElement>('game-canvas');
const context = canvas.getContext('2d');
const startOverlay = requireElement<HTMLElement>('overlay');
const resultOverlay = requireElement<HTMLElement>('result-overlay');
const hud = requireElement<HTMLElement>('hud');
const scoreValue = requireElement<HTMLElement>('score');
const runGuidance = requireElement<HTMLElement>('run-guidance');
const startBestValue = requireElement<HTMLElement>('best-score');
const resultScoreValue = requireElement<HTMLElement>('result-score');
const resultBestValue = requireElement<HTMLElement>('result-best');

const FIXED_STEP_SECONDS = gameData.simulation.fixedStepSeconds;
/** One-time guidance expires after about 3 seconds of simulated time (180 fixed steps). */
const GUIDANCE_VISIBLE_STEPS = Math.round(3 / FIXED_STEP_SECONDS);
/** Host audio; no AudioContext exists until the first start/restart gesture. */
const audio = new GameAudio();

/** Fixed localStorage namespace for the local best score (a non-negative integer). */
const BEST_SCORE_STORAGE_KEY = 'snail-chase-runner.bestScore';
/** Local marker: once the first-run guidance has been shown, never show it again. */
const GUIDANCE_STORAGE_KEY = 'snail-chase-runner.firstRunGuidanceSeen';
/** Browser-local time-to-value diagnostics; nothing is sent to a backend or shown in a HUD. */
const FIRST_RUN_MARK = 'snail:first-run-entered';
const TIME_TO_FIRST_RUN_MEASURE = 'snail:time-to-first-run';

/**
 * Reads the stored best score. Only finite non-negative integers (or strings
 * that parse as one) are accepted; missing, decimal, negative, non-numeric or
 * damaged content falls back to 0.
 */
function parseBestScore(raw: string | null): number {
  if (raw === null) {
    return 0;
  }
  const text = raw.trim();
  if (!/^\d+$/.test(text)) {
    return 0;
  }
  const value = Number(text);
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0 ? value : 0;
}

function loadBestScore(): number {
  try {
    return parseBestScore(window.localStorage.getItem(BEST_SCORE_STORAGE_KEY));
  } catch {
    return 0;
  }
}

function persistBestScore(value: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(value));
  } catch {
    // Unavailable or read-only storage only loses persistence; in-memory best still works.
  }
}

/** Reads the guidance marker; missing or failed storage falls back to this page's memory. */
function loadGuidanceSeen(): boolean {
  try {
    return window.localStorage.getItem(GUIDANCE_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function persistGuidanceSeen(): void {
  try {
    window.localStorage.setItem(GUIDANCE_STORAGE_KEY, '1');
  } catch {
    // The in-memory flag still limits the guidance to one showing on this page.
  }
}

/** True once the first-run guidance was shown this page or on an earlier visit. */
let guidanceSeen = loadGuidanceSeen();
let guidanceVisible = false;
let guidanceShownStep = 0;
/** True once this page load has marked its first successful entrance into running. */
let firstRunEntryRecorded = false;

/** Local best score shown on both overlays; memory stays authoritative if storage fails. */
let bestScore = loadBestScore();
/** True once the current caught run has updated the best score and result overlay. */
let runSettled = false;

/** Null until a start gesture; no session exists while the start overlay is shown. */
let session: GameSession | null = null;

/** Local art state: the loader runs once at page load and retries only after a failure. */
let artState: 'loading' | 'ready' | 'failed' = 'loading';
/** True between a start gesture and the art library becoming drawable. */
let artStartPending = false;
/** Error line appended to the start card only when a picture failed to load. */
let artErrorLine: HTMLElement | null = null;

let rafId: number | null = null;
/** Timestamp of the previous frame on the current uninterrupted active interval. */
let lastFrameTime: number | null = null;
let accumulator = 0;

/** Physical jump keys currently down; Space and ArrowUp share one logical key. */
const heldJumpKeys = new Set<string>();

function isJumpKey(code: string): boolean {
  return code === 'Space' || code === 'ArrowUp';
}

function isCrouchKey(code: string): boolean {
  return code === 'ArrowDown';
}

function resizeCanvas(): void {
  const rect = stage.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function resetClock(): void {
  accumulator = 0;
  lastFrameTime = null;
}

function showArtFailure(error: unknown): void {
  if (artErrorLine === null) {
    artErrorLine = document.createElement('p');
    artErrorLine.className = 'asset-error';
    artErrorLine.setAttribute('role', 'alert');
    const card = startOverlay.querySelector<HTMLElement>('.start-card') ?? startOverlay;
    card.append(artErrorLine);
  }
  const detail = error instanceof Error ? error.message : String(error);
  artErrorLine.textContent = `美术资源加载失败，请刷新页面或再次点击重试。${detail}`;
  artErrorLine.hidden = false;
}

function clearArtFailure(): void {
  if (artErrorLine !== null) {
    artErrorLine.hidden = true;
    artErrorLine.textContent = '';
  }
}

/**
 * Starts or retries the one local preload. A start gesture that arrived while
 * pictures were still loading is honoured here without calling audio.beginRun
 * a second time, so the run's single music pass is never restarted.
 */
function startArtLoad(): void {
  artState = 'loading';
  preloadArt().then(
    () => {
      artState = 'ready';
      clearArtFailure();
      if (artStartPending) {
        artStartPending = false;
        beginNewRun();
      }
    },
    (error: unknown) => {
      artState = 'failed';
      if (artStartPending) {
        artStartPending = false;
        audio.endRun();
      }
      showArtFailure(error);
    },
  );
}

function hideRunGuidance(): void {
  if (!guidanceVisible) {
    return;
  }
  guidanceVisible = false;
  guidanceShownStep = 0;
  runGuidance.hidden = true;
}

function showFirstRunGuidance(): void {
  if (guidanceSeen) {
    return;
  }
  guidanceSeen = true;
  persistGuidanceSeen();
  guidanceVisible = true;
  guidanceShownStep = session === null ? 0 : session.getSnapshot().step;
  runGuidance.hidden = false;
}

/** Snapshot-driven expiry: it freezes while paused and hides when the run is no longer running. */
function updateRunGuidance(snapshot: GameSnapshot): void {
  if (!guidanceVisible) {
    return;
  }
  if (
    snapshot.phase !== 'running' ||
    snapshot.step - guidanceShownStep >= GUIDANCE_VISIBLE_STEPS
  ) {
    hideRunGuidance();
  }
}

/** Marks this page load's first entrance into running; optional and never blocking. */
function recordTimeToFirstRun(): void {
  if (firstRunEntryRecorded) {
    return;
  }
  firstRunEntryRecorded = true;
  try {
    if (
      typeof performance === 'undefined' ||
      typeof performance.mark !== 'function' ||
      typeof performance.measure !== 'function'
    ) {
      return;
    }
    performance.mark(FIRST_RUN_MARK, { detail: { firstValueEvent: 'entered-running' } });
    performance.measure(TIME_TO_FIRST_RUN_MEASURE, { start: 0, end: FIRST_RUN_MARK });
  } catch {
    // Performance APIs are optional; never delay or block the first run.
  }
}

function renderCurrent(): void {
  if (session === null) {
    return;
  }
  const snapshot = session.getSnapshot();
  scoreValue.textContent = String(snapshot.score);
  if (context !== null) {
    drawGame(context, snapshot);
  }
  updateRunGuidance(snapshot);
}

function isActive(): boolean {
  return (
    session !== null &&
    session.getSnapshot().phase === 'running' &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  );
}

function stopLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  resetClock();
}

function requestNextFrame(): void {
  if (rafId === null && session !== null && isActive()) {
    rafId = window.requestAnimationFrame(frame);
  }
}

/**
 * The run has been caught: freeze on the final snapshot, update the local best
 * score once, and show the result overlay. Held keys from the dead run are
 * discarded so nothing leaks into the restart gesture or the next run.
 */
function finishRun(snapshot: GameSnapshot): void {
  if (runSettled) {
    return;
  }
  runSettled = true;
  heldJumpKeys.clear();
  hideRunGuidance();
  bestScore = Math.max(bestScore, snapshot.score);
  persistBestScore(bestScore);
  startBestValue.textContent = String(bestScore);
  resultScoreValue.textContent = String(snapshot.score);
  resultBestValue.textContent = String(bestScore);
  hud.hidden = true;
  startOverlay.hidden = true;
  resultOverlay.hidden = false;
  audio.endRun();
  stopLoop();
}

function frame(timestamp: number): void {
  rafId = null;

  if (session === null || !isActive()) {
    resetClock();
    return;
  }

  if (lastFrameTime === null) {
    // First frame of an active interval: it anchors the clock but consumes no time.
    lastFrameTime = timestamp;
  } else {
    // Only time inside one uninterrupted visible+focused interval is accumulated.
    accumulator += Math.max(0, (timestamp - lastFrameTime) / 1000);
    lastFrameTime = timestamp;
  }

  while (accumulator >= FIXED_STEP_SECONDS) {
    session.step();
    accumulator -= FIXED_STEP_SECONDS;
    if (session.getSnapshot().phase !== 'running') {
      finishRun(session.getSnapshot());
      break;
    }
  }

  // Drain once so audio and the one-time first-run guidance read the same events.
  const events = session.drainEvents();
  if (guidanceVisible && events.some((event) => event.type === 'crouchStarted')) {
    hideRunGuidance();
  }
  // Every drained domain event is mapped once to its event sound by the host.
  audio.handleEvents(events);
  renderCurrent();
  audio.update(session.getSnapshot());

  if (isActive()) {
    rafId = window.requestAnimationFrame(frame);
  } else {
    resetClock();
  }
}

/** Blur, hidden, pagehide: drop the partial accumulator and never replay the gap. */
function pause(): void {
  stopLoop();
  audio.pause();
  // Synthesize a release for held jump keys so nothing stays stuck across the pause.
  if (heldJumpKeys.size > 0) {
    heldJumpKeys.clear();
    if (session !== null && session.getSnapshot().phase === 'running') {
      session.releaseJump();
    }
  }
}

/** Focus or visibility restored: start a fresh clock interval from the same simulation step. */
function resume(): void {
  audio.resumeFromPause();
  if (session === null || session.getSnapshot().phase !== 'running') {
    return;
  }
  resetClock();
  requestNextFrame();
}

function beginNewRun(): void {
  session = new GameSession();
  runSettled = false;

  startOverlay.hidden = true;
  resultOverlay.hidden = true;
  hud.hidden = false;

  recordTimeToFirstRun();
  showFirstRunGuidance();

  resizeCanvas();
  resetClock();
  renderCurrent();
  requestNextFrame();
}

function startRun(): void {
  if (session !== null || artStartPending) {
    return;
  }

  // Web Audio must be unlocked synchronously inside the gesture. The session
  // is created as soon as the local pictures are ready; if they already are,
  // this is the same immediate start as before.
  audio.beginRun();
  if (artState === 'ready') {
    beginNewRun();
    return;
  }
  artStartPending = true;
  if (artState === 'failed') {
    startArtLoad();
  }
}

function restartRun(): void {
  if (session === null || session.getSnapshot().phase !== 'caught') {
    return;
  }

  // A brand-new session drops the old run's queues, events, timers and motion.
  audio.beginRun();
  beginNewRun();
}

window.addEventListener('keydown', (event) => {
  if (isJumpKey(event.code)) {
    // Game keys never scroll the page or activate a focused control.
    event.preventDefault();
    if (event.repeat) {
      return;
    }
    if (session === null) {
      // Start gesture: it only starts the run. The activating key still counts
      // as physically held so Space/↑ keep their fresh-press logical union.
      heldJumpKeys.clear();
      heldJumpKeys.add(event.code);
      startRun();
      return;
    }
    if (session.getSnapshot().phase === 'caught') {
      // Result gesture: it only restarts and is never queued as a jump in the new run.
      heldJumpKeys.clear();
      heldJumpKeys.add(event.code);
      restartRun();
      return;
    }
    const wasAnyHeld = heldJumpKeys.size > 0;
    heldJumpKeys.add(event.code);
    if (!wasAnyHeld) {
      session.pressJump();
    }
    return;
  }
  if (isCrouchKey(event.code)) {
    event.preventDefault();
    if (event.repeat) {
      return;
    }
    if (session !== null && session.getSnapshot().phase === 'running') {
      session.pressCrouch();
    }
  }
});

window.addEventListener('keyup', (event) => {
  if (isJumpKey(event.code)) {
    event.preventDefault();
    const wasHeld = heldJumpKeys.delete(event.code);
    if (wasHeld && heldJumpKeys.size === 0 && session !== null) {
      if (session.getSnapshot().phase === 'running') {
        session.releaseJump();
      }
    }
    return;
  }
  if (isCrouchKey(event.code)) {
    event.preventDefault();
  }
});

// The whole start overlay (including its button) starts a run; during play it
// is hidden, so pointer input never reaches gameplay. The result overlay only
// exists while caught and restarts with a fresh session.
startOverlay.addEventListener('click', () => {
  if (session !== null) {
    return;
  }
  heldJumpKeys.clear();
  startRun();
});

resultOverlay.addEventListener('click', () => {
  if (session === null || session.getSnapshot().phase !== 'caught') {
    return;
  }
  heldJumpKeys.clear();
  restartRun();
});

window.addEventListener('blur', pause);
window.addEventListener('focus', resume);
window.addEventListener('pagehide', pause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
  } else {
    resume();
  }
});
window.addEventListener('resize', () => {
  resizeCanvas();
  renderCurrent();
});

startBestValue.textContent = String(bestScore);
resultBestValue.textContent = String(bestScore);
resizeCanvas();
startArtLoad();
