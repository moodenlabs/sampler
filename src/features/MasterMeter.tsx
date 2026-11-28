import { useEffect, useRef } from 'react';
import { audioEngine } from '../engine/AudioEngine';

/**
 * Master output level meter (fed by the AudioWorklet level-meter processor).
 * Renders in the status bar; also used compactly in the top bar via `compact`.
 */
export function MasterMeter({ compact }: { compact?: boolean }) {
  const fillRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLDivElement>(null);
  const peakHold = useRef(0);
  const rmsSmooth = useRef(0);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let raf = 0;
    let alive = true;

    const attach = () => {
      if (!alive) return;
      if (!audioEngine.isInitialized) {
        setTimeout(attach, 400);
        return;
      }
      unsub = audioEngine.onMeter('master', ({ rms, peak }) => {
        // dB mapping: -60dB..0dB
        const toPct = (v: number) => {
          const db = 20 * Math.log10(Math.max(1e-6, v));
          return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
        };
        rmsSmooth.current = Math.max(toPct(rms), rmsSmooth.current * 0.86);
        if (peak > peakHold.current) peakHold.current = peak;
        else peakHold.current *= 0.97;
        if (fillRef.current) fillRef.current.style.width = `${rmsSmooth.current}%`;
        if (peakRef.current) peakRef.current.style.left = `${toPct(peakHold.current)}%`;
      });
    };
    attach();

    const decay = () => {
      peakHold.current *= 0.985;
      raf = requestAnimationFrame(decay);
    };
    raf = requestAnimationFrame(decay);

    return () => {
      alive = false;
      unsub?.();
      cancelAnimationFrame(raf);
    };
  }, []);

  if (compact) {
    return (
      <div className="master-meter desktop-only" title="마스터 출력 레벨">
        <span className="muted" style={{ fontSize: 9, fontWeight: 700 }}>
          MSTR
        </span>
        <div className="bar">
          <div className="fill" ref={fillRef} />
          <div className="peak-mark" ref={peakRef} />
        </div>
      </div>
    );
  }

  return (
    <div className="master-meter" title="마스터 출력 레벨 (AudioWorklet meter)">
      <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.06em' }}>MASTER</span>
      <div className="bar" style={{ width: 140 }}>
        <div className="fill" ref={fillRef} />
        <div className="peak-mark" ref={peakRef} />
      </div>
    </div>
  );
}
