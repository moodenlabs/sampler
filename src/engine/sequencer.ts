import type { Pad, Pattern } from '../types';
import { audioEngine } from './AudioEngine';

export interface SequencerState {
  bpm: number;
  swing: number; // 0..100
  loop: boolean;
  pads: Pad[];
}

interface ScheduledStep {
  step: number;
  time: number;
}

const LOOKAHEAD_S = 0.1;
const TICK_MS = 25;

/**
 * Web Audio lookahead scheduler — timing derives from AudioContext.currentTime,
 * never from setInterval drift (the timer only *feeds* the audio clock).
 */
export class Sequencer {
  playing = false;
  private state: SequencerState = {
    bpm: 120,
    swing: 0,
    loop: true,
    pads: [],
  };
  private pattern: Pattern | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private queue: ScheduledStep[] = [];
  private visualStep = -1;
  private stoppingAt: number | null = null;
  private stopped = true;

  setState(patch: Partial<SequencerState>): void {
    this.state = { ...this.state, ...patch };
  }

  setPattern(pattern: Pattern | null): void {
    this.pattern = pattern;
  }

  get stepDuration(): number {
    return 60 / Math.max(40, Math.min(240, this.state.bpm)) / 4;
  }

  /** Swing: delays odd 16ths; 100 ≈ triplet feel (offset = stepDur/3). */
  private swingOffset(step: number): number {
    if (step % 2 === 0 || this.state.swing <= 0) return 0;
    return (this.state.swing / 100) * (this.stepDuration / 3);
  }

  start(): void {
    const ctx = audioEngine.ctx;
    if (!ctx || !this.pattern) return;
    if (this.playing) return;
    // clear any leftover timer from a pending natural-stop
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.playing = true;
    this.stopped = false;
    this.stepIndex = 0;
    this.queue = [];
    this.visualStep = 0;
    this.stoppingAt = null;
    this.nextStepTime = ctx.currentTime + 0.06;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    this.playing = false;
    this.stopped = true;
    this.stoppingAt = null;
    this.queue = [];
    this.visualStep = -1;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // release looping voices started by the sequencer
    for (const pad of this.state.pads) {
      if (pad.mode === 'loop' && this.pattern?.lanes[pad.id]?.some(Boolean)) {
        audioEngine.stopPad(pad.id);
      }
    }
  }

  toggle(): void {
    if (this.playing) this.stop();
    else this.start();
  }

  private advance(): void {
    const steps = this.pattern?.steps ?? 16;
    this.stepIndex++;
    if (this.stepIndex >= steps) {
      if (this.state.loop) {
        this.stepIndex = 0;
      } else {
        // one-shot run: stop after the last step sounds
        this.stoppingAt = this.nextStepTime;
        this.stepIndex = 0;
        this.playing = false;
      }
    }
  }

  private tick = (): void => {
    const ctx = audioEngine.ctx;
    if (!ctx || !this.pattern) return;

    if (this.stoppingAt !== null && ctx.currentTime >= this.stoppingAt) {
      this.stop();
      return;
    }

    while (this.nextStepTime < ctx.currentTime + LOOKAHEAD_S) {
      const pattern = this.pattern;
      const step = this.stepIndex;
      const time = this.nextStepTime + this.swingOffset(step);
      const lanes = pattern.lanes;
      for (const pad of this.state.pads) {
        const lane = lanes[pad.id];
        if (lane && lane[step]) {
          audioEngine.triggerPad(pad, time);
        }
      }
      this.queue.push({ step, time });
      this.nextStepTime += this.stepDuration;
      this.advance();
      if (this.stoppingAt !== null && this.nextStepTime > this.stoppingAt + LOOKAHEAD_S) break;
    }

    // trim consumed entries
    const now = ctx.currentTime;
    while (this.queue.length > 1 && this.queue[0].time <= now) {
      this.queue.shift();
    }
    if (this.queue.length > 0 && this.queue[0].time <= now) {
      this.visualStep = this.queue[0].step;
    } else if (this.queue.length > 0 && this.queue[0].time > now && this.queue.length === 1 && this.visualStep < 0) {
      this.visualStep = this.queue[0].step;
    }
    if (!this.playing && this.stopped) this.visualStep = this.queue[0]?.step ?? this.visualStep;
  };

  /** Current playhead step for UI (driven by the audio clock). */
  getVisualStep(): number {
    const ctx = audioEngine.ctx;
    if (!ctx) return -1;
    const now = ctx.currentTime;
    let step = this.visualStep;
    for (const q of this.queue) {
      if (q.time <= now) step = q.step;
      else break;
    }
    return this.playing || this.stopped ? step : -1;
  }

  /** Force-sync visual state (e.g. right after start). */
  primeVisual(): void {
    this.visualStep = 0;
  }
}

export const sequencer = new Sequencer();
