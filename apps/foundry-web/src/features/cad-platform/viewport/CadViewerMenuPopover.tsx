import {Classes, type PopoverProps} from '@blueprintjs/core';
import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {CadStablePopover} from './CadStablePopover';

export interface CadViewerMenuFocusPorts {
  captureFocusLease(): {readonly target: HTMLElement; isCurrent(): boolean} | null;
  isFocusOwnerCurrent(): boolean;
}
export type CadViewerMenuAction = {run(): void; focusAfterClose?: boolean; disabled?: boolean};
type Props = Omit<PopoverProps, 'content'> & CadViewerMenuFocusPorts & {
  renderContent: (run: (action: CadViewerMenuAction) => void) => PopoverProps['content'];
};
type Opening = {token: object; node: HTMLElement; ownerCurrent: () => boolean};
type Ticket = {
  opening: Opening;
  lease: NonNullable<ReturnType<CadViewerMenuFocusPorts['captureFocusLease']>>;
  invalid: boolean;
};

/** Explicit pure-command continuation; ordinary pointer closes retain their default behavior. */
export function CadViewerMenuPopover({captureFocusLease, isFocusOwnerCurrent, renderContent, ...props}: Props) {
  const [state, setState] = useState(() => ({open: props.isOpen ?? props.defaultIsOpen ?? false, token: {}}));
  const controlled = props.isOpen != null, open = controlled ? props.isOpen! : state.open;
  const actionCycle = useMemo(() => ({}), [open, isFocusOwnerCurrent]);
  const committed = useRef({captureFocusLease, isFocusOwnerCurrent, actionCycle, open});
  const owner = useRef(isFocusOwnerCurrent);
  const opening = useRef<Opening>(), ticket = useRef<Ticket>(), alive = useRef(false);
  const listeners = useRef<(() => void)>();

  useLayoutEffect(() => {committed.current = {captureFocusLease, isFocusOwnerCurrent, actionCycle, open};});
  useLayoutEffect(() => {
    const previous = owner.current;
    owner.current = isFocusOwnerCurrent;
    if (previous === isFocusOwnerCurrent || previous()) return;
    setState(previousState => ({...previousState, open: false}));
    props.onInteraction?.(false);
  }, [isFocusOwnerCurrent, props.onInteraction]);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {alive.current = false; ticket.current = undefined; opening.current = undefined; listeners.current?.();};
  }, []);
  useLayoutEffect(() => {
    if (controlled && state.open !== open) setState(previous => ({open,
      token: open ? {} : previous.token}));
  }, [controlled, open, state.open]);

  function begin(token: object, node: HTMLElement) {
    listeners.current?.(); ticket.current = undefined;
    const current = {token, node, ownerCurrent: committed.current.isFocusOwnerCurrent};
    opening.current = current;
    const document = node.ownerDocument, window = document.defaultView;
    const intent = (event: Event) => {
      const pending = ticket.current;
      if (!pending || pending.opening !== current) return;
      if (event.type === 'focusin') {
        const target = event.target, overlay = node.closest(`.${Classes.OVERLAY}`);
        // A newly focused editor is a new intent even when nested in the old overlay.
        if (target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')) {
          pending.invalid = true;
          return;
        }
        if (target instanceof Node && (node.contains(target) || overlay?.contains(target))) return;
      }
      pending.invalid = true;
    };
    document.addEventListener('focusin', intent, true);
    document.addEventListener('pointerdown', intent, true);
    document.addEventListener('keydown', intent, true);
    window?.addEventListener('blur', intent, true);
    listeners.current = () => {
      document.removeEventListener('focusin', intent, true);
      document.removeEventListener('pointerdown', intent, true);
      document.removeEventListener('keydown', intent, true);
      window?.removeEventListener('blur', intent, true);
    };
  }
  function finish(token: object, node: HTMLElement) {
    const current = opening.current;
    if (!current || current.token !== token || current.node !== node) return;
    const pending = ticket.current;
    ticket.current = undefined; opening.current = undefined;
    listeners.current?.(); listeners.current = undefined;
    if (!alive.current || !pending || pending.opening !== current || pending.invalid) return;
    try {
      if (!current.ownerCurrent() || !committed.current.isFocusOwnerCurrent() || !pending.lease.isCurrent()) return;
      const target = pending.lease.target, document = node.ownerDocument, active = document.activeElement;
      const overlay = node.closest(`.${Classes.OVERLAY}`);
      if (!target.isConnected || target.ownerDocument !== document || target.closest('[hidden],[inert],[aria-hidden="true"]')) return;
      if (active && active !== document.body && !node.contains(active) && !overlay?.contains(active)) return;
      target.focus({preventScroll: true});
    } catch { /* A revoked continuation is inert; action execution has already completed. */ }
  }
  const cycle = useMemo(() => ({token: state.token, onClosed: finish}), [state.token]);
  function run(action: CadViewerMenuAction) {
    if (action.disabled || !alive.current || !committed.current.open
      || committed.current.actionCycle !== actionCycle || !isFocusOwnerCurrent()) return;
    ticket.current = undefined;
    const current = opening.current;
    if (current && !current.ownerCurrent()) return;
    if (action.focusAfterClose && alive.current && current && current.token === state.token) {
      try {
        const lease = committed.current.captureFocusLease();
        if (current.ownerCurrent() && lease?.isCurrent()) ticket.current = {opening: current, lease, invalid: false};
      } catch { /* A missing focus capability does not alter the command's behavior. */ }
    }
    try {action.run();} catch (cause) {ticket.current = undefined; throw cause;}
  }
  return <CadStablePopover {...props} isOpen={open} focusCycle={cycle}
    onInteraction={(next, event) => {
      setState(previous => ({open: next, token: next && !previous.open ? {} : previous.token}));
      props.onInteraction?.(next, event);
    }} onOpening={(node, ...rest) => {begin(state.token, node); props.onOpening?.(node, ...rest);}}
    content={renderContent(run)}/>;
}
