import { beforeEach, describe, expect, it } from 'vitest';
import { exportProjectFile, importProjectFile } from '../storage/projectFile';
import * as db from '../storage/db';
import { createDefaultProject, withActivePattern } from '../app/state';
import type { ProjectState, SampleRecord } from '../types';

function makeRecord(id: string, name: string): SampleRecord {
  const sr = 44100;
  const len = 4410;
  const ch = new Float32Array(len);
  for (let i = 0; i < len; i++) ch[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.7;
  return {
    id,
    name,
    category: 'drum',
    origin: 'user',
    favorite: true,
    createdAt: 123,
    duration: len / sr,
    sampleRate: sr,
    numberOfChannels: 1,
    channels: [ch],
    originalChannels: null,
    sourceFileName: `${name}.wav`,
  };
}

describe('.sampler project file roundtrip', () => {
  beforeEach(async () => {
    // wipe fake-indexeddb between tests
    const dbs = await indexedDB.databases?.();
    if (dbs) {
      for (const d of dbs) {
        if (d.name) indexedDB.deleteDatabase(d.name);
      }
    }
  });

  it('exports a zip package containing project/settings/patterns/samples', async () => {
    const project = withActivePattern(createDefaultProject('Export Me'));
    const samples = [makeRecord('smp-a', 'Kick'), makeRecord('smp-b', 'Snare')];
    project.pads[0].sampleId = 'smp-a';
    project.pads[1].sampleId = 'smp-b';
    project.sampleIds = ['smp-a', 'smp-b'];
    project.bpm = 140;

    const blob = await exportProjectFile(project, samples, { rightTab: 'mixer' });
    expect(blob.size).toBeGreaterThan(100);
    expect(blob.type).toMatch(/zip|octet-stream/);

    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(blob);
    expect(zip.file('project.json')).toBeTruthy();
    expect(zip.file('settings.json')).toBeTruthy();
    expect(Object.keys(zip.files).some((f) => f.startsWith('patterns/'))).toBe(true);
    expect(Object.keys(zip.files).some((f) => f === 'samples/smp-a.wav')).toBe(true);
    expect(Object.keys(zip.files).some((f) => f === 'samples/smp-b.json')).toBe(true);
  });

  it('roundtrips project + audio data through export → import', async () => {
    const project = withActivePattern(createDefaultProject('Roundtrip'));
    project.bpm = 173;
    project.swing = 37;
    const samples = [makeRecord('smp-x', 'Hat')];
    project.pads[3].sampleId = 'smp-x';
    project.pads[3].volume = 0.42;
    project.pads[3].pan = -0.5;
    project.pads[3].pitch = 3;
    project.pads[3].mode = 'loop';
    project.sampleIds = ['smp-x'];
    project.patterns[0].lanes[3][0] = true;
    project.patterns[0].lanes[3][7] = true;

    const blob = await exportProjectFile(project, samples, {});
    const { project: restored, importedSamples } = await importProjectFile(blob, async () => {
      throw new Error('decoder should not be needed for PCM16 WAV');
    });

    expect(importedSamples).toBe(1);
    expect(restored.id).not.toBe(project.id); // fresh identity
    expect(restored.name).toContain('Roundtrip');
    expect(restored.bpm).toBe(173);
    expect(restored.swing).toBe(37);
    expect(restored.pads[3].sampleId).toBe('smp-x');
    expect(restored.pads[3].volume).toBeCloseTo(0.42, 5);
    expect(restored.pads[3].pan).toBeCloseTo(-0.5, 5);
    expect(restored.pads[3].pitch).toBe(3);
    expect(restored.pads[3].mode).toBe('loop');
    expect(restored.patterns[0].lanes[3][0]).toBe(true);
    expect(restored.patterns[0].lanes[3][7]).toBe(true);
    expect(restored.patterns[0].lanes[3][1]).toBe(false);

    // sample restored into IndexedDB with audio data intact (16-bit tolerance)
    const stored = await db.getSample('smp-x');
    expect(stored).toBeTruthy();
    expect(stored!.name).toBe('Hat');
    expect(stored!.favorite).toBe(true);
    expect(stored!.channels[0].length).toBe(4410);
    const original = samples[0].channels[0];
    let maxErr = 0;
    for (let i = 0; i < 4410; i++) {
      maxErr = Math.max(maxErr, Math.abs(stored!.channels[0][i] - original[i]));
    }
    expect(maxErr).toBeLessThan(0.001);

    // project persisted
    const saved = await db.getProject(restored.id);
    expect(saved?.bpm).toBe(173);
  });

  it('rejects files that are not sampler packages', async () => {
    const notZip = new Blob(['hello world'], { type: 'application/octet-stream' });
    await expect(
      importProjectFile(notZip, async () => {
        throw new Error('n/a');
      }),
    ).rejects.toThrow();
  });

  it('keeps project state type-complete after restore', async () => {
    const project: ProjectState = withActivePattern(createDefaultProject());
    const blob = await exportProjectFile(project, [], {});
    const { project: restored } = await importProjectFile(blob, async () => {
      throw new Error('n/a');
    });
    expect(Array.isArray(restored.pads)).toBe(true);
    expect(restored.master.volume).toBeGreaterThan(0);
    expect(restored.fx.reverb).toBeTruthy();
    expect(restored.fx.delay).toBeTruthy();
  });
});
