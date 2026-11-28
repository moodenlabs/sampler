import { useMemo, useRef, useState } from 'react';
import {
  Heart,
  Music2,
  Pause,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { samplesStore, uiStore } from '../app/state';
import { deleteSample, importFiles, toggleFavorite, updateSampleRecord, updateUi } from '../app/actions';
import { useStore } from '../app/store';
import { audioEngine } from '../engine/AudioEngine';
import type { SampleCategory, SampleRecord } from '../types';
import { CATEGORY_LABELS } from '../types';
import { formatTime } from '../utils/format';

const CAT_COLORS: Record<SampleCategory, string> = {
  user: '#92949E',
  drum: '#FB7185',
  percussion: '#FBBF24',
  bass: '#60A5FA',
  synth: '#A78BFA',
  piano: '#34D399',
  guitar: '#F97316',
  vocal: '#F472B6',
  fx: '#7DD3FC',
  ambient: '#C084FC',
};

export function LibraryPanel({ compact }: { compact?: boolean }) {
  const list = useStore(samplesStore, (s) => s.list);
  const loading = useStore(samplesStore, (s) => s.loading);
  const libraryLoading = useStore(uiStore, (s) => s.libraryLoading);
  const tab = useStore(uiStore, (s) => s.libraryTab);
  const search = useStore(uiStore, (s) => s.librarySearch);
  const category = useStore(uiStore, (s) => s.libraryCategory);
  const selectedId = useStore(uiStore, (s) => s.selectedSampleId);
  const previewNonce = useStore(uiStore, (s) => s.previewFlash);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropFile, setDropFile] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list
      .filter((s) => s.origin === (tab === 'builtin' ? 'builtin' : 'user'))
      .filter((s) => category === 'all' || s.category === category)
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.category.includes(q))
      .sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [list, tab, search, category]);

  const favorites = list.filter((s) => s.favorite).length;
  const userCategories = useMemo(() => {
    const set = new Set<SampleCategory>();
    for (const s of list) if (s.origin === 'user') set.add(s.category);
    return Array.from(set).sort();
  }, [list]);
  const selectedRecord = selectedId ? list.find((s) => s.id === selectedId && s.origin === 'user') : undefined;

  const preview = (rec: SampleRecord) => {
    void audioEngine.resume();
    if (playingId === rec.id) {
      audioEngine.stopPreview();
      setPlayingId(null);
      return;
    }
    audioEngine.previewSample(rec.id);
    setPlayingId(rec.id);
    updateUi((ui) => ({ previewFlash: { ...ui.previewFlash, [rec.id]: (ui.previewFlash[rec.id] ?? 0) + 1 } }));
    window.setTimeout(() => setPlayingId((cur) => (cur === rec.id ? null : cur)), Math.min(rec.duration * 1000 + 120, 8000));
  };

  const busy = loading || libraryLoading;

  return (
    <div className="library" style={{ position: 'relative' }}>
      <div className="lib-tabs">
        <button className={`tab${tab === 'builtin' ? ' active' : ''}`} onClick={() => updateUi({ libraryTab: 'builtin' })}>
          Built-in
        </button>
        <button className={`tab${tab === 'user' ? ' active' : ''}`} onClick={() => updateUi({ libraryTab: 'user' })}>
          My Samples
        </button>
      </div>

      <div className="lib-tools">
        <div className="row">
          <div className="lib-search">
            <Search size={12} />
            <input
              className="input"
              placeholder="샘플 검색…"
              value={search}
              onChange={(e) => updateUi({ librarySearch: e.target.value })}
            />
          </div>
          <button className="btn icon" title="오디오 파일 가져오기 (MP3, WAV, OGG)" onClick={() => fileRef.current?.click()}>
            <Upload size={14} />
          </button>
        </div>
        <div className="cat-row">
          <button
            className={`chip${category === 'all' ? ' active' : ''}`}
            onClick={() => updateUi({ libraryCategory: 'all' })}
          >
            All
          </button>
          {tab === 'builtin' &&
            (Object.keys(CATEGORY_LABELS) as SampleCategory[])
              .filter((c) => c !== 'user')
              .map((c) => (
                <button
                  key={c}
                  className={`chip${category === c ? ' active' : ''}`}
                  onClick={() => updateUi({ libraryCategory: category === c ? 'all' : c })}
                >
                  {CATEGORY_LABELS[c]}
                </button>
              ))}
          {tab === 'user' &&
            userCategories.map((c) => (
              <button
                key={c}
                className={`chip${category === c ? ' active' : ''}`}
                onClick={() => updateUi({ libraryCategory: category === c ? 'all' : c })}
              >
                {CATEGORY_LABELS[c]}
              </button>
            ))}
        </div>
        {tab === 'user' && selectedRecord && (
          <div className="row">
            <span className="muted" style={{ fontSize: 10, flex: 'none' }}>
              카테고리:
            </span>
            <select
              className="select"
              style={{ height: 24, flex: 1 }}
              value={selectedRecord.category}
              onChange={(e) => void updateSampleRecord(selectedRecord.id, { category: e.target.value as SampleCategory })}
              title="선택한 샘플의 카테고리 변경"
            >
              {(Object.keys(CATEGORY_LABELS) as SampleCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
        )}
        {!compact && tab === 'builtin' && (
          <div className="row muted" style={{ fontSize: 10 }}>
            <span>
              {filtered.length} samples · favorites {favorites}
            </span>
          </div>
        )}
      </div>

      <div
        className="lib-list"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDropFile(true);
          }
        }}
        onDragLeave={() => setDropFile(false)}
        onDrop={(e) => {
          setDropFile(false);
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
            void importFiles(e.dataTransfer.files);
          }
        }}
      >
        {dropFile && (
          <div className="drop-overlay">
            <Upload size={16} style={{ marginRight: 8 }} /> 파일을 놓아 가져오기
          </div>
        )}
        {busy && !list.length && (
          <div className="lib-empty">
            <div className="spinner" />
            내장 샘플 생성 중…
          </div>
        )}
        {!busy && !filtered.length && (
          <div className="lib-empty">
            <Music2 size={22} />
            <div>
              {tab === 'user'
                ? '아직 가져온 샘플이 없습니다.\n파일을 끌어다 놓거나 Upload 버튼을 사용하세요.'
                : '조건에 맞는 샘플이 없습니다.'}
            </div>
            {tab === 'user' && (
              <button className="btn" onClick={() => fileRef.current?.click()}>
                <Upload size={13} /> 오디오 파일 가져오기
              </button>
            )}
          </div>
        )}
        {filtered.map((rec) => (
          <div
            key={rec.id}
            className={`lib-item${selectedId === rec.id ? ' selected' : ''}${dragId === rec.id ? ' dragging' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragId(rec.id);
              e.dataTransfer.setData('application/x-sampler-sample', rec.id);
              e.dataTransfer.setData('text/plain', rec.name);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onDragEnd={() => setDragId(null)}
            onClick={() => {
              updateUi({ selectedSampleId: rec.id, editorSampleId: rec.id, editor: { zoom: 1, scroll: 0, selection: null } });
              preview(rec);
            }}
            title={`${rec.name} · ${CATEGORY_LABELS[rec.category]} · ${formatTime(rec.duration)} — 클릭: 미리듣기 & 편집기 로드`}
          >
            <span className="cat-dot" style={{ background: CAT_COLORS[rec.category] }} />
            <div className="meta">
              <div className="title">{rec.name}</div>
              <div className="sub">
                <span>{CATEGORY_LABELS[rec.category]}</span>
                <span className="mono">{formatTime(rec.duration)}</span>
                <span className="mono">{(rec.sampleRate / 1000).toFixed(1)}k</span>
                {rec.origin === 'builtin' ? <span className="badge">built-in</span> : null}
              </div>
            </div>
            <div className="actions">
              <button
                className="btn ghost icon"
                title={rec.favorite ? '즐겨찾기 해제' : '즐겨찾기'}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFavorite(rec.id);
                }}
              >
                <Heart size={13} fill={rec.favorite ? '#F472B6' : 'none'} color={rec.favorite ? '#F472B6' : 'currentColor'} />
              </button>
              <button
                className="btn ghost icon"
                title={playingId === rec.id ? '정지' : '미리 듣기'}
                onClick={(e) => {
                  e.stopPropagation();
                  preview(rec);
                }}
              >
                {playingId === rec.id ? <Pause size={13} /> : <Play size={13} />}
              </button>
              {rec.origin === 'user' && (
                <button
                  className="btn ghost icon danger"
                  title="삭제"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteSample(rec.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        ))}
        {busy && list.length > 0 && (
          <div className="lib-empty" style={{ padding: 8 }}>
            <span className="muted" style={{ fontSize: 10 }}>
              내장 샘플 준비 중…
            </span>
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
