import type {
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceOnboardRequest,
  PipelineEventReplaySourceOnboardResponse,
  PipelineEventReplaySourceRegistration,
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleMutationResponse,
  PipelineBuildSchedulesResponse,
  PipelineBuildSettings,
  PipelineDeploymentRecord,
  PipelineDeploymentScope,
  PipelineProjectBinding,
  PipelineProjectResourceSummary,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceSaveRequest,
  PipelineWorkspaceState,
  PipelineResourceType
} from "#shared/pipeline";
import { pipelineOutputCapabilities } from "../outputs/output_capabilities.js";
import {
  normalizePipelineParameters,
  pipelineWorkspaceParameterIssues
} from "#shared/pipeline_parameters";
import {
  normalizePipelineCustomFunctions,
  pipelineCustomFunctionIssues
} from "#shared/pipeline_custom_functions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PipelineDeploymentExecution } from "../deployment/deployment.js";
import {
  type PipelineVersionControlStorageContext,
  persistPipelineVersionControlResourceUpdate,
  pipelineVersionControlMetadataAfterBranchDeploy,
  pipelineVersionControlMetadataAfterMainSave,
  resolvePipelineVersionControlState
} from "../versioning/version_control.js";
import {
  evaluatePipelineEventReplaySourceContract,
  pipelineEventReplayContractDigest,
  pipelineEventReplayDeclarationDigest,
  preserveRegisteredEventReplaySources,
  registerPipelineEventReplaySource
} from "../scheduling/event_replay_source_contract.js";
import {
  PIPELINE_BUILD_SCHEDULES_METADATA_KEY,
  pipelineBuildScheduleTargetsFromDeployment,
  mutatePipelineBuildSchedules,
  pipelineBuildSchedulesFromUnknown
} from "../scheduling/schedules.js";
  import {
    pipelineOutputDatasetResourceId,
    persistPipelineCheckpointOutputDataArtifacts,
  persistPipelineOutputDatasetArtifacts
} from "../outputs/output_dataset_persistence.js";
import { pipelineWorkspaceAfterDatasetClaims } from "../outputs/output_dataset_claim_state.js";
import {
  applyPipelineOutputContracts,
  normalizePipelineDatasetOutputSettings
} from "../outputs/output_contract.js";
import { applyPipelineOutputArtifactExpectations } from "../outputs/output_expectations.js";
import { validatePipelineObjectTypeOutputs } from "../outputs/object_type_output.js";
import { validatePipelineLinkTypeOutputs } from "../outputs/link_type_output.js";
import {
  preparePipelineOntologyOutputs,
  publishPipelineOntologyOutputs
} from "../outputs/ontology_output_publication.js";
import {
  publishPipelineTimeSeriesSyncOutputs,
  validatePipelineTimeSeriesSyncOutputs
} from "../outputs/time_series_sync_output.js";
import { validatePipelineGeotemporalSeriesOutputs } from "../outputs/geotemporal_series_output.js";
import { publishPipelineGeotemporalSeriesOutputs } from "../outputs/geotemporal_series_publisher.js";
import { publishPipelineMediaSetOutputs, validatePipelineMediaSetOutputs } from "../outputs/media_set_output.js";
import { publishPipelineVirtualTableOutputs } from "../outputs/virtual_table_s3_output.js";

export { persistPipelineCheckpointOutputDataArtifacts } from "../outputs/output_dataset_persistence.js";

const PIPELINE_WORKSPACE_METADATA_KEY = "pipelineWorkspace";
const PIPELINE_DEPLOYMENT_METADATA_KEY = "pipelineDeployment";
const DATA_PIPELINE_RESOURCE_TYPE: PipelineResourceType = "data-pipeline";
const PIPELINE_BATCH_COMPUTE_PROFILES = new Set([
  "extra_small",
  "small",
  "medium",
  "large",
  "extra_large"
]);

type PipelineRouteError = Error & { status?: number };

function routeError(message: string, status: number): PipelineRouteError {
  const error = new Error(message) as PipelineRouteError;
  error.status = status;
  return error;
}

function nowIso(): string {
  return new Date().toISOString();
}

function requireVerifiedActor(actor: unknown, action: string): string {
  if (typeof actor !== "string" || !actor.trim()) {
    throw routeError(`pipeline ${action} requires verified actor`, 401);
  }
  return actor.trim();
}

function requirePipelineResourceScope(filters: PlatformProjectContextFilters): PipelineProjectBinding {
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
    throw routeError("pipeline workspace access requires projectId, resourceId, and resourceType data-pipeline", 400);
  }
  return {
    projectId: filters.projectId,
    resourceId: filters.resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resourceSummary(resource: PlatformProjectResourceRecord): PipelineProjectResourceSummary {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    name: resource.name,
    status: resource.status,
    updatedAt: resource.updatedAt
  };
}

function deploymentFromUnknown(value: unknown): PipelineDeploymentRecord | undefined {
  if (!isRecord(value)) return undefined;
  const status = typeof value.status === "string" && ["idle", "running", "succeeded", "dirty"].includes(value.status)
    ? value.status as PipelineDeploymentRecord["status"]
    : undefined;
  if (!status) return undefined;
  const scope = deploymentScopeFromUnknown(value.scope);
  const artifacts = Array.isArray(value.artifacts)
    ? value.artifacts as PipelineDeploymentRecord["artifacts"]
    : undefined;
  return {
    status,
    ...(typeof value.branchName === "string" && value.branchName.trim()
      ? { branchName: value.branchName.trim() }
      : {}),
    ...(typeof value.dataBranchName === "string" && value.dataBranchName.trim()
      ? { dataBranchName: value.dataBranchName.trim() }
      : {}),
    ...(Array.isArray(value.fallbackDataBranchNames)
      ? {
          fallbackDataBranchNames: [...new Set(
            value.fallbackDataBranchNames
              .filter((branchName): branchName is string => typeof branchName === "string")
              .map((branchName) => branchName.trim())
              .filter(Boolean)
          )]
        }
      : {}),
    ...(Array.isArray(value.fallbackBranchNames)
      ? {
          fallbackBranchNames: [...new Set(
            value.fallbackBranchNames
              .filter((branchName): branchName is string => typeof branchName === "string")
              .map((branchName) => branchName.trim())
              .filter(Boolean)
          )]
        }
      : {}),
    ...(typeof value.deployedAt === "string" ? { deployedAt: value.deployedAt } : {}),
    ...(typeof value.startedAt === "string" ? { startedAt: value.startedAt } : {}),
    ...(typeof value.durationMs === "number" && Number.isFinite(value.durationMs)
      ? { durationMs: Math.max(0, value.durationMs) }
      : {}),
    ...(typeof value.deployedBy === "string" ? { deployedBy: value.deployedBy } : {}),
    ...(scope ? { scope } : {}),
    ...(typeof value.executionId === "string" ? { executionId: value.executionId } : {}),
    ...(artifacts ? { artifacts } : {}),
    ...(Array.isArray(value.ontologyLinkPublications)
      ? { ontologyLinkPublications: value.ontologyLinkPublications as PipelineDeploymentRecord["ontologyLinkPublications"] }
      : {}),
    ...(Array.isArray(value.timeSeriesSyncPublications)
      ? { timeSeriesSyncPublications: value.timeSeriesSyncPublications as PipelineDeploymentRecord["timeSeriesSyncPublications"] }
      : {}),
    ...(Array.isArray(value.geotemporalSeriesSyncPublications)
      ? { geotemporalSeriesSyncPublications: value.geotemporalSeriesSyncPublications as PipelineDeploymentRecord["geotemporalSeriesSyncPublications"] }
      : {}),
    ...(Array.isArray(value.mediaSetPublications)
      ? { mediaSetPublications: value.mediaSetPublications as PipelineDeploymentRecord["mediaSetPublications"] }
      : {}),
    ...(Array.isArray(value.virtualTablePublications)
      ? { virtualTablePublications: value.virtualTablePublications as PipelineDeploymentRecord["virtualTablePublications"] }
      : {}),
    ...(isRecord(value.buildSettings)
      ? { buildSettings: buildSettingsFromUnknown(value.buildSettings) }
      : {})
  };
}

