import { useEffect, useSyncExternalStore } from 'react';
import {
  getLxSnapshot,
  initLxSources,
  subscribeLxSources,
  type LxSourceView,
} from '../services/lxSources';

export function useLxSources(eagerInit = false): LxSourceView[] {
  useEffect(() => {
    if (eagerInit) void initLxSources();
  }, [eagerInit]);

  return useSyncExternalStore(subscribeLxSources, getLxSnapshot, getLxSnapshot);
}
