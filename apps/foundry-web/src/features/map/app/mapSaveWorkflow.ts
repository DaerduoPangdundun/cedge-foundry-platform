import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { MapTemplateSaveConfiguration } from "../components/dialogs/MapTemplateSaveDialog";
import { savedMapResourceUrl, writeRecentMapResourceId } from "../model/resource/mapResource";
import type { SavedMapState } from "../model/resource/mapResource";
import { persistMapResource } from "./persistMapResource";

type SaveDialogTarget = "map" | "template" | null;

export async function runMapSaveWorkflow({
  autoSave,
  blockRevision,
  captureRevision,
  completeRevision,
  currentResource,
  defaultFolderId,
  name,
  onMapCreated,
  projectId,
  projectRequiredMessage,
  restoredResourceIdRef,
  saveFailedMessage,
  setMapResource,
  setMapTitle,
  setResourceError,
  setSaveDialogTarget,
  setSaveError,
  setSaveName,
  setSaving,
  state,
  templateConfiguration
}: {
  autoSave: boolean;
  blockRevision: (revision: number) => void;
  captureRevision: () => number;
  completeRevision: (revision: number) => void;
  currentResource: PlatformProjectResourceRecord | null;
  defaultFolderId?: string;
  name: string;
  onMapCreated?: (resource: PlatformProjectResourceRecord) => void;
  projectId?: string;
  projectRequiredMessage: string;
  restoredResourceIdRef: MutableRefObject<string | null>;
  saveFailedMessage: string;
  setMapResource: Dispatch<SetStateAction<PlatformProjectResourceRecord | null>>;
  setMapTitle: Dispatch<SetStateAction<string>>;
  setResourceError: Dispatch<SetStateAction<string | null>>;
  setSaveDialogTarget: Dispatch<SetStateAction<SaveDialogTarget>>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveName: Dispatch<SetStateAction<string>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  state: SavedMapState | null;
  templateConfiguration?: MapTemplateSaveConfiguration;
}) {
  const normalizedName = name.trim();
  const saveRevision = captureRevision();
  if (!projectId || !normalizedName || !state) {
    setSaveError(projectRequiredMessage);
    return;
  }
  setSaving(true);
  setSaveError(null);
  try {
    const response = await persistMapResource({
    currentResource,
    defaultFolderId,
    name: normalizedName,
      projectId,
      state,
      templateConfiguration
    });
    if (templateConfiguration) {
      setSaveDialogTarget(null);
      return;
    }
    if (autoSave) setResourceError(null);
    const createdMap = !currentResource;
    setMapResource(response.resource);
    setMapTitle(response.resource.name);
    setSaveName(response.resource.name);
    completeRevision(saveRevision);
    setSaveDialogTarget(null);
    restoredResourceIdRef.current = response.resource.resourceId;
    writeRecentMapResourceId(
      window.localStorage,
      response.resource.projectId,
      response.resource.resourceId
    );
    window.history.replaceState(
      window.history.state,
      "",
      savedMapResourceUrl(window.location.href, response.resource)
    );
    if (createdMap) onMapCreated?.(response.resource);
  } catch (error) {
    const message = error instanceof Error ? error.message : saveFailedMessage;
    setSaveError(message);
    if (autoSave) {
      blockRevision(saveRevision);
      setResourceError(message);
    }
  } finally {
    setSaving(false);
  }
}
