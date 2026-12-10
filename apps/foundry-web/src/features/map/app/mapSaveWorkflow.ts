import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { ApiError } from "../../../shared/api";
import type { MapTemplateSaveConfiguration } from "../components/dialogs/MapTemplateSaveDialog";
import { savedMapResourceUrl, writeRecentMapResourceId } from "../model/resource/mapResource";
import type { SavedMapState } from "../model/resource/mapResource";
import { persistMapResource } from "./persistMapResource";

type SaveDialogTarget = "map" | "template" | null;
export type MapSaveResult = { resource?: PlatformProjectResourceRecord; revision: number };
type PendingMapLocation = { resourceId: string; originalLocation: string };

export function useMapSaveWorkflow(
  resourceKey: string | null,
  projectId: string | undefined,
  setSaving: Dispatch<SetStateAction<boolean>>
) {
  const activeEditorRef = useRef<symbol | null>(null);
  const pendingEditorRef = useRef<{ editor: symbol; promise: Promise<MapSaveResult | undefined> } | null>(null);
  const pendingLocationRef = useRef<PendingMapLocation | null>(null);
  const conflictRef = useRef(false);
  const [saveConflict, setSaveConflict] = useState(false);
  const setConflict = useCallback((conflict: boolean) => {
    conflictRef.current = conflict;
    setSaveConflict(conflict);
  }, []);
  useLayoutEffect(() => {
    activeEditorRef.current = Symbol();
    pendingLocationRef.current = null;
    setConflict(false);
    setSaving(false);
    return () => { activeEditorRef.current = null; };
  }, [projectId, resourceKey, setConflict, setSaving]);

  const save = useCallback(async (options: Omit<Parameters<typeof runMapSaveWorkflow>[0], "isCurrentEditor" | "setSaving" | "setConflict" | "pendingLocationRef">) => {
    const editor = activeEditorRef.current;
    if (!editor || pendingEditorRef.current?.editor === editor) return;
    if (conflictRef.current && options.currentResource && !options.templateConfiguration) return;
    const promise = runMapSaveWorkflow({ ...options, setSaving, setConflict, pendingLocationRef, isCurrentEditor: () => activeEditorRef.current === editor });
    pendingEditorRef.current = { editor, promise };
    try {
      return await promise;
    } finally {
      if (pendingEditorRef.current?.editor === editor) pendingEditorRef.current = null;
    }
  }, [setConflict, setSaving]);
  const getPendingSave = useCallback(() => {
    const pending = pendingEditorRef.current;
    return pending && pending.editor === activeEditorRef.current ? pending.promise : undefined;
  }, []);
  return { save, getPendingSave, saveConflict };
}

export async function runMapSaveWorkflow({
  autoSave,
  blockRevision,
  captureRevision,
  completeRevision,
  copyFromResourceId,
  currentResource,
  defaultFolderId,
  isCurrentEditor,
  name,
  onMapCreated,
  pendingLocationRef,
  projectId,
  projectRequiredMessage,
  restoredResourceIdRef,
  saveFailedMessage,
  saveConflictMessage,
  setConflict,
  setMapResource,
  setMapTitle,
  setResourceError,
  setSaveDialogTarget,
  setSaveError,
  setSaveName,
  setSaving,
  state,
  templateConfiguration,
  updateLocation
}: {
  autoSave: boolean;
  blockRevision: (revision: number) => void;
  captureRevision: () => number;
  completeRevision: (revision: number) => void;
  copyFromResourceId?: string;
  currentResource: PlatformProjectResourceRecord | null;
  defaultFolderId?: string;
  isCurrentEditor: () => boolean;
  name: string;
  onMapCreated?: (resource: PlatformProjectResourceRecord) => void;
  pendingLocationRef?: MutableRefObject<PendingMapLocation | null>;
  projectId?: string;
  projectRequiredMessage: string;
  restoredResourceIdRef: MutableRefObject<string | null>;
  saveFailedMessage: string;
  saveConflictMessage?: string;
  setConflict?: (conflict: boolean) => void;
  setMapResource: Dispatch<SetStateAction<PlatformProjectResourceRecord | null>>;
  setMapTitle: Dispatch<SetStateAction<string>>;
  setResourceError: Dispatch<SetStateAction<string | null>>;
  setSaveDialogTarget: Dispatch<SetStateAction<SaveDialogTarget>>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveName: Dispatch<SetStateAction<string>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  state: SavedMapState | null;
  templateConfiguration?: MapTemplateSaveConfiguration;
  updateLocation: boolean;
}): Promise<MapSaveResult | undefined> {
  const normalizedName = name.trim();
  const saveRevision = captureRevision();
  if (!projectId || !normalizedName || !state) {
    setSaveError(projectRequiredMessage);
    return;
  }
  setSaving(true);
  setSaveError(null);
  const originalLocation = window.location.href;
  try {
    const response = await persistMapResource({
      copyFromResourceId,
      currentResource,
      defaultFolderId,
      name: normalizedName,
      projectId,
      state,
      templateConfiguration
    });
    if (!isCurrentEditor()) return;
    if (templateConfiguration) {
      setSaveDialogTarget(null);
      return { revision: saveRevision };
    }
    const createdMap = !currentResource;
    if (autoSave || createdMap) setResourceError(null);
    setConflict?.(false);
    setMapResource(response.resource);
    setMapTitle(response.resource.name);
    setSaveName(response.resource.name);
    completeRevision(saveRevision);
    setSaveDialogTarget(null);
    restoredResourceIdRef.current ??= response.resource.resourceId;
    writeRecentMapResourceId(
      window.localStorage,
      response.resource.projectId,
      response.resource.resourceId
    );
    const sameLocation = window.location.href === originalLocation;
    const deferred = pendingLocationRef?.current;
    const sourceLocation = createdMap ? originalLocation : deferred?.resourceId === response.resource.resourceId
      ? deferred.originalLocation : undefined;
    if (updateLocation && sourceLocation && window.location.href === sourceLocation) {
      if (captureRevision() === saveRevision) {
        if (pendingLocationRef) pendingLocationRef.current = null;
        window.history.replaceState(window.history.state, "", savedMapResourceUrl(sourceLocation, response.resource));
      } else if (pendingLocationRef) {
        pendingLocationRef.current = { resourceId: response.resource.resourceId, originalLocation: sourceLocation };
      }
    }
    if (createdMap && sameLocation) onMapCreated?.(response.resource);
    return { resource: response.resource, revision: saveRevision };
  } catch (error) {
    if (!isCurrentEditor()) return;
    const conflict = Boolean(currentResource && !templateConfiguration && error instanceof ApiError && error.status === 409);
    const message = conflict && saveConflictMessage ? saveConflictMessage : error instanceof Error ? error.message : saveFailedMessage;
    if (conflict) setConflict?.(true);
    setSaveError(message);
    if (autoSave) {
      blockRevision(saveRevision);
      setResourceError(message);
    }
  } finally {
    if (isCurrentEditor()) setSaving(false);
  }
}