function buildSettingsFromUnknown(value: unknown): PipelineBuildSettings {
  const candidate = isRecord(value) ? value : {};
  const defaultComputeProfile = typeof candidate.computeProfile === "string"
    && PIPELINE_BATCH_COMPUTE_PROFILES.has(candidate.computeProfile)
    ? candidate.computeProfile as PipelineBuildSettings["computeProfile"]
    : "medium";
  const jobGroups = Array.isArray(candidate.jobGroups)
    ? candidate.jobGroups.flatMap((group) => {
        if (!isRecord(group) || typeof group.id !== "string" || !group.id.trim()
          || typeof group.name !== "string" || !group.name.trim()) {
          return [];
        }
        const outputIds = stringArrayFromUnknown(group.outputIds)
          .map((outputId) => outputId.trim())
          .filter(Boolean);
        const computeProfile = typeof group.computeProfile === "string"
          && PIPELINE_BATCH_COMPUTE_PROFILES.has(group.computeProfile)
          ? group.computeProfile as PipelineBuildSettings["computeProfile"]
          : defaultComputeProfile;
        return [{
          id: group.id.trim(),
          name: group.name.trim(),
          outputIds: [...new Set(outputIds)],
          computeProfile
        }];
      })
    : [];
  return {
    mode: "batch",
    computeProfile: defaultComputeProfile,
    profileManagement: candidate.profileManagement === "managed" ? "managed" : "fixed",
    nativeAcceleration: candidate.nativeAcceleration === true,
    ...(jobGroups.length ? { jobGroups } : {})
  };
}

function stringArrayFromUnknown(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function deploymentScopeFromUnknown(value: unknown): PipelineDeploymentScope | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode !== "allOutputs" && value.mode !== "selectedOutputs") return undefined;
  const joinIds = stringArrayFromUnknown(value.joinIds);
  const outputIds = stringArrayFromUnknown(value.outputIds);
  const syncIds = stringArrayFromUnknown(value.syncIds);
  const jobGroups = Array.isArray(value.jobGroups)
    ? value.jobGroups.flatMap((group) => {
        if (!isRecord(group) || typeof group.id !== "string" || !group.id.trim()
          || typeof group.name !== "string" || !group.name.trim()) {
          return [];
        }
        const computeProfile = typeof group.computeProfile === "string"
          && PIPELINE_BATCH_COMPUTE_PROFILES.has(group.computeProfile)
          ? group.computeProfile as PipelineBuildSettings["computeProfile"]
          : "medium";
        return [{
          id: group.id.trim(),
          name: group.name.trim(),
          outputIds: [...new Set(stringArrayFromUnknown(group.outputIds)
            .map((outputId) => outputId.trim())
            .filter(Boolean))],
          computeProfile
        }];
      })
    : [];
  return {
    mode: value.mode,
    ...(jobGroups.length ? { jobGroups } : {}),
    joinCount: joinIds.length,
    joinIds,
    outputCount: outputIds.length,
    outputIds,
    syncCount: syncIds.length,
    syncIds
  };
}

async function readPipelineResource(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  accessOptions: PlatformProjectAccessOptions = {}
): Promise<PlatformProjectResourceRecord> {
  if (!projects.getResource) {
    throw routeError("pipeline resource lookup service is unavailable", 503);
  }
  const resource = await readPipelineResourceById(projects, binding, accessOptions);
  if (!resource || resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
    throw routeError("pipeline resource not found in requested project scope", 404);
  }
  return resource;
}

async function readPipelineResourceById(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  accessOptions: PlatformProjectAccessOptions = {}
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(binding.projectId, binding.resourceId, accessOptions)).resource;
  } catch (error) {
    if (routeStatus(error) === 404) return null;
    throw error;
  }
}

function projectAccessOptions(filters: PlatformProjectContextFilters): PlatformProjectAccessOptions {
  const access = filters as PlatformProjectContextFilters & PlatformProjectAccessOptions;
  return {
    ...(access.actor ? { actor: access.actor } : {}),
    ...(access.actorGroups?.length ? { actorGroups: access.actorGroups } : {}),
    ...(access.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access.spaceId ? { spaceId: access.spaceId } : {}),
    ...propagatedProjectAccessElevation(access)
  };
}

function routeStatus(error: unknown): number | null {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : null;
  return typeof status === "number" ? status : null;
}

function bindingForResource(resource: PlatformProjectResourceRecord): PipelineProjectBinding {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    resourceName: resource.name
  };
}

function emptyWorkspace(resource: PlatformProjectResourceRecord): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: bindingForResource(resource),
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: [],
    customFunctions: []
  };
}

