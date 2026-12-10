import {useSyncExternalStore, type SetStateAction} from 'react';
import {
  DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES,
  normalizeCadViewportNavigationPreferences,
  type CadViewportNavigationPreferences,
} from './cadViewportNavigationPreferences';

const storageKey = 'platform.cad.navigation.v1';
let current = DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES;
let storageWindow: Window | undefined;
let storedValue: string | null | undefined;
const listeners = new Set<() => void>();

function accept(value: unknown) {
  const next = normalizeCadViewportNavigationPreferences(value);
  if (next.orbitStyle !== current.orbitStyle || next.initialAxisMode !== current.initialAxisMode
    || next.autoPerspective !== current.autoPerspective || next.orbitAroundSelection !== current.orbitAroundSelection
    || next.zoomToMousePosition !== current.zoomToMousePosition) current = next;
}

function decode(raw: string | null) {
  try {return raw === null ? undefined : JSON.parse(raw);} catch {return undefined;}
}

function getSnapshot() {
  if (typeof window === 'undefined') return DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES;
  if (storageWindow !== window) {
    storageWindow = window;
    storedValue = undefined;
    current = DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw !== storedValue) {
      storedValue = raw;
      accept(decode(raw));
    }
  } catch { /* Keep session preferences when browser storage is unavailable. */ }
  return current;
}

function storageChanged(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    if (event.storageArea && event.storageArea !== storageWindow?.localStorage) return;
  } catch {return;}
  storedValue = event.key === null ? null : event.newValue;
  accept(decode(storedValue));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const view = typeof window === 'undefined' ? undefined : window;
  if (listeners.size === 1) view?.addEventListener('storage', storageChanged);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) view?.removeEventListener('storage', storageChanged);
  };
}

function setNavigationPreferences(update: SetStateAction<CadViewportNavigationPreferences>) {
  const previous = getSnapshot();
  const next = typeof update === 'function' ? update(previous) : update;
  accept(next);
  try {
    const raw = JSON.stringify(current);
    window.localStorage.setItem(storageKey, raw);
    storedValue = raw;
  } catch { /* Same-document subscribers still receive the in-memory update. */ }
  for (const listener of listeners) listener();
}

/** Shared browser navigation preferences, independent of project or model ownership. */
export function useCadViewportNavigationPreferences() {
  const navigationPreferences = useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES);
  return {navigationPreferences, setNavigationPreferences};
}
