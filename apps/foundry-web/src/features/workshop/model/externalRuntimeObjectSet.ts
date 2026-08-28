import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObject
} from "../workshopTypes";
import type { SpatialBounds, SpatialPosition } from "#shared/spatial";
import type { PageInfo } from "#shared";

export interface WorkshopExternalRuntimeObjectSet {
  objectTypeId: string;
  label?: string;
  savedObjectSetId?: string;
  records: WorkshopRuntimeObject[];
  visibleLinkTypeIds?: string[];
}

export interface WorkshopExternalRuntimeScene {
  objectSets: WorkshopExternalRuntimeObjectSet[];
  visibleLinkTypeIds?: string[];
  linkDefinitions?: WorkshopRuntimeLinkDefinition[];
  mapPresentation?: WorkshopRuntimeMapPresentation;
  temporal?: WorkshopRuntimeSceneTemporalSummary;
  sources?: WorkshopRuntimeSceneSourceDiagnostic[];
}

export interface WorkshopRuntimeMapPresentation {
  basemap: "osm_default" | "custom_raster" | "custom_vector" | "none";
  center: SpatialPosition;
  zoom: number;
  tileBaseUrl?: string;
  objectScope?: "bound_variable" | "scene";
  viewportStorageKey?: string;
  viewportRevision?: string;
}

export interface WorkshopRuntimeSceneSourceDiagnostic {
  objectSetId: string;
  bindingId?: string;
  label: string;
  operationalRole?: string;
  objectTypeId?: string;
  required: boolean;
  status: "available" | "unavailable";
  diagnostic?: string;
  history?: {
    requestedAt: string;
    coverage: "available" | "partial" | "unavailable";
    snapshotId?: string;
    snapshotIndexedAt?: string;
    membershipVersion: string;
    loadedMembers: number;
    totalMembers: number;
    present: number;
    absent: number;
    unknown: number;
    page: PageInfo<string>;
  };
}

export interface WorkshopRuntimeSceneTemporalSummary {
  mode: "historical";
  requestedAt: string;
  coverage: "available" | "partial" | "unavailable";
  sources: number;
  availableSources: number;
  unavailableSources: number;
  partialSources: number;
  loadedMembers: number;
  totalMembers: number;
  present: number;
  absent: number;
  unknown: number;
  truncatedSources: number;
}

export interface WorkshopRuntimeSceneSourceEvidence {
  schemaVersion: "workshop.runtime-scene-source-evidence/v1";
  scene?: WorkshopRuntimeSceneTemporalSummary;
  source: WorkshopRuntimeSceneSourceDiagnostic;
}

export function workshopRuntimeSceneSourceEvidence(
  source: WorkshopRuntimeSceneSourceDiagnostic,
  scene?: WorkshopRuntimeSceneTemporalSummary
): WorkshopRuntimeSceneSourceEvidence {
  return {
    schemaVersion: "workshop.runtime-scene-source-evidence/v1",
    ...(scene ? { scene } : {}),
    source
  };
}

export function workshopRuntimeSceneSourceEvidenceFileName(
  source: WorkshopRuntimeSceneSourceDiagnostic
): string {
  const safeId = source.objectSetId
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/gu, "-")
    .replace(/^-+|-+$/gu, "") || "source";
  return `${safeId}-evidence.json`;
}

export interface WorkshopRuntimeLinkDefinition {
  id: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
}

export interface WorkshopRuntimeSpatialBinding {
  longitudePropertyId?: string;
  latitudePropertyId?: string;
  labelPropertyId?: string;
}

export interface WorkshopRuntimeSceneSpatialWindow {
  objectTypeId: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
  bounds: SpatialBounds;
}

function matchesExternalRuntimeObjectSet(
  variable: ObjectSetVariable | null,
  external?: WorkshopExternalRuntimeObjectSet
): boolean {
  return Boolean(variable && external
    && external.objectTypeId === variable.objectTypeId
    && (!external.savedObjectSetId || external.savedObjectSetId === variable.savedObjectSetId));
}

export function workshopRuntimeObjectsForVariable(
  variable: ObjectSetVariable | null,
  outputObjectSets: WorkshopOutputObjectSets,
  external?: WorkshopExternalRuntimeObjectSet
): WorkshopRuntimeObject[] {
  if (!variable) return [];
  const matchesExternal = matchesExternalRuntimeObjectSet(variable, external);
  return matchesExternal && external ? external.records : outputObjectSets[variable.id] ?? [];
}

export function workshopRuntimeVisibleLinkTypeIdsForVariable(
  variable: ObjectSetVariable | null,
  external?: WorkshopExternalRuntimeObjectSet
): string[] | undefined {
  return matchesExternalRuntimeObjectSet(variable, external) ? external?.visibleLinkTypeIds : undefined;
}

export function workshopRuntimeSceneObjectsForVariable(
  variable: ObjectSetVariable | null,
  scene?: WorkshopExternalRuntimeScene
): WorkshopRuntimeObject[] | undefined {
  if (!scene || (
    scene.mapPresentation?.objectScope !== "scene" &&
    (!variable || !scene.objectSets.some((candidate) => matchesExternalRuntimeObjectSet(variable, candidate)))
  )) {
    return undefined;
  }
  const records = new Map<string, WorkshopRuntimeObject>();
  for (const objectSet of scene.objectSets) {
    for (const record of objectSet.records) {
      records.set(`${record.objectTypeId}:${record.id}`, record);
    }
  }
  return Array.from(records.values());
}

export function workshopRuntimeSceneSpatialBindings(
  variables: ObjectSetVariable[],
  widgets: PlacedWidget[],
  preferredWidget: PlacedWidget
): Record<string, WorkshopRuntimeSpatialBinding> {
  const variablesById = new Map(variables.map((variable) => [variable.id, variable]));
  const bindings: Record<string, WorkshopRuntimeSpatialBinding> = {};
  const orderedWidgets = [
    ...widgets.filter((widget) => widget.kind === "map" && widget.id !== preferredWidget.id),
    preferredWidget
  ];
  for (const widget of orderedWidgets) {
    if (widget.kind !== "map" || !widget.variableId) continue;
    const objectTypeId = variablesById.get(widget.variableId)?.objectTypeId;
    if (!objectTypeId) continue;
    bindings[objectTypeId] = {
      ...(widget.mapLongitudePropertyId ? { longitudePropertyId: widget.mapLongitudePropertyId } : {}),
      ...(widget.mapLatitudePropertyId ? { latitudePropertyId: widget.mapLatitudePropertyId } : {}),
      ...(widget.mapLabelPropertyId ? { labelPropertyId: widget.mapLabelPropertyId } : {})
    };
  }
  return bindings;
}

export function workshopRuntimeSceneObjectTypeLabels(
  scene?: WorkshopExternalRuntimeScene
): Record<string, string> | undefined {
  if (!scene) return undefined;
  const labels: Record<string, string> = {};
  for (const objectSet of scene.objectSets) {
    if (objectSet.label && !labels[objectSet.objectTypeId]) labels[objectSet.objectTypeId] = objectSet.label;
  }
  return labels;
}