function dataConnectionInputsFromUnknown(
  value: unknown
): NonNullable<PipelineWorkspaceState["dataConnectionInputs"]> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isRecord(candidate) || typeof candidate.sourceId !== "string" || !candidate.sourceId.trim()) {
      return [];
    }
    const syncIds = Array.isArray(candidate.syncIds)
      ? [...new Set(candidate.syncIds.filter((syncId): syncId is string =>
        typeof syncId === "string" && Boolean(syncId.trim())).map((syncId) => syncId.trim()))]
      : [];
    return [{
      sourceId: candidate.sourceId.trim(),
      syncIds
    }];
  });
}

function workspaceFromMetadata(resource: PlatformProjectResourceRecord): PipelineWorkspaceState {
  const workspace = resource.metadata?.[PIPELINE_WORKSPACE_METADATA_KEY];
  if (!isRecord(workspace) || workspace.version !== 1) return emptyWorkspace(resource);
  return {
    ...emptyWorkspace(resource),
    ...workspace,
    version: 1,
    projectBinding: bindingForResource(resource),
    dataConnectionInputs: dataConnectionInputsFromUnknown(workspace.dataConnectionInputs),
    layout: isRecord(workspace.layout) ? workspace.layout : {},
    localUploads: Array.isArray(workspace.localUploads) ? workspace.localUploads as PipelineWorkspaceState["localUploads"] : [],
    localTransforms: Array.isArray(workspace.localTransforms) ? workspace.localTransforms as PipelineWorkspaceState["localTransforms"] : [],
    localJoins: Array.isArray(workspace.localJoins) ? workspace.localJoins as PipelineWorkspaceState["localJoins"] : [],
    localUnions: Array.isArray(workspace.localUnions) ? workspace.localUnions as PipelineWorkspaceState["localUnions"] : [],
    localOutputs: Array.isArray(workspace.localOutputs) ? workspace.localOutputs as PipelineWorkspaceState["localOutputs"] : [],
    ontologyLinkOutputs: Array.isArray(workspace.ontologyLinkOutputs)
      ? workspace.ontologyLinkOutputs as PipelineWorkspaceState["ontologyLinkOutputs"]
      : [],
    timeSeriesSyncOutputs: Array.isArray(workspace.timeSeriesSyncOutputs)
      ? workspace.timeSeriesSyncOutputs as PipelineWorkspaceState["timeSeriesSyncOutputs"]
      : [],
    geotemporalSeriesSyncOutputs: Array.isArray(workspace.geotemporalSeriesSyncOutputs)
      ? workspace.geotemporalSeriesSyncOutputs as PipelineWorkspaceState["geotemporalSeriesSyncOutputs"]
      : [],
    datasetOutputSettings: normalizePipelineDatasetOutputSettings(workspace.datasetOutputSettings),
    parameters: normalizePipelineParameters(workspace.parameters),
    customFunctions: normalizePipelineCustomFunctions(workspace.customFunctions),
    buildSettings: buildSettingsFromUnknown(workspace.buildSettings),
    deployment: deploymentFromUnknown(workspace.deployment)
  };
}

function workspacePersisted(resource: PlatformProjectResourceRecord): boolean {
  const workspace = resource.metadata?.[PIPELINE_WORKSPACE_METADATA_KEY];
  return isRecord(workspace) && workspace.version === 1;
}

export function validatePipelineWorkspaceResourceVersion(
  persisted: boolean,
  currentUpdatedAt: string,
  expectedUpdatedAt: string | undefined
): void {
  if (!persisted) return;
  if (!expectedUpdatedAt || expectedUpdatedAt !== currentUpdatedAt) {
    throw routeError(
      "pipeline workspace changed since it was loaded; reload before saving",
      409
    );
  }
}

function scopedWorkspace(resource: PlatformProjectResourceRecord, workspace: PipelineWorkspaceState): PipelineWorkspaceState {
  return {
    ...workspace,
    version: 1,
    projectBinding: bindingForResource(resource),
    datasetOutputSettings: normalizePipelineDatasetOutputSettings(workspace.datasetOutputSettings),
    parameters: normalizePipelineParameters(workspace.parameters),
    customFunctions: normalizePipelineCustomFunctions(workspace.customFunctions),
    buildSettings: buildSettingsFromUnknown(workspace.buildSettings)
  };
}

export function validatePipelineParameterDefinitions(workspace: PipelineWorkspaceState): void {
  const issue = pipelineWorkspaceParameterIssues(workspace).find((candidate) =>
    candidate.code === "invalid_definition"
    || candidate.code === "duplicate_id"
    || candidate.code === "duplicate_name");
  if (issue) throw routeError(issue.message, 422);
  const customFunctionIssue = pipelineCustomFunctionIssues(workspace).find((candidate) =>
    candidate.code === "invalid_definition"
    || candidate.code === "duplicate_id"
    || candidate.code === "duplicate_name"
    || candidate.code === "duplicate_argument");
  if (customFunctionIssue) throw routeError(customFunctionIssue.message, 422);
}

export function validatePipelineParameterDeployment(workspace: PipelineWorkspaceState): void {
  const issue = pipelineWorkspaceParameterIssues(workspace)[0];
  if (issue) throw routeError(issue.message, 422);
  const customFunctionIssue = pipelineCustomFunctionIssues(workspace)[0];
  if (customFunctionIssue) throw routeError(customFunctionIssue.message, 422);
}

export function validatePipelineOutputGovernance(
  workspace: PipelineWorkspaceState,
  nowMs: number = Date.now(),
  outputIds?: ReadonlySet<string>
): void {
  for (const output of workspace.localOutputs) {
    if (outputIds && !outputIds.has(output.id)) continue;
    const governance = output.governance;
    if (!governance) continue;
    if (governance.requiredForDeploy && output.preview.rowCount < 1) {
      throw routeError(`pipeline output ${output.targetName} is required but contains no materialized rows`, 422);
    }
    if (governance.dataClass === "synthetic") {
      throw routeError(`pipeline output ${output.targetName} is synthetic and cannot be deployed as a governed production output`, 422);
    }
    validatePipelineEventReplayDeclaration(output, nowMs);
    const freshness = governance.freshness;
    if (!freshness) continue;
    if (!Number.isFinite(freshness.maxAgeMinutes) || freshness.maxAgeMinutes <= 0) {
      throw routeError(`pipeline output ${output.targetName} has an invalid freshness threshold`, 422);
    }
    const timestampIndex = output.preview.columns.findIndex((column) => column.key === freshness.timestampColumnKey);
    if (timestampIndex < 0) {
      throw routeError(`pipeline output ${output.targetName} is missing freshness column ${freshness.timestampColumnKey}`, 422);
    }
    const timestamps = output.preview.rows
      .map((row) => Date.parse(row[timestampIndex] ?? ""))
      .filter((value) => Number.isFinite(value));
    if (!timestamps.length) {
      throw routeError(`pipeline output ${output.targetName} has no valid observation timestamps`, 422);
    }
    const latestTimestamp = Math.max(...timestamps);
    const ageMinutes = Math.max(0, (nowMs - latestTimestamp) / 60_000);
    if (ageMinutes > freshness.maxAgeMinutes) {
      throw routeError(
        `pipeline output ${output.targetName} is stale: latest observation is ${Math.floor(ageMinutes)} minutes old (maximum ${freshness.maxAgeMinutes})`,
        422
      );
    }
  }
}

