import { useLayoutEffect, useMemo, useRef } from 'react';

export interface CadWorkbenchSearchAction {
  id: string;
  disabled?: boolean;
  run: () => void;
  afterSearchClose?: { isCurrent: () => boolean };
  focusAfterClose?: boolean;
}

type PendingAction = {
  id: string;
  guard: () => boolean;
  ownerGuard: () => boolean;
  requiresMarker: boolean;
  frame?: number;
  delivered: boolean;
};

type SearchSession = {
  token: object;
  open: boolean;
  pending?: PendingAction;
};

function permits(guard: () => boolean): boolean {
  try {
    return guard() === true;
  } catch {
    return false;
  }
}

/** Retained exit callbacks see only layout-committed session authority. */
export function useCadWorkbenchSearchDispatch<A extends CadWorkbenchSearchAction>(
  open: boolean,
  actions: readonly A[],
  externalClosed?: () => void,
  options?: {
    allowOrdinary?: boolean;
    isCurrent?: () => boolean;
    onDispatched?: (action: A) => void;
  },
) {
  const current = useRef<{
    session: SearchSession | null;
    actions: readonly A[];
    externalClosed?: () => void;
    mounted: boolean;
    options?: typeof options;
  }>({ session: null, actions: [], mounted: false });
  const candidate = useMemo(() => ({}), [open]);
  const sessionToken = open ? candidate : current.current.session?.token;

  function cancel() {
    const session = current.current.session;
    if (session?.pending?.frame !== undefined) {
      cancelAnimationFrame(session.pending.frame);
    }
    if (session) session.pending = undefined;
  }

  useLayoutEffect(() => {
    const committed = current.current;
    committed.mounted = true;
    committed.actions = actions;
    committed.externalClosed = externalClosed;
    committed.options = options;
    if (open) {
      if (committed.session?.token !== candidate) {
        cancel();
        committed.session = { token: candidate, open: true };
      } else {
        committed.session.open = true;
      }
    } else if (committed.session) {
      committed.session.open = false;
    }
  });

  useLayoutEffect(() => {
    const revoke = () => cancel();
    window.addEventListener('pointerdown', revoke, true);
    window.addEventListener('keydown', revoke, true);
    window.addEventListener('blur', revoke);
    return () => {
      current.current.mounted = false;
      cancel();
      window.removeEventListener('pointerdown', revoke, true);
      window.removeEventListener('keydown', revoke, true);
      window.removeEventListener('blur', revoke);
    };
  }, []);

  function queue(action: A): boolean {
    const committed = current.current;
    const session = committed.session;
    if (!committed.mounted || !session?.open || action.disabled || (!action.afterSearchClose && !committed.options?.allowOrdinary)) {
      return false;
    }
    const latest = committed.actions.find(item => item.id === action.id);
    const guard = action.afterSearchClose?.isCurrent ?? (() => true);
    const ownerGuard = committed.options?.isCurrent ?? (() => true);
    if (latest !== action || !permits(guard) || !permits(ownerGuard)) return false;
    cancel();
    session.pending = {
      id: action.id,
      guard, ownerGuard, requiresMarker: Boolean(action.afterSearchClose),
      delivered: false,
    };
    return true;
  }

  const onClosed = useMemo(() => () => {
    const committed = current.current;
    committed.externalClosed?.();
    const session = committed.session;
    const pending = session?.pending;
    if (!committed.mounted || !session || session.token !== sessionToken || session.open
      || !pending || pending.delivered || pending.frame !== undefined) {
      return;
    }
    pending.frame = requestAnimationFrame(() => {
      pending.frame = undefined;
      const latest = current.current;
      if (!latest.mounted || latest.session !== session || session.open
        || session.pending !== pending || pending.delivered) {
        return;
      }
      session.pending = undefined;
      pending.delivered = true;
      const action = latest.actions.find(item => item.id === pending.id);
      if (!action || action.disabled || Boolean(action.afterSearchClose) !== pending.requiresMarker
        || !action.afterSearchClose && !latest.options?.allowOrdinary
        || !permits(pending.guard) || !permits(pending.ownerGuard)
        || !permits(latest.options?.isCurrent ?? (() => true))
        || action.afterSearchClose && !permits(action.afterSearchClose.isCurrent)) {
        return;
      }
      action.run();
      latest.options?.onDispatched?.(action);
    });
  }, [sessionToken]);

  return { queue, onClosed };
}
