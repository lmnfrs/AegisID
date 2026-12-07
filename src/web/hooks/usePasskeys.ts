import { useCallback, useEffect, useState } from 'react';
import { fetchPasskeys, renamePasskey, revokePasskey, toPasskeyItem } from '../lib/passkeys';
import type { PasskeyItem, ServerPasskey } from '../lib/passkeys';

export type PasskeysStatus = 'loading' | 'ready' | 'error';

// Server-backed passkey list for the signed-in user. Mutations update state only after the server
// confirms, and throw (PasskeyApiError) so the caller can show the message.
export function usePasskeys(slug: string, tenantId: string, userId: string) {
  const [items, setItems] = useState<PasskeyItem[]>([]);
  const [status, setStatus] = useState<PasskeysStatus>('loading');

  const reload = useCallback(() => {
    setStatus('loading');
    return fetchPasskeys(slug, tenantId, userId)
      .then((list) => { setItems(list.map(toPasskeyItem)); setStatus('ready'); })
      .catch(() => setStatus('error'));
  }, [slug, tenantId, userId]);

  useEffect(() => {
    let active = true;
    fetchPasskeys(slug, tenantId, userId)
      .then((list) => { if (active) { setItems(list.map(toPasskeyItem)); setStatus('ready'); } })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [slug, tenantId, userId]);

  const rename = async (id: string, nickname: string) => {
    const saved = await renamePasskey(slug, id, nickname);
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, nickname: saved } : p)));
  };

  const revoke = async (id: string) => {
    await revokePasskey(slug, id);
    setItems((prev) => prev.filter((p) => p.id !== id));
  };

  const added = (item: ServerPasskey) => {
    setItems((prev) => [toPasskeyItem(item), ...prev.filter((p) => p.id !== item.id)]);
  };

  return { items, status, reload, rename, revoke, added };
}
