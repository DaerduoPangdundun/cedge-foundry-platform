import {useLayoutEffect, useMemo, useRef} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import type {CadViewportFocusLease} from './useCadViewportFocusTarget';

type Ports = {
  captureFocusLease: () => CadViewportFocusLease | null;
  isFocusOwnerCurrent: () => boolean;
  input: () => HTMLInputElement | null;
};
type Session = {
  token: object; activation: object; open: boolean; closed: boolean;
  owner: () => boolean; lease: CadViewportFocusLease | null;
  opener: HTMLElement | null; fallback: boolean; foreign: boolean; command: boolean;
  overlay: HTMLElement | null;
};
function permits(check: () => boolean) { try { return check() === true; } catch { return false; } }
/** Search-only committed focus lifetime. No provider/project authority is inferred from DOM. */
export function useCadWorkbenchSearchFocus(open: boolean, ports: Ports) {
  const lifetime = useMemo(() => ({}), []);
  const activation = useCadDraftActivation(lifetime);
  const candidate = useMemo(() => ({}), [open]);
  const live = useRef<{ports: Ports; session: Session | null}>({ports, session: null});
  const token = open ? candidate : live.current.session?.token;
  useLayoutEffect(() => {
    live.current.ports = ports;
    if (open && activation.isCurrent(activation.token)) {
      const previous = live.current.session;
      if (previous?.token !== candidate || previous.activation !== activation.token) {
        const active = document.activeElement;
        live.current.session = {
          token: candidate, activation: activation.token, open: true, closed: false,
          owner: ports.isFocusOwnerCurrent, lease: ports.captureFocusLease(),
          opener: active instanceof HTMLElement && active !== document.body ? active : null,
          fallback: active === document.body || active == null,
          foreign: false, command: false, overlay: null,
        };
      } else previous.open = true;
    } else if (!open && live.current.session) live.current.session.open = false;
  });
  const current = () => {
    const session = live.current.session;
    return session && session.token === token && activation.isCurrent(session.activation)
      && permits(session.owner) && permits(live.current.ports.isFocusOwnerCurrent) ? session : null;
  };
  useLayoutEffect(() => {
    const foreign = (event: Event) => {
      const session = live.current.session;
      if (!session || !activation.isCurrent(session.activation)) return;
      const target = event.target;
      if (target instanceof Node && session.overlay?.contains(target)) return;
      if (event.type === 'focusin' && (target === document.body || target === session.opener || target === session.lease?.target)) return;
      session.foreign = true;
    };
    window.addEventListener('pointerdown', foreign, true);
    window.addEventListener('keydown', foreign, true);
    window.addEventListener('focusin', foreign, true);
    window.addEventListener('blur', foreign);
    return () => {
      window.removeEventListener('pointerdown', foreign, true);
      window.removeEventListener('keydown', foreign, true);
      window.removeEventListener('focusin', foreign, true);
      window.removeEventListener('blur', foreign);
      live.current.session = null;
    };
  }, [activation.isCurrent]);
  const neutral = (session: Session) => {
    const active = document.activeElement;
    return active == null || active === document.body || active === session.opener
      || active === session.lease?.target || Boolean(session.overlay?.contains(active));
  };
  return {
    isCurrent: () => Boolean(current()),
    onCommand: () => { const session = current(); if (session) session.command = true; },
    onOpening: (node: HTMLElement) => {
      const session = current();
      if (session) {
        session.overlay = node.closest<HTMLElement>('.bp6-overlay') ?? node;
        if (session.open && !session.foreign && neutral(session)) live.current.ports.input()?.focus({preventScroll: true});
      }
    },
    onOpened: () => {
      const session = current();
      if (session?.open && !session.foreign && neutral(session)) live.current.ports.input()?.focus({preventScroll: true});
    },
    onClosed: () => {
      const session = current();
      if (!session || session.open || session.closed) return;
      session.closed = true;
      if (session.foreign || !neutral(session)) return;
      if (session.opener?.isConnected) session.opener.focus({preventScroll: true});
      else if (session.fallback && session.lease && permits(session.lease.isCurrent)) session.lease.target.focus({preventScroll: true});
    },
    onDispatched: (action: {focusAfterClose?: boolean}) => {
      const session = current();
      if (!session || session.open || !session.command || !action.focusAfterClose || session.foreign || !neutral(session)) return;
      if (session.lease && permits(session.lease.isCurrent)) session.lease.target.focus({preventScroll: true});
    },
  };
}
