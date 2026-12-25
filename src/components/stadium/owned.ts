import { useEffect, useMemo } from 'react';

/** A GPU resource built from the listed inputs and disposed when they change or the scene goes away. */
export function useOwned<T extends { dispose: () => void }>(make: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller lists what the object is built from
  const value = useMemo(make, deps);
  useEffect(() => () => value.dispose(), [value]);
  return value;
}
