import { createContext, useContext } from 'react';
import { useSessionMe } from '../sessionMe';
import type { ReactNode } from 'react';

export interface TenantData {
  id: string;
  slug: string;
  name: string;
}

interface PortalContextValue {
  currentTenant: TenantData;
}

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: ReactNode }) {
  const me = useSessionMe();
  const currentTenant: TenantData = {
    id: me.tenantId,
    slug: me.tenantSlug,
    name: me.tenantName,
  };

  return (
    <PortalContext.Provider
      key={JSON.stringify([me.tenantSlug, me.tenantId, me.userId])}
      value={{ currentTenant }}
    >
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used within a <PortalProvider>');
  return ctx;
}
