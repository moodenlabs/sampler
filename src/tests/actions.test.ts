import { beforeEach, describe, expect, it } from 'vitest';
import {
  duplicatePattern,
  deletePattern,
  flushSave,
  getActivePattern,
  setPatternSteps,
  setStep,
  toggleStep,
  addPattern,
  setActivePattern,
  assignSampleToPad,
  updatePad,
} from '../app/actions';
import { projectStore, samplesStore, setSamplesListSafe } from './helpers/state';
import { createDefaultProject, withActivePattern } from '../app/state';
import * as db from '../storage/db';
import type { SampleRecord } from '../types';

function makeRecord(id: string): SampleRecord {
  const ch = new Float32Array(100);
  ch.fill(0.25);
  return {
    id,
    name: `Sample ${id}`,
    category: 'drum',
    origin: 'user',
    favorite: false,
    createdAt: Date.now(),
    duration: 100 / 44100,
    sampleRate: 44100,
    numberOfChannels: 1,
    channels: [ch],
    originalChannels: null,
  };
}

describe('project actions', () => {
  beforeEach(() => {
    projectStore.setState(withActivePattern(createDefaultProject('Actions')));
    setSamplesListSafe([makeRecord('s1'), makeRecord('s2')]);
  });

  it('toggleStep flips cells and persists via flushSave', async () => {
    expect(getActivePattern(projectStore.getState()).lanes[0][0]).toBe(false);
    toggleStep(0, 0);
    expect(getActivePattern(projectStore.getState()).lanes[0][0]).toBe(true);
    toggleStep(0, 0);
    expect(getActivePattern(projectStore.getState()).lanes[0][0]).toBe(false);
    setStep(2, 5, true);
    expect(getActivePattern(projectStore.getState()).lanes[2][5]).toBe(true);
    setStep(2, 5, true); // idempotent
    expect(getActivePattern(projectStore.getState()).lanes[2][5]).toBe(true);

    await flushSave();
    const saved = await db.getProject(projectStore.getState().id);
    expect(saved).toBeTruthy();
    expect(getActivePattern(saved!).lanes[2][5]).toBe(true);
  });

  it('setPatternSteps extends lanes without losing existing hits', () => {
    setStep(1, 0, true);
    setStep(1, 15, true);
    setPatternSteps(32);
    const pat = getActivePattern(projectStore.getState());
    expect(pat.steps).toBe(32);
    expect(pat.lanes[1][0]).toBe(true);
    expect(pat.lanes[1][15]).toBe(true);
    expect(pat.lanes[1]).toHaveLength(32);
    expect(pat.lanes.every((l) => l.length === 32)).toBe(true);

    setStep(1, 31, true);
    setPatternSteps(16);
    const small = getActivePattern(projectStore.getState());
    expect(small.steps).toBe(16);
    expect(small.lanes[1][0]).toBe(true); // kept
    expect(small.lanes[1]).toHaveLength(16);
  });

  it('pattern create / duplicate / delete / activate', () => {
    addPattern();
    expect(projectStore.getState().patterns).toHaveLength(2);
    const second = projectStore.getState().patterns[1];
    expect(projectStore.getState().activePatternId).toBe(second.id);

    duplicatePattern(second.id);
    expect(projectStore.getState().patterns).toHaveLength(3);
    const copy = projectStore.getState().patterns[2];
    expect(copy.name).toContain('copy');
    expect(copy.id).not.toBe(second.id);

    deletePattern(copy.id);
    expect(projectStore.getState().patterns).toHaveLength(2);

    setActivePattern(projectStore.getState().patterns[0].id);
    expect(projectStore.getState().activePatternId).toBe(projectStore.getState().patterns[0].id);

    // cannot delete the last pattern (guard keeps at least one)
    deletePattern(projectStore.getState().patterns[0].id); // 2 → 1
    deletePattern(projectStore.getState().patterns[0].id); // guarded
    expect(projectStore.getState().patterns).toHaveLength(1);
  });

  it('assignSampleToPad sets the sample and updates pad name when untouched', () => {
    assignSampleToPad(0, 's1', true);
    const pad = projectStore.getState().pads[0];
    expect(pad.sampleId).toBe('s1');
    expect(pad.name).toBe('Sample s1');
    expect(projectStore.getState().sampleIds).toContain('s1');

    updatePad(0, { volume: 0.5, pan: 0.75, pitch: -2, mode: 'loop', mute: true });
    const p2 = projectStore.getState().pads[0];
    expect(p2.volume).toBe(0.5);
    expect(p2.pan).toBe(0.75);
    expect(p2.pitch).toBe(-2);
    expect(p2.mode).toBe('loop');
    expect(p2.mute).toBe(true);
    // name preserved after manual sample assignment
    assignSampleToPad(0, 's2', true);
    expect(projectStore.getState().pads[0].name).toBe('Sample s1');
    expect(projectStore.getState().pads[0].sampleId).toBe('s2');
  });
});
