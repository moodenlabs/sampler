import { uiStore } from '../app/state';
import { useStore } from '../app/store';

export function Toasts() {
  const toasts = useStore(uiStore, (s) => s.toasts);
  if (!toasts.length) return null;
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
