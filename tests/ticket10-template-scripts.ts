import { gameData } from '../src/gameData';
import type { ObstacleData, TrackTemplate } from '../src/gameData';
import { GameSession } from '../src/game/session';
import type { GameEvent, GameSessionConfig } from '../src/game/session';

/**
 * Public-seam validation scripts for the authored track templates.
 *
 * The templates are laid out from a small set of hand-designed motifs, and a
 * group is always one of:
 *   - hanging obstacles only: one crouch press just before the first one
 *     clears the whole group (a crouch lasts 0.60 s);
 *   - one low obstacle: one short first jump (released after one step), timed
 *     so its 1.2 m arc is already above 0.8 m across the whole obstacle;
 *   - several low obstacles: a short first jump, then the fixed air jump
 *     0.30 s later, which keeps the runner above 0.8 m across the group while
 *     landing early enough to meet the next dense group;
 *   - a pit: one long first jump centred over the gap.
 * The trigger offsets below are the public snapshot offsets at which the
 * script presses its key: they are chosen so the action is completed before
 * the body reaches the group, independent of any private state.
 */
export type ScriptInput = 'pressJump' | 'releaseJump' | 'pressCrouch';

export interface ScriptInputStep {
  /** Fixed-step delay after the plan's trigger iteration. */
  readonly delay: number;
  readonly input: ScriptInput;
}

export interface ScriptPlan {
  /** Index of the first obstacle of the group in template.obstacles. */
  readonly index: number;
  /** Template offsetX at which the plan starts. */
  readonly triggerOffset: number;
  readonly inputs: readonly ScriptInputStep[];
}

const LONG_JUMP_HOLD_STEPS = 21;
const LONG_JUMP_AIR_STEPS = 52;

/**
 * Derives the script plans for one authored template at a given normal
 * speed. Distances are the template-geometry thresholds; only public
 * snapshot fields (template offsetX, player.grounded) are read at runtime.
 */
export function plansForTemplate(
  template: TrackTemplate,
  speed: number,
): readonly ScriptPlan[] {
  const groups = new Map<string, ObstacleData[]>();
  template.obstacles.forEach((obstacle, index) => {
    const key = obstacle.groupId ?? `solo-${index}`;
    const members = groups.get(key) ?? [];
    members.push(obstacle);
    groups.set(key, members);
  });
  const plans: ScriptPlan[] = [];
  for (const members of groups.values()) {
    const first = members[0]!;
    const index = template.obstacles.indexOf(first);
    const kind = first.kind;
    for (const member of members) {
      if (member.kind !== kind) {
        throw new Error(
          `group ${first.groupId ?? first.id} of ${template.id} mixes obstacle kinds`,
        );
      }
    }
    if (kind === 'high') {
      plans.push({
        index,
        triggerOffset: first.x - 0.25 * speed,
        inputs: [{ delay: 0, input: 'pressCrouch' }],
      });
    } else if (kind === 'low') {
      if (members.length === 1) {
        plans.push({
          index,
          // A short jump is above 0.8 m from about 0.116 s to 0.432 s after
          // takeoff. Triggering 0.20 s of travel before the left edge centres
          // that arc over the 1.2 m box at every tier's normal speed.
          triggerOffset: first.x - 0.2 * speed,
          inputs: [
            { delay: 0, input: 'pressJump' },
            { delay: 1, input: 'releaseJump' },
          ],
        });
      } else {
        plans.push({
          index,
          triggerOffset: first.x - 0.2875 * speed,
          inputs: [
            { delay: 0, input: 'pressJump' },
            { delay: 1, input: 'releaseJump' },
            // 0.30 s after the first takeoff: still airborne, the one fixed
            // air jump lifts the arc over the remaining lows of the group,
            // then lands early enough for the next group at tier-5 density.
            { delay: 18, input: 'pressJump' },
            { delay: 19, input: 'releaseJump' },
          ],
        });
      }
    } else {
      const airSeconds = LONG_JUMP_AIR_STEPS / 60;
      plans.push({
        index,
        triggerOffset: first.x + first.width / 2 - (airSeconds * speed) / 2,
        inputs: [
          { delay: 0, input: 'pressJump' },
          { delay: LONG_JUMP_HOLD_STEPS, input: 'releaseJump' },
        ],
      });
    }
  }
  return plans.sort((a, b) => a.triggerOffset - b.triggerOffset || a.index - b.index);
}

