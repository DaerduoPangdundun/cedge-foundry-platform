import type {
  PlatformApplicationAccessPolicy,
  PlatformApplicationAuditEvent,
  PlatformApplicationAuditSummary,
  PlatformApplicationOperationalRole,
  PlatformApplicationVersionRef,
} from "./applications.js";
import type { LogicFunctionRunRecord } from "./logic.js";
import type { WriteProposalRecord } from "./actions.js";
import type { PlatformObjectTotalMode } from "./objects.js";
import { OFFICIAL_DEMO_PROJECT_ID } from "./projects.js";
import {
  normalizeWorkshopMapDrawing,
  normalizeWorkshopMapChoroplethValue,
  normalizeWorkshopMapEventBindings,
  normalizeWorkshopMapObjectLayers,
  normalizeWorkshopMapOverlayLayers,
} from "./domains/workshop/workshop_map.js";
import {
  WORKSHOP_WIDGET_KINDS,
  WORKSHOP_WIDGET_MANIFESTS,
  type WorkshopWidgetKind
} from "./domains/workshop/workshop_widget_manifests.js";
import {
  compileWorkshopModule,
  assertCanonicalWorkshopModuleInput
} from "./domains/workshop/workshop_compiler.js";
import type { WorkshopModule } from "./domains/workshop/workshop_module.js";
import {
  isMachineryWidgetSettings,
  type MachineryWidgetSettings,
} from "./machinery.js";
import {
  WORKSHOP_RESOURCE_TYPE,
  type WorkshopResourceType
} from "./workshop_resource.js";

export * from "./domains/workshop/workshop_compiler.js";
export * from "./domains/workshop/workshop_module.js";
export * from "./domains/workshop/workshop_runtime.js";
export {
  normalizeWorkshopMapChoroplethValue,
  normalizeWorkshopMapEditedObjectLayer,
  normalizeWorkshopMapObjectLayers,
  normalizeWorkshopMapOverlayLayers
} from "./domains/workshop/workshop_map.js";
export {
  workshopMapDisplayObjectLoadingReasons,
  workshopMapDisplayRequiresObjectLoading,
  workshopMapLayerHasCustomTooltip
} from "./domains/workshop/workshop_map.js";
export {
  WORKSHOP_WIDGET_KINDS,
  WORKSHOP_WIDGET_MANIFESTS,
  workshopWidgetManifest
} from "./domains/workshop/workshop_widget_manifests.js";
export type { WorkshopWidgetKind } from "./domains/workshop/workshop_widget_manifests.js";
export {
  WORKSHOP_RESOURCE_TYPE,
  type WorkshopResourceType
} from "./workshop_resource.js";
import type {
  WorkshopMapBasemap,
  WorkshopMapDrawingConfiguration,
  WorkshopMapEventBinding,
  WorkshopMapEventTrigger,
  WorkshopMapObjectLayer,
  WorkshopMapObjectLoadingReason,
  WorkshopMapOverlayLayer,
} from "./domains/workshop/workshop_map.js";
export type {
  WorkshopMapBasemap,
  WorkshopMapDrawingConfiguration,
  WorkshopMapDrawShape,
  WorkshopMapEventBinding,
  WorkshopMapEventTrigger,
  WorkshopMapGeometryDisplay,
  WorkshopMapGeometryKind,
  WorkshopMapGeometrySource,
  WorkshopMapLayerLoadingMethod,
  WorkshopMapLayerColorStyle,
  WorkshopMapLayerOpacityStyle,
  WorkshopMapLineStrokeStyle,
  WorkshopMapLineWidthStyle,
  WorkshopMapFunctionValueSource,
  WorkshopMapHeatmapStyle,
  WorkshopMapPointClusterStyle,
  WorkshopMapPointIconName,
  WorkshopMapPointIconSource,
  WorkshopMapPointLabelPresentation,
  WorkshopMapPointLabelRow,
  WorkshopMapPointLabelStyle,
  WorkshopMapPointLabelVisibility,
  WorkshopMapPointMarkerShape,
  WorkshopMapPointRotationStyle,
  WorkshopMapPointRotationValueSource,
  WorkshopMapPointSizeStyle,
  WorkshopMapStyleValueSource,
  WorkshopMapTrackInterpolationMode,
  WorkshopMapLinearMeasurement,
  WorkshopMapMeasurementConfiguration,
  WorkshopMapObjectLayer,
  WorkshopMapOverlayLayer,
  WorkshopMapShapeOutputType,
} from "./domains/workshop/workshop_map.js";