function validatePipelineEventReplayDeclaration(
  output: PipelineWorkspaceState["localOutputs"][number],
  evaluatedAtMs: number
): void {
  const replay = output.governance?.eventReplay;
  if (!replay) return;
  if (!["append_events", "change_log"].includes(replay.mode) || !["full_object_state", "domain_event"].includes(replay.payloadMode)) {
    throw routeError(`pipeline output ${output.targetName} event replay mode or payload mode is invalid`, 422);
  }
  if (replay.sourceContract?.version !== 1 || !replay.sourceContract.retention?.retentionStartColumnKey) {
    throw routeError(`pipeline output ${output.targetName} event replay requires a versioned source contract and retention start watermark`, 422);
  }
  const columnKeys = new Set(output.preview.columns.map((column) => column.key));
  const requiredKeys = [
    replay.eventTimeColumnKey,
    replay.completenessWatermarkColumnKey,
    replay.sourceContract.retention.retentionStartColumnKey,
    ...replay.objectIdentityColumnKeys,
    ...(replay.sequenceColumnKey ? [replay.sequenceColumnKey] : []),
    ...(replay.operationColumnKey ? [replay.operationColumnKey] : [])
  ];
  if (!replay.eventTimeColumnKey.trim() || !replay.completenessWatermarkColumnKey.trim() || replay.objectIdentityColumnKeys.length < 1) {
    throw routeError(`pipeline output ${output.targetName} event replay requires event-time, completeness-watermark, and object identity columns`, 422);
  }
  const missing = requiredKeys.filter((key) => !key.trim() || !columnKeys.has(key));
  if (missing.length) {
    throw routeError(`pipeline output ${output.targetName} event replay references missing columns: ${Array.from(new Set(missing)).join(", ")}`, 422);
  }
  if (replay.mode === "change_log" && !replay.operationColumnKey) {
    throw routeError(`pipeline output ${output.targetName} change-log replay requires an operation column`, 422);
  }
  if (replay.allowedUse !== "operational_replay") {
    throw routeError(`pipeline output ${output.targetName} is not licensed for operational event replay`, 422);
  }
  const registration = output.governance?.eventReplayRegistration;
  if (!registration) {
    throw routeError(`pipeline output ${output.targetName} event replay source is not formally onboarded`, 422);
  }
  const sourceContract = evaluatePipelineEventReplaySourceContract({
    scope: {
      projectId: registration.projectId,
      resourceId: registration.resourceId,
      outputId: output.id,
      outputCreatedAt: output.createdAt
    },
    declaration: replay,
    registration,
    evaluatedAt: new Date(evaluatedAtMs).toISOString()
  });
  if (!sourceContract.onboardingValidated) {
    throw routeError(`pipeline output ${output.targetName} event replay onboarding attestation is invalid`, 422);
  }
  if (!sourceContract.licencePolicyValidated) {
    throw routeError(`pipeline output ${output.targetName} operational replay licence evidence is invalid or expired`, 422);
  }
  if (!sourceContract.retentionPolicyValidated) {
    throw routeError(`pipeline output ${output.targetName} event replay retention policy is invalid`, 422);
  }
  const eventTimeIndex = output.preview.columns.findIndex((column) => column.key === replay.eventTimeColumnKey);
  const watermarkIndex = output.preview.columns.findIndex((column) => column.key === replay.completenessWatermarkColumnKey);
  const retentionStartIndex = output.preview.columns.findIndex((column) => column.key === replay.sourceContract.retention.retentionStartColumnKey);
  const identityIndexes = replay.objectIdentityColumnKeys.map((key) => output.preview.columns.findIndex((column) => column.key === key));
  const sequenceIndex = replay.sequenceColumnKey
    ? output.preview.columns.findIndex((column) => column.key === replay.sequenceColumnKey)
    : -1;
  const operationIndex = replay.operationColumnKey
    ? output.preview.columns.findIndex((column) => column.key === replay.operationColumnKey)
    : -1;
  const orderingKeys = new Set<string>();
  const eventTimes: number[] = [];
  const watermarks: number[] = [];
  const retentionStarts: number[] = [];
  for (const row of output.preview.rows) {
    const eventTime = row[eventTimeIndex]?.trim() ?? "";
    const eventTimeMs = Date.parse(eventTime);
    if (!Number.isFinite(eventTimeMs)) {
      throw routeError(`pipeline output ${output.targetName} event replay contains an invalid event timestamp`, 422);
    }
    const watermarkMs = Date.parse(row[watermarkIndex]?.trim() ?? "");
    if (!Number.isFinite(watermarkMs)) {
      throw routeError(`pipeline output ${output.targetName} event replay contains an invalid completeness watermark`, 422);
    }
    const retentionStartMs = Date.parse(row[retentionStartIndex]?.trim() ?? "");
    if (!Number.isFinite(retentionStartMs)) {
      throw routeError(`pipeline output ${output.targetName} event replay contains an invalid retention start watermark`, 422);
    }
    eventTimes.push(eventTimeMs);
    watermarks.push(watermarkMs);
    retentionStarts.push(retentionStartMs);
    const identity = identityIndexes.map((index) => row[index]?.trim() ?? "");
    if (identity.some((value) => !value)) {
      throw routeError(`pipeline output ${output.targetName} event replay contains an incomplete object identity`, 422);
    }
    const sequence = sequenceIndex >= 0 ? row[sequenceIndex]?.trim() ?? "" : "";
    if (sequenceIndex >= 0 && !sequence) {
      throw routeError(`pipeline output ${output.targetName} event replay contains an empty ordering sequence`, 422);
    }
    const orderingKey = JSON.stringify([...identity, eventTime, sequence]);
    if (orderingKeys.has(orderingKey)) {
      throw routeError(`pipeline output ${output.targetName} event replay ordering is not deterministic`, 422);
    }
    orderingKeys.add(orderingKey);
    if (replay.mode === "change_log") {
      const operation = operationIndex >= 0 ? row[operationIndex]?.trim().toLowerCase() ?? "" : "";
      if (!["upsert", "delete"].includes(operation)) {
        throw routeError(`pipeline output ${output.targetName} change-log replay operation must be upsert or delete`, 422);
      }
    }
  }
  const effectiveCompletenessWatermark = Math.min(...watermarks);
  const effectiveRetentionStart = Math.max(...retentionStarts);
  const minimumWindowMs = replay.sourceContract.retention.minimumRetentionDays * 86_400_000;
  if (effectiveCompletenessWatermark < Math.max(...eventTimes)) {
    throw routeError(`pipeline output ${output.targetName} completeness watermark precedes an event`, 422);
  }
  if (effectiveCompletenessWatermark - effectiveRetentionStart < minimumWindowMs) {
    throw routeError(`pipeline output ${output.targetName} does not prove the declared minimum replay retention window`, 422);
  }
}

