import { offscreenAtmosphereIntensity } from './atmosphere';
import { gameData } from './gameData';
import type { GameEvent, GameSnapshot } from './game/session';

/**
 * Browser-host audio for the game.
 *
 * Nothing here is constructed until a start/restart gesture calls beginRun()
 * from inside that gesture. Every Web Audio call is defensive: an unsupported
 * or rejecting implementation simply leaves the game silent without touching
 * input, simulation time or rule state. All audible material is generated
 * procedurally in memory, so the first playable needs no network or asset.
 *
 * The music is one eight-bar seamless loop rendered into a single AudioBuffer
 * and played by one looping source per run. It is never re-shaped, layered or
 * re-timed by tier, distance, growth, item effects, offscreen pressure,
 * pause/resume or any other gameplay state; only the caught state fades it
 * out, and the next run starts the same buffer again.
 */

const MUSIC_BPM = 100;
const MUSIC_BARS = 8;
const MUSIC_BEATS_PER_BAR = 4;
const MUSIC_FADE_SECONDS = 0.55;
/** Headroom-preserving render gain: keeps the loop clearly audible under its 50% bus. */
const MUSIC_SYNTH_GAIN = 2;
const SFX_STAGGER_SECONDS = 0.018;
const SFX_MAX_STAGGER_SECONDS = 0.12;
const AMBIENCE_MAX_GAIN = 0.6;
const AMBIENCE_BREATH_DEPTH = 0.35;

const TWO_PI = Math.PI * 2;