export type WorkshopBindingConfidence = "declared" | "derived" | "fallback";
export type WorkshopActionBindingRole =
  "primary" | "affected" | "effect" | "declared" | "derived";
export type WorkshopToolboxBindingSource =
  "ontology.tools" | "action.requiredToolboxes" | "derived";
export type WorkshopMapViewportAutoZoom = "disabled" | "objectSet" | "allObjects";

export interface WorkshopProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: WorkshopResourceType;
}

export interface WorkshopActionBinding {
  actionTypeId: string;
  label: string;
  role: WorkshopActionBindingRole;
  requiredToolboxes: string[];
  sourceContract: string;
  confidence: WorkshopBindingConfidence;
  diagnostics: string[];
}

export interface WorkshopToolboxBinding {
  toolboxId: string;
  label: string;
  toolNames: string[];
  source: WorkshopToolboxBindingSource;
  sourceContract: string;
  confidence: WorkshopBindingConfidence;
  diagnostics: string[];
}

export interface WorkshopObjectBinding {
  objectTypeId: string;
  label: string;
  actions: WorkshopActionBinding[];
  toolboxes: WorkshopToolboxBinding[];
  diagnostics: string[];
  provenance: {
    sourceContracts: string[];
    confidence: WorkshopBindingConfidence;
  };
}

export interface WorkshopBindingsResponse {
  ok: true;
  kind: "workshop_bindings";
  generatedAt: string;
  objectTypeId?: string;
  objects: WorkshopObjectBinding[];
  summary: {
    objectTypes: number;
    actions: number;
    toolboxes: number;
    declared: number;
    derived: number;
    fallback: number;
  };
  provenance: {
    providers: string[];
    diagnostics: string[];
  };
}

export const DEFAULT_WORKSHOP_DOCUMENT_QUERY =
  "I need to know about carburetor de-icing";
export const DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID = OFFICIAL_DEMO_PROJECT_ID;
export const DEFAULT_WORKSHOP_DOCUMENT_INDEX_ID = "workshop-document-search";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID =
  "official-demo-halloween-rag-workshop-draft";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_APP_ID =
  "official-demo-halloween-rag-workshop";

export type WorkshopDocumentSearchRetrieval = "vector" | "unavailable";
export type WorkshopDocumentSearchEmbeddingStatus =
  "embedded" | "provided" | "skipped" | "failed";

export interface WorkshopDocumentSearchRequest {
  ensureIndex: true;
  query?: unknown;
  limit?: unknown;
  datasetId?: unknown;
  indexId?: unknown;
  collectionName?: unknown;
  embeddingModelId?: unknown;
  vector?: unknown;
  actor?: unknown;
}

export interface WorkshopDocumentSearchSource {
  id: string;
  title: string;
  fileName: string;
  pdfUrl?: string;
  sourceUrl?: string;
  pageCount?: number;
}

export interface WorkshopDocumentSearchResult {
  id: string;
  sourceId: string;
  chunkNumber?: number;
  pageNumber: number;
  heading: string;
  text: string;
  highlights: string[];
  score: number;
  source: WorkshopDocumentSearchSource;
  metadata?: Record<string, unknown>;
}

export interface WorkshopDocumentSearchResponse {
  ok: true;
  kind: "workshop_document_search";
  generatedAt: string;
  query: string;
  limit: number;
  retrieval: WorkshopDocumentSearchRetrieval;
  results: WorkshopDocumentSearchResult[];
  projectId?: string;
  resourceId?: string;
  resourceType?: WorkshopResourceType;
  datasetId?: string;
  indexId?: string;
  collectionName?: string;
  reason?: string;
  embedding: {
    status: WorkshopDocumentSearchEmbeddingStatus;
    modelId?: string;
    model?: string;
    provider?: string;
    dim?: number;
    error?: string;
  };
  vectorStore?: {
    attempted: boolean;
    indexed?: boolean;
    upserted?: number;
    dimension?: number;
    error?: string;
  };
}

