import JSZip from 'jszip';
import type { Pattern, ProjectState, SampleRecord } from '../types';
import { encodeWav, cloneChannels } from '../utils/audioBuffer';
import { uid } from '../utils/math';
import { putSamples, putProject, getSample, getMeta, setMeta } from './db';

/**
 * `.sampler` project package (ZIP):
 *   project.json   — project state (no PCM)
 *   settings.json  — UI preferences snapshot
 *   samples/*.wav  — PCM16 audio for every referenced sample
 *   patterns/*.json— one file per pattern (also embedded in project.json)
 */

interface ProjectFileJson {
  format: 'sampler-project';
  version: 1;
  exportedAt: string;
  project: ProjectState;
}

export interface SettingsJson {
  ui?: unknown;
}

export async function exportProjectFile(
  project: ProjectState,
  samples: SampleRecord[],
  prefs: unknown,
): Promise<Blob> {
  const zip = new JSZip();
  const payload: ProjectFileJson = {
    format: 'sampler-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    project: { ...project, sampleIds: samples.map((s) => s.id) },
  };
  zip.file('project.json', JSON.stringify(payload, null, 2));
  zip.file('settings.json', JSON.stringify({ ui: prefs ?? {} }, null, 2));

  const patternsDir = zip.folder('patterns');
  for (const p of project.patterns) {
    patternsDir?.file(`${p.id}.json`, JSON.stringify(p, null, 2));
  }

  const samplesDir = zip.folder('samples');
  for (const s of samples) {
    const wav = encodeWav(s.channels, s.sampleRate, 16);
    samplesDir?.file(`${s.id}.wav`, wav);
    samplesDir?.file(
      `${s.id}.json`,
      JSON.stringify({
        id: s.id,
        name: s.name,
        category: s.category,
        origin: s.origin,
        favorite: s.favorite,
        duration: s.duration,
        sampleRate: s.sampleRate,
        numberOfChannels: s.numberOfChannels,
        sourceFileName: s.sourceFileName,
      }),
    );
  }

  return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export interface ImportResult {
  project: ProjectState;
  importedSamples: number;
}

function parseWavChannels(wav: ArrayBuffer): { channels: Float32Array<ArrayBuffer>[]; sampleRate: number } {
  const view = new DataView(wav);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (riff !== 'RIFF') throw new Error('Invalid WAV file in package');
  let offset = 12;
  let sampleRate = 44100;
  let numberOfChannels = 1;
  let bitDepth = 16;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= view.byteLength) {
    const id =
      String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      numberOfChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitDepth = view.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataOffset < 0) throw new Error('WAV data chunk missing');
  if (bitDepth !== 16) throw new Error(`Unsupported WAV bit depth ${bitDepth} in package`);
  const frameCount = Math.floor(dataSize / (numberOfChannels * 2));
  const channels: Float32Array<ArrayBuffer>[] = [];
  for (let c = 0; c < numberOfChannels; c++) channels.push(new Float32Array(frameCount));
  let p = dataOffset;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < numberOfChannels; c++) {
      const v = view.getInt16(p, true);
      channels[c][i] = v < 0 ? v / 0x8000 : v / 0x7fff;
      p += 2;
    }
  }
  return { channels, sampleRate };
}

/** Import a .sampler package: restores project + samples into IndexedDB. */
export async function importProjectFile(file: File | Blob, decode: (buf: ArrayBuffer, rate: number) => Promise<AudioBuffer>): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(file);
  const projectEntry = zip.file('project.json');
  if (!projectEntry) throw new Error('project.json not found — not a valid .sampler file');
  const projectJson = (JSON.parse(await projectEntry.async('string')) as ProjectFileJson);
  if (projectJson.format !== 'sampler-project') throw new Error('Unknown project file format');
  const project = projectJson.project;
  if (!project || !Array.isArray(project.pads) || !Array.isArray(project.patterns)) {
    throw new Error('Corrupt project.json');
  }

  // Load sample assets
  const imported: SampleRecord[] = [];
  const metaFiles = zip.file(/samples\/.+\.json$/);
  for (const entry of metaFiles) {
    const meta = JSON.parse(await entry.async('string')) as SampleRecord;
    const wavName = entry.name.replace(/\.json$/, '.wav');
    const wavEntry = zip.file(wavName);
    if (!wavEntry) continue;
    const existing = await getSample(meta.id);
    if (existing) continue; // already present — keep user's local copy
    const wavBuf = await wavEntry.async('arraybuffer');
    let channels: Float32Array<ArrayBuffer>[];
    let sampleRate: number;
    try {
      const parsed = parseWavChannels(wavBuf);
      channels = parsed.channels;
      sampleRate = parsed.sampleRate;
    } catch {
      // fall back to browser decoder
      const audioBuf = await decode(wavBuf, 44100);
      channels = cloneChannels(audioBuf);
      sampleRate = audioBuf.sampleRate;
    }
    const duration = channels[0].length / sampleRate;
    imported.push({
      id: meta.id,
      name: meta.name ?? 'Sample',
      category: meta.category ?? 'fx',
      origin: meta.origin === 'builtin' ? 'builtin' : 'user',
      favorite: !!meta.favorite,
      createdAt: meta.createdAt ?? Date.now(),
      duration,
      sampleRate,
      numberOfChannels: channels.length,
      channels,
      originalChannels: null,
      sourceFileName: meta.sourceFileName,
    });
  }
  if (imported.length) await putSamples(imported);

  // Patterns folder is authoritative if present (merged into project)
  const patternFiles = zip.file(/patterns\/.+\.json$/);
  if (patternFiles.length) {
    const byId = new Map<string, Pattern>(project.patterns.map((p) => [p.id, p]));
    for (const entry of patternFiles) {
      try {
        const p = JSON.parse(await entry.async('string')) as Pattern;
        if (p && p.id) byId.set(p.id, p);
      } catch {
        /* skip broken pattern file */
      }
    }
    project.patterns = Array.from(byId.values());
  }

  // Fresh identity so the imported project never clobbers an existing one
  project.id = uid('proj');
  project.name = `${project.name ?? 'Project'} (imported)`;
  project.updatedAt = Date.now();
  const knownIds = new Set(imported.map((s) => s.id));
  const keptIds: string[] = [];
  for (const id of project.sampleIds ?? []) {
    if (knownIds.has(id) || (await getSample(id))) keptIds.push(id);
  }
  project.sampleIds = keptIds;

  await putProject(project);
  const last = await getMeta<string>('lastProjectId');
  if (!last) await setMeta('lastProjectId', project.id);

  return { project, importedSamples: imported.length };
}
