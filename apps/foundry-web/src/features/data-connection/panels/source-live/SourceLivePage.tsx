import { useEffect, useRef, useState } from "react";
import { Alert, Button, HTMLSelect, Icon, InputGroup, ProgressBar, Tag, TextArea, type IconName } from "@blueprintjs/core";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertSeverity,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceCredentialRecord,
  DataConnectionSourceAccessPolicy,
  DataConnectionSyncTransactionType,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import { EmptyState } from "../../../../components/common";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse, FileExplorerRecord } from "../../../../shared/types";
import { statusIntent } from "../../../../shared/utils";
import { ConnectorLogo } from "../../source-creation";
import { activeTabItemCount, emptyBrowserLabelKey, emptyWorkbenchSelectionCopy } from "../workbench/emptyStateModel";
import { connectorTransactionTypeText, sourceMirrorModesText } from "./sourceMirrorModeModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  agentDisplayHost,
  agentDisplayName,
  agentDisplayRuntime,
  customerFacingConnectionTexts,
  externalStackCardModels,
  sourceDisplayAuthMode,
  sourceDisplayEndpoint,
  sourceDisplayRuntime,
  sourceDisplaySystem,
  sourceDisplayTitle,
  sourceSetupHealthSummary,
  type SourceType
} from "../../source-creation/domain/sourceCreationModel";
import {
  detailTabs,
  FactList,
  formatConnectionDate,
  formatExploreSize,
  matchesConnectionQuery,
  OperationFeed,
  operationStatusIntent,
  operationStatusLabel,
  sourceDetailTabs,
  sourceIcon,
  sourceMapById,
  statusTag,
  TagList,
  type Agent,
  type BrowserItem,
  type BrowserView,
  type DetailTab,
  type OperationRecord,
  type SelectableKind,
  type Source,
  type SourceDetailTab,
  type SourceField,
  type Sync,
  type TabId,
  type Webhook
} from "../../domain/dataConnectionModel";
import {
  dataConnectionSyncReadinessSummary,
  dataConnectionSyncRunProgress,
  isRunnableSync,
  operationLogForSync,
  type DataConnectionSyncRunProgress
} from "../../domain/dataConnectionOperationsModel";
import {
  currentCheckpointMirroredRows,
  currentCheckpointSchemaReviews,
  currentReadyMirrorCheckpoints,
  logicalActiveMirroredRows
} from "../../domain/logicalMirrorRows";
import type { ActiveSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";
import { useSourceLivePageController } from "../../shared/controllers/useSourceLivePageController";
import {
  createOpenApplyActionDrafts,
  decideDataConnectionMirrorSchemaReview,
  deleteDataConnectionSourceResource,
  loadAllDataConnectionMirrorSchemaReviews,
  loadAllDataConnectionMirroredDatasetRows,
  loadAllDataConnectionSourceMirrorRuns,
  loadAllDataConnectionSourceMirrorCheckpoints,
  loadDataConnectionSourceMirrorAlerts,
  loadDataConnectionSourceMirrorHealth,
  preflightOpenApplyActionDrafts,
  updateDataConnectionSourceConfiguration,
  updateDataConnectionSourceMirrorAlertSubscription,
  updateDataConnectionSourceResource,
  updateDataConnectionSourceSecurity,
  type OpenApplyActionDraftsResponse,
  type OpenApplyActionPreflightResponse
} from "../../shared/services/dataConnectionClient";
import {
  DataConnectionWriteBackProposalQueue,
  type WriteBackProposalReconcileInput
} from "../writeback/DataConnectionWriteBackProposalQueue";
import { GovernedWriteProposalReview } from "../writeback/GovernedWriteProposalReview";
import { SourceLiveExploreSource } from "./SourceLiveExploreSource";
import { SourceLiveVirtualTables } from "./SourceLiveVirtualTables";
import { SourceStreamRuntimeCard } from "./SourceStreamRuntimeCard";
import { sourceLiveSyncCheckpointSummary } from "./sourceLiveSyncCheckpointModel";
import { sourceLiveVirtualTableScope } from "./sourceLiveVirtualTableScope";
type SourceProjectBinding = NonNullable<Source["projectBindings"]>[number];
const EMPTY_SOURCE_CONFIGURATION: Record<string, string> = Object.freeze({});

export function sourceSupportsGovernedWriteback(sourceType: SourceType | undefined): boolean {
  const hasRuntimeOperation = sourceType?.effectiveOperations?.includes("writeBackRecords") === true;
  const hasGovernedContract = sourceType?.capabilityContracts?.some((contract) =>
    (contract.kind === "governed_writeback"
      || contract.kind === "governed_branch_writeback"
      || contract.kind === "governed_link_writeback")
    && contract.availability !== "planned"
    && contract.operations.includes("writeBackRecords")
  ) === true;
  return hasRuntimeOperation && hasGovernedContract;
}

function sourceConfigurationEndpoint(
  configuration: Record<string, string> | undefined,
  fallback: string | undefined
): string | undefined {
  for (const key of ["endpoint", "bucketUrl", "serviceEndpoint"]) {
    const value = configuration?.[key]?.trim();
    if (value) return value;
  }
  return fallback;
}

function sameSourceConfiguration(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftEntries = Object.entries(left);
  const rightKeys = Object.keys(right);
  return leftEntries.length === rightKeys.length
    && leftEntries.every(([key, value]) => right[key] === value);
}

const SOURCE_MIRROR_HEALTH_REASON_KEYS = {
  all_mirrors_current: "dataConnection.mirrorHealthReason.allCurrent",
  sync_schedule_circuit_open: "dataConnection.mirrorHealthReason.syncScheduleCircuitOpen",
  checkpoint_circuit_open: "dataConnection.mirrorHealthReason.circuitOpen",
  checkpoint_retry_due: "dataConnection.mirrorHealthReason.retryDue",
  checkpoint_retry_waiting: "dataConnection.mirrorHealthReason.retryWaiting",
  due_checkpoints: "dataConnection.mirrorHealthReason.dueCheckpoints",
  expired_checkpoint_leases: "dataConnection.mirrorHealthReason.expiredLeases",
  failed_mirrors: "dataConnection.mirrorHealthReason.failedMirrors",
  lagging_mirrors: "dataConnection.mirrorHealthReason.laggingMirrors",
  on_demand_mirrors: "dataConnection.mirrorHealthReason.onDemand",
  pending_schema_reviews: "dataConnection.mirrorHealthReason.pendingSchemaReviews",
  running_mirrors: "dataConnection.mirrorHealthReason.runningMirrors",
  stale_mirrors: "dataConnection.mirrorHealthReason.staleMirrors"
} as const satisfies Record<string, MessageKey>;

export function sourceMirrorHealthReasonText(i18n: I18nApi, reason: string): string {
  const key = SOURCE_MIRROR_HEALTH_REASON_KEYS[reason as keyof typeof SOURCE_MIRROR_HEALTH_REASON_KEYS];
  return key ? i18n.t(key) : reason;
}

const SOURCE_MIRROR_RUN_STATUS_KEYS: Record<DataConnectionSourceMirrorRunRecord["status"], MessageKey> = {
  queued: "dataConnection.mirrorRunStatus.queued",
  running: "dataConnection.mirrorRunStatus.running",
  completed: "dataConnection.mirrorRunStatus.completed",
  failed: "dataConnection.mirrorRunStatus.failed",
  canceled: "dataConnection.mirrorRunStatus.canceled"
};

export function sourceMirrorRunIsUpToDate(run: DataConnectionSourceMirrorRunRecord): boolean {
  return run.status === "completed"
    && run.changesInserted !== undefined
    && run.changesUpdated !== undefined
    && run.changesDeleted !== undefined
    && run.changesInserted === 0
    && run.changesUpdated === 0
    && run.changesDeleted === 0;
}

function sourceMirrorRunStatusText(i18n: I18nApi, run: DataConnectionSourceMirrorRunRecord): string {
  if (sourceMirrorRunIsUpToDate(run)) return i18n.t("dataConnection.mirrorRunStatus.upToDate");
  if (run.status === "completed") return i18n.t("dataConnection.mirrorRunStatus.succeeded");
  return i18n.t(SOURCE_MIRROR_RUN_STATUS_KEYS[run.status]);
}

function sourceMirrorRunStatusIntent(run: DataConnectionSourceMirrorRunRecord): "success" | "warning" | "danger" | undefined {
  if (sourceMirrorRunIsUpToDate(run)) return undefined;
  if (run.status === "completed") return "success";
  if (run.status === "failed") return "danger";
  return "warning";
}

function sourceMirrorRunDatasetLabel(run: DataConnectionSourceMirrorRunRecord, syncs: Sync[]): string | undefined {
  const matchingSync = syncs.find((sync) => sync.target === run.targetDatasetId);
  if (matchingSync) return sourceLiveOutputDatasetLabel(matchingSync, { name: run.sourceName }, run.targetDatasetId);
  return run.targetDatasetId ?? run.targetObjectTypeId;
}

type SourceLiveRunSyncOptions = {
  checkpointBefore?: string;
  objectRefs?: string[];
  sourceCursor?: string;
  transactionType?: DataConnectionSyncTransactionType;
};

type SourceLiveSyncSqlOutput = {
  activeRows?: number;
  datasetId?: string;
  objectTypeId?: string;
  tableIds: string[];
};

type SourceSecurityEditorState = {
  markings: string;
  manageActors: string;
  manageGroups: string;
  operateActors: string;
  operateGroups: string;
  policyId: string;
  readActors: string;
  readGroups: string;
};

function securityEditorState(security: DataConnectionSourceAccessPolicy | undefined): SourceSecurityEditorState {
  return {
    policyId: security?.policyId ?? "",
    markings: (security?.markings ?? []).join(", "),
    readActors: (security?.read?.actors ?? []).join(", "),
    readGroups: (security?.read?.groups ?? []).join(", "),
    operateActors: (security?.operate?.actors ?? []).join(", "),
    operateGroups: (security?.operate?.groups ?? []).join(", "),
    manageActors: (security?.manage?.actors ?? []).join(", "),
    manageGroups: (security?.manage?.groups ?? []).join(", ")
  };
}

function securityValues(value: string): string[] {
  return Array.from(new Set(value.split(",").map((item) => item.trim()).filter(Boolean)));
}

export function sourceSecurityPolicy(state: SourceSecurityEditorState): DataConnectionSourceAccessPolicy {
  const read = { actors: securityValues(state.readActors), groups: securityValues(state.readGroups) };
  const operate = { actors: securityValues(state.operateActors), groups: securityValues(state.operateGroups) };
  const manage = { actors: securityValues(state.manageActors), groups: securityValues(state.manageGroups) };
  return {
    ...(state.policyId.trim() ? { policyId: state.policyId.trim() } : {}),
    markings: securityValues(state.markings),
    ...(read.actors.length || read.groups.length ? { read } : {}),
    ...(operate.actors.length || operate.groups.length ? { operate } : {}),
    ...(manage.actors.length || manage.groups.length ? { manage } : {})
  };
}

function projectScopedSourceResourceBinding(source: Source, projectId: string | null): SourceProjectBinding | null {
  const bindings = source.projectBindings ?? [];
  const projectBindings = projectId
    ? bindings.filter((binding) => binding.projectId === projectId)
    : bindings;
  return projectBindings.find((binding) => binding.origin === "configured_source" && Boolean(binding.resourceId))
    ?? projectBindings.find((binding) => Boolean(binding.resourceId))
    ?? null;
}

function sourceRuntimeCredentialConfigured(source: Source): boolean {
  return source.kind === "windchill-wrs"
    && source.runtime === "live_wrs_client"
    && source.authMode === "basic"
    && source.status !== "blocked"
    && source.health.configured;
}

function sourceMirrorRowsSourceId(source: Source, syncs: Sync[] = []): string {
  const syncSourceId = syncs
    .map((sync) => (sync.sourceId || sync.connectorSourceId || "").trim())
    .find(Boolean);
  if (syncSourceId) return syncSourceId;
  return source.objectRefs
    ?.map((objectRef) => objectRef.trim())
    .find((objectRef) => /^source-[^:\s]+$/i.test(objectRef))
    ?? source.id;
}

function sqlIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "worksheet";
}

function mirroredSqlTableId(sourceId: string, target: string): string {
  const source = sourceId.replace(/^source-/u, "");
  return sqlIdentifier(`${source}-${target}`);
}

function syncSqlOutput(
  sync: Sync,
  summary: ReturnType<typeof sourceLiveSyncCheckpointSummary>,
  mirroredRows: DataConnectionMirroredDatasetRowRecord[],
  mirroredRowsLoaded: boolean
): SourceLiveSyncSqlOutput | null {
  if (!summary || sync.status === "blocked") return null;
  const sourceId = summary.latest?.sourceId ?? sync.sourceId;
  const mirrorTargets = mirroredRowsLoaded
    ? materializedTargetsForMirrors(mirroredRows, sourceId, summary.mirrorIds, summary.resources)
    : [];
  const declaredTargetSet = new Set(sync.objectRefs ?? []);
  const checkpointTargetSet = new Set(summary.targetObjectTypeIds);
  const declaredMirrorTargets = declaredTargetSet.size
    ? mirrorTargets.filter((target) => declaredTargetSet.has(target) || checkpointTargetSet.has(target))
    : mirrorTargets.filter((target) => checkpointTargetSet.has(target));
  const materializedTargets = declaredMirrorTargets;
  if (!materializedTargets.length) return null;
  const targets = materializedTargets;
  const tableIds = targets.map((target) => mirroredSqlTableId(sourceId, target));
  if (!tableIds.length) return null;
  const output: SourceLiveSyncSqlOutput = { tableIds };
  if (mirroredRowsLoaded) {
    // The checkpoint is persisted per target object type, while a connector
    // run can publish several targets in one generation. Using the latest
    // checkpoint's rowsMirrored would therefore report only whichever target
    // sorted last (for example, 1 Users row instead of all 306 Principal
    // rows). The loaded current-row projection is the source of truth for the
    // aggregate output count across all targets, including SNAPSHOT runs.
    output.activeRows = activeMirroredRowsForTargets(
      mirroredRows,
      sourceId,
      targets,
      summary.mirrorIds,
      summary.resources
    );
  }
  if (summary.targetDatasets[0]) output.datasetId = summary.targetDatasets[0];
  if (targets[0] && targets[0] !== summary.targetDatasets[0]) output.objectTypeId = targets[0];
  return output;
}