export type WorkshopPublishValidationSeverity = "error" | "warning";

export type WorkshopPublishValidationField =
  | "payload"
  | "variables"
  | "widgets"
  | "layout"
  | "events"
  | "moduleSettings"
  | "savedObjectSet"
  | "objectTypes"
  | "actions"
  | "toolboxes"
  | "tools";

export interface WorkshopPublishValidationIssue {
  severity: WorkshopPublishValidationSeverity;
  field: WorkshopPublishValidationField;
  id?: string;
  message: string;
}

export interface WorkshopPublishValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    variables: number;
    savedObjectSets: number;
    widgets: number;
    objectTypes: number;
    actions: number;
    toolboxes: number;
    tools: number;
    errors: number;
    warnings: number;
  };
  issues: WorkshopPublishValidationIssue[];
}

export const WORKSHOP_DRAFT_SCHEMA_VERSION = 1;

export type WorkshopLayoutDirection = "columns" | "rows" | "f_pattern";
export type WorkshopActionFormLayout = "form" | "table";
export type WorkshopActionFormInvalidState = "disabled" | "hidden";
export type WorkshopObjectListRowHeightMode = "autoMax" | "absolute" | "flex";
export type WorkshopObjectSetVariableSource =
  | "saved_object_set"
  | "validated_draft"
  | "action_output"
  | "active_object"
  | "widget_output";
export type WorkshopObjectSetVariableDefault = "empty_object_set";
export type WorkshopDataMode = "simulation" | "production";
export type WorkshopDataClass =
  "official" | "operational" | "derived" | "synthetic";
export type WorkshopCanvasSectionId = string;
export type WorkshopCanvasSectionLabelToken =
  "workshop.section.left" | "workshop.section.right";
export type WorkshopSectionHeaderFormat = "block" | "contained" | "floating";
export type WorkshopSectionBorderStyle =
  "bordered" | "outer_shadow" | "inner_shadow" | "borderless";
export type WorkshopSectionWidthMode = "absolute" | "flex";
export type WorkshopSectionTitleAlignment = "left" | "center";

export interface WorkshopPage {
  id: string;
  title: string;
}

export interface WorkshopCanvasSection {
  id: WorkshopCanvasSectionId;
  pageId?: string;
  labelToken?: WorkshopCanvasSectionLabelToken | string;
  title?: string;
  hideHeader?: boolean;
  headerFormat?: WorkshopSectionHeaderFormat;
  backgroundColor?: string;
  borderStyle?: WorkshopSectionBorderStyle;
  widthMode?: WorkshopSectionWidthMode;
  widthValue?: number;
  titleAlignment?: WorkshopSectionTitleAlignment;
  titleBold?: boolean;
}

export const WORKSHOP_SECTION_FORMAT_DEFAULTS = {
  headerFormat: "block",
  backgroundColor: "#ffffff",
  borderStyle: "bordered",
} as const satisfies Required<
  Pick<
    WorkshopCanvasSection,
    "headerFormat" | "backgroundColor" | "borderStyle"
  >
>;

export function workshopCanvasSectionForSave(
  section: WorkshopCanvasSection,
): WorkshopCanvasSection {
  return {
    ...section,
    headerFormat:
      section.headerFormat ?? WORKSHOP_SECTION_FORMAT_DEFAULTS.headerFormat,
    backgroundColor:
      section.backgroundColor ??
      WORKSHOP_SECTION_FORMAT_DEFAULTS.backgroundColor,
    borderStyle:
      section.borderStyle ?? WORKSHOP_SECTION_FORMAT_DEFAULTS.borderStyle,
  };
}

export interface WorkshopObjectSetVariable {
  id: string;
  objectTypeId: string;
  name: string;
  source?: WorkshopObjectSetVariableSource;
  producerWidgetId?: string;
  defaultValue?: WorkshopObjectSetVariableDefault;
  savedObjectSetId?: string;
  objectSetTotal?: number;
  objectSetTotalMode?: PlatformObjectTotalMode;
  membershipVersion?: string;
  objectSetSavedAt?: string;
  vectorSearchPropertyId?: string;
  vectorSearchQueryWidgetId?: string;
  vectorSearchK?: number;
  operationalRole?: PlatformApplicationOperationalRole;
  requiredForPublish?: boolean;
}

