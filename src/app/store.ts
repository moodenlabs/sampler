import { useCallback, useDebugValue, useRef, useSyncExternalStore } from 'react';

type Listener = () => void;

export class Store<T> {
  private state: T;
  private listeners = new Set<Listener>();

  constructor(initial: T) {
    this.state = initial;
  }

  getState = (): T => this.state;

  setState = (next: T | ((prev: T) => T)): void => {
    const value = typeof next === 'function' ? (next as (prev: T) => T)(this.state) : next;
    if (Object.is(value, this.state)) return;
    this.state = value;
    for (const l of Array.from(this.listeners)) l();
  };

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/**
 * Subscribe to a slice of a store. Selector results are compared shallowly so
 * inline selectors returning objects/arrays don't cause extra renders.
 */
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const cache = useRef<{ src: unknown; out: S } | null>(null);

  const getSnapshot = useCallback(() => {
    const src = store.getState();
    if (cache.current && cache.current.src === src) return cache.current.out;
    const out = selectorRef.current(src);
    if (cache.current && shallowEqual(cache.current.out, out)) {
      cache.current = { src, out: cache.current.out };
      return cache.current.out;
    }
    cache.current = { src, out };
    return out;
  }, [store]);

  const value = useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
  useDebugValue(value);
  return value;
}
