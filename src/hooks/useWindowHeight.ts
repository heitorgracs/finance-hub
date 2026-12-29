import { useSyncExternalStore } from 'react';

const onResize = (notify: () => void) => {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
};
export const useWindowHeight = () => useSyncExternalStore(onResize, () => window.innerHeight);
