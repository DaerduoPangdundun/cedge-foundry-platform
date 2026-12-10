import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

type MapAutoSaveOptions = {
  enabled: boolean;
  suspended?: boolean;
  mapTitle: string;
  resourceId?: string;
  resourceLoading: boolean;
  resourceType?: string;
  saving: boolean;
  supportedResourceType: string;
  onAutoSave: () => void;
};

export function useMapAutoSave({
  enabled,
  suspended,
  mapTitle,
  resourceId,
  resourceLoading,
  resourceType,
  saving,
  supportedResourceType,
  onAutoSave
}: MapAutoSaveOptions): {
  dirty: boolean;
  readChanges: () => { dirty: boolean; revision: number };
  setDirty: Dispatch<SetStateAction<boolean>>;
  captureRevision: () => number;
  completeRevision: (revision: number) => void;
  blockRevision: (revision: number) => void;
} {
  const onAutoSaveRef = useRef(onAutoSave);
  onAutoSaveRef.current = onAutoSave;
  const changesRef = useRef({ dirty: false, revision: 0 });
  const [{ dirty, revision }, setChanges] = useState(changesRef.current);
  const [blockedRevision, setBlockedRevision] = useState<number | null>(null);
  const setDirty = useCallback<Dispatch<SetStateAction<boolean>>>((next) => {
    const current = changesRef.current;
    const value = typeof next === "function" ? next(current.dirty) : next;
    if (!value && !current.dirty) return;
    changesRef.current = { dirty: value, revision: current.revision + Number(value) };
    setChanges(changesRef.current);
  }, []);
  const readChanges = useCallback(() => changesRef.current, []);
  const captureRevision = useCallback(() => changesRef.current.revision, []);
  const completeRevision = useCallback((savedRevision: number) => {
    setBlockedRevision(null);
    if (changesRef.current.revision === savedRevision) setDirty(false);
  }, [setDirty]);

  const readyToSave = dirty && blockedRevision !== revision;
  useEffect(() => {
    if (!enabled || (!dirty && !saving)) return undefined;
    const preventLeavingWithUnsavedChanges = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", preventLeavingWithUnsavedChanges);
    return () => window.removeEventListener("beforeunload", preventLeavingWithUnsavedChanges);
  }, [dirty, enabled, saving]);

  useEffect(() => {
    if (
      !enabled
      || suspended
      || resourceLoading
      || saving
      || !readyToSave
      || !resourceId
      || resourceType !== supportedResourceType
    ) return undefined;
    const timer = window.setTimeout(() => onAutoSaveRef.current(), 1_500);
    return () => window.clearTimeout(timer);
  }, [enabled, mapTitle, readyToSave, resourceId, resourceLoading, resourceType, saving, supportedResourceType, suspended]);

  return { dirty, readChanges, setDirty, captureRevision, completeRevision, blockRevision: setBlockedRevision };
}
