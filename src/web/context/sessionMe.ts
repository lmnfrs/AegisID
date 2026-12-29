import { createContext, useContext } from 'react';
import type { Me } from '../hooks/useMe';

// Provided by RequireSession only after the server confirms a session for the current tenant.
export const SessionMeContext = createContext<Me | null>(null);

export function useSessionMe(): Me {
  const me = useContext(SessionMeContext);
  if (!me) {
    throw new Error('useSessionMe must be used inside a route guarded by RequireSession.');
  }
  return me;
}
