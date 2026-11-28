import { describe, expect, it, vi } from 'vitest';
import { Store } from '../app/store';
import {
  createDefaultProject,
  createPad,
  createPattern,
  withActivePattern,
} from '../app/state';
import { sequencer } from '../engine/sequencer';

describe('Store', () => {
  it('notifies subscribers and applies updater functions', () => {
    const s = new Store({ n: 0 });
    const spy = vi.fn();
    s.subscribe(spy);
    s.setState((p) => ({ n: p.n + 1 }));
    expect(s.getState().n).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('skips notification when value is identical', () => {
    const s = new Store({ n: 1 });
    const spy = vi.fn();
    s.subscribe(spy);
    s.setState((p) => p);
    expect(spy).not.toHaveBeenCalled();
  });

  it('unsubscribes correctly', () => {
    const s = new Store({ n: 0 });
    const spy = vi.fn();
    const off = s.subscribe(spy);
    off();
    s.setState({ n: 5 });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('project defaults & normalization', () => {
  it('creates a valid default project', () => {
    const p = withActivePattern(createDefaultProject('Test'));
    expect(p.name).toBe('Test');
    expect(p.pads).toHaveLength(16);
    expect(p.patterns).toHaveLength(1);
    expect(p.activePatternId).toBe(p.patterns[0].id);
    expect(p.bpm).toBe(120);
    expect(p.patterns[0].lanes).toHaveLength(16);
    expect(p.patterns[0].lanes[0]).toHaveLength(16);
    expect(p.pads[0].pan).toBe(0);
  });

  it('repairs legacy projects missing pan/fx/active pattern', () => {
    const broken = {
      ...createDefaultProject(),
      activePatternId: 'nonexistent',
      pads: [{ id: 7, sampleId: null, name: 'X', color: '#fff', volume: 1, pitch: 0, mode: 'oneshot', mute: false } as never],
      patterns: [] as never[],
    };
    const fixed = withActivePattern(broken);
    expect(fixed.activePatternId).not.toBe('nonexistent');
    expect(fixed.patterns.length).toBeGreaterThan(0);
    expect(fixed.pads[0].id).toBe(0);
    expect(fixed.pads[0].pan).toBe(0);
    expect(fixed.pads[0].fx).toBeTruthy();
  });

  it('createPattern builds the requested step length', () => {
    const p = createPattern('P', 32);
    expect(p.steps).toBe(32);
    expect(p.lanes.every((l) => l.length === 32)).toBe(true);
    expect(createPad(5).color).toBeTruthy();
  });
});

describe('sequencer timing math', () => {
  it('computes 16th-note step duration from BPM (clamped 40–240)', () => {
    sequencer.setState({ bpm: 120 });
    expect(sequencer.stepDuration).toBeCloseTo(0.125, 6);
    sequencer.setState({ bpm: 60 });
    expect(sequencer.stepDuration).toBeCloseTo(0.25, 6);
    sequencer.setState({ bpm: 240 });
    expect(sequencer.stepDuration).toBeCloseTo(0.0625, 6);
    sequencer.setState({ bpm: 999 });
    expect(sequencer.stepDuration).toBeCloseTo(60 / 240 / 4, 6);
    sequencer.setState({ bpm: 1 });
    expect(sequencer.stepDuration).toBeCloseTo(60 / 40 / 4, 6);
  });

  it('is not playing initially', () => {
    expect(sequencer.playing).toBe(false);
  });
});