interface MusicVoice {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

interface AmbienceGraph {
  readonly master: GainNode;
  readonly breathDepth: GainNode;
  readonly crawlFilter: BiquadFilterNode;
  readonly rumbleFilter: BiquadFilterNode;
  readonly rumbleGain: GainNode;
  readonly breathGain: GainNode;
  readonly keepAlive: readonly (AudioBufferSourceNode | OscillatorNode)[];
}

interface MusicalBar {
  readonly bassMidi: number;
  readonly pad: readonly number[];
}

const MUSIC_PROGRESSION: readonly MusicalBar[] = [
  { bassMidi: 45, pad: [57, 60, 64] }, // Am
  { bassMidi: 41, pad: [57, 60, 65] }, // F
  { bassMidi: 36, pad: [55, 60, 64] }, // C
  { bassMidi: 43, pad: [55, 59, 62] }, // G
  { bassMidi: 45, pad: [57, 60, 64] }, // Am
  { bassMidi: 41, pad: [57, 60, 65] }, // F
  { bassMidi: 38, pad: [57, 62, 65] }, // Dm
  { bassMidi: 40, pad: [55, 59, 64] }, // Em
];

// One 16th-note arpeggio pattern per bar; -1 is a rest.
const ARPEGGIO_PATTERN: readonly number[] = [
  0, 1, 2, 3, 2, 1, 2, 1, 0, 1, 2, 3, 2, 1, -1, 1,
];

type WaveShape = 'sine' | 'triangle' | 'softSaw';

interface MusicNote {
  readonly atSeconds: number;
  readonly durationSeconds: number;
  readonly frequency: number;
  readonly endFrequency?: number;
  readonly amplitude: number;
  readonly wave: WaveShape;
  readonly attackSeconds: number;
  readonly releaseSeconds: number;
  readonly decayRate?: number;
  readonly detuneCents?: number;
  readonly pan: number;
}

interface MusicNoise {
  readonly atSeconds: number;
  readonly durationSeconds: number;
  readonly amplitude: number;
  readonly decayRate: number;
  readonly highpass: boolean;
  readonly pan: number;
}

type StereoChannels = readonly [Float32Array, Float32Array];

type AudioContextConstructor = new () => AudioContext;

interface AudioGlobalScope {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

function noteHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function waveSample(wave: WaveShape, phase: number): number {
  switch (wave) {
    case 'sine':
      return Math.sin(phase);
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'softSaw':
      return (
        Math.sin(phase) +
        0.45 * Math.sin(phase * 2) +
        0.2 * Math.sin(phase * 3) +
        0.1 * Math.sin(phase * 4)
      );
  }
}

/** Mixes one wrapped note into the loop so tails cross the loop point seamlessly. */
function mixNote(channels: StereoChannels, sampleRate: number, spec: MusicNote): void {
  const [left, right] = channels;
  const frameCount = left.length;
  const total = Math.max(1, Math.round(spec.durationSeconds * sampleRate));
  const startFrame = Math.round(spec.atSeconds * sampleRate);
  const detune = 2 ** ((spec.detuneCents ?? 0) / 1200);
  const startFrequency = Math.max(1, spec.frequency * detune);
  const endFrequency = Math.max(1, (spec.endFrequency ?? spec.frequency) * detune);
  const sweep = Math.log(endFrequency / startFrequency) / spec.durationSeconds;
  const attackFrames = Math.max(1, Math.min(total, Math.round(spec.attackSeconds * sampleRate)));
  const releaseFrames = Math.max(1, Math.min(total, Math.round(spec.releaseSeconds * sampleRate)));
  const pan = Math.max(-1, Math.min(1, spec.pan));
  const leftGain = Math.cos(((pan + 1) * Math.PI) / 4);
  const rightGain = Math.sin(((pan + 1) * Math.PI) / 4);

  for (let frame = 0; frame < total; frame += 1) {
    const seconds = frame / sampleRate;
    let envelope = 1;
    if (frame < attackFrames) {
      envelope = frame / attackFrames;
    }
    const remaining = total - frame;
    if (remaining <= releaseFrames) {
      envelope = Math.min(envelope, remaining / releaseFrames);
    }
    if (spec.decayRate !== undefined) {
      envelope *= Math.exp(-spec.decayRate * seconds);
    }
    const phase =
      Math.abs(sweep) < 1e-9
        ? TWO_PI * startFrequency * seconds
        : (TWO_PI * startFrequency * (Math.exp(sweep * seconds) - 1)) / sweep;
    const value = waveSample(spec.wave, phase) * envelope * spec.amplitude;
    const index = (startFrame + frame) % frameCount;
    left[index] = (left[index] ?? 0) + value * leftGain;
    right[index] = (right[index] ?? 0) + value * rightGain;
  }
}

/** Mixes one deterministically generated noise burst (hat, snare body). */
function mixNoise(
  channels: StereoChannels,
  sampleRate: number,
  spec: MusicNoise,
  random: () => number,
): void {
  const [left, right] = channels;
  const frameCount = left.length;
  const total = Math.max(1, Math.round(spec.durationSeconds * sampleRate));
  const startFrame = Math.round(spec.atSeconds * sampleRate);
  const pan = Math.max(-1, Math.min(1, spec.pan));
  const leftGain = Math.cos(((pan + 1) * Math.PI) / 4);
  const rightGain = Math.sin(((pan + 1) * Math.PI) / 4);
  let previousWhite = 0;

  for (let frame = 0; frame < total; frame += 1) {
    const white = random() * 2 - 1;
    const shaped = spec.highpass ? white - previousWhite : white;
    previousWhite = white;
    const seconds = frame / sampleRate;
    const attack = Math.min(1, frame / 4);
    const release = Math.min(1, (total - frame) / 8);
    const envelope = Math.exp(-spec.decayRate * seconds) * attack * release;
    const value = shaped * envelope * spec.amplitude;
    const index = (startFrame + frame) % frameCount;
    left[index] = (left[index] ?? 0) + value * leftGain;
    right[index] = (right[index] ?? 0) + value * rightGain;
  }
}

/** Renders the single seamless background-music loop into one stereo AudioBuffer. */
function buildMusicBuffer(context: AudioContext): AudioBuffer {
  const sampleRate = Math.max(
    22050,
    Math.min(96000, Math.floor(context.sampleRate) || 44100),
  );
  const beatSeconds = 60 / MUSIC_BPM;
  const barSeconds = beatSeconds * MUSIC_BEATS_PER_BAR;
  const totalSeconds = barSeconds * MUSIC_BARS;
  const frameCount = Math.max(1, Math.round(totalSeconds * sampleRate));
  const buffer = context.createBuffer(2, frameCount, sampleRate);
  const channels: StereoChannels = [buffer.getChannelData(0), buffer.getChannelData(1)];

  let randomState = 0x9e3779b9;
  const random = (): number => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };

  for (let bar = 0; bar < MUSIC_BARS; bar += 1) {
    const harmony = MUSIC_PROGRESSION[bar];
    if (harmony === undefined) {
      continue;
    }
    const barStart = bar * barSeconds;

    // Soft sustained pad: three chord voices with a couple of gentle overtones.
    for (let voice = 0; voice < harmony.pad.length; voice += 1) {
      const midi = harmony.pad[voice];
      if (midi === undefined) {
        continue;
      }
      const pan = voice === 0 ? -0.3 : voice === 2 ? 0.3 : 0;
      mixNote(channels, sampleRate, {
        atSeconds: barStart,
        durationSeconds: barSeconds,
        frequency: noteHz(midi),
        amplitude: 0.034,
        wave: 'sine',
        attackSeconds: 0.35,
        releaseSeconds: 0.7,
        pan,
      });
      mixNote(channels, sampleRate, {
        atSeconds: barStart,
        durationSeconds: barSeconds,
        frequency: noteHz(midi),
        amplitude: 0.011,
        wave: 'triangle',
        attackSeconds: 0.45,
        releaseSeconds: 0.7,
        detuneCents: voice === 1 ? 5 : -4,
        pan,
      });
    }

    // Eighth-note bass pulse on the bar's root (with a fifth and octave pickup).
    for (let step = 0; step < 8; step += 1) {
      const offset = step === 5 ? 7 : step === 7 ? 12 : 0;
      mixNote(channels, sampleRate, {
        atSeconds: barStart + step * (beatSeconds / 2),
        durationSeconds: 0.26,
        frequency: noteHz(harmony.bassMidi + offset),
        amplitude: step % 2 === 0 ? 0.15 : 0.09,
        wave: 'softSaw',
        attackSeconds: 0.008,
        releaseSeconds: 0.04,
        decayRate: 5,
        pan: 0,
      });
    }

    // Bell-like 16th-note arpeggio drawn from the chord, an octave above the pad.
    const arpeggioNotes = harmony.pad.map((midi) => midi + 12);
    const root = harmony.pad[0];
    if (root !== undefined) {
      arpeggioNotes.push(root + 24);
    }
    for (let step = 0; step < 16; step += 1) {
      const degree = ARPEGGIO_PATTERN[step];
      if (degree === undefined || degree < 0) {
        continue;
      }
      const midi = arpeggioNotes[degree];
      if (midi === undefined) {
        continue;
      }
      mixNote(channels, sampleRate, {
        atSeconds: barStart + step * (beatSeconds / 4),
        durationSeconds: 0.24,
        frequency: noteHz(midi),
        amplitude: step % 4 === 0 ? 0.05 : 0.034,
        wave: 'triangle',
        attackSeconds: 0.006,
        releaseSeconds: 0.05,
        decayRate: 11,
        pan: step % 2 === 0 ? -0.28 : 0.28,
      });
    }

    // Pulse-like low kick on beats 1 and 3 with a quiet ghost pickup.
    for (const accent of [
      [0, 0.32],
      [2, 0.28],
      [2.5, 0.1],
    ] as const) {
      mixNote(channels, sampleRate, {
        atSeconds: barStart + accent[0] * beatSeconds,
        durationSeconds: 0.2,
        frequency: 112,
        endFrequency: 43,
        amplitude: accent[1],
        wave: 'sine',
        attackSeconds: 0.002,
        releaseSeconds: 0.03,
        decayRate: 15,
        pan: 0,
      });
    }

    // Soft snare on beats 2 and 4: a short noise body plus a low tone.
    for (const beat of [1, 3]) {
      mixNoise(
        channels,
        sampleRate,
        {
          atSeconds: barStart + beat * beatSeconds,
          durationSeconds: 0.14,
          amplitude: 0.03,
          decayRate: 26,
          highpass: false,
          pan: 0,
        },
        random,
      );
      mixNote(channels, sampleRate, {
        atSeconds: barStart + beat * beatSeconds,
        durationSeconds: 0.09,
        frequency: 185,
        endFrequency: 120,
        amplitude: 0.04,
        wave: 'triangle',
        attackSeconds: 0.003,
        releaseSeconds: 0.03,
        decayRate: 28,
        pan: 0,
      });
    }

    // Off-beat high-passed ticks for gentle motion.
    for (let step = 2; step < 16; step += 4) {
      mixNoise(
        channels,
        sampleRate,
        {
          atSeconds: barStart + step * (beatSeconds / 4),
          durationSeconds: 0.035,
          amplitude: 0.016,
          decayRate: 80,
          highpass: true,
          pan: step % 8 === 2 ? -0.2 : 0.2,
        },
        random,
      );
    }
  }

