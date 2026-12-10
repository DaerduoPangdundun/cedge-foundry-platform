import {cadScheduleViewportFocusReturn} from './cadScheduleViewportFocusReturn';
import type {CadViewportFocusLease} from './useCadViewportFocusTarget';

interface FocusPorts {
  captureFocusLease(): CadViewportFocusLease | null;
  isFocusOwnerCurrent(): boolean;
}

/** Continue an explicit viewport action through its committed focus lifetime. */
export function cadRunViewportAction(ports: FocusPorts, origin: HTMLElement, action: () => void): boolean {
  const current = () => origin.isConnected && !origin.matches(':disabled,[aria-disabled="true"]')
    && ports.isFocusOwnerCurrent();
  if (!current()) return false;
  let lease: CadViewportFocusLease | null = null;
  try {lease = ports.captureFocusLease();} catch { /* Missing focus capability preserves the action. */ }
  const cancel = cadScheduleViewportFocusReturn(lease, origin);
  if (!current()) {cancel(); return false;}
  try {
    action();
    return true;
  } catch (cause) {
    cancel();
    throw cause;
  }
}