function materializedTargetsForMirrors(
  rows: DataConnectionMirroredDatasetRowRecord[],
  sourceId: string,
  mirrorIds: string[],
  resources: Array<{ resourceId: string; resourceType: string }>
): string[] {
  const mirrorIdSet = new Set(mirrorIds);
  const resourceSet = new Set(resources.map(({ resourceId, resourceType }) => `${resourceType}:${resourceId}`));
  if (!resourceSet.size) return [];
  return Array.from(new Set(rows
    .filter((row) => row.sourceId === sourceId
      && mirrorIdSet.has(row.mirrorId)
      && Boolean(row.resourceId && row.resourceType && resourceSet.has(`${row.resourceType}:${row.resourceId}`)))
    .map((row) => row.targetObjectTypeId ?? row.targetDatasetId)
    .filter((target): target is string => Boolean(target?.trim()))));
}

function tableIdSummary(tableIds: string[]): string {
  if (tableIds.length <= 2) return tableIds.join(", ");
  return `${tableIds.slice(0, 2).join(", ")} +${tableIds.length - 2}`;
}

function activeMirroredRowsForTargets(
  rows: DataConnectionMirroredDatasetRowRecord[],
  sourceId: string,
  targets: string[],
  mirrorIds: string[],
  resources: Array<{ resourceId: string; resourceType: string }>
): number {
  const targetSet = new Set(targets);
  const mirrorIdSet = new Set(mirrorIds);
  const resourceSet = new Set(resources.map(({ resourceId, resourceType }) => `${resourceType}:${resourceId}`));
  return logicalActiveMirroredRows(rows.filter((row) => {
    if (row.sourceId !== sourceId) return false;
    if (!mirrorIdSet.has(row.mirrorId)) return false;
    if (!row.resourceId || !row.resourceType || !resourceSet.has(`${row.resourceType}:${row.resourceId}`)) return false;
    const target = row.targetObjectTypeId && targetSet.has(row.targetObjectTypeId)
      ? row.targetObjectTypeId
      : row.targetDatasetId && targetSet.has(row.targetDatasetId)
        ? row.targetDatasetId
        : null;
    return Boolean(target);
  })).length;
}

function syncSqlOutputRowsText(
  i18n: I18nApi,
  output: SourceLiveSyncSqlOutput,
  state: { failed: boolean; loading: boolean }
): string {
  if (output.activeRows !== undefined) {
    return i18n.t("dataConnection.mirroredRowsCount", { count: i18n.number(output.activeRows) });
  }
  if (state.loading) return i18n.t("dataConnection.loadingMirroredRows");
  if (state.failed) return i18n.t("dataConnection.mirroredRowsUnavailable");
  return i18n.t("common.notReported");
}

function sourceLiveOutputProjectLabel(
  i18n: I18nApi,
  projectContext: FileExplorerRecord | null,
  projectId: string | null
) {
  return projectContext?.name?.trim()
    || projectId?.trim()
    || i18n.t("common.notAvailable");
}

function sourceLiveOutputProjectTitle(
  projectContext: FileExplorerRecord | null,
  projectId: string | null
) {
  const portfolio = projectContext?.portfolio?.trim();
  const name = projectContext?.name?.trim();
  const location = [portfolio, name].filter(Boolean).join("/");
  if (location && projectId) return `/${location} (${projectId})`;
  if (location) return `/${location}`;
  return projectId?.trim() || undefined;
}

export function sourceLiveOutputDatasetLabel(
  sync: Pick<Sync, "name">,
  source: Pick<Source, "name">,
  datasetId: string | undefined
): string | undefined {
  const readableName = [sync.name, source.name]
    .map((value) => value.trim()
      .replace(/\s+(?:json\s+)?(?:table\s+)?snapshots?$/iu, "")
      .replace(/\s+dataset$/iu, "")
      .trim())
    .find(Boolean);
  return readableName || datasetId;
}

export function sourceLiveTargetDatasetLabel(
  sync: Pick<Sync, "name">,
  source: Pick<Source, "name">,
  datasetIds: string[]
): string | undefined {
  if (datasetIds.length === 1) {
    return sourceLiveOutputDatasetLabel(sync, source, datasetIds[0]);
  }
  return datasetIds.join(", ") || undefined;
}