  for (const channel of channels) {
    for (let frame = 0; frame < frameCount; frame += 1) {
      channel[frame] = (channel[frame] ?? 0) * MUSIC_SYNTH_GAIN;
    }
  }

  return buffer;
}

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  const scope = globalThis as unknown as AudioGlobalScope;
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Host-owned Web Audio presentation; all public methods are silent on failure. */
export class GameAudio {
  private context: AudioContext | null = null;
  private contextUnavailable = false;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicBuffer: AudioBuffer | null = null;
  private musicVoice: MusicVoice | null = null;
  private fadingVoices: MusicVoice[] = [];
  private noiseBuffer: AudioBuffer | null = null;
  private ambience: AmbienceGraph | null = null;
  private runActive = false;
  private pauseRequested = false;
  private ambienceTarget = 0;

  /**
   * Must be called synchronously from a Space/ArrowUp/click start or restart
   * gesture. Creates or resumes the AudioContext and starts this run's single
   * music loop once the context is running.
   */
  beginRun(): void {
    try {
      this.runActive = true;
      this.pauseRequested = false;
      this.stopAllMusicVoices();
      this.ensureContext();
      const context = this.context;
      if (context === null) {
        return;
      }
      this.resumeContext();
      this.setAmbience(0);
      if (context.state === 'running') {
        this.startMusicIfReady();
      }
    } catch {
      // Audio is presentation only; never let a failure reach the host loop.
    }
  }

  /** Blur/hide: suspend the whole context so music and ambience stop consuming resources. */
  pause(): void {
    try {
      this.pauseRequested = true;
      this.setAmbience(0);
      const context = this.context;
      if (context !== null && context.state === 'running') {
        const pending = context.suspend() as Promise<void> | undefined;
        if (pending !== undefined && typeof pending.then === 'function') {
          pending.then(undefined, () => undefined);
        }
      }
    } catch {
      // Silent fallback.
    }
  }

  /** Focus/visible: resume the same context, source position and run state. */
  resumeFromPause(): void {
    try {
      this.pauseRequested = false;
      const context = this.context;
      if (context === null) {
        return;
      }
      if (context.state !== 'running') {
        this.resumeContext();
      }
    } catch {
      // Silent fallback.
    }
  }

  /**
   * Per-frame presentation update from the public snapshot: the offscreen
   * ambience strength tracks the snail's distance from the view's left edge.
   * The music buses/source are deliberately never touched here.
   */
  update(snapshot: GameSnapshot | null): void {
    try {
      if (this.context === null || this.ambience === null) {
        return;
      }
      if (
        snapshot === null ||
        snapshot.phase !== 'running' ||
        !this.runActive ||
        this.pauseRequested
      ) {
        this.setAmbience(0);
        return;
      }
      this.setAmbience(offscreenAtmosphereIntensity(snapshot));
    } catch {
      // Silent fallback.
    }
  }

  /** Plays exactly one sound per drained domain event; never re-plays old events. */
  handleEvents(events: readonly GameEvent[]): void {
    if (events.length === 0) {
      return;
    }
    let stagger = 0;
    for (const event of events) {
      try {
        if (event.type === 'caught') {
          this.endRun();
        }
        const context = this.context;
        if (context !== null && context.state === 'running') {
          this.playEvent(event, context.currentTime + stagger + 0.001);
          stagger = Math.min(SFX_MAX_STAGGER_SECONDS, stagger + SFX_STAGGER_SECONDS);
        }
      } catch {
        // One failed sound must not drop the rest of the drained events.
      }
    }
  }

  /** Caught/overlay: fade the loop out, silence ambience, keep the unlocked context. */
  endRun(): void {
    try {
      this.runActive = false;
      this.setAmbience(0);
      this.fadeOutMusic();
    } catch {
      // Silent fallback.
    }
  }