export interface TemplateVisit {
  readonly index: number;
  readonly id: string;
}

export interface ScriptReplayResult {
  readonly events: GameEvent[];
  readonly visits: readonly TemplateVisit[];
  readonly iterations: number;
  readonly session: GameSession;
}

/**
 * Replays public inputs on one session until the current template occurrence
 * index reaches stopInstanceIndex. Only session.pressJump / releaseJump /
 * pressCrouch / step / getSnapshot / drainEvents are used.
 */
export function replayScriptOnSession(
  session: GameSession,
  stopInstanceIndex: number,
  planTemplates: readonly TrackTemplate[] = gameData.templates,
  maxIterations = 20000,
): Omit<ScriptReplayResult, 'session'> {
  const plansById = new Map<string, readonly ScriptPlan[]>();
  for (const template of planTemplates) {
    if (!plansById.has(template.id)) {
      plansById.set(
        template.id,
        plansForTemplate(template, gameData.tiers[template.tier - 1]?.playerSpeed ?? 0),
      );
    }
  }
  const events: GameEvent[] = [];
  const visits: TemplateVisit[] = [];
  const schedule = new Map<number, ScriptInput[]>();
  let observedInstance: number | null = null;
  let done = new Set<number>();
  let iteration = 0;
  const scheduleInput = (at: number, input: ScriptInput): void => {
    const list = schedule.get(at) ?? [];
    list.push(input);
    schedule.set(at, list);
  };

  while (iteration < maxIterations) {
    const snapshot = session.getSnapshot();
    if (snapshot.phase !== 'running') {
      break;
    }
    if (snapshot.template.index >= stopInstanceIndex) {
      break;
    }
    if (snapshot.template.index !== observedInstance) {
      observedInstance = snapshot.template.index;
      visits.push({ index: observedInstance, id: snapshot.template.id });
      done = new Set<number>();
    }
    const plans = plansById.get(snapshot.template.id);
    if (plans === undefined) {
      throw new Error(`no validation script for template ${snapshot.template.id}`);
    }
    for (const input of schedule.get(iteration) ?? []) {
      session[input]();
    }
    schedule.delete(iteration);
    for (const plan of plans) {
      if (done.has(plan.index) || snapshot.template.offsetX < plan.triggerOffset) {
        continue;
      }
      done.add(plan.index);
      for (const step of plan.inputs) {
        if (step.delay === 0) {
          if (step.input === 'pressCrouch') {
            session.pressCrouch();
          } else {
            if (!snapshot.player.grounded) {
              throw new Error(
                `script expected grounded takeoff for ${snapshot.template.id} group ${plan.index}`,
              );
            }
            session.pressJump();
          }
        } else {
          scheduleInput(iteration + step.delay, step.input);
        }
      }
    }
    session.step();
    events.push(...session.drainEvents());
    iteration += 1;
  }
  return { events, visits, iterations: iteration };
}

export interface ReplayOptions {
  readonly stopInstanceIndex: number;
  /** Optional explicit sequence; omit to exercise seeded pool selection. */
  readonly templateSequence?: readonly TrackTemplate[];
  /** Session config without templateSequence (the sequence is the seam here). */
  readonly session?: Omit<GameSessionConfig, 'templateSequence'>;
  /** Templates the script plans may be built from (defaults to all data). */
  readonly planTemplates?: readonly TrackTemplate[];
  readonly maxIterations?: number;
}

/** Convenience wrapper: builds a session, then replays the public script. */
export function replayTemplateScript(options: ReplayOptions): ScriptReplayResult {
  const session = new GameSession({
    ...(options.session ?? {}),
    ...(options.templateSequence !== undefined
      ? { templateSequence: options.templateSequence }
      : {}),
  });
  const result = replayScriptOnSession(
    session,
    options.stopInstanceIndex,
    options.planTemplates ?? gameData.templates,
    options.maxIterations,
  );
  return { ...result, session };
}
