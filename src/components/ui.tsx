import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { clamp } from '../utils/math';

// ─── Knob ─────────────────────────────────────────────────────────────

export interface KnobProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  label?: string;
  format?: (v: number) => string;
  compact?: boolean;
  defaultValue?: number;
  disabled?: boolean;
}

export function Knob({
  value,
  min,
  max,
  step,
  onChange,
  label,
  format,
  compact,
  defaultValue,
  disabled,
}: KnobProps) {
  const quantize = (v: number): number => {
    if (!step) return v;
    const q = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, q));
  };
  const drag = useRef<{ y: number; v: number } | null>(null);
  const t = max > min ? (value - min) / (max - min) : 0;
  const rot = -135 + t * 270;

  const begin = (e: React.PointerEvent) => {
    if (disabled) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, v: value };
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current || disabled) return;
    const dy = drag.current.y - e.clientY;
    const range = max - min;
    const scale = e.shiftKey ? 400 : 150;
    let next = drag.current.v + (dy / scale) * range;
    next = quantize(clamp(next, min, max));
    onChange(next);
  };
  const end = (e: React.PointerEvent) => {
    drag.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };
  const wheel = (e: React.WheelEvent) => {
    if (disabled) return;
    e.preventDefault();
    const range = max - min;
    const delta = step || range / 100;
    const next = quantize(clamp(value + (e.deltaY < 0 ? delta : -delta) * (e.shiftKey ? 0.2 : 1) * (step ? 1 : 1), min, max));
    onChange(next);
  };

  return (
    <div className={`knob${compact ? ' compact' : ''}`}>
      <div
        className="dial"
        style={
          {
            '--rot': `${rot}deg`,
            '--knob-angle': `${Math.max(0, Math.min(270, t * 270))}deg`,
            opacity: disabled ? 0.45 : 1,
          } as React.CSSProperties
        }
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onWheel={wheel}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
        role="slider"
        aria-label={label}
        aria-valuenow={Number(value.toFixed(3))}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        onKeyDown={(e) => {
          if (disabled) return;
          const range = max - min;
          const d = step || range / 100;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            onChange(quantize(clamp(value + d, min, max)));
            e.preventDefault();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            onChange(quantize(clamp(value - d, min, max)));
            e.preventDefault();
          }
        }}
      >
        <span className="pointer" />
      </div>
      {label && <span className="name">{label}</span>}
      <span className="val">{format ? format(value) : value.toFixed(2)}</span>
    </div>
  );
}

// ─── Dropdown menu ────────────────────────────────────────────────────

export function useClickOutside(onClose: () => void): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const handler = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handler);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', handler);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);
  return ref;
}

export function Dropdown({
  button,
  children,
  align = 'left',
}: {
  button: (open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  return (
    <div className="menu-wrap" ref={ref}>
      <span onClick={() => setOpen((o) => !o)} style={{ display: 'inline-flex' }}>
        {button(open)}
      </span>
      {open && <div className={`menu${align === 'right' ? ' right' : ''}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  icon,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  icon?: ReactNode;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="dialog-head">
          {icon}
          <h2>{title}</h2>
          <div className="spacer" />
          <button className="btn ghost icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ─── misc controls ────────────────────────────────────────────────────

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
          role="tab"
          aria-selected={o.value === value}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <label className="switch" title={label}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
    </label>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 0.01,
  onChange,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <input
      type="range"
      className="slider"
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