  private ensureContext(): void {
    if (this.context !== null || this.contextUnavailable) {
      return;
    }
    const Constructor = resolveAudioContextConstructor();
    if (Constructor === null) {
      this.contextUnavailable = true;
      return;
    }
    let created: AudioContext | null = null;
    try {
      const context = new Constructor();
      created = context;
      const sfx = context.createGain();
      sfx.gain.value = gameData.audio.sfxVolume;
      sfx.connect(context.destination);
      const music = context.createGain();
      music.gain.value = gameData.audio.musicVolume;
      music.connect(context.destination);
      this.context = context;
      this.sfxBus = sfx;
      this.musicBus = music;
      context.onstatechange = () => {
        try {
          if (this.context === context && context.state === 'running') {
            this.onContextRunning();
          }
        } catch {
          // Silent fallback.
        }
      };
      this.buildAmbience(context);
    } catch {
      this.context = null;
      this.sfxBus = null;
      this.musicBus = null;
      this.ambience = null;
      this.contextUnavailable = true;
      try {
        const closing = created?.close();
        if (closing !== undefined && typeof closing.then === 'function') {
          closing.then(undefined, () => undefined);
        }
      } catch {
        // Already closed or unsupported; nothing else to do.
      }
    }
  }

  private resumeContext(): void {
    const context = this.context;
    if (context === null) {
      return;
    }
    try {
      if (context.state === 'running') {
        this.onContextRunning();
        return;
      }
      const pending = context.resume() as Promise<void> | undefined;
      if (pending !== undefined && typeof pending.then === 'function') {
        pending.then(
          () => {
            try {
              if (this.context === context) {
                this.onContextRunning();
              }
            } catch {
              // Silent fallback.
            }
          },
          () => undefined,
        );
      }
    } catch {
      // Autoplay refusal or unsupported resume: stay silent.
    }
  }

  private onContextRunning(): void {
    if (this.pauseRequested) {
      return;
    }
    this.startMusicIfReady();
  }

  private startMusicIfReady(): void {
    if (!this.runActive || this.pauseRequested) {
      return;
    }
    const context = this.context;
    const musicBus = this.musicBus;
    if (
      context === null ||
      musicBus === null ||
      context.state !== 'running' ||
      this.musicVoice !== null
    ) {
      return;
    }
    try {
      if (this.musicBuffer === null) {
        this.musicBuffer = buildMusicBuffer(context);
      }
      const source = context.createBufferSource();
      source.buffer = this.musicBuffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(musicBus);
      const voice: MusicVoice = { source, gain };
      source.onended = () => {
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
        if (this.musicVoice === voice) {
          this.musicVoice = null;
        }
        if (this.fadingVoices.includes(voice)) {
          this.fadingVoices = this.fadingVoices.filter((candidate) => candidate !== voice);
        }
      };
      this.musicVoice = voice;
      source.start(0);
    } catch {
      try {
        this.musicVoice?.source.disconnect();
        this.musicVoice?.gain.disconnect();
      } catch {
        // Ignore cleanup failure.
      }
      this.musicVoice = null;
    }
  }