export interface WorkshopDataSourceBinding {
  id: string;
  name: string;
  sourceType:
    "postgres" | "rest_api" | "s3" | "dataset" | "pipeline_output" | "other";
  dataClass?: WorkshopDataClass;
  system?: string;
  projectId?: string;
  resourceId?: string;
  sourceRid?: string;
  status?: "available" | "added" | "error";
  rowCount?: number;
  connectionDetails?: string[];
  outputs?: string[];
  outputMappings?: string[];
  addedAt?: string;
}

export interface WorkshopPlacedWidget {
  id: string;
  /** Canonical module label retained by the transient visual-editor projection. */
  canonicalName?: string;
  kind: WorkshopWidgetKind;
  sectionId: WorkshopCanvasSectionId;
  layoutWidthPercent?: number;
  layoutHeight?: number;
  variableId?: string;
  actionId?: string;
  actionFormLayout?: WorkshopActionFormLayout;
  actionFormCustomTitle?: boolean;
  actionFormInvalidState?: WorkshopActionFormInvalidState;
  actionFormHideHeader?: boolean;
  actionFormSuccessPageId?: string;
  textInputLabel?: string;
  textInputPlaceholder?: string;
  textInputValueName?: string;
  textInputValue?: string;
  textInputMultiline?: boolean;
  textInputSubmitOnEnter?: boolean;
  objectListPropertyIds?: string[];
  objectListRowHeightMode?: WorkshopObjectListRowHeightMode;
  objectListRowHeight?: number;
  pdfViewerMediaReferencePropertyId?: string;
  pdfViewerInitialSearchEnabled?: boolean;
  pdfViewerInitialSearchWidgetId?: string;
  pdfViewerInitialSearchVariableName?: string;
  pdfViewerInitialSearchObjectSetVariableId?: string;
  pdfViewerInitialSearchPropertyId?: string;
  mapBasemap?: WorkshopMapBasemap;
  mapTileUrlTemplate?: string;
  mapAttribution?: string;
  mapLongitudePropertyId?: string;
  mapLatitudePropertyId?: string;
  mapLabelPropertyId?: string;
  mapInitialLongitude?: number;
  mapInitialLatitude?: number;
  mapInitialZoom?: number;
  mapViewportAutoZoom?: WorkshopMapViewportAutoZoom;
  mapViewportAutoZoomOnlyWhenOutside?: boolean;
  mapViewportAutoZoomObjectSetVariableId?: string;
  /** Bidirectional GeoJSON binding for the current Map viewing window. */
  mapViewportBoundsBinding?: string;
  mapObjectLayers?: WorkshopMapObjectLayer[];
  mapOverlayLayers?: WorkshopMapOverlayLayer[];
  mapSearchAroundEnabled?: boolean;
  mapAdvancedSelectionEnabled?: boolean;
  mapShowSelectionPanel?: boolean;
  mapExperimentalLabels?: boolean;
  mapTransitionToFullMapEnabled?: boolean;
  mapDrawing?: WorkshopMapDrawingConfiguration;
  mapSourceMode?: "local" | "template";
  mapTemplateProjectId?: string;
  mapTemplateResourceId?: string;
  mapTemplateParameterBindings?: Record<string, string>;
  mapTemplateRefreshBinding?: string;
  mapOverrideResourceBinding?: string;
  mapObjectSetFilterVariableId?: string;
  mapScenarioId?: string;
  mapRegenerateAfterScenarioChange?: boolean;
  mapEventBindings?: WorkshopMapEventBinding[];
  mapCreatedActionId?: string;
  mapCreatedActionSavedMapRidParameterId?: string;
  mapSelectedObjectsVariableId?: string;
  mapVisibleObjectsVariableId?: string;
  mapAvailableActionIds?: string[];
  mapActionParameterBindings?: Record<string, Record<string, string>>;
  mapSavingEnabled?: boolean;
  mapDefaultResourceName?: string;
  mapDefaultFolderId?: string;
  mapShowResourceDialog?: boolean;
  mapEnableClipboardExport?: boolean;
  mapIncompleteInputsMessage?: string;
  mapShowLayersPanel?: boolean;
  mapLegendCollapsed?: boolean;
  mapLegendPanelSize?: "compact" | "full";
  mapShowBaseLayerPicker?: boolean;
  mapShowHistogram?: boolean;
  mapShowTimelinePanel?: boolean;
  /** @deprecated Use mapShowTimelinePanel. */
  mapShowSeriesPanel?: boolean;
  /** Local Workshop Map timeline settings. */
  timelineEnabled?: boolean;
  openTimelineByDefault?: boolean;
  allowSelectedTimeChange?: boolean;
  allowLiveModeToggle?: boolean;
  timeZone?: "local" | "utc";
  timeFormat?: "12-hour" | "24-hour" | "local";
  vertexSourceMode?: "static" | "variable";
  vertexProjectId?: string;
  vertexResourceId?: string;
  vertexResourceBinding?: string;
  vertexTemplateParameterBindings?: Record<string, string>;
  vertexOverrideResourceBinding?: string;
  vertexRefreshBinding?: string;
  vertexScenarioId?: string;
  vertexRegenerateAfterScenarioChange?: boolean;
  vertexSelectedObjectsVariableId?: string;
  vertexVisibleObjectsVariableId?: string;
  vertexAvailableActionIds?: string[];
  vertexReadOnly?: boolean;
  vertexEnableTransition?: boolean;
  vertexEnablePngExport?: boolean;
  vertexSavingEnabled?: boolean;
  vertexDefaultResourceName?: string;
  vertexShowResourceDialog?: boolean;
  vertexShowLegendPanel?: boolean;
  vertexShowSeriesPanel?: boolean;
  vertexShowTimeSelection?: boolean;
  vertexEnableTimeline?: boolean;
  vertexTimelineOpen?: boolean;
  vertexShowLayersPanel?: boolean;
  vertexShowSelectionPanel?: boolean;
  vertexShowHistogramPanel?: boolean;
  vertexShowInfoPanel?: boolean;
  vertexShowVersionHistory?: boolean;
  vertexEnableAddObject?: boolean;
  vertexIncompleteInputsMessage?: string;
  parameterDefaults?: Record<string, string>;
  outputVariableId?: string;
  activeVariableId?: string;
  functionId?: string;
  functionVersion?: string;
  functionVersionRange?: string;
  functionInputSignature?: WorkshopFunctionParameterSignature[];
  functionOutputSignature?: WorkshopFunctionParameterSignature[];
  machineryResourceId?: string;
  machinerySettings?: MachineryWidgetSettings;
  machineryRootProcessObjectIds?: string[];
  machineryRootProcessVariableIds?: Record<string, string>;
}

