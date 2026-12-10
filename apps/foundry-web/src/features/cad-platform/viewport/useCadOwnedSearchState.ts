import {useCallback, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';

type SearchState = {readonly token: object; readonly open: boolean};

/** Search visibility is owned by a committed focus lifetime, never a speculative render. */
export function useCadOwnedSearchState(isOwnerCurrent: () => boolean): {
  searchOpen: boolean;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
} {
  const owner = useMemo(() => ({}), [isOwnerCurrent]);
  const activation = useCadDraftActivation(owner);
  const {token, isCurrent} = activation;
  const [state, setState] = useState<SearchState>(() => ({token, open: false}));
  const live = useRef<SearchState>();

  useLayoutEffect(() => {
    if (!isCurrent(token) || !isOwnerCurrent()) return;
    const next = live.current?.token === token ? live.current : {token, open: false};
    live.current = next;
    return () => {
      if (live.current === next) live.current = undefined;
    };
  }, [token, isCurrent, isOwnerCurrent]);

  const setSearchOpen = useCallback<Dispatch<SetStateAction<boolean>>>(update => {
    const before = live.current;
    if (!before || before.token !== token || !isCurrent(token) || !isOwnerCurrent()) return;
    const open = typeof update === 'function' ? update(before.open) : update;
    // A functional updater can synchronously trigger another owner/action.
    if (live.current !== before || !isCurrent(token) || !isOwnerCurrent()) return;
    const next = {token, open};
    live.current = next;
    setState(next);
  }, [token, isCurrent, isOwnerCurrent]);

  return {
    searchOpen: state.token === token && state.open && isCurrent(token),
    setSearchOpen,
  };
}