function workspaceResponse(
  resource: PlatformProjectResourceRecord,
  workspace: PipelineWorkspaceState,
  persisted: boolean
): PipelineWorkspaceResponse {
  const projectBinding = bindingForResource(resource);
  return {
    ok: true,
    kind: "pipeline_workspace",
    generatedAt: nowIso(),
    persisted,
    projectBinding,
    outputCapabilities: pipelineOutputCapabilities(resource),
    workspace: scopedWorkspace(resource, workspace),
    resource: resourceSummary(resource)
  };
}

export async function loadPipelineWorkspace(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters
): Promise<PipelineWorkspaceResponse> {
  const binding = requirePipelineResourceScope(filters);
  const resource = await readPipelineResource(projects, binding, projectAccessOptions(filters));
  return workspaceResponse(resource, workspaceFromMetadata(resource), workspacePersisted(resource));
}

export async function loadPipelineBuildSchedules(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters
): Promise<PipelineBuildSchedulesResponse> {
  const binding = requirePipelineResourceScope(filters);
  const resource = await readPipelineResource(projects, binding, projectAccessOptions(filters));
  return {
    ok: true,
    kind: "pipeline_build_schedules",
    generatedAt: nowIso(),
    projectBinding: bindingForResource(resource),
    schedules: pipelineBuildSchedulesFromUnknown(
      resource.metadata?.[PIPELINE_BUILD_SCHEDULES_METADATA_KEY]
    )
  };
}

export async function mutatePipelineBuildSchedule(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters,
  request: PipelineBuildScheduleMutationRequest,
  actorInput: string
): Promise<PipelineBuildScheduleMutationResponse> {
  const binding = requirePipelineResourceScope(filters);
  const accessOptions = projectAccessOptions(filters);
  const resource = await readPipelineResource(projects, binding, accessOptions);
  const actor = requireVerifiedActor(actorInput, "schedule mutation");
  const workspace = workspaceFromMetadata(resource);
  const current = pipelineBuildSchedulesFromUnknown(
    resource.metadata?.[PIPELINE_BUILD_SCHEDULES_METADATA_KEY]
  );
  const deployedScheduleTargets = pipelineBuildScheduleTargetsFromDeployment(workspace.deployment);
  const updatedAt = nowIso();
  const schedules = mutatePipelineBuildSchedules(current, request, {
    actor,
    outputs: deployedScheduleTargets,
    parentResourceIds: Array.from(new Set(
      [
        ...(workspace.dataConnectionInputs ?? []).flatMap((input) => [
          input.sourceId,
          ...input.syncIds
        ]),
        ...(workspace.localUploads ?? []).flatMap((upload) => [
          upload.resourceId,
          ...(upload.sourceDataset?.resourceId ? [upload.sourceDataset.resourceId] : [])
        ])
      ]
    )),
    now: updatedAt
  });
  const updated = await projects.updateResource(binding.projectId, binding.resourceId, {
    ...accessOptions,
    actor,
    metadata: {
      ...resource.metadata,
      [PIPELINE_BUILD_SCHEDULES_METADATA_KEY]: schedules,
      pipelineBuildSchedulesUpdatedAt: updatedAt,
      pipelineBuildSchedulesUpdatedBy: actor
    }
  });
  return {
    ok: true,
    kind: "pipeline_build_schedule_mutation",
    generatedAt: nowIso(),
    projectBinding: bindingForResource(updated.resource),
    schedules: pipelineBuildSchedulesFromUnknown(
      updated.resource.metadata?.[PIPELINE_BUILD_SCHEDULES_METADATA_KEY]
    )
  };
}

export async function savePipelineWorkspace(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters,
  request: PipelineWorkspaceSaveRequest,
  versionControlStorage?: PipelineVersionControlStorageContext
): Promise<PipelineWorkspaceResponse> {
  const binding = requirePipelineResourceScope(filters);
  const accessOptions = projectAccessOptions(filters);
  const resource = await readPipelineResource(projects, binding, accessOptions);
  validatePipelineWorkspaceResourceVersion(
    workspacePersisted(resource),
    resource.updatedAt,
    request.expectedResourceUpdatedAt
  );
  const savedBy = requireVerifiedActor(request.savedBy, "workspace save");
  validatePipelineParameterDefinitions(request.workspace);
  const persisted = workspaceFromMetadata(resource);
  const workspace = scopedWorkspace(resource, {
    ...request.workspace,
    dataConnectionInputs: dataConnectionInputsFromUnknown(request.workspace.dataConnectionInputs),
    localOutputs: preserveRegisteredEventReplaySources(persisted.localOutputs, request.workspace.localOutputs)
  });
  const savedAt = nowIso();
  const resolvedVersionControl = await resolvePipelineVersionControlState(
    resource,
    filters,
    versionControlStorage,
    savedBy
  );
  const versionControl = pipelineVersionControlMetadataAfterMainSave(
    resource,
    workspace,
    savedBy,
    savedAt,
    resolvedVersionControl.state
  );
  const updatedResource = await persistPipelineVersionControlResourceUpdate(
    projects,
    filters,
    resource,
    {
      ...accessOptions,
      expectedUpdatedAt: resource.updatedAt,
      status: resource.status === "archived" ? "draft" : resource.status,
      actor: savedBy,
      metadata: {
        ...resource.metadata,
        [PIPELINE_WORKSPACE_METADATA_KEY]: workspace,
        pipelineWorkspaceSavedAt: savedAt,
        pipelineWorkspaceSavedBy: savedBy,
        pipelineVersionControlUpdatedAt: savedAt,
        pipelineVersionControlUpdatedBy: savedBy
      }
    },
    versionControl,
    resolvedVersionControl.stateRevision,
    savedBy,
    savedAt,
    versionControlStorage
  );
  return workspaceResponse(updatedResource, workspaceFromMetadata(updatedResource), true);
}

