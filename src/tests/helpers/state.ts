// re-export app state stores for tests (same module instance)
export { projectStore, samplesStore } from '../../app/state';
import { samplesStore } from '../../app/state';
import type { SampleRecord } from '../../types';

export function setSamplesListSafe(list: SampleRecord[]): void {
  const map = new Map(list.map((s) => [s.id, s]));
  samplesStore.setState({ list, map, loading: false });
}