  private fadeOutMusic(): void {
    const voice = this.musicVoice;
    if (voice === null) {
      return;
    }
    this.musicVoice = null;
    const context = this.context;
    try {
      if (context !== null && context.state === 'running') {
        const now = context.currentTime;
        const param = voice.gain.gain;
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(0, now + MUSIC_FADE_SECONDS);
        voice.source.stop(now + MUSIC_FADE_SECONDS + 0.05);
        this.fadingVoices.push(voice);
        return;
      }
    } catch {
      // Fall through to an immediate stop.
    }
    try {
      voice.source.stop();
    } catch {
      // Already stopped.
    }
    try {
      voice.source.disconnect();
      voice.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private stopAllMusicVoices(): void {
    const active = this.musicVoice;
    this.musicVoice = null;
    if (active !== null) {
      this.stopVoice(active);
    }
    for (const voice of this.fadingVoices) {
      this.stopVoice(voice);
    }
    this.fadingVoices = [];
  }

  private stopVoice(voice: MusicVoice): void {
    try {
      voice.source.stop();
    } catch {
      // Already stopped.
    }
    try {
      voice.source.disconnect();
      voice.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private ensureNoiseBuffer(context: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer !== null) {
      return this.noiseBuffer;
    }
    try {
      const sampleRate = Math.max(22050, Math.floor(context.sampleRate) || 44100);
      const length = Math.max(1, Math.floor(sampleRate * 0.5));
      const buffer = context.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let state = 0x51f15e;
      for (let index = 0; index < length; index += 1) {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        data[index] = state / 2147483648 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  private buildAmbience(context: AudioContext): void {
    const destination = this.sfxBus;
    const noise = this.ensureNoiseBuffer(context);
    if (destination === null || noise === null) {
      return;
    }
    try {
      const crawlSource = context.createBufferSource();
      crawlSource.buffer = noise;
      crawlSource.loop = true;
      const crawlFilter = context.createBiquadFilter();
      crawlFilter.type = 'bandpass';
      crawlFilter.frequency.value = 240;
      crawlFilter.Q.value = 0.8;
      const crawlGain = context.createGain();
      crawlGain.gain.value = 0.18;
      crawlSource.connect(crawlFilter);
      crawlFilter.connect(crawlGain);

      const rumbleSource = context.createBufferSource();
      rumbleSource.buffer = noise;
      rumbleSource.loop = true;
      rumbleSource.playbackRate.value = 0.5;
      const rumbleFilter = context.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 160;
      rumbleFilter.Q.value = 0.6;
      const rumbleGain = context.createGain();
      rumbleGain.gain.value = 0.08;
      rumbleSource.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);

      const breath = context.createOscillator();
      breath.type = 'triangle';
      breath.frequency.value = 72;
      const breathGain = context.createGain();
      breathGain.gain.value = 0.025;
      breath.connect(breathGain);

      const sum = context.createGain();
      sum.gain.value = 1;
      crawlGain.connect(sum);
      rumbleGain.connect(sum);
      breathGain.connect(sum);

      const master = context.createGain();
      master.gain.value = 0;
      sum.connect(master);
      master.connect(destination);

      const breathLfo = context.createOscillator();
      breathLfo.type = 'sine';
      breathLfo.frequency.value = 0.62;
      const breathDepth = context.createGain();
      breathDepth.gain.value = 0;
      breathLfo.connect(breathDepth);
      breathDepth.connect(master.gain);

      crawlSource.start(0);
      rumbleSource.start(0);
      breath.start(0);
      breathLfo.start(0);
      this.ambience = {
        master,
        breathDepth,
        crawlFilter,
        rumbleFilter,
        rumbleGain,
        breathGain,
        keepAlive: [crawlSource, rumbleSource, breath, breathLfo],
      };
    } catch {
      this.ambience = null;
    }
  }

  private setAmbience(intensity: number): void {
    const clamped = Math.max(0, Math.min(1, intensity));
    const context = this.context;
    const ambience = this.ambience;
    if (context === null || ambience === null) {
      return;
    }
    if (Math.abs(clamped - this.ambienceTarget) < 0.0005) {
      return;
    }
    this.ambienceTarget = clamped;
    try {
      const now = context.currentTime;
      const masterLevel = AMBIENCE_MAX_GAIN * clamped ** 1.25;
      const timeConstant = clamped === 0 ? 0.03 : 0.06;
      ambience.master.gain.setTargetAtTime(masterLevel, now, timeConstant);
      ambience.breathDepth.gain.setTargetAtTime(
        masterLevel * AMBIENCE_BREATH_DEPTH,
        now,
        timeConstant,
      );
      ambience.crawlFilter.frequency.setTargetAtTime(240 + 1100 * clamped, now, 0.06);
      ambience.rumbleFilter.frequency.setTargetAtTime(150 + 260 * clamped, now, 0.06);
      ambience.rumbleGain.gain.setTargetAtTime(0.06 + 0.1 * clamped, now, 0.06);
      ambience.breathGain.gain.setTargetAtTime(0.02 + 0.04 * clamped, now, 0.06);
    } catch {
      // Silent fallback.
    }
  }

  private playNoise(
    at: number,
    duration: number,
    level: number,
    filterType: BiquadFilterType | null,
    filterStart: number,
    filterEnd: number,
    q = 1,
    attack = 0.004,
  ): void {
    const context = this.context;
    const destination = this.sfxBus;
    if (context === null || destination === null || context.state !== 'running') {
      return;
    }
    const noise = this.ensureNoiseBuffer(context);
    if (noise === null) {
      return;
    }
    try {
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const gain = context.createGain();
      let filter: BiquadFilterNode | null = null;
      if (filterType !== null) {
        filter = context.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.setValueAtTime(Math.max(20, filterStart), at);
        if (filterEnd !== filterStart) {
          filter.frequency.exponentialRampToValueAtTime(
            Math.max(20, filterEnd),
            at + duration,
          );
        }
        filter.Q.setValueAtTime(q, at);
        source.connect(filter);
        filter.connect(gain);
      } else {
        source.connect(gain);
      }
      gain.connect(destination);
      const peak = Math.max(0.0001, level);
      const attackSeconds = Math.max(0.001, Math.min(attack, duration * 0.5));
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + attackSeconds);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      source.start(at);
      source.stop(at + duration + 0.03);
      source.onended = () => {
        try {
          source.disconnect();
          filter?.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    } catch {
      // Silent fallback.
    }
  }

  private playTone(
    at: number,
    frequency: number,
    endFrequency: number,
    duration: number,
    type: OscillatorType,
    level: number,
    attack = 0.005,
  ): void {
    const context = this.context;
    const destination = this.sfxBus;
    if (context === null || destination === null || context.state !== 'running') {
      return;
    }
    try {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(1, frequency), at);
      if (endFrequency !== frequency) {
        oscillator.frequency.exponentialRampToValueAtTime(
          Math.max(1, endFrequency),
          at + duration,
        );
      }
      const peak = Math.max(0.0001, level);
      const attackSeconds = Math.max(0.001, Math.min(attack, duration * 0.5));
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + attackSeconds);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      oscillator.connect(gain);
      gain.connect(destination);
      oscillator.start(at);
      oscillator.stop(at + duration + 0.03);
      oscillator.onended = () => {
        try {
          oscillator.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    } catch {
      // Silent fallback.
    }
  }

  /**
   * One sound recipe per domain event type. Different events use deliberately
   * different pitch contours, timbres, durations and noise flavors: the sound
   * is selected from the drained event itself, never guessed from host state.
   */
  private playEvent(event: GameEvent, at: number): void {
    switch (event.type) {
      case 'firstJumpStarted':
        this.playTone(at, 360, 720, 0.16, 'triangle', 0.22);
        this.playNoise(at, 0.06, 0.035, 'highpass', 1100, 1100, 0.7);
        break;
      case 'doubleJumpStarted':
        this.playTone(at, 660, 990, 0.07, 'triangle', 0.2);
        this.playTone(at + 0.065, 990, 1480, 0.12, 'sine', 0.18);
        break;
      case 'firstJumpLanded':
        this.playTone(at, 170, 92, 0.07, 'sine', 0.08);
        break;
      case 'doubleJumpLanded':
        this.playTone(at, 212, 116, 0.07, 'sine', 0.08);
        break;
      case 'crouchStarted':
        this.playTone(at, 300, 140, 0.13, 'triangle', 0.19);
        break;
      case 'crouchEnded':
        this.playTone(at, 150, 218, 0.12, 'sine', 0.13);
        break;
      case 'crouchCancelledByJump':
        this.playTone(at, 330, 720, 0.09, 'triangle', 0.17);
        break;
      case 'obstacleHit':
        if (event.obstacleKind === 'low') {
          // Ground-level thud: sub drop plus low-passed body noise.
          this.playTone(at, 135, 45, 0.22, 'sine', 0.4);
          this.playTone(at, 68, 50, 0.16, 'square', 0.09);
          this.playNoise(at, 0.16, 0.18, 'lowpass', 300, 180, 0.8);
        } else {
          // Hanging-metal clang: inharmonic partials and a bright tick.
          this.playTone(at, 560, 520, 0.24, 'triangle', 0.14);
          this.playTone(at, 845, 760, 0.2, 'triangle', 0.1);
          this.playTone(at, 1250, 1100, 0.16, 'sine', 0.08);
          this.playNoise(at, 0.05, 0.08, 'bandpass', 3200, 3200, 2);
        }
        break;
      case 'pitFell':
        this.playTone(at, 380, 65, 0.42, 'triangle', 0.22);
        this.playNoise(at, 0.3, 0.1, 'lowpass', 520, 120, 0.7);
        break;
      case 'pitEscaped':
        this.playTone(at, 170, 540, 0.2, 'triangle', 0.2);
        this.playNoise(at, 0.1, 0.07, 'bandpass', 1100, 1700, 1.2);
        break;
      case 'fullStallTriggered':
        this.playTone(at, 230, 36, 0.5, 'sawtooth', 0.16);
        this.playTone(at, 110, 45, 0.45, 'sine', 0.3);
        this.playNoise(at, 0.3, 0.15, 'lowpass', 900, 180, 0.7);
        break;
      case 'snailCatchUpApplied':
        // The 0.5 s eased rush: a rising, slightly accelerating whoosh with a
        // soft noise sweep, distinct from impact thuds and the full-stall drop.
        this.playTone(at, 210, 900, 0.48, 'triangle', 0.15, 0.05);
        this.playTone(at + 0.03, 420, 1320, 0.43, 'sine', 0.08, 0.07);
        this.playNoise(at, 0.46, 0.09, 'bandpass', 900, 3200, 1.3, 0.12);
        break;
      case 'recoveryCompleted':
        this.playTone(at, 523.25, 523.25, 0.14, 'sine', 0.16);
        this.playTone(at + 0.09, 783.99, 783.99, 0.2, 'sine', 0.14);
        break;
      case 'itemPicked':
        this.playTone(at, 1046.5, 1046.5, 0.22, 'sine', 0.15);
        this.playTone(at, 1568, 1568, 0.16, 'sine', 0.08);
        this.playNoise(at, 0.06, 0.03, 'highpass', 4200, 4200, 0.7);
        break;
      case 'itemAutoHit':
        switch (event.itemKind) {
          case 'slow':
            this.playTone(at, 1500, 420, 0.13, 'triangle', 0.15);
            this.playTone(at, 2250, 630, 0.1, 'sine', 0.07);
            break;
          case 'knockback':
            this.playTone(at, 720, 160, 0.16, 'sawtooth', 0.12);
            this.playNoise(at, 0.09, 0.1, 'lowpass', 1400, 300, 0.8);
            break;
          default: {
            const exhaustive: never = event.itemKind;
            void exhaustive;
            break;
          }
        }
        break;
      case 'slowStarted':
        this.playTone(at, 1568, 1568, 0.12, 'sine', 0.14);
        this.playTone(at + 0.09, 1174.66, 1174.66, 0.12, 'sine', 0.13);
        this.playTone(at + 0.18, 880, 780, 0.24, 'triangle', 0.12);
        this.playNoise(at, 0.25, 0.03, 'highpass', 5000, 5000, 0.7);
        break;
      case 'slowRefreshed':
        this.playTone(at, 1760, 1760, 0.07, 'sine', 0.14);
        this.playTone(at + 0.07, 2093, 2093, 0.09, 'sine', 0.12);
        this.playTone(at + 0.14, 1760, 1760, 0.07, 'sine', 0.1);
        break;
      case 'slowEnded':
        this.playTone(at, 740, 440, 0.2, 'triangle', 0.14);
        this.playTone(at + 0.06, 370, 220, 0.18, 'sine', 0.1);
        break;
      case 'knockbackApplied':
        this.playTone(at, 120, 46, 0.26, 'sine', 0.32);
        this.playTone(at, 240, 90, 0.12, 'sawtooth', 0.1);
        this.playNoise(at, 0.22, 0.2, 'lowpass', 1200, 260, 0.8);
        break;
      case 'snailGrew':
        this.playTone(at, 185, 155, 0.42, 'sine', 0.13, 0.08);
        this.playTone(at, 196, 174, 0.42, 'sine', 0.11, 0.08);
        this.playTone(at, 92.5, 78, 0.42, 'triangle', 0.1, 0.08);
        break;
      case 'growthGraceStarted':
        this.playTone(at, 1318.5, 1318.5, 0.1, 'sine', 0.055);
        break;
      case 'growthGraceEnded':
        this.playTone(at, 880, event.overlappedAtEnd ? 392 : 560, 0.12, 'triangle', 0.11);
        this.playNoise(at, 0.06, 0.04, 'highpass', 2400, 2400, 0.7);
        break;
      case 'tierAdvanced':
        this.playTone(at, 523.25, 523.25, 0.16, 'triangle', 0.13);
        this.playTone(at + 0.095, 659.25, 659.25, 0.16, 'triangle', 0.13);
        this.playTone(at + 0.19, 783.99, 783.99, 0.16, 'triangle', 0.13);
        this.playTone(at + 0.285, 1046.5, 1046.5, 0.22, 'sine', 0.13);
        break;
      case 'caught':
        this.playTone(at, 196, 49, 0.75, 'sawtooth', 0.16);
        this.playTone(at, 207.65, 51.9, 0.75, 'sawtooth', 0.12);
        this.playTone(at, 65.4, 32.7, 0.8, 'sine', 0.32);
        this.playNoise(at, 0.55, 0.18, 'lowpass', 1000, 140, 0.7);
        break;
      default: {
        const exhaustive: never = event;
        void exhaustive;
        break;
      }
    }
  }
}
