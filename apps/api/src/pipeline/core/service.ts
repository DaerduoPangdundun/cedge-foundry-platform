import { randomUUID } from "node:crypto";
import { pipelineGuardedPort, pipelineProjectWrites, pipelineFoundryWrites } from "./pipeline_execution_fence.js";
import { pipelineWorkspaceSha256, registerPipelineExecutionFence } from "./pipeline_execution_authority.js";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleMutationResponse,
  PipelineBuildSchedulesResponse,
  PipelineEventReplaySourceApprovalRequest,
  PipelineEventReplaySourceApprovalResponse,
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceGovernanceResponse,
  PipelineEventReplaySourceOnboardRequest,
  PipelineEventReplaySourceOnboardResponse,
  PipelineGraphRequest,
  PipelineGraphResponse,
  PipelineMappingBlueprintMaterializeRequest,
  PipelinePreviewRequest,
  PipelinePreviewResponse,
  PipelineVersionControlMutationRequest,
  PipelineVersionControlMutationResponse,
  PipelineVersionControlResponse,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceSaveRequest
} from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformControlPanelService,
  PlatformCodeService,
  PlatformFoundryConfigService,
  PlatformModelStudioService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformPipelineInternalExecution,
  PlatformPipelineOntologyAuthorization,
  PlatformPipelineService
} from "../../core/runtime/platform_runtime_services.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { buildPipelineGraph } from "./graph.js";
import { buildPipelinePreview } from "../preview/preview.js";
import type { PipelinePythonFunctionUdfExecutor } from "../preview/preview.js";
import { executePipelineDeployment } from "../deployment/deployment.js";
import { withWorkspaceDeploymentAttempt } from "../deployment/workspace_deployment_attempt.js";
import { assertProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { withProjectResourceMutationLock } from "../../platform/projects/resources/platform_project_resource_mutation_lock.js";
import { materializePipelineMappingBlueprint } from "./mapping_blueprint.js";
import {
  deployPipelineWorkspace,
  loadPipelineBuildSchedules,
  loadPipelineWorkspace,
  loadPipelineSimulationContext,
  mutatePipelineBuildSchedule,
  onboardPipelineEventReplaySource,
  savePipelineWorkspace,
  validateEventReplayLifecycleTransition,
  validatePipelineParameterDeployment,
  validatePipelineOutputGovernance,
  validatePipelineWorkspaceResourceVersion
} from "./workspace.js";
import {
  loadPipelineVersionControl,
  mutatePipelineVersionControl,
  pipelineEffectiveFallbackBranchNames,
  pipelineInputBranchResolution
} from "../versioning/version_control.js";
import {
  evaluatePipelineEventReplaySourceContract,
  pipelineEventReplayContractDigest,
  pipelineEventReplayDeclarationDigest,
  preserveRegisteredEventReplaySources
} from "../scheduling/event_replay_source_contract.js";
import { pipelineDeploymentRequiresOntologyPublication, requirePipelineOntologyAuthorization } from "../deployment/ontology_deployment_authorization.js";
import { canRefreshPipelineOntologyContract } from "../outputs/ontology_output_refresh.js";
import { withPipelineResourceQueue, type PipelineResourceQueues } from "../builds/pipeline_resource_queue.js";

export interface PipelineServiceOptions {
  ontology?: Pick<PlatformOntologyService,"registry">;
  code?: () => PlatformCodeService | undefined;
  controlPanel?: PlatformControlPanelService;
  dataConnection: PlatformDataConnectionService;
  dataConnectionMirrorDataset?: DataConnectionMirrorDatasetPersistence;
  foundryConfig?: () => PlatformFoundryConfigService | undefined;
  modelStudio?: PlatformModelStudioService;
  /** Retained for runtime composition compatibility; Pipeline deploys never start Object Index rebuilds. */
  objects?: Pick<PlatformObjectService, "rebuildIndex">;
  projects?: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  resourceQueues?: PipelineResourceQueues;
  storage?: PlatformStorageOptions;
}

type PipelineRequestScope = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;

class PipelineServiceError extends Error {
  constructor(message: string, readonly status = 503) {
    super(message);
  }
}

function requireProjectService(projects: PlatformProjectService | undefined): PlatformProjectService {
  if (!projects) {
    throw new PipelineServiceError("pipeline workspace requires core.projects", 503);
  }
  return projects;
}

function requireControlPanelService(controlPanel: PlatformControlPanelService | undefined): PlatformControlPanelService {
  if (!controlPanel) {
    throw new PipelineServiceError("pipeline event replay source approvals require core.controlPanel", 503);
  }
  return controlPanel;
}

function requiredPipelineActor(actor: unknown, action: string): string {
  if (typeof actor !== "string" || !actor.trim()) {
    throw new PipelineServiceError(`pipeline ${action} requires verified actor`, 401);
  }
  return actor.trim();
}

async function requiredEventReplayApproval(
  controlPanel: PlatformControlPanelService,
  approvalId: string | undefined
) {
  if (!approvalId?.trim()) {
    throw new PipelineServiceError("event replay source lifecycle requires approvalId", 409);
  }
  if (!controlPanel.getApproval) {
    throw new PipelineServiceError("Control Panel approval lookup is unavailable", 503);
  }
  return controlPanel.getApproval(approvalId.trim());
}

function eventReplayApprovalConsumptionKey(
  approval: Awaited<ReturnType<typeof requiredEventReplayApproval>>,
  request: PipelineEventReplaySourceOnboardRequest
): string {
  const contractDigest = typeof approval.payload?.contractDigest === "string"
    ? approval.payload.contractDigest
    : "missing-contract";
  return `pipeline-event-replay:${approval.approvalId}:${request.action ?? "onboard"}:${contractDigest}`;
}

function eventReplayLifecycleTitle(action: PipelineEventReplaySourceApprovalRequest["action"]): string {
  switch (action) {
    case "onboard": return "Onboard event replay source";
    case "renew": return "Renew event replay source licence";
    case "supersede": return "Supersede event replay source contract";
    case "revoke": return "Revoke event replay source";
  }
}

export function createPipelineService(options: PipelineServiceOptions): PlatformPipelineService {
  const namespace = persistenceNamespace(options.storage?.namespace);
  const withWorkspaceWrite = <T>(filters: PipelineRequestScope, write: () => Promise<T>): Promise<T> => {
    const { projectId, resourceId } = filters;
    if (!projectId || !resourceId) return write();
    // The whole workspace version is shared by its branches and independent build requests.
    return withProjectResourceMutationLock(options.persistence, namespace, { ...filters, projectId, resourceId }, write);
  };
  const service: PlatformPipelineService = {
    graph: async (request: PipelineGraphRequest, filters: PlatformProjectContextFilters = {}): Promise<PipelineGraphResponse> =>
      buildPipelineGraph(options.dataConnection, request, pipelineDataAccessScope(filters, "read"), options.modelStudio, {
        mirrorDataset: options.dataConnectionMirrorDataset,
        namespace
      }),
    preview: async (request: PipelinePreviewRequest, filters: PipelineRequestScope = {}): Promise<PipelinePreviewResponse> =>
      buildPipelinePreview(options.dataConnection, request, pipelineDataAccessScope(filters, "read"), options.modelStudio, {
        mirrorDataset: options.dataConnectionMirrorDataset,
        namespace
      }, pipelinePythonFunctionExecutor(options, filters)),
    workspace: async (filters: PlatformProjectContextFilters = {}): Promise<PipelineWorkspaceResponse> =>
      loadPipelineWorkspace(requireProjectService(options.projects), filters),
    saveWorkspace: async (
      request: PipelineWorkspaceSaveRequest,
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineWorkspaceResponse> =>
      withWorkspaceWrite(filters, () => savePipelineWorkspace(requireProjectService(options.projects), filters, request, {
        namespace,
        persistence: options.persistence
      })),
    schedules: async (
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineBuildSchedulesResponse> => {
      assertProjectAccessElevation(filters as PlatformProjectAccessOptions, "pipeline.execute", filters);
      return loadPipelineBuildSchedules(requireProjectService(options.projects), filters);
    },
    mutateSchedule: async (
      request: PipelineBuildScheduleMutationRequest,
      actor: string,
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineBuildScheduleMutationResponse> =>
      withWorkspaceWrite(filters, () => mutatePipelineBuildSchedule(
        requireProjectService(options.projects),
        filters,
        request,
        requiredPipelineActor(actor, "schedule mutation")
      )),
    versionControl: async (
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineVersionControlResponse> =>
      loadPipelineVersionControl(requireProjectService(options.projects), filters, {
        namespace,
        persistence: options.persistence
      }),
    mutateVersionControl: async (
      request: PipelineVersionControlMutationRequest,
      actor: string,
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineVersionControlMutationResponse> =>
      withWorkspaceWrite(filters, () => mutatePipelineVersionControl(
        requireProjectService(options.projects),
        filters,
        request,
        requiredPipelineActor(actor, "version control mutation"),
        { namespace, persistence: options.persistence }
      )),
    requestEventReplaySourceApproval: async (
      request: PipelineEventReplaySourceApprovalRequest,
      filters: PipelineRequestScope = {}
    ): Promise<PipelineEventReplaySourceApprovalResponse> => {
      const projects = requireProjectService(options.projects);
      const controlPanel = requireControlPanelService(options.controlPanel).forTenant(platformTenantScope(filters));
      const workspaceResponse = await loadPipelineWorkspace(projects, filters);
      const output = workspaceResponse.workspace.localOutputs.find((candidate) => candidate.id === request.outputId);
      if (!output) throw new PipelineServiceError(`pipeline output ${request.outputId} was not found`, 404);
      if (output.createdAt !== request.expectedOutputCreatedAt) {
        throw new PipelineServiceError(`pipeline output ${request.outputId} changed before approval request`, 409);
      }
      const requestedBy = requiredPipelineActor(request.requestedBy, "event replay source approval request");
      const action = request.action;
      const currentRegistration = output.governance?.eventReplayRegistration;
      validateEventReplayLifecycleTransition(
        action,
        output.governance?.eventReplay,
        currentRegistration,
        request.declaration
      );
      const scope = {
        projectId: workspaceResponse.projectBinding.projectId,
        resourceId: workspaceResponse.projectBinding.resourceId,
        outputId: output.id,
        outputCreatedAt: output.createdAt
      };
      const approval = await controlPanel.createApproval({
        moduleId: "pipeline-event-replay",
        title: `${eventReplayLifecycleTitle(action)}: ${output.targetName}`,
        requestedBy,
        requestedByPrincipalId: requestedBy,
        summary: `Governed Pipeline event replay source lifecycle request for output ${output.targetName}.`,
        notes: [
          `Lifecycle action: ${action}`,
          "Approval attests only the immutable project, resource, output, declaration, licence, and retention contract digests."
        ],
        payload: {
          producer: "pipeline",
          action,
          ...scope,
          declarationDigest: pipelineEventReplayDeclarationDigest(request.declaration),
          contractDigest: pipelineEventReplayContractDigest(scope, request.declaration),
          licenceValidFrom: request.declaration.sourceContract.licence.validFrom,
          licenceValidUntil: request.declaration.sourceContract.licence.validUntil,
          licenceValidityMode: request.declaration.sourceContract.licence.validityMode ?? "fixed_term",
          retentionPolicyId: request.declaration.sourceContract.retention.policyId,
          ...(currentRegistration ? { currentContractDigest: currentRegistration.contractDigest } : {})
        }
      });
      return {
        ok: true,
        kind: "pipeline_event_replay_source_approval",
        generatedAt: new Date().toISOString(),
        approval: approval.approval
      };
    },
    eventReplaySourceGovernance: async (
      filters: PipelineRequestScope = {}
    ): Promise<PipelineEventReplaySourceGovernanceResponse> => {
      assertProjectAccessElevation(filters as PlatformProjectAccessOptions, "pipeline.execute", filters);
      const controlPanel = options.controlPanel?.forTenant(platformTenantScope(filters));
      const workspaceResponse = await loadPipelineWorkspace(requireProjectService(options.projects), filters);
      const evaluatedAt = new Date().toISOString();
      const evaluatedAtMs = Date.parse(evaluatedAt);
      const items: PipelineEventReplaySourceGovernanceItem[] = [];
      for (const output of workspaceResponse.workspace.localOutputs) {
        const declaration = output.governance?.eventReplay;
        const registration = output.governance?.eventReplayRegistration;
        if (!declaration && !registration) continue;
        if (!declaration) {
          items.push({
            outputId: output.id,
            outputName: output.targetName,
            status: "invalid",
            severity: "critical",
            evaluatedAt,
            licenceValidUntil: "",
            licenceValidityMode: "fixed_term",
            approvalId: registration?.approvalId,
            approvalConsumption: registration?.approvalId ? "unavailable" : "legacy",
            blockers: ["event_replay_declaration_missing"]
          });
          continue;
        }
        const evidence = evaluatePipelineEventReplaySourceContract({
          scope: {
            projectId: workspaceResponse.projectBinding.projectId,
            resourceId: workspaceResponse.projectBinding.resourceId,
            outputId: output.id,
            outputCreatedAt: output.createdAt
          },
          declaration,
          registration,
          evaluatedAt
        });
        const validUntil = declaration.sourceContract.licence.validUntil;
        const validityMode = declaration.sourceContract.licence.validityMode ?? "fixed_term";
        const validUntilMs = Date.parse(validUntil);
        const daysUntilExpiry = validityMode === "fixed_term" && Number.isFinite(validUntilMs)
          ? Math.ceil((validUntilMs - evaluatedAtMs) / 86_400_000)
          : undefined;
        let approvalConsumption: PipelineEventReplaySourceGovernanceItem["approvalConsumption"] = registration?.approvalId
          ? "unavailable"
          : "legacy";
        if (registration?.approvalId && controlPanel?.getApproval) {
          try {
            const approval = await controlPanel.getApproval(registration.approvalId);
            approvalConsumption = approval.consumption?.consumer === "pipeline-event-replay"
              ? "consumed"
              : "not_consumed";
          } catch {
            approvalConsumption = "unavailable";
          }
        }
        const blockers = [...evidence.blockers];
        if (approvalConsumption === "not_consumed") blockers.push("event_replay_approval_not_consumed");
        const revoked = registration?.lifecycleStatus === "revoked";
        const expired = daysUntilExpiry !== undefined && daysUntilExpiry < 0;
        const expiring = daysUntilExpiry !== undefined && daysUntilExpiry >= 0 && daysUntilExpiry <= 30;
        const invalid = blockers.length > 0 && !revoked && !expired;
        const status: PipelineEventReplaySourceGovernanceItem["status"] = revoked
          ? "revoked"
          : expired
            ? "expired"
            : invalid
              ? "invalid"
              : expiring
                ? "expiring"
                : "active";
        items.push({
          outputId: output.id,
          outputName: output.targetName,
          status,
          severity: status === "active" ? "info" : status === "expiring" || status === "revoked" ? "warning" : "critical",
          evaluatedAt,
          licenceValidUntil: validUntil,
          licenceValidityMode: validityMode,
          ...(daysUntilExpiry !== undefined ? { daysUntilExpiry } : {}),
          ...(registration?.approvalId ? { approvalId: registration.approvalId } : {}),
          approvalConsumption,
          blockers
        });
      }
      return {
        ok: true,
        kind: "pipeline_event_replay_source_governance",
        generatedAt: evaluatedAt,
        projectBinding: workspaceResponse.projectBinding,
        items,
        summary: {
          total: items.length,
          active: items.filter((item) => item.status === "active").length,
          expiring: items.filter((item) => item.status === "expiring").length,
          expired: items.filter((item) => item.status === "expired").length,
          revoked: items.filter((item) => item.status === "revoked").length,
          invalid: items.filter((item) => item.status === "invalid").length,
          unconsumedApprovals: items.filter((item) => item.approvalConsumption === "not_consumed").length
        }
      };
    },
    onboardEventReplaySource: async (
      request: PipelineEventReplaySourceOnboardRequest,
      filters: PipelineRequestScope = {}
    ): Promise<PipelineEventReplaySourceOnboardResponse> => withWorkspaceWrite(filters, async () => {
      const projects = requireProjectService(options.projects);
      const controlPanel = options.controlPanel?.forTenant(platformTenantScope(filters));
      if (!controlPanel) return onboardPipelineEventReplaySource(projects, filters, request);
      const approval = await requiredEventReplayApproval(controlPanel, request.approvalId);
      const planConsumption = controlPanel.planApprovalConsumption?.bind(controlPanel);
      if (!planConsumption) {
        throw new PipelineServiceError("Control Panel approval transaction composition is unavailable", 503);
      }
      const consumptionKey = eventReplayApprovalConsumptionKey(approval, request);
      if (approval.consumption &&
          (approval.consumption.consumer !== "pipeline-event-replay" ||
           approval.consumption.idempotencyKey !== consumptionKey)) {
        throw new PipelineServiceError("event replay source approval was already consumed by another immutable target", 409);
      }
      return onboardPipelineEventReplaySource(projects, filters, request, approval, async (registration, actor) => {
        const plan = await planConsumption(approval.approvalId, {
          consumer: "pipeline-event-replay",
          idempotencyKey: consumptionKey,
          actor,
          expectedUpdatedAt: approval.updatedAt,
          evidence: {
            action: request.action ?? "onboard",
            projectId: registration.projectId,
            resourceId: registration.resourceId,
            outputId: registration.outputId,
            contractDigest: registration.contractDigest,
            registeredAt: registration.registeredAt
          }
        });
        return plan.operations;
      });
    }),
    materializeMappingBlueprint: async (
      request: PipelineMappingBlueprintMaterializeRequest,
      filters: PlatformProjectContextFilters = {}
    ): Promise<PipelineWorkspaceResponse> => {
      const projects = requireProjectService(options.projects);
      const loaded = await loadPipelineWorkspace(projects, filters);
      const workspace = loaded.workspace;
      const materialized = await materializePipelineMappingBlueprint(
        options.dataConnection,
        workspace,
        request.draftId,
        pipelineDataAccessScope(filters, "operate")
      );
      return withWorkspaceWrite(filters, () => savePipelineWorkspace(projects, filters, {
        expectedResourceUpdatedAt: loaded.resource.updatedAt,
        workspace: materialized,
        savedBy: request.materializedBy
      }, { namespace, persistence: options.persistence }));
    },
    deployWorkspace: (
      request: PipelineWorkspaceDeployRequest,
      filters: PipelineRequestScope = {},
      ontologyAuthorization?: PlatformPipelineOntologyAuthorization,
      internalExecution?: PlatformPipelineInternalExecution
    ): Promise<PipelineWorkspaceDeployResponse> => withWorkspaceWrite(filters, () => withWorkspaceDeploymentAttempt<PipelineWorkspaceDeployResponse>(
      options.persistence, namespace, filters, request, async (attempt) => {
      assertProjectAccessElevation(filters as PlatformProjectAccessOptions, "pipeline.execute", filters);
      if (attempt && internalExecution) throw new PipelineServiceError("Pipeline deployment has conflicting execution identities", 400);
      const projects = requireProjectService(options.projects);
      const branchName = request.branchName?.trim() || "main";
      const [loaded, versionControl] = await Promise.all([
        loadPipelineWorkspace(projects, filters),
        loadPipelineVersionControl(projects, filters, { namespace, persistence: options.persistence })
      ]);
      const branch = versionControl.state.branches.find((candidate) =>
        candidate.name === branchName && candidate.status === "active");
      if (!branch) throw new PipelineServiceError(`pipeline branch ${branchName} was not found or is archived`, 404);
      const internalExecutionId = attempt?.executionId ?? internalExecution?.executionId.trim();
      if (internalExecution && !internalExecutionId) {
        throw new PipelineServiceError("pipeline internal execution requires executionId", 500);
      }
      const existingDeployment = branch.workspace.deployment;
      if (internalExecutionId && existingDeployment?.executionId === internalExecutionId) {
        return {
          ok: true,
          kind: "pipeline_workspace_deploy",
          generatedAt: new Date().toISOString(),
          persisted: true,
          projectBinding: loaded.projectBinding,
          outputCapabilities: loaded.outputCapabilities,
          workspace: branchName === "main" ? loaded.workspace : branch.workspace,
          resource: loaded.resource,
          deployment: existingDeployment
        };
      }
      attempt?.assertOpen();
      if (
        request.expectedBranchHeadRevisionId
        && request.expectedBranchHeadRevisionId !== branch.headRevisionId
      ) {
        throw new PipelineServiceError(
          `pipeline branch ${branchName} changed since it was loaded; reload before building`,
          409
        );
      }
      if (branchName !== "main" && !request.expectedBranchHeadRevisionId) {
        throw new PipelineServiceError("pipeline branch build requires an expected head revision", 400);
      }
      if (branchName === "main") {
        validatePipelineWorkspaceResourceVersion(
          loaded.persisted,
          loaded.resource.updatedAt,
          request.expectedResourceUpdatedAt
        );
      }
      const storedWorkspace = branch.workspace;
      const persistedWorkspace = request.workspace ? {
        ...request.workspace,
        localOutputs: preserveRegisteredEventReplaySources(storedWorkspace.localOutputs, request.workspace.localOutputs)
      } : storedWorkspace;
      const fallbackBranchNames = pipelineEffectiveFallbackBranchNames(
        versionControl.state,
        branchName
      );
      const inputBranches = pipelineInputBranchResolution(
        versionControl.state,
        branchName
      );
      validatePipelineParameterDeployment(persistedWorkspace);
      const simulationContext = await loadPipelineSimulationContext(projects, filters, loaded.resource.updatedAt);
      validatePipelineOutputGovernance(
        persistedWorkspace,
        Date.now(),
        request.scope?.mode === "selectedOutputs" ? new Set(request.scope.outputIds) : undefined,
        simulationContext
      );
      if (pipelineDeploymentRequiresOntologyPublication(persistedWorkspace, request.scope, branchName)) {
        const canRefresh = await canRefreshPipelineOntologyContract({
          workspace: persistedWorkspace, scope: request.scope, binding: loaded.projectBinding,
          dataBranchName: inputBranches.branchName, previousDeployment: storedWorkspace.deployment,
          tenant: platformTenantScope(filters), foundryConfig: options.foundryConfig?.(), ontology: options.ontology
        });
        if (!canRefresh) requirePipelineOntologyAuthorization(request.deployedBy, ontologyAuthorization);
      }
      if (internalExecution?.expectedWorkspaceSha256 && pipelineWorkspaceSha256(persistedWorkspace) !== internalExecution.expectedWorkspaceSha256) throw new PipelineServiceError("Pinned Pipeline workspace changed before materialization", 409);
      const executionId = internalExecutionId ?? randomUUID();
      return withPipelineResourceQueue({
        queues: options.resourceQueues, persistence: options.persistence, tenant: filters, namespace,
        projectId: loaded.projectBinding.projectId, resourceId: loaded.projectBinding.resourceId, branchName,
        actor: request.deployedBy ?? "", executionId, keepQueuePosition: internalExecution?.waitInResourceQueue
      }, async (assertActive) => {
        const fence = assertActive ? async () => {
          await assertActive();
          await internalExecution?.beforeMaterialize?.();
        } : internalExecution?.beforeMaterialize;
        await fence?.();
        const executionProjects = pipelineGuardedPort(projects, fence, pipelineProjectWrites);
        const executionPersistence = options.persistence ? pipelineGuardedPort(options.persistence, fence, ["writeBatch"]) : undefined;
        const foundry = options.foundryConfig?.();
        const executionFoundry = foundry ? pipelineGuardedPort(foundry, fence, pipelineFoundryWrites, ["forTenant"]) : undefined;
        const execution = await executePipelineDeployment(
          persistedWorkspace,
          request.scope,
          pipelineDataAccessScope(filters, "operate", inputBranches),
          {
            dataConnection: options.dataConnection,
            mirrorDataset: options.dataConnectionMirrorDataset,
            modelStudio: options.modelStudio,
            projects: executionProjects,
            namespace,
            ontology: options.ontology,
            executionId
          }
        );
        await fence?.();
        return deployPipelineWorkspace(
          executionProjects,
          filters,
          persistedWorkspace,
          request.deployedBy,
          execution.scope,
          execution,
          request.expectedResourceUpdatedAt,
          branchName,
          request.expectedBranchHeadRevisionId,
          fallbackBranchNames,
          inputBranches.branchName,
          inputBranches.fallbackBranchNames,
          executionFoundry,
          { namespace, persistence: executionPersistence },
          { ontology: options.ontology, authorization: ontologyAuthorization },
          attempt ? (artifacts) => attempt.prepare({
            execution: { ...execution, artifacts }, workspace: persistedWorkspace, branch: inputBranches.branchName,
            projects: executionProjects, resourceUpdatedAt: loaded.resource.updatedAt, headRevisionId: branch.headRevisionId
          }) : undefined
        );
      });
    })).then((deployed) => request.deploymentRequestId
      ? { ...deployed, deploymentRequestId: request.deploymentRequestId }
      : deployed)
  };
  return registerPipelineExecutionFence(service);
}

function pipelinePythonFunctionExecutor(
  options: PipelineServiceOptions,
  filters: PipelineRequestScope
): PipelinePythonFunctionUdfExecutor | undefined {
  const code = options.code?.();
  if (!code) return undefined;
  const builds = code.forTenant(platformTenantScope(filters)).builds;
  return async (request) => {
    const execution = await builds.executeBuild(
      request.buildId,
      {
        entrypoint: request.entrypoint,
        functionName: request.functionName,
        input: {},
        arguments: request.arguments,
        timeoutMs: 10_000
      },
      filters.actor,
      {
        expectedArtifactSha256: request.artifactSha256,
        functionRuntime: {
          isolation: "container",
          runtimeKind: "python",
          deployment: "serverless",
          memoryMb: 512,
          snapshotMode: "default"
        }
      }
    );
    return execution.status === "succeeded"
      ? { ok: true, output: execution.output }
      : { ok: false, error: execution.error ?? "Python Function execution failed" };
  };
}

function pipelineDataAccessScope(
  filters: PlatformProjectContextFilters,
  sourceAccessMode: NonNullable<DataConnectionProjectScope["sourceAccessMode"]>,
  branch?: Pick<DataConnectionProjectScope, "branchName" | "fallbackBranchNames">
): PlatformProjectContextFilters & DataConnectionProjectScope {
  const { resourceId: _pipelineResourceId, resourceType: _pipelineResourceType, ...projectScope } = filters;
  return { ...projectScope, ...branch, sourceAccessMode };
}