export async function onboardPipelineEventReplaySource(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters,
  request: PipelineEventReplaySourceOnboardRequest,
  approval?: ControlPanelApprovalRecord
): Promise<PipelineEventReplaySourceOnboardResponse> {
  if (typeof request.outputId !== "string" || !request.outputId.trim() ||
      typeof request.expectedOutputCreatedAt !== "string" || !request.expectedOutputCreatedAt.trim() ||
      !isRecord(request.declaration)) {
    throw routeError("event replay source onboarding requires outputId, expectedOutputCreatedAt, and a declaration", 400);
  }
  const binding = requirePipelineResourceScope(filters);
  const accessOptions = projectAccessOptions(filters);
  const resource = await readPipelineResource(projects, binding, accessOptions);
  const actor = requireVerifiedActor(request.registeredBy, "event replay source onboarding");
  const workspace = workspaceFromMetadata(resource);
  const outputIndex = workspace.localOutputs.findIndex((output) => output.id === request.outputId);
  if (outputIndex < 0) throw routeError(`pipeline output ${request.outputId} was not found`, 404);
  const output = workspace.localOutputs[outputIndex]!;
  if (output.createdAt !== request.expectedOutputCreatedAt) {
    throw routeError(`pipeline output ${request.outputId} changed during event replay source onboarding`, 409);
  }
  const action = request.action ?? "onboard";
  const currentRegistration = output.governance?.eventReplayRegistration;
  const currentDeclaration = output.governance?.eventReplay;
  if (approval && currentRegistration && currentRegistration.approvalId === request.approvalId &&
      currentRegistration.lifecycleAction === action &&
      currentRegistration.contractDigest === pipelineEventReplayContractDigest({
        projectId: binding.projectId,
        resourceId: binding.resourceId,
        outputId: output.id,
        outputCreatedAt: output.createdAt
      }, request.declaration) &&
      currentDeclaration &&
      pipelineEventReplayDeclarationDigest(currentDeclaration) === pipelineEventReplayDeclarationDigest(request.declaration)) {
    return {
      ...workspaceResponse(resource, workspace, true),
      kind: "pipeline_event_replay_source_onboard",
      registration: currentRegistration,
      deploymentRequired: true
    };
  }
  validateEventReplayLifecycleTransition(action, currentDeclaration, currentRegistration, request.declaration);
  if (approval) {
    validateEventReplayLifecycleApproval({
      approval,
      approvalId: request.approvalId,
      action,
      binding,
      output,
      declaration: request.declaration,
      currentContractDigest: currentRegistration?.contractDigest
    });
  }
  const registeredAt = nowIso();
  const registration = registerPipelineEventReplaySource({
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    outputId: output.id,
    outputCreatedAt: output.createdAt
  }, request.declaration, actor, registeredAt, approval ? {
    action,
    approvalId: approval.approvalId,
    approvedAt: approval.reviewedAt!,
    approvedBy: approval.reviewedBy!,
    ...(currentRegistration ? { predecessorContractDigest: currentRegistration.contractDigest } : {})
  } : undefined);
  const registrationHistory = appendEventReplayRegistrationHistory(
    output.governance?.eventReplayRegistrationHistory,
    currentRegistration,
    registration
  );
  const onboardedOutput: PipelineWorkspaceState["localOutputs"][number] = {
    ...output,
    governance: {
      ...(output.governance ?? { dataClass: "governed" }),
      eventReplay: request.declaration,
      eventReplayRegistration: registration,
      eventReplayRegistrationHistory: registrationHistory
    }
  };
  if (action !== "revoke") {
    validatePipelineEventReplayDeclaration(onboardedOutput, Date.parse(registeredAt));
  }
  const localOutputs = [...workspace.localOutputs];
  localOutputs[outputIndex] = onboardedOutput;
  const nextWorkspace = scopedWorkspace(resource, {
    ...workspace,
    localOutputs,
    ...(workspace.deployment ? { deployment: { ...workspace.deployment, status: "dirty" } } : {}),
    layout: { ...workspace.layout, localDeploymentStatus: "dirty" }
  });
  const updated = await projects.updateResource(binding.projectId, binding.resourceId, {
    ...accessOptions,
    status: resource.status === "archived" ? "draft" : resource.status,
    actor,
    metadata: {
      ...resource.metadata,
      [PIPELINE_WORKSPACE_METADATA_KEY]: nextWorkspace,
      pipelineWorkspaceSavedAt: registeredAt,
      pipelineWorkspaceSavedBy: actor,
      pipelineEventReplaySourceLifecycleAt: registeredAt,
      pipelineEventReplaySourceLifecycleBy: actor,
      pipelineEventReplaySourceLifecycleAction: action,
      ...(approval ? { pipelineEventReplaySourceApprovalId: approval.approvalId } : {})
    }
  });
  const savedWorkspace = workspaceFromMetadata(updated.resource);
  return {
    ...workspaceResponse(updated.resource, savedWorkspace, true),
    kind: "pipeline_event_replay_source_onboard",
    registration,
    deploymentRequired: true
  };
}

export function validateEventReplayLifecycleTransition(
  action: NonNullable<PipelineEventReplaySourceOnboardRequest["action"]>,
  currentDeclaration: PipelineEventReplaySourceDeclaration | undefined,
  currentRegistration: PipelineEventReplaySourceRegistration | undefined,
  nextDeclaration: PipelineEventReplaySourceDeclaration
): void {
  const activeRegistration = Boolean(currentRegistration && currentRegistration.lifecycleStatus !== "revoked");
  if (action === "onboard" && activeRegistration) {
    throw routeError("event replay source is already onboarded; use renew or supersede", 409);
  }
  if (action !== "onboard" && !activeRegistration) {
    throw routeError(`event replay source ${action} requires an active registration`, 409);
  }
  if (action === "revoke" && currentDeclaration &&
      pipelineEventReplayDeclarationDigest(currentDeclaration) !== pipelineEventReplayDeclarationDigest(nextDeclaration)) {
    throw routeError("event replay source revocation must target the active declaration", 409);
  }
  if (action === "renew" && currentDeclaration &&
      pipelineEventReplayDeclarationDigest(renewalComparableDeclaration(currentDeclaration)) !==
        pipelineEventReplayDeclarationDigest(renewalComparableDeclaration(nextDeclaration))) {
    throw routeError("event replay source renewal may only replace licence grant evidence; use supersede for structural changes", 409);
  }
}