export interface WorkshopFunctionParameterSignature {
  id: string;
  type: string;
  required: boolean;
}

export interface WorkshopDraftPayload extends WorkshopModule {
  schemaVersion: typeof WORKSHOP_DRAFT_SCHEMA_VERSION;
}

export interface WorkshopDraftRecord {
  draftId: string;
  appId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: WorkshopResourceType;
  projectBinding?: WorkshopProjectBinding;
  title: string;
  purpose: string;
  payload: WorkshopDraftPayload;
  createdAt: string;
  updatedAt: string;
  savedBy: string;
  version: number;
}

export interface WorkshopDraftListResponse {
  ok: true;
  drafts: WorkshopDraftRecord[];
}

export interface WorkshopDraftLoadResponse {
  ok: true;
  draftId: string;
  draft: WorkshopDraftRecord | null;
}

export interface WorkshopDraftSaveRequest {
  appId?: unknown;
  projectId?: unknown;
  resourceId?: unknown;
  resourceType?: unknown;
  resourceName?: unknown;
  projectBinding?: unknown;
  title?: unknown;
  purpose?: unknown;
  savedBy?: unknown;
  draft?: unknown;
  payload?: unknown;
}

export interface WorkshopDraftSaveResponse {
  ok: true;
  draft: WorkshopDraftRecord;
}