export function SourceLivePage({
  focusedSyncId,
  operationLog,
  preview,
  projectContext,
  projectId,
  source,
  sourceType,
  sourceDetail,
  sourceDetailTab,
  sourceTestPending,
  syncRunPending,
  syncRunPendingIds,
  syncRunProgressById,
  onBackToSources,
  onClearOperations,
  onOpenPlanner,
  onPlanWriteBack,
  onRefreshWriteBackProposals,
  onApproveWriteBackProposal,
  onDrainWriteBackProjectionWorker,
  onRejectWriteBackProposal,
  onExecuteWriteBackProposal,
  onReconcileWriteBackProposal,
  onDrainWriteBackProposals,
  onOpenSqlStudio,
  onRunSync,
  onSavedSource,
  onSourceDetailTabChange,
  onStartPipelining,
  onTestSource,
  writeBackProposalLoading,
  writeBackProposalPendingIds,
  writeBackProposalSummary,
  writeBackProposals
}: {
  focusedSyncId?: string | null;
  operationLog: OperationRecord[];
  preview: DataConnectionSourcePreviewResponse | null;
  projectContext: FileExplorerRecord | null;
  projectId: string | null;
  source: Source;
  sourceType?: NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number];
  sourceDetail: ActiveSourceDetailPanelData;
  sourceDetailTab: SourceDetailTab;
  sourceTestPending: boolean;
  syncRunPending: boolean;
  syncRunPendingIds: ReadonlySet<string>;
  syncRunProgressById: ReadonlyMap<string, DataConnectionSyncRunProgress>;
  onBackToSources: () => void;
  onClearOperations: () => void;
  onOpenPlanner: (objectRefs?: string[]) => void;
  onPlanWriteBack: (request: {
    currentValue?: string;
    fieldName: string;
    objectRef: string;
    recordId: string;
    value: string;
  }) => void;
  onRefreshWriteBackProposals: () => void;
  onApproveWriteBackProposal: (proposalId: string, input?: { changeTicket?: string; reason?: string }) => void;
  onDrainWriteBackProjectionWorker?: () => void;
  onRejectWriteBackProposal: (proposalId: string, input?: { changeTicket?: string; reason?: string }) => void;
  onExecuteWriteBackProposal: (proposalId: string) => void;
  onReconcileWriteBackProposal: (proposalId: string, input?: WriteBackProposalReconcileInput) => void;
  onDrainWriteBackProposals: () => void;
  onOpenSqlStudio: (tableId?: string) => void;
  onRunSync: (sync: Sync, options?: SourceLiveRunSyncOptions) => Promise<boolean>;
  onSavedSource?: () => void;
  onSourceDetailTabChange: (tab: SourceDetailTab) => void;
  onStartPipelining: (source: Source, syncId?: string | null) => void;
  onTestSource: (source: Source) => void;
  writeBackProposalLoading: boolean;
  writeBackProposalPendingIds: Set<string>;
  writeBackProposalSummary: DataConnectionWriteBackProposalQueueSummary;
  writeBackProposals: DataConnectionWriteBackProposalRecord[];
}) {
  const i18n = useI18n();
  const outputProjectLabel = sourceLiveOutputProjectLabel(i18n, projectContext, projectId);
  const outputProjectTitle = sourceLiveOutputProjectTitle(projectContext, projectId);
  const focusedSyncRowRef = useRef<HTMLDivElement | null>(null);
  const [deleteSourceDialogOpen, setDeleteSourceDialogOpen] = useState(false);
  const [deleteSourcePending, setDeleteSourcePending] = useState(false);
  const [deleteSourceError, setDeleteSourceError] = useState("");
  const [deleteSourceDeleted, setDeleteSourceDeleted] = useState(false);
  const [sourceIdentityEditing, setSourceIdentityEditing] = useState(false);
  const [sourceIdentityName, setSourceIdentityName] = useState(() => dataConnectionText(i18n, source.name));
  const [sourceIdentityDescription, setSourceIdentityDescription] = useState(() => dataConnectionText(i18n, source.description));
  const [sourceIdentitySaving, setSourceIdentitySaving] = useState(false);
  const [sourceIdentityError, setSourceIdentityError] = useState("");
  const [sourceConfigurationEditing, setSourceConfigurationEditing] = useState(false);
  const [sourceConfigurationSaving, setSourceConfigurationSaving] = useState(false);
  const [sourceConfigurationError, setSourceConfigurationError] = useState("");
  const [sourceConfigurationDraft, setSourceConfigurationDraft] = useState<Record<string, string>>({});
  const [sourceConfigurationOverride, setSourceConfigurationOverride] = useState<{
    configuration: Record<string, string>;
    resourceId: string;
  } | null>(null);
  const [openApplyActionDrafts, setOpenApplyActionDrafts] = useState<OpenApplyActionDraftsResponse | null>(null);
  const [openApplyActionPreflight, setOpenApplyActionPreflight] = useState<OpenApplyActionPreflightResponse | null>(null);
  const [openApplyActionPreflightPending, setOpenApplyActionPreflightPending] = useState(false);
  const [openApplyActionDraftPending, setOpenApplyActionDraftPending] = useState(false);
  const [openApplyActionDraftError, setOpenApplyActionDraftError] = useState("");
  const [sourceSecurityEditing, setSourceSecurityEditing] = useState(false);
  const [sourceSecuritySaving, setSourceSecuritySaving] = useState(false);
  const [sourceSecurityError, setSourceSecurityError] = useState("");
  const [sourceSecurityDraft, setSourceSecurityDraft] = useState(() => securityEditorState(source.security));
  const [sourceSecurityOverride, setSourceSecurityOverride] = useState<DataConnectionSourceAccessPolicy | null>(null);
  const [sourceIdentityOverride, setSourceIdentityOverride] = useState<{
    description: string;
    name: string;
    resourceId: string;
  } | null>(null);
  const {
    closeSyncNotification,
    sourceExploreBlocker,
    previewExploreResource,
    previewResource,
    previewResourceId,
    resourceFilter,
    resourcePreview,
    resourceDiscoveryFailed,
    resourceDiscoveryLoading,
    resourcePreviewFailed,
    resourcePreviewLoading,
    resources,
    reloadSourceCredential,
    rotateSourceCredential,
    runSelectedResourceSyncs,
    saveDiscoveredSource,
    saveResourceFailedIds,
    savedResourceIds,
    savingResourceIds,
    selectedResourceIds,
    selectedResources,
    selectedSyncContracts,
    selectedSyncRunFailed,
    selectedSyncRunSummary,
    sourceRoot,
    sourceCredential,
    sourceCredentialFailed,
    sourceCredentialLoading,
    sourceCredentialRotateFailed,
    sourceCredentialRotating,
    sourceCredentialValue,
    sourceCredentialValues,
    syncCreationRunning,
    syncPaneOpen,
    syncPaneResources,
    toggleResource,
    visibleResources,
    setResourceFilter,
    setSourceCredentialValue,
    setSourceCredentialValues,
    setSyncPaneOpen
  } = useSourceLivePageController({
    i18n,
    preview,
    projectId,
    source,
    sourceDetail,
    sourceDetailTab,
    onRunSync: runSyncAndReloadMirrorEvidence,
    onSavedSource
  });
  const [virtualRows, setVirtualRows] = useState<DataConnectionMirroredDatasetRowRecord[]>([]);
  const [virtualRowsSummary, setVirtualRowsSummary] = useState<{ active: number; deleted: number; total: number } | null>(null);
  const [virtualCheckpoints, setVirtualCheckpoints] = useState<DataConnectionSourceMirrorCheckpointRecord[]>([]);
  const [sourceMirrorHealth, setSourceMirrorHealth] = useState<DataConnectionSourceMirrorHealthResponse | null>(null);
  const [sourceMirrorAlerts, setSourceMirrorAlerts] = useState<DataConnectionSourceMirrorAlertsResponse | null>(null);
  const [sourceMirrorRuns, setSourceMirrorRuns] = useState<DataConnectionSourceMirrorRunsResponse | null>(null);
  const [virtualSchemaReviews, setVirtualSchemaReviews] = useState<DataConnectionMirrorSchemaReviewRecord[]>([]);
  const [virtualRowsLoading, setVirtualRowsLoading] = useState(false);
  const [virtualRowsFailed, setVirtualRowsFailed] = useState(false);
  const [virtualCheckpointsLoading, setVirtualCheckpointsLoading] = useState(false);
  const [virtualCheckpointsFailed, setVirtualCheckpointsFailed] = useState(false);
  const [sourceMirrorHealthLoading, setSourceMirrorHealthLoading] = useState(false);
  const [sourceMirrorHealthFailed, setSourceMirrorHealthFailed] = useState(false);
  const [sourceMirrorAlertsLoading, setSourceMirrorAlertsLoading] = useState(false);
  const [sourceMirrorAlertsFailed, setSourceMirrorAlertsFailed] = useState(false);
  const [sourceMirrorRunsLoading, setSourceMirrorRunsLoading] = useState(false);
  const [sourceMirrorRunsFailed, setSourceMirrorRunsFailed] = useState(false);
  const [sourceMirrorAlertSaving, setSourceMirrorAlertSaving] = useState(false);
  const [sourceMirrorAlertMinimumSeverity, setSourceMirrorAlertMinimumSeverity] =
    useState<DataConnectionSourceMirrorAlertSeverity>("attention");
  const [virtualSchemaReviewsLoading, setVirtualSchemaReviewsLoading] = useState(false);
  const [virtualSchemaReviewsFailed, setVirtualSchemaReviewsFailed] = useState(false);
  const currentVirtualCheckpoints = currentReadyMirrorCheckpoints(virtualCheckpoints);
  const currentVirtualRows = currentCheckpointMirroredRows(virtualRows, currentVirtualCheckpoints);
  const currentVirtualSchemaReviews = currentCheckpointSchemaReviews(virtualSchemaReviews, currentVirtualCheckpoints);
  const [virtualSchemaReviewDecisionPendingIds, setVirtualSchemaReviewDecisionPendingIds] = useState<Set<string>>(new Set());
  const mirrorEvidenceRequestRef = useRef(0);
  const mirrorRunsRequestRef = useRef(0);
  const mirrorEvidenceAbortRef = useRef<AbortController | null>(null);
  const mirrorRunsAbortRef = useRef<AbortController | null>(null);
  const sourceProjectBinding = projectScopedSourceResourceBinding(source, projectId);
  const sourceResourceId = sourceProjectBinding?.resourceId;
  const deleteSourceAvailable = Boolean(projectId && sourceResourceId);
  const sourceIdentityEditable = Boolean(projectId && sourceResourceId);
  const sourceSecurityEditable = Boolean(projectId && sourceResourceId);
  const sourceConfigurationFields = sourceType?.configuration?.fields.filter((field) => field.type !== "secret") ?? [];
  const sourceConfigurationEditable = Boolean(
    projectId
    && sourceResourceId
    && sourceProjectBinding?.origin === "configured_source"
    && sourceProjectBinding.configurationOwner === "project"
    && sourceConfigurationFields.length
  );
  const openApplyActionAuthoringAvailable = Boolean(
    projectId
    && sourceResourceId
    && sourceType?.id === "openapply-public-api"
    && sourceProjectBinding?.origin === "configured_source"
    && sourceProjectBinding.configurationOwner === "project"
  );
  const sourceConfiguration = sourceConfigurationOverride && sourceConfigurationOverride.resourceId === sourceResourceId
    ? sourceConfigurationOverride.configuration
    : sourceProjectBinding?.configuration ?? EMPTY_SOURCE_CONFIGURATION;
  const sourceEndpoint = sourceConfigurationEndpoint(sourceConfiguration, source.endpoint);
  const effectiveSourceSecurity = sourceSecurityOverride ?? source.security;
  const sourceIdentitySource = sourceIdentityOverride && sourceIdentityOverride.resourceId === sourceResourceId
    ? { ...source, name: sourceIdentityOverride.name, description: sourceIdentityOverride.description }
    : source;
  const virtualTableScope = sourceLiveVirtualTableScope(source);
  const virtualTableScopeTargetKey = virtualTableScope.targetObjectTypeIds.join("|");
  const sourceMirrorSourceId = sourceMirrorRowsSourceId(source, sourceDetail.syncs);

  useEffect(() => {
    if (sourceDetailTab !== "editSyncs" || !focusedSyncId) return;
    focusedSyncRowRef.current?.scrollIntoView({ block: "center" });
  }, [focusedSyncId, sourceDetailTab, sourceDetail.syncs]);

  useEffect(() => {
    if (sourceIdentityEditing) return;
    setSourceIdentityName(dataConnectionText(i18n, sourceIdentitySource.name));
    setSourceIdentityDescription(dataConnectionText(i18n, sourceIdentitySource.description));
  }, [i18n, sourceIdentitySource.description, sourceIdentitySource.id, sourceIdentitySource.name, sourceIdentitySource.system, sourceIdentityEditing]);

  useEffect(() => {
    if (sourceIdentityOverride && sourceIdentityOverride.resourceId !== sourceResourceId) {
      setSourceIdentityOverride(null);
    }
  }, [sourceIdentityOverride, sourceResourceId]);

  useEffect(() => {
    if (sourceConfigurationEditing) return;
    setSourceConfigurationDraft((current) => sameSourceConfiguration(current, sourceConfiguration)
      ? current
      : { ...sourceConfiguration });
  }, [sourceConfiguration, sourceConfigurationEditing, sourceResourceId]);

  useEffect(() => {
    if (sourceConfigurationOverride && sourceConfigurationOverride.resourceId !== sourceResourceId) {
      setSourceConfigurationOverride(null);
    }
    setSourceConfigurationEditing(false);
    setSourceConfigurationError("");
  }, [sourceConfigurationOverride, sourceResourceId]);

  useEffect(() => {
    if (sourceSecurityEditing) return;
    const next = securityEditorState(effectiveSourceSecurity);
    setSourceSecurityDraft((current) => Object.keys(next).every((key) =>
      current[key as keyof SourceSecurityEditorState] === next[key as keyof SourceSecurityEditorState]
    ) ? current : next);
  }, [effectiveSourceSecurity, sourceSecurityEditing, sourceResourceId]);

  useEffect(() => {
    setSourceSecurityOverride(null);
    setSourceSecurityEditing(false);
    setSourceSecurityError("");
  }, [sourceResourceId]);

  useEffect(() => {
    setOpenApplyActionDrafts(null);
    setOpenApplyActionPreflight(null);
    setOpenApplyActionDraftError("");
  }, [sourceResourceId]);

  async function reloadSourceMirrorRuns() {
    const requestId = mirrorRunsRequestRef.current + 1;
    mirrorRunsRequestRef.current = requestId;
    mirrorRunsAbortRef.current?.abort();
    const controller = new AbortController();
    mirrorRunsAbortRef.current = controller;
    if (!projectId) {
      setSourceMirrorRuns(null);
      setSourceMirrorRunsLoading(false);
      setSourceMirrorRunsFailed(false);
      return;
    }
    setSourceMirrorRunsLoading(true);
    setSourceMirrorRunsFailed(false);
    try {
      const response = await loadAllDataConnectionSourceMirrorRuns({
        projectId,
        sourceId: sourceMirrorSourceId
      }, controller.signal);
      if (mirrorRunsRequestRef.current === requestId) setSourceMirrorRuns(response);
    } catch {
      if (controller.signal.aborted) return;
      if (mirrorRunsRequestRef.current === requestId) {
        setSourceMirrorRuns(null);
        setSourceMirrorRunsFailed(true);
      }
    } finally {
      if (mirrorRunsRequestRef.current === requestId) setSourceMirrorRunsLoading(false);
    }
  }

  function reloadMirrorEvidence() {
    const requestId = mirrorEvidenceRequestRef.current + 1;
    mirrorEvidenceRequestRef.current = requestId;
    mirrorEvidenceAbortRef.current?.abort();
    const controller = new AbortController();
    mirrorEvidenceAbortRef.current = controller;
    if (!projectId) {
      setVirtualRows([]);
      setVirtualRowsSummary(null);
      setVirtualCheckpoints([]);
      setSourceMirrorHealth(null);
      setSourceMirrorAlerts(null);
      setVirtualSchemaReviews([]);
      setVirtualRowsLoading(false);
      setVirtualRowsFailed(false);
      setVirtualSchemaReviewsLoading(false);
      setVirtualSchemaReviewsFailed(false);
      setVirtualSchemaReviewDecisionPendingIds(new Set());
      setVirtualCheckpointsFailed(false);
      setSourceMirrorHealthLoading(false);
      setSourceMirrorHealthFailed(false);
      setSourceMirrorAlertsLoading(false);
      setSourceMirrorAlertsFailed(false);
      return;
    }
    setVirtualRowsLoading(true);
    setVirtualCheckpointsLoading(true);
    setSourceMirrorHealthLoading(true);
    setSourceMirrorAlertsLoading(true);
    setVirtualSchemaReviewsLoading(true);
    setVirtualRowsFailed(false);
    setVirtualCheckpointsFailed(false);
    setSourceMirrorHealthFailed(false);
    setSourceMirrorAlertsFailed(false);
    setVirtualSchemaReviewsFailed(false);
    const scopedTarget = virtualTableScope.targetObjectTypeIds.length === 1
      ? virtualTableScope.targetObjectTypeIds[0]
      : undefined;
    void loadAllDataConnectionMirroredDatasetRows({
        projectId,
        sourceId: sourceMirrorSourceId,
        active: true,
        ...(scopedTarget ? { targetObjectTypeId: scopedTarget } : {})
      }, controller.signal).then((response) => {
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualRows(response.items);
        setVirtualRowsSummary(response.summary);
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualRows([]);
        setVirtualRowsSummary(null);
        setVirtualRowsFailed(true);
      }).finally(() => {
        if (mirrorEvidenceRequestRef.current === requestId) setVirtualRowsLoading(false);
      });
    void loadAllDataConnectionSourceMirrorCheckpoints({
        projectId,
        sourceId: sourceMirrorSourceId,
        ...(scopedTarget ? { targetObjectTypeId: scopedTarget } : {})
      }, controller.signal).then((response) => {
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualCheckpoints(response.items);
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualCheckpoints([]);
        setVirtualCheckpointsFailed(true);
      }).finally(() => {
        if (mirrorEvidenceRequestRef.current === requestId) setVirtualCheckpointsLoading(false);
      });
    void loadDataConnectionSourceMirrorHealth({
        projectId,
        sourceId: sourceMirrorSourceId,
        ...(scopedTarget ? { targetObjectTypeId: scopedTarget } : {})
      }, controller.signal).then((response) => {
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setSourceMirrorHealth(response);
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setSourceMirrorHealth(null);
        setSourceMirrorHealthFailed(true);
      }).finally(() => {
        if (mirrorEvidenceRequestRef.current === requestId) setSourceMirrorHealthLoading(false);
      });
    void loadDataConnectionSourceMirrorAlerts({
        projectId,
        sourceId: sourceMirrorSourceId,
        ...(sourceResourceId ? { resourceId: sourceResourceId, resourceType: "data-connection-source" } : {})
      }, controller.signal).then((response) => {
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setSourceMirrorAlerts(response);
        setSourceMirrorAlertMinimumSeverity(response.subscriptions[0]?.minimumSeverity ?? "attention");
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setSourceMirrorAlerts(null);
        setSourceMirrorAlertsFailed(true);
      }).finally(() => {
        if (mirrorEvidenceRequestRef.current === requestId) setSourceMirrorAlertsLoading(false);
      });
    void loadAllDataConnectionMirrorSchemaReviews({
        projectId,
        sourceId: sourceMirrorSourceId,
        ...(scopedTarget ? { targetObjectTypeId: scopedTarget } : {})
      }, controller.signal).then((response) => {
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualSchemaReviews(response.items);
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (mirrorEvidenceRequestRef.current !== requestId) return;
        setVirtualSchemaReviews([]);
        setVirtualSchemaReviewsFailed(true);
      }).finally(() => {
        if (mirrorEvidenceRequestRef.current === requestId) setVirtualSchemaReviewsLoading(false);
      });
  }

  async function saveSourceMirrorAlertSubscription(
    enabled: boolean,
    minimumSeverity = sourceMirrorAlertMinimumSeverity
  ): Promise<void> {
    if (!projectId || sourceMirrorAlertSaving) return;
    setSourceMirrorAlertSaving(true);
    setSourceMirrorAlertsFailed(false);
    try {
      await updateDataConnectionSourceMirrorAlertSubscription(
        {
          projectId,
          sourceId: sourceMirrorSourceId,
          ...(sourceResourceId ? { resourceId: sourceResourceId, resourceType: "data-connection-source" } : {})
        },
        {
          sourceId: sourceMirrorSourceId,
          ...(sourceResourceId ? { resourceId: sourceResourceId, resourceType: "data-connection-source" } : {}),
          enabled,
          minimumSeverity,
          notifyOn: ["opened", "resolved"]
        }
      );
      const response = await loadDataConnectionSourceMirrorAlerts({
        projectId,
        sourceId: sourceMirrorSourceId,
        ...(sourceResourceId ? { resourceId: sourceResourceId, resourceType: "data-connection-source" } : {})
      });
      setSourceMirrorAlerts(response);
      setSourceMirrorAlertMinimumSeverity(response.subscriptions[0]?.minimumSeverity ?? minimumSeverity);
    } catch {
      setSourceMirrorAlertsFailed(true);
    } finally {
      setSourceMirrorAlertSaving(false);
    }
  }

  async function runSyncAndReloadMirrorEvidence(
    sync: Sync,
    options: SourceLiveRunSyncOptions = {}
  ): Promise<boolean> {
    const completed = await onRunSync(sync, options);
    if (completed) {
      reloadMirrorEvidence();
      if (sourceDetailTab === "logs") void reloadSourceMirrorRuns();
    }
    return completed;
  }

  function decideVirtualSchemaReview(
    review: DataConnectionMirrorSchemaReviewRecord,
    decision: "approved" | "rejected"
  ) {
    if (!projectId || virtualSchemaReviewDecisionPendingIds.has(review.reviewId)) return;
    setVirtualSchemaReviewDecisionPendingIds((current) => new Set(current).add(review.reviewId));
    void decideDataConnectionMirrorSchemaReview({
      projectId,
      reviewId: review.reviewId,
      decision,
      reason: `Data Connection schema review ${decision}`
    })
      .then((response) => {
        setVirtualSchemaReviews((current) =>
          current.map((candidate) => candidate.reviewId === response.review.reviewId ? response.review : candidate)
        );
      })
      .catch(() => {
        setVirtualSchemaReviewsFailed(true);
      })
      .finally(() => {
        setVirtualSchemaReviewDecisionPendingIds((current) => {
          const next = new Set(current);
          next.delete(review.reviewId);
          return next;
        });
      });
  }

  useEffect(() => {
    if (sourceDetailTab !== "virtualTables") return;
    reloadMirrorEvidence();
    return () => { mirrorEvidenceAbortRef.current?.abort(); };
  }, [projectId, sourceDetailTab, sourceMirrorSourceId, virtualTableScopeTargetKey]);

  useEffect(() => {
    if (sourceDetailTab !== "editSyncs") return;
    reloadMirrorEvidence();
    return () => { mirrorEvidenceAbortRef.current?.abort(); };
  }, [projectId, sourceDetailTab, sourceMirrorSourceId, virtualTableScopeTargetKey]);

  useEffect(() => {
    if (sourceDetailTab !== "logs") return;
    void reloadSourceMirrorRuns();
    return () => { mirrorRunsAbortRef.current?.abort(); };
  }, [projectId, sourceDetailTab, sourceMirrorSourceId, sourceResourceId]);

  async function deleteSourceResource() {
    if (!projectId || !sourceResourceId || deleteSourcePending) return;
    setDeleteSourcePending(true);
    setDeleteSourceError("");
    try {
      const response = await deleteDataConnectionSourceResource({ projectId, resourceId: sourceResourceId });
      setDeleteSourceDialogOpen(false);
      onSavedSource?.();
      if (sourceDeleteCleanupFailed(response)) {
        setDeleteSourceDeleted(true);
        setDeleteSourceError(i18n.t("dataConnection.deleteSourceCleanupFailed"));
        return;
      }
      onBackToSources();
    } catch {
      setDeleteSourceError(i18n.t("dataConnection.deleteSourceFailed"));
    } finally {
      setDeleteSourcePending(false);
    }
  }

  function openSourceIdentityEditor() {
    setSourceIdentityName(dataConnectionText(i18n, sourceIdentitySource.name));
    setSourceIdentityDescription(dataConnectionText(i18n, sourceIdentitySource.description));
    setSourceIdentityError("");
    setSourceIdentityEditing(true);
  }

  function cancelSourceIdentityEditor() {
    if (sourceIdentitySaving) return;
    setSourceIdentityName(dataConnectionText(i18n, sourceIdentitySource.name));
    setSourceIdentityDescription(dataConnectionText(i18n, sourceIdentitySource.description));
    setSourceIdentityError("");
    setSourceIdentityEditing(false);
  }

  async function saveSourceIdentity() {
    if (!projectId || !sourceResourceId || sourceIdentitySaving) return;
    const nextName = sourceIdentityName.trim();
    const nextDescription = sourceIdentityDescription.trim();
    if (!nextName) {
      setSourceIdentityError(i18n.t("dataConnection.sourceNameRequired"));
      return;
    }
    setSourceIdentitySaving(true);
    setSourceIdentityError("");
    try {
      const response = await updateDataConnectionSourceResource({
        projectId,
        resourceId: sourceResourceId,
        name: nextName,
        description: nextDescription
      });
      setSourceIdentityOverride({
        resourceId: response.source.resourceId,
        name: response.source.name,
        description: response.source.description ?? ""
      });
      setSourceIdentityName(response.source.name);
      setSourceIdentityDescription(response.source.description ?? "");
      setSourceIdentityEditing(false);
      onSavedSource?.();
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setSourceIdentityError(detail || i18n.t("dataConnection.sourceIdentitySaveFailed"));
    } finally {
      setSourceIdentitySaving(false);
    }
  }

  function openSourceConfigurationEditor() {
    setSourceConfigurationDraft(sourceConfiguration);
    setSourceConfigurationError("");
    setSourceConfigurationEditing(true);
  }

  function cancelSourceConfigurationEditor() {
    if (sourceConfigurationSaving) return;
    setSourceConfigurationDraft(sourceConfiguration);
    setSourceConfigurationError("");
    setSourceConfigurationEditing(false);
  }

  async function saveSourceConfiguration() {
    if (!projectId || !sourceResourceId || !sourceConfigurationEditable || sourceConfigurationSaving) return;
    const normalized = Object.fromEntries(Object.entries(sourceConfigurationDraft).map(([key, value]) => [key, value.trim()]));
    const missingField = sourceConfigurationFields.find((field) => field.required && !normalized[field.key]);
    if (missingField) {
      setSourceConfigurationError(`${dataConnectionText(i18n, missingField.label)} ${i18n.t("dataConnection.required")}`);
      return;
    }
    setSourceConfigurationSaving(true);
    setSourceConfigurationError("");
    try {
      const response = await updateDataConnectionSourceConfiguration({
        projectId,
        resourceId: sourceResourceId,
        configuration: normalized
      });
      const nextConfiguration = response.projectedSource.projectBindings
        ?.find((binding) => binding.resourceId === sourceResourceId)?.configuration
        ?? normalized;
      setSourceConfigurationOverride({ resourceId: sourceResourceId, configuration: nextConfiguration });
      setSourceConfigurationDraft(nextConfiguration);
      setOpenApplyActionDrafts(null);
      setOpenApplyActionPreflight(null);
      setOpenApplyActionDraftError("");
      setSourceConfigurationEditing(false);
      onSavedSource?.();
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setSourceConfigurationError(detail || i18n.t("dataConnection.connectionConfigurationSaveFailed"));
    } finally {
      setSourceConfigurationSaving(false);
    }
  }

  async function generateOpenApplyActionDrafts() {
    if (
      !projectId
      || !sourceResourceId
      || !openApplyActionAuthoringAvailable
      || openApplyActionPreflight?.status !== "ready"
      || openApplyActionDraftPending
    ) return;
    setOpenApplyActionDraftPending(true);
    setOpenApplyActionDraftError("");
    try {
      setOpenApplyActionDrafts(await createOpenApplyActionDrafts({ projectId, sourceResourceId }));
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setOpenApplyActionDraftError(detail || i18n.t("dataConnection.openApplyActionDraftFailed"));
    } finally {
      setOpenApplyActionDraftPending(false);
    }
  }

  async function runOpenApplyActionPreflight() {
    if (!projectId || !sourceResourceId || !openApplyActionAuthoringAvailable || openApplyActionPreflightPending) return;
    setOpenApplyActionPreflightPending(true);
    setOpenApplyActionDraftError("");
    setOpenApplyActionDrafts(null);
    try {
      setOpenApplyActionPreflight(await preflightOpenApplyActionDrafts({ projectId, sourceResourceId }));
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setOpenApplyActionPreflight(null);
      setOpenApplyActionDraftError(detail || i18n.t("dataConnection.openApplyActionPreflightFailed"));
    } finally {
      setOpenApplyActionPreflightPending(false);
    }
  }

  function updateSourceSecurityDraft(field: keyof SourceSecurityEditorState, value: string) {
    setSourceSecurityDraft((current) => ({ ...current, [field]: value }));
  }

  function cancelSourceSecurityEditor() {
    if (sourceSecuritySaving) return;
    setSourceSecurityDraft(securityEditorState(effectiveSourceSecurity));
    setSourceSecurityError("");
    setSourceSecurityEditing(false);
  }

  async function saveSourceSecurity() {
    if (!projectId || !sourceResourceId || sourceSecuritySaving) return;
    setSourceSecuritySaving(true);
    setSourceSecurityError("");
    try {
      const response = await updateDataConnectionSourceSecurity({
        projectId,
        resourceId: sourceResourceId,
        security: sourceSecurityPolicy(sourceSecurityDraft)
      });
      setSourceSecurityOverride(response.security);
      setSourceSecurityDraft(securityEditorState(response.security));
      setSourceSecurityEditing(false);
      onSavedSource?.();
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setSourceSecurityError(detail || i18n.t("dataConnection.sourceSecuritySaveFailed"));
    } finally {
      setSourceSecuritySaving(false);
    }
  }

  function renderSyncToast() {
    if (source.runtime !== "postgres_client" || !syncCreationRunning) return null;
    return (
      <div className="dc-sync-toast" role="status">
        <Icon icon="tick" />
        <strong>{i18n.t("dataConnection.runningOneSync")}</strong>
        <Button icon="cross" minimal onClick={closeSyncNotification} small title={i18n.t("dataConnection.closeSyncNotification")} />
      </div>
    );
  }

  function renderSourceHeader() {
    return (
      <header className="dc-source-page-header">
        <Button icon="arrow-left" minimal onClick={onBackToSources} text={i18n.t("dataConnection.back")} />
        <ConnectorLogo className="dc-source-page-logo" icon={sourceIcon(source.kind)} iconUrl={source.iconUrl} />
        <div className="dc-source-page-title">
          <span>{i18n.t("dataConnection.title")}</span>
          <Icon icon="chevron-right" />
          <strong>{sourceDisplayTitle(sourceIdentitySource, (value) => dataConnectionText(i18n, value))}</strong>
        </div>
        <Tag minimal intent={statusIntent(sourceIdentitySource.status)}>{i18n.status(sourceIdentitySource.status)}</Tag>
      </header>
    );
  }

  function renderSourceIdentityPanel() {
    const title = sourceDisplayTitle(sourceIdentitySource, (value) => dataConnectionText(i18n, value));
    const description = dataConnectionText(i18n, sourceIdentitySource.description);
    const objectRef = source.objectRefs?.join(", ") || source.id;
    const scopeLabel = !virtualTableScope.labels.length && !virtualTableScope.targetObjectTypeIds.length
      ? i18n.t("dataConnection.fullSourceScope")
      : virtualTableScope.labels.length
      ? virtualTableScope.labels.join(", ")
      : objectRef;
    return (
      <section className="dc-source-identity-panel" aria-label={i18n.t("dataConnection.sourceIdentity")}>
        <ConnectorLogo className="dc-source-identity-logo" icon={sourceIcon(source.kind)} iconUrl={source.iconUrl} />
        <div className="dc-source-identity-main">
          {sourceIdentityEditing ? (
            <div className="dc-source-identity-editor">
              <InputGroup
                aria-label={i18n.t("dataConnection.sourceName")}
                disabled={sourceIdentitySaving}
                onChange={(event) => setSourceIdentityName(event.currentTarget.value)}
                value={sourceIdentityName}
              />
              <TextArea
                aria-label={i18n.t("dataConnection.sourceDescription")}
                disabled={sourceIdentitySaving}
                fill
                onChange={(event) => setSourceIdentityDescription(event.currentTarget.value)}
                value={sourceIdentityDescription}
              />
              {sourceIdentityError ? (
                <div className="dc-source-identity-error" role="alert">
                  <Icon icon="warning-sign" />
                  <span>{sourceIdentityError}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <h1>{title}</h1>
              <p>{description || i18n.t("dataConnection.noDescription")}</p>
            </>
          )}
          <div className="dc-source-identity-facts">
            <span><strong>{i18n.t("dataConnection.system")}</strong><em>{dataConnectionText(i18n, sourceDisplaySystem(sourceIdentitySource))}</em></span>
            <span><strong>{i18n.t("dataConnection.sourceScope")}</strong><em>{scopeLabel}</em></span>
            <span><strong>{i18n.t("dataConnection.objectRef")}</strong><em>{objectRef}</em></span>
            <span><strong>{i18n.t("dataConnection.resourceId")}</strong><em>{sourceResourceId ?? source.id}</em></span>
          </div>
        </div>
        <div className="dc-source-identity-actions">
          <Tag minimal intent={statusIntent(sourceIdentitySource.status)}>{i18n.status(sourceIdentitySource.status)}</Tag>
          {sourceIdentityEditing ? (
            <>
              <Button
                disabled={sourceIdentitySaving}
                onClick={cancelSourceIdentityEditor}
                small
                text={i18n.t("common.cancel")}
              />
              <Button
                disabled={!sourceIdentityName.trim()}
                intent="primary"
                loading={sourceIdentitySaving}
                onClick={saveSourceIdentity}
                small
                text={i18n.t("common.save")}
              />
            </>
          ) : (
            <>
              <Button
                icon="flow-linear"
                intent="primary"
                onClick={() => onStartPipelining(sourceIdentitySource)}
                small
                text={i18n.t("dataConnection.startPipelining")}
              />
              {sourceIdentityEditable ? (
                <Button
                  icon="edit"
                  minimal
                  onClick={openSourceIdentityEditor}
                  small
                  title={i18n.t("dataConnection.editSourceIdentity")}
                />
              ) : null}
            </>
          )}
        </div>
      </section>
    );
  }

  function renderSourceTabs(activeTab: SourceDetailTab = sourceDetailTab) {
    const tabs = source.runtime === "postgres_client"
      ? [
        { id: "overview", labelKey: "dataConnection.sourceTab.overview" },
        { id: "connectionSettings", labelKey: "dataConnection.settings" },
        { id: "virtualTables", labelKey: "dataConnection.sourceTab.mirroredData" },
        { id: "editSyncs", labelKey: "dataConnection.sourceTab.editSyncs" },
        { id: "exploreSource", labelKey: "dataConnection.sourceTab.exploreSource" },
        { id: "logs", labelKey: "dataConnection.sourceTab.logs" }
      ] satisfies Array<{ id: SourceDetailTab; labelKey: MessageKey }>
      : sourceDetailTabs;
    return (
      <nav className="dc-source-page-tabs" aria-label={i18n.t("dataConnection.sourceTabsAria", { name: dataConnectionText(i18n, sourceIdentitySource.name) })}>
        {tabs.map((tab) => (
          <button className={activeTab === tab.id ? "active" : ""} key={tab.id} onClick={() => onSourceDetailTabChange(tab.id)} type="button">
            {i18n.t(tab.labelKey)}
          </button>
        ))}
      </nav>
    );
  }

  function renderOverview() {
    return (
      <div className="dc-source-page-content padded">
        <section className="dc-source-page-card">
          <header>
            <strong>{i18n.t("dataConnection.sourceHealth")}</strong>
            {statusTag(source.status, i18n.status(source.status))}
          </header>
          <p>{dataConnectionText(i18n, sourceSetupHealthSummary(sourceIdentitySource) || sourceIdentitySource.description)}</p>
          <div className="dc-source-page-facts">
            <div><span>{i18n.t("dataConnection.system")}</span><strong>{dataConnectionText(i18n, sourceDisplaySystem(sourceIdentitySource))}</strong></div>
            <div><span>{i18n.t("dataConnection.runtime")}</span><strong>{dataConnectionText(i18n, sourceDisplayRuntime(source))}</strong></div>
            <div><span>{i18n.t("dataConnection.authentication")}</span><strong>{dataConnectionText(i18n, sourceDisplayAuthMode(source))}</strong></div>
            <div><span>{i18n.t("dataConnection.lastCheckedAt")}</span><strong>{formatConnectionDate(source.health.lastCheckedAt, i18n.locale) || i18n.t("common.notReported")}</strong></div>
          </div>
        </section>
        <section className="dc-source-page-card">
          <header><strong>{i18n.t("dataConnection.capabilities")}</strong></header>
          <TagList emptyLabel={i18n.t("common.notAvailable")} items={source.capabilities} intent="primary" />
        </section>
        {renderSourceSecurityCard()}
        {renderSourceCredentialCard()}
      </div>
    );
  }

  function renderSourceSecurityCard() {
    const security = effectiveSourceSecurity;
    const accessRows = [
      { label: i18n.t("dataConnection.sourceSecurityRead"), policy: security?.read },
      { label: i18n.t("dataConnection.sourceSecurityOperate"), policy: security?.operate },
      { label: i18n.t("dataConnection.sourceSecurityManage"), policy: security?.manage }
    ];
    return (
      <section className="dc-source-page-card dc-source-security-card">
        <header>
          <span><Icon icon="shield" /> <strong>{i18n.t("dataConnection.sourceSecurity")}</strong></span>
          {sourceSecurityEditable && !sourceSecurityEditing ? (
            <Button icon="edit" minimal onClick={() => setSourceSecurityEditing(true)} small text={i18n.t("common.edit")} />
          ) : null}
        </header>
        <p>{i18n.t("dataConnection.sourceSecurityDescription")}</p>
        {sourceSecurityEditing ? (
          <div className="dc-source-security-editor">
            <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityPolicyId")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("policyId", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityPolicyId")} value={sourceSecurityDraft.policyId} />
            <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityMarkings")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("markings", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityCommaSeparated")} value={sourceSecurityDraft.markings} />
            <div className="dc-source-security-grid">
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityReadActors")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("readActors", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityReadActors")} value={sourceSecurityDraft.readActors} />
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityReadGroups")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("readGroups", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityReadGroups")} value={sourceSecurityDraft.readGroups} />
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityOperateActors")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("operateActors", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityOperateActors")} value={sourceSecurityDraft.operateActors} />
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityOperateGroups")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("operateGroups", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityOperateGroups")} value={sourceSecurityDraft.operateGroups} />
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityManageActors")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("manageActors", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityManageActors")} value={sourceSecurityDraft.manageActors} />
              <InputGroup aria-label={i18n.t("dataConnection.sourceSecurityManageGroups")} disabled={sourceSecuritySaving} onChange={(event) => updateSourceSecurityDraft("manageGroups", event.currentTarget.value)} placeholder={i18n.t("dataConnection.sourceSecurityManageGroups")} value={sourceSecurityDraft.manageGroups} />
            </div>
            {sourceSecurityError ? <div className="dc-source-identity-error" role="alert"><Icon icon="warning-sign" /> <span>{sourceSecurityError}</span></div> : null}
            <div className="dc-source-security-actions">
              <Button disabled={sourceSecuritySaving} onClick={cancelSourceSecurityEditor} small text={i18n.t("common.cancel")} />
              <Button intent="primary" loading={sourceSecuritySaving} onClick={saveSourceSecurity} small text={i18n.t("common.save")} />
            </div>
          </div>
        ) : (
          <>
            <div className="dc-source-page-facts">
              <div><span>{i18n.t("dataConnection.sourceSecurityPolicyId")}</span><strong>{security?.policyId || i18n.t("common.notReported")}</strong></div>
              {accessRows.map(({ label, policy }) => (
                <div key={label}><span>{label}</span><strong>{[...(policy?.actors ?? []), ...(policy?.groups ?? []).map((group) => `@${group}`)].join(", ") || i18n.t("dataConnection.sourceSecurityProjectAccess")}</strong></div>
              ))}
            </div>
            <TagList emptyLabel={i18n.t("dataConnection.sourceSecurityNoMarkings")} items={security?.markings ?? []} intent="warning" />
          </>
        )}
      </section>
    );
  }

  function renderSourceCredentialCard() {
    const runtimeCredentialConfigured = sourceRuntimeCredentialConfigured(source);
    const required = runtimeCredentialConfigured
      ? false
      : sourceCredential?.required ?? (
        source.authMode === "basic" || source.authMode === "oauth2" || source.authMode === "platform_persistence" || source.authMode === "proposal_gate"
      );
    const status = runtimeCredentialConfigured
      ? "configured"
      : sourceCredential?.status ?? (sourceCredentialLoading ? "loading" : sourceCredentialFailed ? "unavailable" : required ? "missing" : "not_required");
    const loadingLabel = i18n.status("loading");
    const credentialRequired = status === "loading"
      ? loadingLabel
      : required ? i18n.t("dataConnection.requiredUpper") : i18n.t("dataConnection.notRequired");
    const secretReference = runtimeCredentialConfigured
      ? dataConnectionText(i18n, "Runtime environment variables")
      : status === "loading" ? loadingLabel : sourceCredential?.secretRef?.ref ?? i18n.t("common.notAvailable");
    const lastRotated = runtimeCredentialConfigured
      ? i18n.t("common.notReported")
      : status === "loading" ? loadingLabel : formatConnectionDate(sourceCredential?.rotation?.lastRotatedAt ?? sourceCredential?.secretRef?.updatedAt, i18n.locale) || i18n.t("common.notReported");
    const nextRotation = runtimeCredentialConfigured
      ? i18n.t("common.notReported")
      : status === "loading" ? loadingLabel : formatConnectionDate(sourceCredential?.rotation?.nextRotationAt, i18n.locale) || i18n.t("common.notReported");
    const credentialDiagnostics = runtimeCredentialConfigured
      ? ["Connector runtime is using control-plane credentials."]
      : sourceCredential?.diagnostics ?? [];
    return (
      <section className="dc-source-page-card dc-source-credential-card">
        <header>
          <span>
            <Icon icon="key" />
            <strong>{i18n.t("dataConnection.credentialBoundary")}</strong>
          </span>
          <span className="dc-source-credential-actions">
            <Tag minimal intent={credentialStatusIntent(status)}>{credentialStatusLabel(status)}</Tag>
            <Button icon="refresh" loading={sourceCredentialLoading} minimal onClick={reloadSourceCredential} small title={i18n.t("common.refresh")} />
          </span>
        </header>
        <div className="dc-source-page-facts dc-source-credential-facts">
          <div>
            <span>{i18n.t("dataConnection.credentialRequired")}</span>
            <strong>{credentialRequired}</strong>
          </div>
          <div>
            <span>{i18n.t("dataConnection.secretReference")}</span>
            <strong>{secretReference}</strong>
          </div>
          <div>
            <span>{i18n.t("dataConnection.lastRotated")}</span>
            <strong>{lastRotated}</strong>
          </div>
          <div>
            <span>{i18n.t("dataConnection.nextRotation")}</span>
            <strong>{nextRotation}</strong>
          </div>
        </div>
        {credentialDiagnostics.length ? (
          <div className="dc-source-credential-diagnostics">
            {credentialDiagnostics.map((diagnostic) => (
              <Tag key={diagnostic} minimal intent={status === "configured" ? "success" : "warning"}>
                {dataConnectionText(i18n, diagnostic)}
              </Tag>
            ))}
          </div>
        ) : null}
        {required ? renderSourceCredentialRotateForm(sourceCredential) : null}
      </section>
    );
  }

  function renderSourceCredentialRotateForm(credential: DataConnectionSourceCredentialRecord | null) {
    const configuredCredentialFields = sourceProjectBinding?.origin === "configured_source"
      ? sourceType?.configuration?.credentialModes.flatMap((mode) => mode.fields) ?? []
      : [];
    const uniqueCredentialFields = configuredCredentialFields.filter((field, index, fields) =>
      fields.findIndex((candidate) => candidate.key === field.key) === index
    );
    const structuredCredentialsReady = uniqueCredentialFields.length > 0
      && uniqueCredentialFields.every((field) => !field.required || Boolean(sourceCredentialValues[field.key]?.trim()));
    const disabled = !projectId
      || sourceCredentialLoading
      || sourceCredentialRotating
      || (uniqueCredentialFields.length ? !structuredCredentialsReady : !sourceCredentialValue.trim());
    return (
      <div className="dc-source-credential-rotate">
        {uniqueCredentialFields.length ? uniqueCredentialFields.map((field) => (
          <InputGroup
            autoComplete={field.type === "secret" ? "new-password" : "off"}
            disabled={!projectId || sourceCredentialLoading || sourceCredentialRotating}
            key={field.key}
            leftIcon={field.type === "secret" ? "lock" : "user"}
            onChange={(event) => setSourceCredentialValues({ ...sourceCredentialValues, [field.key]: event.currentTarget.value })}
            placeholder={`${dataConnectionText(i18n, field.label)}${field.required ? " *" : ""}`}
            type={field.type === "secret" ? "password" : "text"}
            value={sourceCredentialValues[field.key] ?? ""}
          />
        )) : (
          <InputGroup
            autoComplete="new-password"
            disabled={!projectId || sourceCredentialLoading || sourceCredentialRotating}
            leftIcon="lock"
            onChange={(event) => setSourceCredentialValue(event.currentTarget.value)}
            placeholder={i18n.t("dataConnection.newCredentialValue")}
            type="password"
            value={sourceCredentialValue}
          />
        )}
        <Button
          disabled={disabled}
          icon="key"
          intent={credential?.status === "missing" ? "primary" : undefined}
          loading={sourceCredentialRotating}
          onClick={() => rotateSourceCredential(uniqueCredentialFields.length ? sourceCredentialValues : undefined)}
          text={i18n.t(credential?.status === "missing" ? "dataConnection.storeCredential" : "dataConnection.rotateCredential")}
        />
        {sourceCredentialRotateFailed ? <Tag minimal intent="danger">{i18n.t("dataConnection.credentialUpdateFailed")}</Tag> : null}
      </div>
    );
  }

  function credentialStatusLabel(status: DataConnectionSourceCredentialRecord["status"] | "loading" | "unavailable"): string {
    if (status === "loading") return i18n.status("loading");
    if (status === "unavailable") return i18n.t("dataConnection.unavailableStatus");
    if (status === "not_required") return i18n.t("dataConnection.notRequired");
    if (status === "missing") return i18n.t("dataConnection.missing");
    if (status === "rotation_due") return i18n.t("dataConnection.rotationDue");
    if (status === "expired") return i18n.t("dataConnection.expired");
    return i18n.t("dataConnection.configured");
  }

  function credentialStatusIntent(
    status: DataConnectionSourceCredentialRecord["status"] | "loading" | "unavailable"
  ): "success" | "warning" | "danger" | "primary" | undefined {
    if (status === "configured") return "success";
    if (status === "missing" || status === "rotation_due") return "warning";
    if (status === "expired" || status === "unavailable") return "danger";
    if (status === "loading") return "primary";
    return undefined;
  }

  function renderConnectionSettings() {
    const projectManagedConfiguration = sourceProjectBinding?.configurationOwner === "project";
    const latestConnectionTest = operationLog.find((operation) =>
      operation.title === i18n.t("dataConnection.operationTestConnection")
      && operation.target === dataConnectionText(i18n, source.name)
    ) ?? null;
    return (
      <div className="dc-source-page-content padded">
        <section className="dc-source-page-card">
          <header>
            <strong>{i18n.t("dataConnection.settings")}</strong>
            <span className="dc-source-configuration-actions">
              {sourceConfigurationEditable && !sourceConfigurationEditing ? (
                <Button
                  icon="edit"
                  onClick={openSourceConfigurationEditor}
                  small
                  text={i18n.t("dataConnection.editConfiguration")}
                />
              ) : null}
              <Button
                disabled={sourceConfigurationSaving}
                icon="pulse"
                loading={sourceTestPending}
                onClick={() => onTestSource(source)}
                small
                text={i18n.t("dataConnection.testConnection")}
              />
            </span>
          </header>
          {sourceConfigurationEditing ? (
            <div className="dc-source-configuration-editor">
              <div className="dc-source-configuration-grid">
                {sourceConfigurationFields.map((field) => (
                  <label className="dc-source-configuration-field" key={field.key}>
                    <span>
                      {dataConnectionText(i18n, field.label)}
                      {field.required ? <em>{i18n.t("dataConnection.required")}</em> : null}
                    </span>
                    {field.type === "select" || field.type === "boolean" ? (
                      <HTMLSelect
                        aria-label={dataConnectionText(i18n, field.label)}
                        disabled={sourceConfigurationSaving}
                        fill
                        onChange={(event) => {
                          const { value } = event.currentTarget;
                          setSourceConfigurationDraft((current) => ({ ...current, [field.key]: value }));
                        }}
                        value={sourceConfigurationDraft[field.key] ?? field.defaultValue ?? ""}
                      >
                        {(field.type === "boolean" ? ["true", "false"] : field.options ?? []).map((option) => (
                          <option key={option} value={option}>{dataConnectionText(i18n, option)}</option>
                        ))}
                      </HTMLSelect>
                    ) : field.key.toLowerCase().endsWith("json") ? (
                      <TextArea
                        aria-label={dataConnectionText(i18n, field.label)}
                        disabled={sourceConfigurationSaving}
                        fill
                        onChange={(event) => {
                          const { value } = event.currentTarget;
                          setSourceConfigurationDraft((current) => ({ ...current, [field.key]: value }));
                        }}
                        rows={6}
                        value={sourceConfigurationDraft[field.key] ?? field.defaultValue ?? ""}
                      />
                    ) : (
                      <InputGroup
                        aria-label={dataConnectionText(i18n, field.label)}
                        disabled={sourceConfigurationSaving}
                        onChange={(event) => {
                          const { value } = event.currentTarget;
                          setSourceConfigurationDraft((current) => ({ ...current, [field.key]: value }));
                        }}
                        type={field.type === "number" ? "number" : "text"}
                        value={sourceConfigurationDraft[field.key] ?? field.defaultValue ?? ""}
                      />
                    )}
                    {field.description ? <small>{dataConnectionText(i18n, field.description)}</small> : null}
                  </label>
                ))}
              </div>
              {sourceConfigurationError ? (
                <div className="dc-source-identity-error" role="alert"><Icon icon="warning-sign" /> <span>{sourceConfigurationError}</span></div>
              ) : null}
              <div className="dc-source-configuration-editor-actions">
                <Button disabled={sourceConfigurationSaving} onClick={cancelSourceConfigurationEditor} small text={i18n.t("common.cancel")} />
                <Button intent="primary" loading={sourceConfigurationSaving} onClick={saveSourceConfiguration} small text={i18n.t("common.save")} />
              </div>
            </div>
          ) : (
            <FactList
              rows={[
                [i18n.t("dataConnection.endpoint"), sourceEndpoint ?? sourceDisplayEndpoint(source, i18n.t("common.notAvailable"))],
                [i18n.t("dataConnection.owner"), source.owner],
                [i18n.t("dataConnection.system"), dataConnectionText(i18n, sourceDisplaySystem(sourceIdentitySource))],
                [i18n.t("dataConnection.runtime"), dataConnectionText(i18n, sourceDisplayRuntime(source))],
                [i18n.t("dataConnection.authMode"), dataConnectionText(i18n, sourceDisplayAuthMode(source))],
                [i18n.t("dataConnection.health"), dataConnectionText(i18n, sourceSetupHealthSummary(sourceIdentitySource))]
              ]}
            />
          )}
          <div className="dc-source-configuration-boundary" role="note">
            <Tag icon={projectManagedConfiguration ? "saved" : "cloud"} minimal intent="primary">
              {i18n.t(projectManagedConfiguration
                ? "dataConnection.projectManagedConfiguration"
                : "dataConnection.runtimeManagedConfiguration")}
            </Tag>
            <p>{i18n.t(projectManagedConfiguration
              ? "dataConnection.projectManagedConfigurationDescription"
              : "dataConnection.runtimeManagedConfigurationDescription")}</p>
          </div>
          {openApplyActionAuthoringAvailable ? (
            <div className="dc-source-configuration-boundary" role="region" aria-label={i18n.t("dataConnection.openApplyActionGovernance")}>
              <Tag icon="shield" minimal intent="primary">
                {i18n.t("dataConnection.openApplyActionGovernance")}
              </Tag>
              <p>{i18n.t("dataConnection.openApplyActionGovernanceDescription")}</p>
              <div className="dc-source-configuration-editor-actions">
                <Button
                  disabled={sourceConfigurationEditing || sourceConfigurationSaving}
                  icon="tick-circle"
                  loading={openApplyActionPreflightPending}
                  onClick={runOpenApplyActionPreflight}
                  small
                  text={i18n.t("dataConnection.validateOpenApplyActionBindings")}
                />
                <Button
                  disabled={sourceConfigurationEditing || sourceConfigurationSaving || openApplyActionPreflight?.status !== "ready"}
                  icon="git-new-branch"
                  intent="primary"
                  loading={openApplyActionDraftPending}
                  onClick={generateOpenApplyActionDrafts}
                  small
                  text={i18n.t("dataConnection.createOpenApplyActionDrafts")}
                />
              </div>
              {openApplyActionPreflight ? (
                <div role="status">
                  <Tag minimal intent={openApplyActionPreflight.status === "ready" ? "success" : "warning"}>
                    {i18n.t(openApplyActionPreflight.status === "ready"
                      ? "dataConnection.openApplyActionPreflightReady"
                      : "dataConnection.openApplyActionPreflightBlocked")}
                  </Tag>
                  {openApplyActionPreflight.status === "ready" ? (
                    <p>{i18n.t("dataConnection.openApplyActionPreflightActionCount", { count: openApplyActionPreflight.actions.length })}</p>
                  ) : (
                    <TagList
                      emptyLabel={i18n.t("common.notAvailable")}
                      items={openApplyActionPreflight.blockers}
                      intent="warning"
                    />
                  )}
                </div>
              ) : null}
              {openApplyActionDraftError ? (
                <div className="dc-source-identity-error" role="alert">
                  <Icon icon="warning-sign" /> <span>{openApplyActionDraftError}</span>
                </div>
              ) : null}
              {openApplyActionDrafts ? (
                <div role="status">
                  <p>{i18n.t("dataConnection.openApplyActionDraftsCreated", { count: openApplyActionDrafts.drafts.length })}</p>
                  <TagList
                    emptyLabel={i18n.t("common.notAvailable")}
                    items={openApplyActionDrafts.drafts.map((draft) => draft.draftId)}
                    intent="primary"
                  />
                  <small>{i18n.t("dataConnection.openApplyActionDraftReviewRequired")}</small>
                </div>
              ) : null}
            </div>
          ) : null}
          {latestConnectionTest ? (
            <div className="dc-source-live-row" role="status">
              <Icon icon={latestConnectionTest.icon as IconName} />
              <span>
                <strong>{operationStatusLabel(latestConnectionTest.status, i18n)}</strong>
                <small>{dataConnectionText(i18n, latestConnectionTest.detail)} · {latestConnectionTest.createdAt}</small>
              </span>
              <Tag minimal intent={operationStatusIntent(latestConnectionTest.status)}>
                {operationStatusLabel(latestConnectionTest.status, i18n)}
              </Tag>
            </div>
          ) : null}
        </section>
        <section className="dc-source-page-card">
          <header><strong>{i18n.t("dataConnection.networkAndAgents")}</strong></header>
          <div className="dc-source-live-list">
            {sourceDetail.agents.map((agent) => (
              <div className="dc-source-live-row" key={agent.id}>
                <Icon icon="console" />
                <span>
                  <strong>{dataConnectionText(i18n, agentDisplayName(agent, source))}</strong>
                  <small>{dataConnectionText(i18n, agentDisplayHost(agent))}</small>
                </span>
                {statusTag(agent.status, i18n.status(agent.status))}
              </div>
            ))}
          </div>
        </section>
        {deleteSourceAvailable ? (
          <section className="dc-source-page-card dc-source-danger-zone">
            <header>
              <strong>{i18n.t("dataConnection.deleteSourceTitle")}</strong>
              <Button
                icon="trash"
                disabled={deleteSourceDeleted}
                intent="danger"
                onClick={() => setDeleteSourceDialogOpen(true)}
                small
                text={i18n.t("dataConnection.deleteSource")}
              />
            </header>
            <p>{i18n.t("dataConnection.deleteSourceDescription")}</p>
            {deleteSourceError ? <span className="dc-source-danger-zone-error">{deleteSourceError}</span> : null}
          </section>
        ) : null}
      </div>
    );
  }

  function renderSourceMirrorOperationsHealth() {
    const status = sourceMirrorHealth?.health.status;
    const checkpoints = sourceMirrorHealth?.summary.checkpoints;
    const syncSchedules = sourceMirrorHealth?.summary.syncSchedules;
    const alertSubscription = sourceMirrorAlerts?.subscriptions[0];
    const alertNotifications = sourceMirrorAlerts?.notifications.slice(0, 3) ?? [];
    const healthIntent = status === "critical"
      ? "danger"
      : status === "attention"
        ? "warning"
        : status === "healthy"
          ? "success"
          : "none";
    return (
      <section className="dc-source-page-card dc-source-mirror-health" aria-labelledby="dc-source-mirror-health-title">
        <header>
          <span>
            <strong id="dc-source-mirror-health-title">{i18n.t("dataConnection.mirrorOperationsHealth")}</strong>
            <small>{i18n.t("dataConnection.mirrorOperationsHealthDescription")}</small>
          </span>
          <span className="dc-source-page-header-actions">
            {status ? (
              <Tag intent={healthIntent} minimal>
                {i18n.t(status === "critical"
                  ? "dataConnection.mirrorHealth.critical"
                  : status === "attention"
                    ? "dataConnection.mirrorHealth.attention"
                    : "dataConnection.mirrorHealth.healthy")}
              </Tag>
            ) : null}
            <Button
              disabled={!projectId}
              icon="refresh"
              loading={sourceMirrorHealthLoading}
              onClick={reloadMirrorEvidence}
              small
              text={i18n.t("common.refresh")}
            />
          </span>
        </header>
        {sourceMirrorHealthLoading && !sourceMirrorHealth ? (
          <div className="dc-source-mirror-health-loading" role="status">
            <ProgressBar animate stripes />
            <span>{i18n.t("dataConnection.loadingMirrorOperationsHealth")}</span>
          </div>
        ) : sourceMirrorHealthFailed ? (
          <div className="dc-source-mirror-health-error" role="alert">
            <Icon icon="warning-sign" />
            <span>{i18n.t("dataConnection.mirrorOperationsHealthUnavailable")}</span>
          </div>
        ) : checkpoints ? (
          <>
            <dl className="dc-source-mirror-health-grid">
              {syncSchedules ? (
                <>
                  <div>
                    <dt>{i18n.t("dataConnection.syncSchedules")}</dt>
                    <dd>{syncSchedules.total}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("dataConnection.blockedSyncSchedules")}</dt>
                    <dd data-health-severity={syncSchedules.blocked > 0 ? "critical" : "normal"}>
                      {syncSchedules.blocked}
                    </dd>
                  </div>
                </>
              ) : null}
              <div>
                <dt>{i18n.t("dataConnection.retryDue")}</dt>
                <dd data-health-severity={checkpoints.retryDue > 0 ? "critical" : "normal"}>{checkpoints.retryDue}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.retryWaiting")}</dt>
                <dd data-health-severity={checkpoints.retryWaiting > 0 ? "attention" : "normal"}>{checkpoints.retryWaiting}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.circuitOpen")}</dt>
                <dd data-health-severity={checkpoints.circuitOpen > 0 ? "critical" : "normal"}>{checkpoints.circuitOpen}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.activeLeases")}</dt>
                <dd>{checkpoints.activeLeases}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.expiredLeases")}</dt>
                <dd data-health-severity={checkpoints.expiredLeases > 0 ? "critical" : "normal"}>{checkpoints.expiredLeases}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.maxConsecutiveFailures")}</dt>
                <dd data-health-severity={checkpoints.maxConsecutiveFailures > 0 ? "attention" : "normal"}>
                  {checkpoints.maxConsecutiveFailures}
                </dd>
              </div>
            </dl>
            {sourceMirrorHealth.health.reasons.length ? (
              <ul className="dc-source-mirror-health-reasons" aria-label={i18n.t("dataConnection.mirrorHealthReasons")}>
                {sourceMirrorHealth.health.reasons.map((reason) => (
                  <li key={reason}>{sourceMirrorHealthReasonText(i18n, reason)}</li>
                ))}
              </ul>
            ) : null}
            <small className="dc-source-mirror-health-generated">
              {i18n.t("dataConnection.healthGeneratedAt", {
                time: formatConnectionDate(sourceMirrorHealth.generatedAt, i18n.locale)
              })}
            </small>
            <div className="dc-source-mirror-alerts" aria-labelledby="dc-source-mirror-alerts-title">
              <div className="dc-source-mirror-alerts-controls">
                <span>
                  <strong id="dc-source-mirror-alerts-title">{i18n.t("dataConnection.mirrorAlerts")}</strong>
                  <small>{i18n.t("dataConnection.mirrorAlertsDescription")}</small>
                </span>
                <HTMLSelect
                  aria-label={i18n.t("dataConnection.minimumAlertSeverity")}
                  disabled={!projectId || sourceMirrorAlertSaving}
                  value={sourceMirrorAlertMinimumSeverity}
                  onChange={(event) => {
                    const severity = event.currentTarget.value as DataConnectionSourceMirrorAlertSeverity;
                    setSourceMirrorAlertMinimumSeverity(severity);
                    if (alertSubscription?.enabled) void saveSourceMirrorAlertSubscription(true, severity);
                  }}
                >
                  <option value="attention">{i18n.t("dataConnection.mirrorHealth.attention")}</option>
                  <option value="critical">{i18n.t("dataConnection.mirrorHealth.critical")}</option>
                </HTMLSelect>
                <Button
                  disabled={!projectId || sourceMirrorAlertsLoading}
                  icon={alertSubscription?.enabled ? "notifications-updated" : "notifications"}
                  intent={alertSubscription?.enabled ? "success" : "none"}
                  loading={sourceMirrorAlertSaving}
                  onClick={() => void saveSourceMirrorAlertSubscription(!alertSubscription?.enabled)}
                  small
                  text={i18n.t(alertSubscription?.enabled
                    ? "dataConnection.disableMirrorAlerts"
                    : "dataConnection.enableMirrorAlerts")}
                />
              </div>
              {sourceMirrorAlertsLoading && !sourceMirrorAlerts ? (
                <small>{i18n.t("dataConnection.loadingMirrorAlerts")}</small>
              ) : sourceMirrorAlertsFailed ? (
                <small className="dc-source-mirror-alerts-error" role="alert">
                  {i18n.t("dataConnection.mirrorAlertsUnavailable")}
                </small>
              ) : alertNotifications.length ? (
                <ul className="dc-source-mirror-alert-notifications" aria-label={i18n.t("dataConnection.recentMirrorNotifications")}>
                  {alertNotifications.map((notification) => {
                    const event = sourceMirrorAlerts?.events.find((candidate) => candidate.eventId === notification.eventId);
                    return (
                      <li key={notification.notificationId}>
                        <Tag intent={notification.severity === "critical" ? "danger" : "warning"} minimal>
                          {i18n.t(notification.severity === "critical"
                            ? "dataConnection.mirrorHealth.critical"
                            : "dataConnection.mirrorHealth.attention")}
                        </Tag>
                        <span>
                          <strong>{i18n.t(notification.action === "opened"
                            ? "dataConnection.mirrorAlertOpened"
                            : "dataConnection.mirrorAlertResolved")}</strong>
                          <small>
                            {event?.reasons.map((reason) => sourceMirrorHealthReasonText(i18n, reason)).join(" · ")
                              || i18n.t("dataConnection.mirrorHealthStateChanged")}
                          </small>
                        </span>
                        <time dateTime={notification.deliveredAt}>
                          {formatConnectionDate(notification.deliveredAt, i18n.locale)}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <small>{i18n.t(alertSubscription?.enabled
                  ? "dataConnection.noMirrorNotifications"
                  : "dataConnection.mirrorAlertsDisabled")}</small>
              )}
            </div>
          </>
        ) : (
          <p>{i18n.t("dataConnection.noMirrorOperationsHealth")}</p>
        )}
      </section>
    );
  }

  function renderEditSyncs() {
    const showOperationFeedback = syncRunPending || operationLog.length > 0;
    return (
      <div className="dc-source-page-content padded">
        {renderSourceMirrorOperationsHealth()}
        <section className="dc-source-page-card">
          <header>
            <strong>{i18n.t("dataConnection.sourceTab.editSyncs")}</strong>
            <div className="dc-source-page-header-actions">
              <Button icon="flow-linear" onClick={() => onOpenPlanner()} small text={i18n.t("dataConnection.reviewSyncContracts")} />
              <Button icon="diagram-tree" intent="primary" onClick={() => onStartPipelining(sourceIdentitySource, focusedSyncId)} small text={i18n.t("dataConnection.startPipelining")} />
            </div>
          </header>
          {source.kind === "redis" ? (
            <SourceStreamRuntimeCard
              projectId={projectId ?? undefined}
              sourceId={source.id}
            />
          ) : null}
          <div className="dc-source-live-list">
            {sourceDetail.syncs.map((sync) => {
              const streaming = sync.mode === "streaming";
              const active = sync.id === focusedSyncId;
              const syncName = dataConnectionText(i18n, sync.name);
              const syncIsRunning = syncRunPendingIds.has(sync.id);
              const syncProgress = syncRunProgressById.get(sync.id) ?? dataConnectionSyncRunProgress("running");
              const syncProgressLabel = syncProgress.stage === "planning"
                ? i18n.t("dataConnection.syncFlow.validatingSyncPlan")
                : i18n.t("dataConnection.syncFlow.syncingDataFromSource", { sourceName: dataConnectionText(i18n, source.name) });
              const syncProgressStep = i18n.t("dataConnection.syncFlow.progressStep", {
                current: syncProgress.step,
                total: syncProgress.totalSteps
              });
              const syncReadinessSummary = dataConnectionSyncReadinessSummary(sync, i18n);
              const latestSyncOperation = sync.status === "blocked" || streaming
                ? null
                : operationLogForSync(operationLog, sync)[0] ?? null;
              const checkpointSummary = sync.status === "blocked" || streaming
                ? null
                : sourceLiveSyncCheckpointSummary(sync, virtualCheckpoints);
              const syncRunOptions = syncRunOptionsFromCheckpoint(sync, checkpointSummary);
              const nextRunTransactionType = syncRunTransactionType(sync, checkpointSummary);
              const sqlOutput = syncSqlOutput(sync, checkpointSummary, currentVirtualRows, virtualRowsSummary !== null);
              const outputDatasetLabel = sourceLiveOutputDatasetLabel(sync, source, sqlOutput?.datasetId);
              const targetDatasetLabel = sourceLiveTargetDatasetLabel(
                sync,
                source,
                checkpointSummary?.targetDatasets ?? []
              );
              return (
                <div
                  aria-current={active ? "true" : undefined}
                  className={active ? "dc-source-live-row active" : "dc-source-live-row"}
                  data-sync-id={sync.id}
                  key={sync.id}
                  ref={active ? focusedSyncRowRef : undefined}
                >
                  <Icon icon={streaming ? "feed" : "flow-linear"} />
                  <div className="dc-source-live-main">
                    <div className={sqlOutput ? "dc-source-sync-layout" : "dc-source-sync-layout no-output"}>
                      <div className="dc-source-sync-details">
                        <div className="dc-source-sync-details-header">
                          <span className="dc-source-sync-title">
                            <strong>{syncName}</strong>
                            <small>{dataConnectionText(i18n, sync.target)} - {dataConnectionText(i18n, sync.schedule)}</small>
                          </span>
                          <span className="dc-source-sync-actions">
                            {statusTag(
                              sync.status,
                              sync.status === "partial" && sync.readiness
                                ? i18n.t("dataConnection.syncReadiness.runnablePartial")
                                : i18n.status(sync.status)
                            )}
                            {!streaming ? (
                              <Button
                                disabled={syncRunPending || !isRunnableSync(sync, source)}
                                icon="play"
                                loading={syncIsRunning}
                                onClick={() => void runSyncAndReloadMirrorEvidence(sync, syncRunOptions)}
                                small
                                text={syncIsRunning ? i18n.t("dataConnection.runningOneSync") : i18n.t("dataConnection.runSyncNow")}
                              />
                            ) : null}
                          </span>
                        </div>
                        {syncReadinessSummary ? (
                          <div className="dc-source-sync-readiness" role="note">
                            <Icon icon="info-sign" />
                            <span>
                              <strong>{i18n.t(sync.status === "blocked"
                                ? "dataConnection.blockers"
                                : "dataConnection.syncReadiness.partialReason")}</strong>
                              <small>{syncReadinessSummary}</small>
                            </span>
                          </div>
                        ) : null}
                        {syncIsRunning ? (
                          <div className="dc-source-sync-progress" data-sync-stage={syncProgress.stage} role="status">
                            <div
                              aria-label={`${syncProgressLabel} - ${syncProgressStep}`}
                              className="dc-source-sync-progress-meter"
                              role="progressbar"
                            >
                              <ProgressBar
                                animate
                                aria-hidden="true"
                                intent="primary"
                                stripes
                              />
                            </div>
                            <span>
                              <strong>{syncProgressLabel}</strong>
                              <small>{syncProgressStep}</small>
                            </span>
                          </div>
                        ) : latestSyncOperation ? (
                          <div className={`dc-source-sync-result ${latestSyncOperation.status}`} role="status">
                            <Icon icon={latestSyncOperation.status === "blocked" ? "error" : latestSyncOperation.status === "completed" ? "tick-circle" : "time"} />
                            <span>
                              <Tag intent={operationStatusIntent(latestSyncOperation.status)} minimal>
                                {operationStatusLabel(latestSyncOperation.status, i18n)}
                              </Tag>
                              <small>{dataConnectionText(i18n, latestSyncOperation.detail)} · {latestSyncOperation.createdAt}</small>
                            </span>
                          </div>
                        ) : null}
                        {checkpointSummary ? (
                          <dl className={sqlOutput ? "dc-source-sync-checkpoint with-output" : "dc-source-sync-checkpoint"}>
                            {sqlOutput ? (
                              <div>
                                <dt>{i18n.t("dataConnection.outputProject")}</dt>
                                <dd title={outputProjectTitle}>{outputProjectLabel}</dd>
                              </div>
                            ) : null}
                            {sqlOutput ? (
                              <div>
                                <dt>{i18n.t("dataConnection.outputDataset")}</dt>
                                <dd data-resource-id={sqlOutput.datasetId} title={sqlOutput.datasetId}>
                                  {outputDatasetLabel ?? i18n.t("common.notAvailable")}
                                </dd>
                              </div>
                            ) : (
                              <div>
                                <dt>{i18n.t("dataConnection.targetDatasets")}</dt>
                                <dd title={checkpointSummary.targetDatasets.join(", ")}>
                                  {targetDatasetLabel ?? i18n.t("common.notAvailable")}
                                </dd>
                              </div>
                            )}
                            <div>
                              <dt>{i18n.t("dataConnection.lastSuccessfulMirrorTransaction")}</dt>
                              <dd>{sourceMirrorModesText(i18n, checkpointSummary.modes) || i18n.t("common.notReported")}</dd>
                            </div>
                            {nextRunTransactionType ? (
                              <div>
                                <dt>{i18n.t("dataConnection.nextRunTransactionType")}</dt>
                                <dd>{connectorTransactionTypeText(i18n, source.kind, nextRunTransactionType)}</dd>
                              </div>
                            ) : null}
                            <div>
                              <dt>{i18n.t("dataConnection.checkpointCursor")}</dt>
                              <dd title={checkpointSummary.cursor}>{checkpointSummary.cursor ?? i18n.t("common.notAvailable")}</dd>
                            </div>
                            {nextRunTransactionType && nextRunTransactionType !== "snapshot" ? (
                              <div>
                                <dt>{i18n.t("dataConnection.nextIncrementalRun")}</dt>
                                <dd>{formatConnectionDate(checkpointSummary.nextRunAt, i18n.locale) || i18n.t("common.notReported")}</dd>
                              </div>
                            ) : null}
                            <div>
                              <dt>{i18n.t("dataConnection.checkpointStatus")}</dt>
                              <dd>{checkpointSummary.statuses.map((status) => i18n.status(status)).join(", ") || i18n.t("common.notReported")}</dd>
                            </div>
                          </dl>
                        ) : sync.status !== "blocked" && !streaming ? (
                          <small className="dc-source-sync-checkpoint-note">
                            {virtualCheckpointsLoading
                              ? i18n.status("loading")
                              : virtualCheckpointsFailed
                                ? i18n.t("dataConnection.checkpointsUnavailable")
                                : i18n.t("dataConnection.noCheckpointForSync")}
                          </small>
                        ) : null}
                      </div>
                      {sqlOutput ? (
                        <div className="dc-source-sync-output">
                          <div className="dc-source-sync-output-header">
                            <span className="dc-source-sync-output-title">
                              <Icon icon="database" />
                              <strong>{i18n.t("dataConnection.mirroredOutput")}</strong>
                              <small>
                                {syncSqlOutputRowsText(i18n, sqlOutput, {
                                  failed: virtualRowsFailed,
                                  loading: virtualRowsLoading
                                })}
                              </small>
                            </span>
                            <Button
                              icon="database"
                              onClick={() => onOpenSqlStudio(sqlOutput.tableIds[0])}
                              small
                              text={i18n.t("sqlStudio.openInStudio")}
                            />
                          </div>
                          <div className="dc-source-sync-output-main">
                            <dl>
                              {sqlOutput.objectTypeId ? (
                                <div>
                                  <dt>{i18n.t("dataConnection.objectType")}</dt>
                                  <dd title={sqlOutput.objectTypeId}>{sqlOutput.objectTypeId}</dd>
                                </div>
                              ) : null}
                              <div className="dc-source-sync-output-sql">
                                <dt>{i18n.t("dataConnection.sqlTable")}</dt>
                                <dd title={sqlOutput.tableIds.join(", ")}>{tableIdSummary(sqlOutput.tableIds)}</dd>
                              </div>
                            </dl>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        {showOperationFeedback ? (
          <section className="dc-source-page-card dc-source-sync-operation-card">
            <OperationFeed operations={operationLog} onClear={onClearOperations} />
          </section>
        ) : null}
      </div>
    );
  }

  function renderVirtualTables() {
    return (
      <SourceLiveVirtualTables
        checkpointFailed={virtualCheckpointsFailed}
        checkpoints={currentVirtualCheckpoints}
        currentMirrorModes={currentConnectorMirrorModes(source.kind, sourceDetail.syncs)}
        failed={virtualRowsFailed}
        i18n={i18n}
        loading={virtualRowsLoading}
        onRefresh={reloadMirrorEvidence}
        outputProjectLabel={outputProjectLabel}
        outputProjectTitle={outputProjectTitle}
        rows={currentVirtualRows}
        onDecideSchemaReview={decideVirtualSchemaReview}
        onOpenSqlTable={onOpenSqlStudio}
        schemaReviews={currentVirtualSchemaReviews}
        schemaReviewDecisionPendingIds={virtualSchemaReviewDecisionPendingIds}
        schemaReviewsFailed={virtualSchemaReviewsFailed}
        schemaReviewsLoading={virtualSchemaReviewsLoading}
        totalActiveRows={!virtualRowsLoading && !virtualRowsFailed ? virtualRowsSummary?.active : undefined}
        scopeLabels={virtualTableScope.labels}
        targetObjectTypeIds={virtualTableScope.targetObjectTypeIds}
      />
    );
  }

  function renderSourceExploreBlocked() {
    return (
      <EmptyState
        action={<Button icon="properties" onClick={() => onSourceDetailTabChange("connectionSettings")} text={i18n.t("dataConnection.viewConnectionSettings")} />}
        description={sourceExploreBlocker ?? i18n.t("dataConnection.sourceExplorerUnavailable")}
        icon="error"
        title={i18n.t("dataConnection.sourceExplorerUnavailable")}
      />
    );
  }

  function renderExploreSource({ compact = false }: { compact?: boolean } = {}) {
    return (
      <SourceLiveExploreSource
        compact={compact}
        i18n={i18n}
        onOpenPlanner={onOpenPlanner}
        onPlanWriteBack={onPlanWriteBack}
        onPreviewResource={previewExploreResource}
        onSaveResource={saveDiscoveredSource}
        previewResource={previewResource}
        previewResourceId={previewResourceId}
        resourceFilter={resourceFilter}
        resourceDiscoveryFailed={resourceDiscoveryFailed}
        resourceDiscoveryLoading={resourceDiscoveryLoading}
        resourcePreview={resourcePreview}
        resourcePreviewFailed={resourcePreviewFailed}
        resourcePreviewLoading={resourcePreviewLoading}
        saveResourceDisabled={!projectId}
        saveResourceFailedIds={saveResourceFailedIds}
        savedResourceIds={savedResourceIds}
        selectedResourceIds={selectedResourceIds}
        selectedResources={selectedResources}
        selectedSyncContracts={selectedSyncContracts}
        selectedSyncRunSummary={selectedSyncRunSummary}
        setResourceFilter={setResourceFilter}
        setSyncPaneOpen={setSyncPaneOpen}
        savingResourceIds={savingResourceIds}
        sourceRoot={sourceRoot}
        syncCreationRunning={syncCreationRunning}
        syncPaneOpen={syncPaneOpen}
        syncPaneResources={syncPaneResources}
        syncRunFailed={selectedSyncRunFailed}
        runSelectedResourceSyncs={runSelectedResourceSyncs}
        toggleResource={toggleResource}
        visibleResources={visibleResources}
        writebackAvailable={source.kind === "codebeamer_rest" || source.kind === "codebeamer-rest"}
      />
    );
  }

  function renderSourceMirrorRunHistory() {
    const summary = sourceMirrorRuns?.summary;
    const runs = sourceMirrorRuns?.items ?? [];
    const upToDateRuns = runs.filter(sourceMirrorRunIsUpToDate).length;
    const succeededRuns = runs.filter((run) => run.status === "completed" && !sourceMirrorRunIsUpToDate(run)).length;
    return (
      <section className="dc-source-mirror-run-history" aria-label={i18n.t("dataConnection.sourceMirrorRunHistory")}>
        <header className="dc-source-mirror-run-history-heading">
          <div>
            <Icon icon="history" />
            <span>
              <strong>{i18n.t("dataConnection.sourceMirrorRunHistory")}</strong>
              <small>{i18n.t("dataConnection.sourceMirrorRunHistoryDescription")}</small>
            </span>
          </div>
          <Button
            icon="refresh"
            minimal
            small
            loading={sourceMirrorRunsLoading}
            onClick={() => { void reloadSourceMirrorRuns(); }}
            title={i18n.t("dataConnection.refreshSourceMirrorRunHistory")}
          />
        </header>
        {summary ? (
          <div className="dc-source-mirror-run-summary">
            <Tag minimal>{i18n.t("dataConnection.sourceMirrorRunTotal", { count: i18n.number(summary.total) })}</Tag>
            <Tag minimal intent="success">{i18n.t("dataConnection.sourceMirrorRunSucceeded", { count: i18n.number(succeededRuns) })}</Tag>
            <Tag minimal>{i18n.t("dataConnection.sourceMirrorRunUpToDate", { count: i18n.number(upToDateRuns) })}</Tag>
            <Tag minimal intent={summary.failed > 0 ? "danger" : undefined}>{i18n.t("dataConnection.sourceMirrorRunFailed", { count: i18n.number(summary.failed) })}</Tag>
            {summary.latestFinishedAt ? (
              <small>{i18n.t("dataConnection.sourceMirrorRunLatest", { time: formatConnectionDate(summary.latestFinishedAt, i18n.locale) })}</small>
            ) : null}
          </div>
        ) : null}
        {sourceMirrorRunsLoading && !sourceMirrorRuns ? (
          <div className="dc-source-mirror-run-history-state" role="status">{i18n.t("dataConnection.sourceMirrorRunHistoryLoading")}</div>
        ) : sourceMirrorRunsFailed ? (
          <div className="dc-source-mirror-run-history-state error" role="alert">{i18n.t("dataConnection.sourceMirrorRunHistoryUnavailable")}</div>
        ) : !runs.length ? (
          <div className="dc-source-mirror-run-history-state">{i18n.t("dataConnection.sourceMirrorRunHistoryEmpty")}</div>
        ) : (
          <div className="dc-source-mirror-run-list">
            {runs.map((run) => {
              const datasetLabel = sourceMirrorRunDatasetLabel(run, sourceDetail.syncs);
              const changeSummary = [
                run.changesInserted !== undefined ? i18n.t("dataConnection.sourceMirrorRunInserted", { count: i18n.number(run.changesInserted) }) : null,
                run.changesUpdated !== undefined ? i18n.t("dataConnection.sourceMirrorRunUpdated", { count: i18n.number(run.changesUpdated) }) : null,
                run.changesDeleted !== undefined ? i18n.t("dataConnection.sourceMirrorRunDeleted", { count: i18n.number(run.changesDeleted) }) : null
              ].filter((value): value is string => Boolean(value)).join(" · ");
              const diagnostic = run.errorMessage ?? run.diagnostics[0];
              return (
                <article className="dc-source-mirror-run-row" key={run.runId}>
                  <div className="dc-source-mirror-run-row-heading">
                    <span>
                      <Tag minimal intent={sourceMirrorRunStatusIntent(run)}>{sourceMirrorRunStatusText(i18n, run)}</Tag>
                      <code title={run.runId}>{run.runId}</code>
                    </span>
                    <time dateTime={run.startedAt}>{formatConnectionDate(run.startedAt, i18n.locale)}</time>
                  </div>
                  <dl className="dc-source-mirror-run-facts">
                    <div>
                      <dt>{i18n.t("dataConnection.mirrorMode")}</dt>
                      <dd>{sourceMirrorModesText(i18n, [run.mode])}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("dataConnection.sourceMirrorRunRows")}</dt>
                      <dd>{run.rowsMirrored === undefined ? i18n.t("common.notAvailable") : i18n.number(run.rowsMirrored)}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("dataConnection.sourceMirrorRunBytes")}</dt>
                      <dd>{run.bytesMirrored === undefined ? i18n.t("common.notAvailable") : formatExploreSize(run.bytesMirrored)}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("dataConnection.sourceMirrorRunTarget")}</dt>
                      <dd title={run.targetDatasetId ?? run.targetObjectTypeId}>{datasetLabel ?? i18n.t("common.notAvailable")}</dd>
                    </div>
                  </dl>
                  {changeSummary ? <small className="dc-source-mirror-run-changes">{changeSummary}</small> : null}
                  {run.finishedAt ? <small className="dc-source-mirror-run-finished">{i18n.t("dataConnection.sourceMirrorRunFinished", { time: formatConnectionDate(run.finishedAt, i18n.locale) })}</small> : null}
                  {diagnostic ? <p className="dc-source-mirror-run-error">{diagnostic}</p> : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  function renderLogs() {
    const windchillSource = source.system.toLowerCase().includes("windchill") || source.id.includes("windchill");
    const writebackReviewAvailable = windchillSource || sourceSupportsGovernedWriteback(sourceType);
    return (
      <div className={`dc-source-page-content padded dc-source-logs-grid${writebackReviewAvailable ? "" : " logs-only"}`}>
        {windchillSource ? (
          <GovernedWriteProposalReview projectId={projectId} />
        ) : writebackReviewAvailable ? (
          <DataConnectionWriteBackProposalQueue
            i18n={i18n}
            loading={writeBackProposalLoading}
            pendingIds={writeBackProposalPendingIds}
            proposals={writeBackProposals}
            summary={writeBackProposalSummary}
            onApprove={onApproveWriteBackProposal}
            onDrain={onDrainWriteBackProposals}
            onDrainWorker={onDrainWriteBackProjectionWorker}
            onExecute={onExecuteWriteBackProposal}
            onReconcile={onReconcileWriteBackProposal}
            onRefresh={onRefreshWriteBackProposals}
            onReject={onRejectWriteBackProposal}
          />
        ) : null}
        {renderSourceMirrorRunHistory()}
        <OperationFeed operations={operationLog} onClear={onClearOperations} />
      </div>
    );
  }

  return (
    <main className="dc-source-page">
      <Alert
        cancelButtonText={i18n.t("dataConnection.deleteSourceCancel")}
        confirmButtonText={i18n.t("dataConnection.deleteSourceConfirm")}
        icon="trash"
        intent="danger"
        isOpen={deleteSourceDialogOpen}
        loading={deleteSourcePending}
        onCancel={() => {
          if (!deleteSourcePending) setDeleteSourceDialogOpen(false);
        }}
        onConfirm={deleteSourceResource}
      >
        <p>{i18n.t("dataConnection.deleteSourceDialogBody", { name: dataConnectionText(i18n, sourceIdentitySource.name) })}</p>
      </Alert>
      {renderSyncToast()}
      {renderSourceHeader()}
      {renderSourceIdentityPanel()}
      {renderSourceTabs()}
      {sourceDetailTab === "overview" ? renderOverview() : null}
      {sourceDetailTab === "connectionSettings" ? renderConnectionSettings() : null}
      {sourceDetailTab === "editSyncs" ? renderEditSyncs() : null}
      {sourceDetailTab === "virtualTables" ? renderVirtualTables() : null}
      {sourceDetailTab === "exploreSource" ? (
        sourceExploreBlocker
          ? renderSourceExploreBlocked()
          : renderExploreSource()
      ) : null}
      {sourceDetailTab === "logs" ? renderLogs() : null}
    </main>
  );
}

export function sourceDeleteCleanupFailed(
  response: Pick<Awaited<ReturnType<typeof deleteDataConnectionSourceResource>>, "dataConnectionCleanup">
): boolean {
  return response.dataConnectionCleanup.credential === "failed"
    || response.dataConnectionCleanup.syncConfigurations === "failed";
}

function syncRunOptionsFromCheckpoint(
  sync: Sync,
  checkpointSummary: ReturnType<typeof sourceLiveSyncCheckpointSummary>
): SourceLiveRunSyncOptions | undefined {
  if (!checkpointSummary) return undefined;
  const transactionType = syncRunTransactionType(sync, checkpointSummary);
  return {
    ...(transactionType ? { transactionType } : {}),
    ...(checkpointSummary.targetObjectTypeIds.length ? { objectRefs: checkpointSummary.targetObjectTypeIds } : {})
  };
}

function syncRunTransactionType(
  sync: Sync,
  checkpointSummary: ReturnType<typeof sourceLiveSyncCheckpointSummary>
): DataConnectionSyncTransactionType | undefined {
  if (sync.transactionType) return sync.transactionType;
  const modes = checkpointSummary?.modes ?? [];
  if (modes.some((mode) => mode === "append" || mode === "incremental" || mode === "cdc")) return "append";
  if (modes.includes("update")) return "update";
  if (modes.includes("snapshot")) return "snapshot";
  return undefined;
}

export function currentConnectorMirrorModes(
  sourceKind: string,
  syncs: Sync[]
): DataConnectionSourceMirrorCheckpointRecord["mode"][] {
  const normalizedKind = sourceKind.trim().toLowerCase();
  if (!normalizedKind.includes("postgres") && !normalizedKind.includes("windchill")) return [];
  const appendReady = syncs.some((sync) =>
    sync.transactionType === "append"
    && sync.status !== "blocked"
    && sync.blockers.length === 0
  );
  if (!appendReady) return ["snapshot"];
  return normalizedKind.includes("postgres") ? ["snapshot", "cdc"] : ["snapshot", "incremental"];
}
