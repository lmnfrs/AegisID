import { useState } from 'react';

/**
 * Calls `reset` during render when any dep changes identity since the previous render.
 * React's "adjust state when a prop changes" pattern: avoids the extra render a
 * setState-in-useEffect reset causes. Not called on mount, so initial state must
 * already equal the reset values.
 */
export function useResetOnChange(deps: readonly unknown[], reset: () => void): void {
  const [prev, setPrev] = useState(deps);
  if (prev.length !== deps.length || prev.some((dep, i) => !Object.is(dep, deps[i]))) {
    setPrev(deps);
    reset();
  }
}