function renewalComparableDeclaration(
  declaration: PipelineEventReplaySourceDeclaration
): PipelineEventReplaySourceDeclaration {
  return {
    ...declaration,
    sourceContract: {
      ...declaration.sourceContract,
      licence: {
        policyId: "<renewable>",
        grantId: "<renewable>",
        validFrom: "<renewable>",
        validUntil: "<renewable>"
      }
    }
  };
}

function validateEventReplayLifecycleApproval(input: {
  approval: ControlPanelApprovalRecord;
  approvalId?: string;
  action: NonNullable<PipelineEventReplaySourceOnboardRequest["action"]>;
  binding: PipelineProjectBinding;
  output: PipelineWorkspaceState["localOutputs"][number];
  declaration: PipelineEventReplaySourceDeclaration;
  currentContractDigest?: string;
}): void {
  const payload = input.approval.payload;
  const scope = {
    projectId: input.binding.projectId,
    resourceId: input.binding.resourceId,
    outputId: input.output.id,
    outputCreatedAt: input.output.createdAt
  };
  const expectedContractDigest = pipelineEventReplayContractDigest(scope, input.declaration);
  const expectedDeclarationDigest = pipelineEventReplayDeclarationDigest(input.declaration);
  if (!input.approvalId || input.approval.approvalId !== input.approvalId ||
      input.approval.moduleId !== "pipeline-event-replay" || input.approval.status !== "approved" ||
      !input.approval.reviewedAt || !input.approval.reviewedBy ||
      !input.approval.requestedByPrincipalId || !input.approval.reviewedByPrincipalId || !payload) {
    throw routeError("event replay source lifecycle requires an approved Control Panel request", 409);
  }
  if (sameActor(input.approval.requestedByPrincipalId, input.approval.reviewedByPrincipalId)) {
    const exception = input.approval.reviewException;
    if (exception?.kind !== "platform_admin_self_approval" ||
        !sameActor(exception.actorPrincipalId, input.approval.reviewedByPrincipalId)) {
      throw routeError("event replay source self approval requires a platform administrator review exception", 409);
    }
  }
  if (payload.producer !== "pipeline" || payload.action !== input.action ||
      payload.projectId !== scope.projectId || payload.resourceId !== scope.resourceId ||
      payload.outputId !== scope.outputId || payload.outputCreatedAt !== scope.outputCreatedAt ||
      payload.declarationDigest !== expectedDeclarationDigest || payload.contractDigest !== expectedContractDigest ||
      (payload.currentContractDigest ?? undefined) !== input.currentContractDigest) {
    throw routeError("event replay source approval does not match the immutable lifecycle target", 409);
  }
}

