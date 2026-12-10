import {createContext, useLayoutEffect, useRef} from 'react';
import {useCadDraftActivation} from './useCadDraftActivation';
import type {CadInspectorEditingExitReason, CadInspectorEditingFocusPort} from './cadInspectorEditingFocus';

type ExitTicket = {finish: () => void; cancel: () => void};
type ExitHandle = {prepareExit: (origin: HTMLInputElement, reason: CadInspectorEditingExitReason) => ExitTicket | undefined};
export type CadInspectorEditingFocusCapture = {capture: (origin: HTMLInputElement) => ExitHandle | undefined};
export const CadInspectorEditingFocusContext = createContext<CadInspectorEditingFocusCapture | null>(null);
function permits(check: () => boolean) {try {return check() === true;} catch {return false;}}
/** Layout-owned provider lifetime excludes ordinary values and history entries. */
export function useCadInspectorEditingFocus(owner: object, port: CadInspectorEditingFocusPort | undefined) {
  const activation = useCadDraftActivation(owner), token = activation.token;
  const pending = useRef(new Set<() => void>());
  useLayoutEffect(() => () => {for (const cancel of pending.current) cancel();}, [owner]);
  const committed = useRef<{token: object; port: CadInspectorEditingFocusPort | undefined}>();
  useLayoutEffect(() => {committed.current = {token, port};});
  const current = () => activation.isCurrent(token) && committed.current?.token === token ? committed.current.port : undefined;
  return {
    capture(origin: HTMLInputElement): ExitHandle | undefined {
      const before = current();
      if (!before || !origin.isConnected || origin.ownerDocument.activeElement !== origin) return;
      let captured: ReturnType<CadInspectorEditingFocusPort['captureFocusLease']>;
      try {captured = before.captureFocusLease();} catch {return;}
      if (!captured || !current() || !captured.target.isConnected || !permits(captured.isCurrent)
        || origin.ownerDocument.activeElement !== origin) return;
      const target = captured.target, check = captured.isCurrent;
      const lease = Object.freeze({target, isCurrent: () => Boolean(current()) && permits(check) && target.isConnected});
      let consumed = false;
      return {
        prepareExit(input, reason) {
          if (consumed || input !== origin || origin.ownerDocument.activeElement !== origin || !lease.isCurrent()
            || origin.ownerDocument.activeElement !== origin) return;
          consumed = true;
          let active = true;
          const cancel = () => {
            if (!active) return;
            active = false;
            window.removeEventListener('pointerdown', cancel, true);
            window.removeEventListener('keydown', cancel, true);
            window.removeEventListener('blur', cancel);
            window.removeEventListener('focusin', focus, true);
            pending.current.delete(cancel);
          };
          const focus = (event: FocusEvent) => {
            if (event.target !== origin && event.target !== origin.ownerDocument.body) cancel();
          };
          pending.current.add(cancel);
          window.addEventListener('pointerdown', cancel, true);
          window.addEventListener('keydown', cancel, true);
          window.addEventListener('blur', cancel);
          window.addEventListener('focusin', focus, true);
          return {
            cancel,
            finish() {
              if (!active) return;
              cancel();
              const latest = current(), focused = origin.ownerDocument.activeElement;
              // A final BODY state alone cannot erase the foreign-focus history.
              if (!latest || !lease.isCurrent() || focused != null && focused !== origin.ownerDocument.body) return;
              try {latest.onEditingExit({lease, origin, reason});} catch { /* Optional focus cannot change a completed edit. */ }
            },
          };
        },
      };
    },
  };
}