export interface WorkshopDraftDeleteResponse {
  ok: true;
  draftId: string;
  projectId: string;
  resourceId: string;
  deletedAt: string;
}

export interface WorkshopDraftPublishRequest {
  publishedBy?: unknown;
  notes?: unknown;
  approvalId?: unknown;
  sharePolicy?: unknown;
  validation?: WorkshopPublishValidationResult;
}

export interface WorkshopPublishApprovalRequest {
  requestedBy?: unknown;
  notes?: unknown;
  validation?: WorkshopPublishValidationResult;
}

export interface WorkshopPublishApprovalRecord {
  approvalId: string;
  status: "pending" | "approved" | "rejected";
  moduleId: string;
  title: string;
  draftVersion?: number;
  requestedAt: string;
  requestedBy?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  summary?: string;
}

export interface WorkshopPublishApprovalResponse {
  ok: true;
  kind: "workshop_publish_approval";
  generatedAt: string;
  approvalRequired: boolean;
  approval: WorkshopPublishApprovalRecord;
}

export interface WorkshopPublishApprovalsResponse {
  ok: true;
  kind: "workshop_publish_approvals";
  generatedAt: string;
  approvalRequired: boolean;
  approvals: WorkshopPublishApprovalRecord[];
}

export type WorkshopSharePolicy = PlatformApplicationAccessPolicy;
export type WorkshopPublishedAppAuditEvent = PlatformApplicationAuditEvent;

export interface WorkshopPublishedAppVersion {
  version: number;
  draftVersion: number;
  title: string;
  purpose: string;
  payload: WorkshopDraftPayload;
  publishedAt: string;
  publishedBy: string;
  notes: string;
  restoredFromVersion?: number;
  validation?: WorkshopPublishValidationResult;
}

export interface WorkshopPublishedAppRecord {
  draftId: string;
  appId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: WorkshopResourceType;
  projectBinding?: WorkshopProjectBinding;
  title: string;
  purpose: string;
  payload: WorkshopDraftPayload;
  publishedAt: string;
  publishedBy: string;
  draftVersion: number;
  version: number;
  notes: string;
  approvalId?: string;
  sharePolicy?: WorkshopSharePolicy;
  auditTrail?: WorkshopPublishedAppAuditEvent[];
  versionHistory?: WorkshopPublishedAppVersion[];
  validation?: WorkshopPublishValidationResult;
}

export interface WorkshopSharePolicyUpdateRequest {
  mode?: unknown;
  members?: unknown;
  actor?: unknown;
}

export interface WorkshopSharePolicyUpdateResponse {
  ok: true;
  published: WorkshopPublishedAppRecord;
}

export interface WorkshopPublishedAppRollbackRequest {
  version?: unknown;
  notes?: unknown;
  actor?: unknown;
}

export interface WorkshopPublishedAppRollbackResponse {
  ok: true;
  published: WorkshopPublishedAppRecord;
}

export interface WorkshopDraftPublishResponse {
  ok: true;
  validation: WorkshopPublishValidationResult;
  published: WorkshopPublishedAppRecord;
}

export interface WorkshopDraftPublishErrorResponse {
  ok: false;
  error: string;
  validation?: WorkshopPublishValidationResult;
}

export interface WorkshopRuntimeObjectRecord {
  id: string;
  objectTypeId: string;
  title: string;
  properties: Record<string, string>;
  createdAt: string;
  actionId?: string;
  widgetId?: string;
  runId?: string;
  runStatus?: string;
}

export interface WorkshopWidgetRunRequest {
  widgetId?: unknown;
  actionId?: unknown;
  input?: unknown;
  currentObject?: unknown;
  actor?: unknown;
  dryRun?: unknown;
  mode?: unknown;
}

export interface WorkshopWidgetRunResponse {
  ok: true;
  draftId: string;
  projectBinding?: WorkshopProjectBinding;
  outputVariable: import("./domains/workshop/workshop_module.js").WorkshopVariable;
  runtimeObject: WorkshopRuntimeObjectRecord;
  logicRun?: LogicFunctionRunRecord;
  proposal?: WriteProposalRecord;
}

