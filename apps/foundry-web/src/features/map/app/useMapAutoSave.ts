import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

type MapAutoSaveOptions = {
  enabled: boolean;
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
  mapTitle,
  resourceId,
  resourceLoading,
  resourceType,
  saving,
  supportedResourceType,
  onAutoSave
}: MapAutoSaveOptions): {
  dirty: boolean;
  setDirty: Dispatch<SetStateAction<boolean>>;
  captureRevision: () => number;
  completeRevision: (revision: number) => void;
  blockRevision: (revision: number) => void;
} {
  const revisionRef = useRef(0);
  const blockedRevisionRef = useRef<number | null>(null);
  const onAutoSaveRef = useRef(onAutoSave);
  onAutoSaveRef.current = onAutoSave;
  const [dirty, setDirtyState] = useState(false);
  const setDirty = useCallback<Dispatch<SetStateAction<boolean>>>((next) => {
    setDirtyState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      if (value) revisionRef.current += 1;
      return value;
    });
  }, []);
  const captureRevision = useCallback(() => revisionRef.current, []);
  const completeRevision = useCallback((revision: number) => {
    blockedRevisionRef.current = null;
    if (revisionRef.current === revision) setDirtyState(false);
  }, []);
  const blockRevision = useCallback((revision: number) => {
    blockedRevisionRef.current = revision;
  }, []);

  useEffect(() => {
    if (
      !enabled
      || resourceLoading
      || saving
      || !dirty
      || !resourceId
      || resourceType !== supportedResourceType
      || blockedRevisionRef.current === revisionRef.current
    ) return undefined;
    const timer = window.setTimeout(() => onAutoSaveRef.current(), 1_500);
    return () => window.clearTimeout(timer);
  }, [dirty, enabled, mapTitle, resourceId, resourceLoading, resourceType, saving, supportedResourceType]);

  return { dirty, setDirty, captureRevision, completeRevision, blockRevision };
}
