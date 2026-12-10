import {useCallback, useLayoutEffect, useRef, useState} from 'react';

/** A render candidate is inert; only layout activation owns editing callbacks. */
export function useCadDraftActivation(owner: object) {
  const [connection, setConnection] = useState(() => ({owner, token: {}}));
  const live = useRef<{owner: object; token: object; active: boolean}>();
  // A new owner has no active connection until its layout actually commits.
  const token = connection.owner === owner ? connection.token : owner;

  useLayoutEffect(() => {
    // A real Suspense reconnection reruns setup even with unchanged owner.
    // Always retire callbacks from the previous layout lifetime.
    const next = {owner, token: {}, active: true};
    live.current = next;
    setConnection({owner, token: next.token});
    return () => {
      next.active = false;
      if (live.current === next) live.current = undefined;
    };
  }, [owner]);

  const isCurrent = useCallback((candidate: object) => {
    return live.current?.active === true && live.current.token === candidate;
  }, []);
  return {token, isCurrent};
}