export const WORKSHOP_DEFAULT_CANVAS_SECTIONS: WorkshopCanvasSection[] = [
  { id: "left", labelToken: "workshop.section.left" },
  { id: "right", labelToken: "workshop.section.right" },
];

export const WORKSHOP_DEFAULT_PAGE: WorkshopPage = {
  id: "main",
  title: "Main",
};

export interface WorkshopDraftPayloadNormalizationOptions {
  strict?: boolean;
  fallbackTitle?: string;
  fallbackProjectId?: string;
  fallbackPurpose?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function stringRecordValue(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value)
    .map(([key, entryValue]) => [key, stringValue(entryValue)] as const)
    .filter((entry): entry is readonly [string, string] => Boolean(entry[1]));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function nestedStringRecordValue(
  value: unknown,
): Record<string, Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).flatMap(([key, entryValue]) => {
    const nested = stringRecordValue(entryValue);
    return nested ? [[key, nested] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function stringArrayValue(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map(stringValue)
    .filter((entry): entry is string => Boolean(entry));
}

function functionSignatureValue(
  value: unknown,
): WorkshopFunctionParameterSignature[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const signature = value
    .filter(isRecord)
    .map((entry) => ({
      id: stringValue(entry.id) ?? "",
      type: stringValue(entry.type) ?? "unknown",
      required: entry.required === true,
    }))
    .filter((entry) => Boolean(entry.id));
  return signature.length ? signature : undefined;
}

function objectSetVariableSourceValue(
  value: unknown,
): WorkshopObjectSetVariableSource | undefined {
  return value === "saved_object_set" ||
    value === "validated_draft" ||
    value === "action_output" ||
    value === "active_object" ||
    value === "widget_output"
    ? value
    : undefined;
}

function objectListRowHeightModeValue(
  value: unknown,
): WorkshopObjectListRowHeightMode | undefined {
  return value === "autoMax" || value === "absolute" || value === "flex"
    ? value
    : undefined;
}

function objectSetVariableDefaultValue(
  value: unknown,
): WorkshopObjectSetVariableDefault | undefined {
  return value === "empty_object_set" ? value : undefined;
}

function operationalRoleValue(
  value: unknown,
): PlatformApplicationOperationalRole | undefined {
  return value === "context" ||
    value === "event" ||
    value === "risk" ||
    value === "focus" ||
    value === "evidence" ||
    value === "decision"
    ? value
    : undefined;
}

function dataClassValue(value: unknown): WorkshopDataClass | undefined {
  return value === "official" ||
    value === "operational" ||
    value === "derived" ||
    value === "synthetic"
    ? value
    : undefined;
}

function sectionHeaderFormatValue(
  value: unknown,
): WorkshopSectionHeaderFormat | undefined {
  return value === "block" || value === "contained" || value === "floating"
    ? value
    : undefined;
}

function sectionBorderStyleValue(
  value: unknown,
): WorkshopSectionBorderStyle | undefined {
  return value === "bordered" ||
    value === "outer_shadow" ||
    value === "inner_shadow" ||
    value === "borderless"
    ? value
    : undefined;
}

function sectionWidthModeValue(
  value: unknown,
): WorkshopSectionWidthMode | undefined {
  return value === "absolute" || value === "flex" ? value : undefined;
}

function sectionTitleAlignmentValue(
  value: unknown,
): WorkshopSectionTitleAlignment | undefined {
  return value === "left" || value === "center" ? value : undefined;
}

function hexColorValue(value: unknown): string | undefined {
  return value === "transparent" ||
    (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value))
    ? value
    : undefined;
}

function requireArray(
  value: unknown,
  field: string,
  strict: boolean | undefined,
): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter(isRecord);
  }
  if (strict && value !== undefined) {
    throw new Error(`Workshop draft ${field} must be an array.`);
  }
  return [];
}

export function isWorkshopWidgetKind(
  value: unknown,
): value is WorkshopWidgetKind {
  return (
    typeof value === "string" &&
    WORKSHOP_WIDGET_KINDS.includes(value as WorkshopWidgetKind)
  );
}

