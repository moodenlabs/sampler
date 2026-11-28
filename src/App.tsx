import { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Grid2x2,
  Library,
  Sliders,
  PanelBottom,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import { editorStatusStore, projectStore, uiStore } from './app/state';
import { flushSave, initApp, togglePlay, updateUi } from './app/actions';
import { useStore } from './app/store';
import { savePreferences } from './storage/settings';
import { Header } from './features/Header';
import { LibraryPanel } from './features/LibraryPanel';
import { WaveformEditor } from './features/WaveformEditor';
import { PadGrid } from './features/PadGrid';
import { SequencerPanel } from './features/SequencerPanel';
import { RightPanel } from './features/RightPanel';
import { Dialogs } from './features/Dialogs';
import { InstallGuide } from './features/InstallGuide';
import { Toasts } from './components/Toasts';
import { clamp } from './utils/math';

function useHashRoute(): 'studio' | 'install' {
  const [route, setRoute] = useState<'studio' | 'install'>(() =>
    window.location.hash.startsWith('#/install') ? 'install' : 'studio',
  );
  useEffect(() => {
    const on = () => setRoute(window.location.hash.startsWith('#/install') ? 'install' : 'studio');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

function useDrag(onDelta: (dx: number, dy: number, e: PointerEvent) => void) {
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    onDelta(e.clientX - start.current.x, e.clientY - start.current.y, e.nativeEvent);
    start.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    start.current = null;
    setDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };
  return { dragging, handlers: { onPointerDown, onPointerMove, onPointerUp } };
}

export default function App() {
  const route = useHashRoute();
  const ready = useStore(uiStore, (s) => s.ready);
  const online = useStore(uiStore, (s) => s.online);
  const panels = useStore(uiStore, (s) => s.panels);
  const mobileTab = useStore(uiStore, (s) => s.mobileTab);
  const dialog = useStore(uiStore, (s) => s.dialog);
  const rightTab = useStore(uiStore, (s) => s.rightTab);
  const history = useStore(editorStatusStore, (s) => s);
  const projectName = useStore(projectStore, (s) => s.name);
  const bootPhase = useStore(uiStore, (s) => s.bootPhase);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 900px)').matches);

  // boot
  useEffect(() => {
    // React has committed its first paint — drop the inline no-JS status screen.
    document.getElementById('boot-status')?.remove();
    void initApp();
  }, []);

  // responsive breakpoint
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const on = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // persist panel preferences
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = uiStore.subscribe(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        const p = uiStore.getState().panels;
        savePreferences({ panels: p, rightTab: uiStore.getState().rightTab });
      }, 500);
    });
    return () => {
      unsub();
      if (t) clearTimeout(t);
    };
  }, []);

  // global transport keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // keep mobile tab in sync with right panel tab
  const setMobileTab = (tab: typeof mobileTab) => {
    updateUi({ mobileTab: tab });
    if (tab === 'mixer') updateUi({ rightTab: 'mixer' });
    if (tab === 'library') updateUi({ rightTab: rightTab });
  };

  const leftResizer = useDrag((dx) => {
    updateUi((u) => ({
      panels: { ...u.panels, left: clamp(u.panels.left + dx, 200, 480) },
    }));
  });
  const rightResizer = useDrag((dx) => {
    updateUi((u) => ({
      panels: { ...u.panels, right: clamp(u.panels.right - dx, 240, 520) },
    }));
  });
  const bottomResizer = useDrag((_dx, dy) => {
    updateUi((u) => ({
      panels: { ...u.panels, bottom: clamp(u.panels.bottom - dy, 140, Math.round(window.innerHeight * 0.6)) },
    }));
  });
  const splitResizer = useDrag((_dx, dy) => {
    updateUi((u) => ({
      panels: { ...u.panels, pads: clamp(u.panels.pads - dy, 130, Math.round(window.innerHeight * 0.55)) },
    }));
  });

  if (route === 'install') {
    return (
      <>
        <InstallGuide />
        <Toasts />
      </>
    );
  }

  if (!ready) {
    return (
      <div className="loading-veil">
        <div className="brand">
          <div className="logo">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <rect x="1" y="6" width="2.4" height="4" rx="1" fill="#A78BFA" />
              <rect x="4.6" y="3" width="2.4" height="10" rx="1" fill="#A78BFA" />
              <rect x="8.2" y="5" width="2.4" height="6" rx="1" fill="#A78BFA" />
              <rect x="11.8" y="1.5" width="2.4" height="13" rx="1" fill="#A78BFA" />
            </svg>
          </div>
          <div className="name">
            SAMP<span>L</span>ER
          </div>
        </div>
        <div className="spinner" />
        <span>{bootPhase}</span>
      </div>
    );
  }

  const leftW = panels.leftCollapsed ? 34 : panels.left;
  const rightW = panels.rightCollapsed ? 34 : panels.right;

  return (
    <div className="app">
      <Header
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={() => window.dispatchEvent(new Event('sampler-undo'))}
        onRedo={() => window.dispatchEvent(new Event('sampler-redo'))}
      />
      {!online && (
        <div className="offline-banner">
          오프라인 — 캐시된 앱으로 실행 중입니다. 저장된 프로젝트는 계속 사용할 수 있습니다.
        </div>
      )}

      <div className="workspace">
        {/* left: sample library */}
        <aside
          className={`panel panel-left${panels.leftCollapsed ? ' collapsed' : ''}${
            isMobile && mobileTab === 'library' ? ' mobile-active' : ''
          }`}
          style={{ width: leftW }}
        >
          <div className="panel-header">
            <Library size={13} />
            <span className="hide-collapsed">Sample Library</span>
            <div className="spacer" />
            {!panels.leftCollapsed && (
              <button
                className="btn ghost icon hide-collapsed"
                title="패널 접기"
                onClick={() => updateUi((u) => ({ panels: { ...u.panels, leftCollapsed: true } }))}
              >
                «
              </button>
            )}
            {panels.leftCollapsed && (
              <button
                className="btn ghost icon"
                title="패널 펼치기"
                onClick={() => updateUi((u) => ({ panels: { ...u.panels, leftCollapsed: false } }))}
              >
                »
              </button>
            )}
          </div>
          <div className="panel-body" style={{ flex: 1, minHeight: 0, display: 'flex' }}>
            {!panels.leftCollapsed && <LibraryPanel />}
          </div>
        </aside>

        {!isMobile && (
          <div
            className={`resizer-v${leftResizer.dragging ? ' dragging' : ''}`}
            {...leftResizer.handlers}
            onDoubleClick={() => updateUi((u) => ({ panels: { ...u.panels, leftCollapsed: !u.panels.leftCollapsed } }))}
            title="드래그하여 크기 조절"
          />
        )}

        {/* center: editor + pads */}
        <main
          className={`center${isMobile && (mobileTab === 'editor' || mobileTab === 'pads') ? ' mobile-active' : ''}`}
        >
          <section
            className={`zone zone-editor${isMobile && mobileTab === 'editor' ? ' mobile-active' : ''}`}
            style={{ flex: '1 1 auto', minHeight: 0 }}
          >
            <div className="panel-header">
              <Waves size={13} />
              <span>Waveform Editor</span>
              <div className="spacer" />
              <span className="muted" style={{ fontSize: 10, fontWeight: 500, textTransform: 'none' }}>
                {projectName}
              </span>
            </div>
            <WaveformEditor />
          </section>

          {!isMobile && (
            <div
              className={`resizer-h${splitResizer.dragging ? ' dragging' : ''}`}
              {...splitResizer.handlers}
              title="드래그하여 패드 영역 크기 조절"
            />
          )}

          <section
            className={`zone zone-pads${isMobile && mobileTab === 'pads' ? ' mobile-active' : ''}`}
            style={isMobile ? { flex: 1 } : { height: panels.pads, flex: 'none' }}
          >
            <div className="panel-header">
              <Grid2x2 size={13} />
              <span>Sample Pads</span>
              <div className="spacer" />
              <span className="muted" style={{ fontSize: 10, fontWeight: 500, textTransform: 'none' }}>
                4×4 · 키보드 1234/QWER/ASDF/ZXCV
              </span>
            </div>
            <PadGrid />
          </section>
        </main>

        {!isMobile && (
          <div
            className={`resizer-v${rightResizer.dragging ? ' dragging' : ''}`}
            {...rightResizer.handlers}
            onDoubleClick={() => updateUi((u) => ({ panels: { ...u.panels, rightCollapsed: !u.panels.rightCollapsed } }))}
            title="드래그하여 크기 조절"
          />
        )}

        {/* right: inspector / fx / mixer */}
        <aside
          className={`panel panel-right${panels.rightCollapsed ? ' collapsed' : ''}${
            isMobile && mobileTab === 'mixer' ? ' mobile-active' : ''
          }`}
          style={{ width: rightW }}
        >
          <div className="panel-header">
            <SlidersHorizontal size={13} />
            <span className="hide-collapsed">Controls</span>
            <div className="spacer" />
            {!panels.rightCollapsed && (
              <button
                className="btn ghost icon hide-collapsed"
                title="패널 접기"
                onClick={() => updateUi((u) => ({ panels: { ...u.panels, rightCollapsed: true } }))}
              >
                »
              </button>
            )}
            {panels.rightCollapsed && (
              <button
                className="btn ghost icon"
                title="패널 펼치기"
                onClick={() => updateUi((u) => ({ panels: { ...u.panels, rightCollapsed: false } }))}
              >
                «
              </button>
            )}
          </div>
          <div className="panel-body" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {!panels.rightCollapsed && <RightPanel />}
          </div>
        </aside>
      </div>

      {/* bottom: sequencer */}
      {!isMobile && (
        <div
          className={`resizer-h${bottomResizer.dragging ? ' dragging' : ''}`}
          {...bottomResizer.handlers}
          title="드래그하여 시퀀서 높이 조절"
          style={panels.bottomCollapsed ? { display: 'none' } : undefined}
        />
      )}
      <section
        className={`seq-zone${panels.bottomCollapsed ? ' collapsed' : ''}${
          isMobile && mobileTab === 'sequencer' ? ' mobile-active' : ''
        }`}
        style={isMobile ? undefined : { height: panels.bottom }}
      >
        {!isMobile && (
          <div className="panel-header" style={{ cursor: 'pointer' }}>
            <Disc3 size={13} />
            <span>Sequencer</span>
            <div className="spacer" />
            <button
              className="btn ghost icon"
              title={panels.bottomCollapsed ? '펼치기' : '접기'}
              onClick={() =>
                updateUi((u) => ({ panels: { ...u.panels, bottomCollapsed: !u.panels.bottomCollapsed } }))
              }
            >
              {panels.bottomCollapsed ? '▲' : '▼'}
            </button>
          </div>
        )}
        {!panels.bottomCollapsed && <SequencerPanel />}
      </section>

      {/* status bar */}
      <div className="statusbar">
        <span className="item">
          <span className={`dot ${online ? 'on' : 'off'}`} />
          {online ? 'Online' : 'Offline mode'}
        </span>
        <span className="item">SAMPLER 1.0.0</span>
        <span className="item">Web Audio · AudioWorklet</span>
        <span className="spacer" />
        <span className="item">Space: 재생/정지 · Ctrl+Z: 실행 취소</span>
        <span className="item">IndexedDB 자동 저장</span>
      </div>

      {/* mobile tab bar */}
      <nav className="mobile-tabs" role="tablist">
        {(
          [
            ['library', 'Library', Library],
            ['editor', 'Editor', Waves],
            ['pads', 'Pads', Grid2x2],
            ['sequencer', 'Seq', Disc3],
            ['mixer', 'Mixer', Sliders],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={mobileTab === id}
            className={mobileTab === id ? 'active' : ''}
            onClick={() => setMobileTab(id)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>

      <Dialogs />
      <Toasts />
      {dialog === 'none' && null}
    </div>
  );
}