function sameActor(left: unknown, right: unknown): boolean {
  return typeof left === "string" && typeof right === "string" &&
    left.trim() !== "" && left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

function appendEventReplayRegistrationHistory(
  history: PipelineEventReplaySourceRegistration[] | undefined,
  current: PipelineEventReplaySourceRegistration | undefined,
  next: PipelineEventReplaySourceRegistration
): PipelineEventReplaySourceRegistration[] {
  const records = [...(history ?? [])];
  if (current && !records.some((record) => record.registeredAt === current.registeredAt && record.contractDigest === current.contractDigest)) {
    records.push(current);
  }
  records.push(next);
  return records;
}

export async function deployPipelineWorkspace(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters & PlatformTenantScope,
  workspace: PipelineWorkspaceState | undefined,
  deployedBy: unknown,
  scope: PipelineDeploymentScope | undefined,
  execution: PipelineDeploymentExecution,
  expectedResourceUpdatedAt?: string,
  branchName = "main",
  expectedBranchHeadRevisionId?: string,
  fallbackBranchNames: string[] = [],
  dataBranchName = branchName,
  fallbackDataBranchNames: string[] = fallbackBranchNames,
  foundryConfig?: PlatformFoundryConfigService,
  versionControlStorage?: PipelineVersionControlStorageContext
): Promise<PipelineWorkspaceDeployResponse> {
  const binding = requirePipelineResourceScope(filters);
  const accessOptions = projectAccessOptions(filters);
  const resource = await readPipelineResource(projects, binding, accessOptions);
  const outputCapabilities = pipelineOutputCapabilities(resource);
  if (branchName === "main") {
    validatePipelineWorkspaceResourceVersion(
      workspacePersisted(resource),
      resource.updatedAt,
      expectedResourceUpdatedAt
    );
  }
  const verifiedActor = requireVerifiedActor(deployedBy, "deploy");
  const deploymentWorkspace = workspace ? scopedWorkspace(resource, workspace) : workspaceFromMetadata(resource);
  validatePipelineParameterDeployment(deploymentWorkspace);
  const governedOutputIds = scope?.mode === "selectedOutputs" ? new Set(scope.outputIds) : undefined;
  validatePipelineOutputGovernance(deploymentWorkspace, Date.now(), governedOutputIds);
  if (!execution.artifacts.length) {
    throw routeError("pipeline deploy cannot succeed without materialized artifacts", 422);
  }
  const contractArtifacts = applyPipelineOutputContracts(
    execution.artifacts,
    deploymentWorkspace.datasetOutputSettings
  ).map((artifact) => artifact.virtualTableOutput
    ? applyPipelineOutputArtifactExpectations(artifact)
    : artifact);
    const objectTypeArtifacts = contractArtifacts.map((artifact) =>
      (artifact.nodeKind === "output" || artifact.nodeKind === "localOutput")
        && !artifact.mediaSetOutput
        && !artifact.virtualTableOutput
        ? { ...artifact, datasetResourceId: pipelineOutputDatasetResourceId(binding, artifact, dataBranchName) }
        : artifact
    );
    validatePipelineMediaSetOutputs(objectTypeArtifacts);
    validatePipelineObjectTypeOutputs(binding, objectTypeArtifacts, branchName, foundryConfig);
    const linkDefinitions = (deploymentWorkspace.ontologyLinkOutputs ?? []).filter((definition) =>
      !governedOutputIds
      || (governedOutputIds.has(definition.fromOutputId)
        && governedOutputIds.has(definition.toOutputId)
        && (definition.joinMethod !== "dataset" || governedOutputIds.has(definition.backingOutputId)))
    );
    validatePipelineLinkTypeOutputs(
      binding,
      linkDefinitions,
      deploymentWorkspace.localOutputs,
      branchName,
      foundryConfig,
      objectTypeArtifacts
    );
    const preparedOntologyOutputs = await preparePipelineOntologyOutputs({
      foundryConfig,
      binding,
      definitions: linkDefinitions,
      outputs: deploymentWorkspace.localOutputs,
      artifacts: objectTypeArtifacts,
      actor: verifiedActor,
      branchName,
      tenant: platformTenantScope(filters)
    });
    const timeSeriesDefinitions = (deploymentWorkspace.timeSeriesSyncOutputs ?? []).filter((definition) =>
      !governedOutputIds || governedOutputIds.has(definition.sourceOutputId)
    );
    validatePipelineTimeSeriesSyncOutputs(binding, timeSeriesDefinitions, objectTypeArtifacts);
    const geotemporalDefinitions = (deploymentWorkspace.geotemporalSeriesSyncOutputs ?? []).filter((definition) =>
      !governedOutputIds || governedOutputIds.has(definition.sourceOutputId)
    );
    validatePipelineGeotemporalSeriesOutputs(
      binding,
      geotemporalDefinitions,
      objectTypeArtifacts,
      outputCapabilities
    );
    const checkpointArtifacts = await persistPipelineCheckpointOutputDataArtifacts(
      projects,
      binding,
      objectTypeArtifacts,
    verifiedActor,
    accessOptions,
    dataBranchName,
    branchName
  );
  const persistedDatasetArtifacts = await persistPipelineOutputDatasetArtifacts(
    projects,
    binding,
    checkpointArtifacts,
    verifiedActor,
    execution.executionId,
    accessOptions,
    dataBranchName,
    branchName
  );
    const timeSeriesSyncPublications = await publishPipelineTimeSeriesSyncOutputs({
      projects,
      binding,
      definitions: timeSeriesDefinitions,
      artifacts: persistedDatasetArtifacts,
      actor: verifiedActor,
      branchName,
      accessOptions
    });
    const geotemporalSeriesSyncPublications = await publishPipelineGeotemporalSeriesOutputs({
      projects,
      binding,
      definitions: geotemporalDefinitions,
      artifacts: persistedDatasetArtifacts,
      capabilities: outputCapabilities,
      actor: verifiedActor,
      branchName,
      accessOptions
    });
    const mediaSetPublications = await publishPipelineMediaSetOutputs({
      projects,
      binding,
      artifacts: persistedDatasetArtifacts,
      actor: verifiedActor,
      branchName,
      accessOptions
    });
    const virtualTablePublications = await publishPipelineVirtualTableOutputs({
      projects,
      binding,
      artifacts: persistedDatasetArtifacts,
      actor: verifiedActor,
      branchName,
      accessOptions
    });
    const ontologyPublication = await publishPipelineOntologyOutputs({
      foundryConfig,
      binding,
      definitions: linkDefinitions,
      outputs: deploymentWorkspace.localOutputs,
      artifacts: persistedDatasetArtifacts,
      actor: verifiedActor,
      branchName,
      tenant: platformTenantScope(filters),
      prepared: preparedOntologyOutputs
    });
    const persistedArtifacts = ontologyPublication.artifacts;
    const ontologyLinkPublications = ontologyPublication.linkPublications;
  const deploymentArtifacts = persistedArtifacts.map((artifact) => {
    const publication = virtualTablePublications.find((candidate) => candidate.sourceOutputId === artifact.targetId);
    return publication ? { ...artifact, virtualTablePublication: publication } : artifact;
  });
  const deployedWorkspace = pipelineWorkspaceAfterDatasetClaims(deploymentWorkspace, persistedArtifacts);
  const deployedAt = nowIso();
  const deployment: PipelineDeploymentRecord = {
    status: "succeeded",
    branchName,
    dataBranchName,
    fallbackDataBranchNames,
    fallbackBranchNames,
    startedAt: execution.startedAt,
    deployedAt,
    durationMs: execution.durationMs,
    deployedBy: verifiedActor,
    ...(scope ? { scope: deploymentScopeFromUnknown(scope) ?? scope } : {}),
    executionId: execution.executionId,
      artifacts: deploymentArtifacts,
      ...(ontologyLinkPublications.length ? { ontologyLinkPublications } : {}),
      ...(timeSeriesSyncPublications.length ? { timeSeriesSyncPublications } : {}),
      ...(geotemporalSeriesSyncPublications.length ? { geotemporalSeriesSyncPublications } : {}),
      ...(mediaSetPublications.length ? { mediaSetPublications } : {}),
      ...(virtualTablePublications.length ? { virtualTablePublications } : {}),
    buildSettings: deploymentWorkspace.buildSettings
  };
  const resolvedVersionControl = await resolvePipelineVersionControlState(
    resource,
    filters,
    versionControlStorage,
    verifiedActor
  );
  const branchDeployment = pipelineVersionControlMetadataAfterBranchDeploy(resource, {
    actor: verifiedActor,
    branchName,
    deployment,
    expectedHeadRevisionId: expectedBranchHeadRevisionId,
    workspace: deployedWorkspace
  }, resolvedVersionControl.state);
  const nextWorkspace = branchDeployment.workspace;
  const updatedResource = await persistPipelineVersionControlResourceUpdate(
    projects,
    filters,
    resource,
    {
      ...accessOptions,
      expectedUpdatedAt: resource.updatedAt,
      ...(branchName === "main" ? { status: "active" } : {}),
      actor: deployment.deployedBy,
      metadata: {
        ...resource.metadata,
        ...(branchName === "main" ? {
          [PIPELINE_WORKSPACE_METADATA_KEY]: nextWorkspace,
          [PIPELINE_DEPLOYMENT_METADATA_KEY]: deployment,
          pipelineWorkspaceSavedAt: deployment.deployedAt,
          pipelineWorkspaceSavedBy: deployment.deployedBy
        } : {
          pipelineBranchDeploymentUpdatedAt: deployment.deployedAt,
          pipelineBranchDeploymentUpdatedBy: deployment.deployedBy
        })
      }
    },
    branchDeployment.state,
    resolvedVersionControl.stateRevision,
    verifiedActor,
    deployedAt,
    versionControlStorage
  );
  const savedWorkspace = branchName === "main"
    ? workspaceFromMetadata(updatedResource)
    : nextWorkspace;
  return {
    ok: true,
    kind: "pipeline_workspace_deploy",
    generatedAt: nowIso(),
    persisted: true,
    projectBinding: bindingForResource(updatedResource),
    outputCapabilities: pipelineOutputCapabilities(updatedResource),
    workspace: savedWorkspace,
    resource: resourceSummary(updatedResource),
    deployment
  };
}