/** Normalizes and compiles the canonical Workshop module contract. */
export function normalizeWorkshopDraftPayload(
  input: unknown,
  options: WorkshopDraftPayloadNormalizationOptions = {},
): WorkshopDraftPayload {
  const source = isRecord(input) ? input : {};
  assertCanonicalWorkshopModuleInput(source);
  const candidate: unknown = {
    id:
      stringValue(source.id) ??
      stringValue(source.name) ??
      options.fallbackTitle ??
      "workshop-module",
    name:
      stringValue(source.name) ??
      options.fallbackTitle ??
      "Workshop module",
    ...(stringValue(source.description) || options.fallbackPurpose
      ? {
          description:
            stringValue(source.description) ?? options.fallbackPurpose,
        }
      : {}),
    variables: source.variables,
    widgets: source.widgets,
    layout: source.layout,
    events: source.events,
    settings: source.settings,
  };
  assertCanonicalWorkshopModuleInput(candidate);
  const module: WorkshopModule = compileWorkshopModule(
    candidate,
    WORKSHOP_WIDGET_MANIFESTS,
  ).module;

  return {
    schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
    ...module,
  };
}

export type WorkshopPublishedAppStatus =
  "published" | "validation_warning" | "invalid";
export type WorkshopPublishedAppReferenceKind =
  "ontology_object_type" | "saved_object_set" | "action_type";

export interface WorkshopPublishedAppCounts {
  variables: number;
  savedObjectSets: number;
  widgets: number;
  objectTypes: number;
  actions: number;
  toolboxes: number;
  tools: number;
}

export interface WorkshopPublishedAppReference {
  kind: WorkshopPublishedAppReferenceKind;
  id: string;
  label?: string;
  variableId?: string;
  widgetId?: string;
  operationalRole?: PlatformApplicationOperationalRole;
}

export interface WorkshopPublishedAppReferences {
  ontologyObjectTypes: string[];
  savedObjectSets: string[];
  actionTypes: string[];
}

export interface WorkshopPublishedAppSummary {
  appId: string;
  draftId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: WorkshopResourceType;
  projectBinding?: WorkshopProjectBinding;
  title: string;
  purpose: string;
  status: WorkshopPublishedAppStatus;
  publishedAt: string;
  publishedBy: string;
  draftVersion: number;
  version: number;
  notes: string;
  objectTypeIds: string[];
  actionTypeIds: string[];
  savedObjectSetIds: string[];
  references: WorkshopPublishedAppReferences;
  assetReferences: WorkshopPublishedAppReference[];
  widgetKinds: Record<string, number>;
  counts: WorkshopPublishedAppCounts;
  sharePolicy: WorkshopSharePolicy;
  audit: PlatformApplicationAuditSummary;
  versionHistory: PlatformApplicationVersionRef[];
  validation?: {
    ok: boolean;
    generatedAt: string;
    errors: number;
    warnings: number;
  };
  links: {
    detail: string;
    publishedRecord: string;
  };
}

export interface WorkshopPublishedAppDetail extends WorkshopPublishedAppSummary {
  payload: WorkshopDraftPayload;
  auditTrail: WorkshopPublishedAppAuditEvent[];
  publishedVersions: WorkshopPublishedAppVersion[];
  publishValidation?: WorkshopPublishValidationResult;
}

export interface WorkshopPublishedAppsResponse {
  ok: true;
  kind: "workshop_published_apps";
  generatedAt: string;
  apps: WorkshopPublishedAppSummary[];
  summary: {
    apps: number;
    published: number;
    validationWarnings: number;
    invalid: number;
    variables: number;
    savedObjectSets: number;
    widgets: number;
    objectTypes: number;
    actions: number;
    toolboxes: number;
    tools: number;
  };
  provenance: {
    source: "workshop.published";
    diagnostics: string[];
  };
}

export interface WorkshopPublishedAppListResponse {
  ok: true;
  apps: WorkshopPublishedAppRecord[];
}

export interface WorkshopDraftPublishedResponse {
  ok: true;
  draftId: string;
  published: WorkshopPublishedAppRecord;
}

export interface WorkshopPublishedAppResponse {
  ok: true;
  kind: "workshop_published_app";
  generatedAt: string;
  app: WorkshopPublishedAppDetail | null;
}
