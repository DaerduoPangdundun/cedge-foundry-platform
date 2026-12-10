import { randomUUID } from "node:crypto";
import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipHistoryResponse,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipsResponse,
  WorkflowLineageRelationships,
  WorkflowLineageResponse,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryRecord,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageRunHistoryStatus,
  WorkflowLineageSecurityAnalysisResponse,
  WorkflowLineageSecurityPrincipal,
  WorkflowLineageSettingsResponse,
  WorkflowLineageSettingsSaveRequest,
  WorkflowLineageStorageKernelMetadata
} from "#shared/workflow-lineage";
import type { LogicFunctionRunRecord } from "#shared/logic";
import {
  platformDatasetKernelDatasetRefFromWorkflowLineage,
  platformDatasetKernelReadModelFromWorkflowLineageRelationships,
  platformDatasetKernelWorkflowLineageStorageMetadata as workflowLineageStorageMetadata,
  platformDatasetKernelWorkflowLineageWithActiveView,
  platformDatasetKernelWorkflowLineageWithKernelRead,
  type PlatformDatasetKernelActiveView
} from "#shared/platform-dataset-kernel";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../core/persistence/platform_dataset_kernel_read_planner.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE
} from "../platform/identity/model/platform_auth_model.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformWorkflowLineageMutationContext,
  PlatformWorkflowLineageProjectionCompactOptions,
  PlatformWorkflowLineageProjectionRebuildOptions,
  PlatformWorkflowLineageReadScope,
  PlatformWorkflowLineageService,
  PlatformWorkflowLineageUser
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";
import { buildWorkflowLineage } from "./builder/workflow_lineage_builder.js";
import { workflowLineageStorageRuntimeId } from "./persistence/workflow_lineage_scope.js";
import {
  compactWorkflowLineageRelationshipsProjection,
  deleteWorkflowLineageRelationship,
  normalizeWorkflowLineageRelationshipId,
  queryWorkflowLineageRelationships,
  readWorkflowLineageRelationshipHistory,
  readWorkflowLineageRelationships,
  rebuildWorkflowLineageRelationshipsProjection,
  upsertWorkflowLineageRelationship
} from "./relationships/relationships.js";
import {
  defaultWorkflowLineageName,
  normalizeWorkflowLineageGraphState,
  normalizeWorkflowLineageName,
  readWorkflowLineageSettings,
  WorkflowLineageSettingsError,
  writeWorkflowLineageSettings
} from "./settings/settings.js";

type PlatformRuntimeProvider = PlatformRuntime | (() => PlatformRuntime);
type WorkflowLineageRequestScope = PlatformProjectContextFilters & PlatformTenantScope;

interface WorkflowLineagePrimitiveRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: WorkflowLineageStorageKernelMetadata["kernelRead"];
}

export function createWorkflowLineageService(
  runtime: PlatformRuntimeProvider,
  persistence?: PlatformPersistenceService
): PlatformWorkflowLineageService {
  return new RuntimeWorkflowLineageService(runtime, persistence);
}

export function resolveWorkflowLineageActor(
  _requestedActor: unknown,
  user?: PlatformWorkflowLineageUser
): string {
  if (!user) {
    throw new WorkflowLineageSettingsError("workflow lineage write requires verified user", 401);
  }
  if (!canWriteWorkflowLineage(user)) {
    throw new WorkflowLineageSettingsError(`workflow lineage write requires ${PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE} permission`, 403);
  }
  return user.displayName || user.username || user.userId;
}

class RuntimeWorkflowLineageService implements PlatformWorkflowLineageService {
  constructor(
    private readonly runtimeProvider: PlatformRuntimeProvider,
    private readonly persistence?: PlatformPersistenceService
  ) {}

  async lineage(locale: string, scope: PlatformWorkflowLineageReadScope = {}, artifactResourceId?: string): Promise<WorkflowLineageResponse> {
    const runtime = this.runtime();
    const settings = await readWorkflowLineageSettings(
      runtime.id,
      defaultWorkflowLineageName(locale),
      this.persistence,
      scope
    );
    const relationships = await readWorkflowLineageRelationships(runtime.id, this.persistence, scope);
    const graph = await buildWorkflowLineage(runtime, locale, { settings, relationships, scope, artifactResourceId });
    const primitiveRead = await this.workflowLineagePrimitiveRead(runtime.id, scope);
    return platformDatasetKernelWorkflowLineageWithKernelRead(
      platformDatasetKernelWorkflowLineageWithActiveView(graph, primitiveRead.activeView),
      primitiveRead.kernelRead
    );
  }

  async runHistory(
    query: WorkflowLineageRunHistoryQuery = {},
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineageRunHistoryResponse> {
    const runtime = this.runtime();
    const logic = (runtime.services?.logic ?? runtime.capabilities?.getService("logic")) as PlatformLogicService | null | undefined;
    if (!logic?.listRuns) {
      throw new WorkflowLineageSettingsError(
        "workflow lineage run history requires the governed Logic run-history source",
        503
      );
    }
    const requestedLimit = Number.isInteger(query.limit) && (query.limit ?? 0) > 0
      ? Math.min(query.limit!, 500)
      : 100;
    const runs = await logic.listRuns(500, {
      ...scope,
      ...(scope.resourceId || !query.resourceId ? {} : { resourceId: query.resourceId }),
      ...(query.functionId ? { functionId: query.functionId } : {})
    });
    const filtered = runs
      .filter((run) => workflowLineageRunMatchesQuery(run, query))
      .sort((left, right) => workflowLineageRunTimestamp(right).localeCompare(workflowLineageRunTimestamp(left)));
    const truncated = runs.length >= 500 || filtered.length > requestedLimit;
    const records = filtered.slice(0, requestedLimit).map(workflowLineageRunRecord);
    return {
      ok: true,
      kind: "workflow_lineage_run_history",
      generatedAt: new Date().toISOString(),
      runtimeId: runtime.id,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      filters: {
        ...query,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {})
      },
      runs: records,
      total: filtered.length,
      truncated,
      capabilities: {
        sourceContracts: ["logic.run_history"],
        supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor", "caller"],
        unsupportedFilters: [],
        callerCoverage: "partial"
      },
      diagnostics: [
        "Caller is recorded only when a governed internal resource wrapper supplies it; direct API runs may remain unattributed.",
        "Function, Action, and Automation run records are not merged into this local Logic source."
      ]
    };
  }

  async settings(
    locale: string,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineageSettingsResponse> {
    const runtime = this.runtime();
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      runtimeId: runtime.id,
      settings: await readWorkflowLineageSettings(
        runtime.id,
        defaultWorkflowLineageName(locale),
        this.persistence,
        scope
      )
    };
  }

  async securityAnalysis(
    locale: string,
    principal: WorkflowLineageSecurityPrincipal,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineageSecurityAnalysisResponse> {
    if (!scope.projectId) {
      throw new WorkflowLineageSettingsError("workflow lineage security analysis requires projectId", 400);
    }
    const graph = await this.lineage(locale, scope);
    const effectivePermission = workflowLineageEffectiveOntologyPermission(
      principal.projectRole,
      principal.permissions
    );
    const permissions = graph.nodes.flatMap<WorkflowLineageSecurityAnalysisResponse["permissions"][number]>((node) => {
      const identity = workflowLineageOntologyResourceIdentity(node);
      if (!identity) return [];
      return [{
        nodeId: node.id,
        resourceKind: identity.kind,
        resourceId: identity.resourceId,
        inheritedFromProject: true,
        projectRole: principal.projectRole,
        effectivePermission
      }];
    });
    const resourcePermission = workflowLineageEffectiveResourcePermission(
      principal.projectRole,
      principal.permissions
    );
    const resourcePermissions = graph.nodes.map<
      WorkflowLineageSecurityAnalysisResponse["resourcePermissions"][number]
    >((node) => ({
      nodeId: node.id,
      resourceId: node.resourceId?.trim() || node.id,
      inheritedFromProject: true,
      projectRole: principal.projectRole,
      effectivePermission: resourcePermission
    }));
    const accessible = permissions.filter((permission) => permission.effectivePermission !== "no_access").length;
    return {
      ok: true,
      kind: "workflow_lineage_security_analysis",
      generatedAt: new Date().toISOString(),
      projectId: scope.projectId,
      principal: {
        principalId: principal.principalId,
        displayName: principal.displayName
      },
      permissions,
      resourcePermissions,
      summary: {
        resources: permissions.length,
        accessible,
        noAccess: permissions.length - accessible
      }
    };
  }

  async relationshipHistory(
    relationshipId: string,
    limit?: number,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineageRelationshipHistoryResponse> {
    const runtime = this.runtime();
    const normalizedRelationshipId = normalizeWorkflowLineageRelationshipId(relationshipId);
    const history = await readWorkflowLineageRelationshipHistory(
      runtime.id,
      normalizedRelationshipId,
      limit,
      this.persistence,
      scope
    );
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      runtimeId: runtime.id,
      relationshipId: normalizedRelationshipId,
      history: history.map((item) => ({ ...item, runtimeId: runtime.id }))
    };
  }

  async relationships(
    query?: WorkflowLineageRelationshipQuery,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineageRelationshipsResponse> {
    const runtime = this.runtime();
    if (query) {
      const result = await queryWorkflowLineageRelationships(
        runtime.id,
        query,
        this.persistence,
        scope
      );
      const generatedAt = new Date().toISOString();
      const primitiveRead = await this.workflowLineagePrimitiveRead(runtime.id, scope);
      const response: WorkflowLineageRelationshipsResponse = {
        ok: true,
        generatedAt,
        runtimeId: runtime.id,
        relationships: result.relationships,
        query: result.query,
        relationshipRecords: result.relationshipRecords,
        kernel: workflowLineageRelationshipsKernel({
          generatedAt,
          runtimeId: runtime.id,
          scope,
          relationships: result.relationships,
          relationshipRecords: result.relationshipRecords
        }),
        storage: workflowLineageRelationshipsStorage(generatedAt)
      };
      return platformDatasetKernelWorkflowLineageWithKernelRead(
        platformDatasetKernelWorkflowLineageWithActiveView(response, primitiveRead.activeView),
        primitiveRead.kernelRead
      );
    }

    const relationships = await readWorkflowLineageRelationships(runtime.id, this.persistence, scope);
    const generatedAt = new Date().toISOString();
    const primitiveRead = await this.workflowLineagePrimitiveRead(runtime.id, scope);
    const response: WorkflowLineageRelationshipsResponse = {
      ok: true,
      generatedAt,
      runtimeId: runtime.id,
      relationships,
      kernel: workflowLineageRelationshipsKernel({
        generatedAt,
        runtimeId: runtime.id,
        scope,
        relationships
      }),
      storage: workflowLineageRelationshipsStorage(generatedAt)
    };
    return platformDatasetKernelWorkflowLineageWithKernelRead(
      platformDatasetKernelWorkflowLineageWithActiveView(response, primitiveRead.activeView),
      primitiveRead.kernelRead
    );
  }

  async saveSettings(
    request: WorkflowLineageSettingsSaveRequest,
    user?: PlatformWorkflowLineageUser,
    scope: WorkflowLineageRequestScope = {},
    locale?: string
  ): Promise<WorkflowLineageSettingsResponse> {
    const runtime = this.runtime();
    if (request.workflowName === undefined && request.name === undefined && request.graph === undefined) {
      throw new WorkflowLineageSettingsError("workflowName or graph is required");
    }
    const actor = resolveWorkflowLineageActor(request.actor, user);
    const name = request.workflowName ?? request.name;
    const workflowName = name === undefined ? undefined : normalizeWorkflowLineageName(name);
    const graph = request.graph === undefined ? undefined : normalizeWorkflowLineageGraphState(request.graph);
    const save = async () => {
      const existing = await readWorkflowLineageSettings(
        runtime.id,
        defaultWorkflowLineageName(locale),
        this.persistence,
        scope
      );
      if (
        graph !== undefined &&
        request.expectedGraphRevision !== undefined &&
        request.expectedGraphRevision !== existing.graphRevision
      ) {
        throw new WorkflowLineageSettingsError("The saved graph changed. Open the latest saved graph before saving again.", 409);
      }
      if (
        workflowName !== undefined &&
        request.expectedNameRevision !== undefined &&
        request.expectedNameRevision !== existing.nameRevision
      ) {
        throw new WorkflowLineageSettingsError("The workflow name changed. Reload it before renaming.", 409);
      }
      const savedGraph = graph ?? existing.graph;
      return writeWorkflowLineageSettings(
        runtime.id,
        {
          workflowName: workflowName ?? existing.workflowName,
          ...(savedGraph === undefined ? {} : { graph: savedGraph }),
          settingsRevision: (existing.settingsRevision ?? 0) + 1,
          graphRevision: graph === undefined ? existing.graphRevision : randomUUID(),
          nameRevision: workflowName === undefined ? existing.nameRevision : randomUUID()
        },
        actor,
        this.persistence,
        scope
      );
    };
    // Partial updates on the same graph must merge with the latest committed settings.
    const settings = this.persistence?.withAdvisoryLock
      ? await this.persistence.withAdvisoryLock(`workflow-lineage-settings:${workflowLineageStorageRuntimeId(runtime.id, scope)}`, save)
      : await save();
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      runtimeId: runtime.id,
      settings
    };
  }

  async upsertRelationship(
    request: WorkflowLineageRelationshipMutation,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse> {
    const runtime = this.runtime();
    const actor = resolveWorkflowLineageActor(context.actor, context.user);
    const validNodeIds = await this.validWorkflowLineageNodeIds(context.locale, context.scope);
    const relationships = await upsertWorkflowLineageRelationship(
      runtime.id,
      request,
      actor,
      { validNodeIds },
      this.persistence,
      context.scope
    );
    const generatedAt = new Date().toISOString();
    return {
      ok: true,
      generatedAt,
      runtimeId: runtime.id,
      relationships,
      kernel: workflowLineageRelationshipsKernel({
        generatedAt,
        runtimeId: runtime.id,
        scope: context.scope,
        relationships
      }),
      storage: workflowLineageRelationshipsStorage(generatedAt)
    };
  }

  async deleteRelationship(
    relationshipId: string,
    request: WorkflowLineageRelationshipDeleteRequest,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse> {
    const runtime = this.runtime();
    const actor = resolveWorkflowLineageActor(context.actor, context.user);
    const existingEdgeIds = await this.existingWorkflowLineageEdgeIds(context.locale, context.scope);
    const relationships = await deleteWorkflowLineageRelationship(
      runtime.id,
      relationshipId,
      actor,
      { existingEdgeIds, expectedUpdatedAt: request.expectedUpdatedAt },
      this.persistence,
      context.scope
    );
    const generatedAt = new Date().toISOString();
    return {
      ok: true,
      generatedAt,
      runtimeId: runtime.id,
      relationships,
      kernel: workflowLineageRelationshipsKernel({
        generatedAt,
        runtimeId: runtime.id,
        scope: context.scope,
        relationships
      }),
      storage: workflowLineageRelationshipsStorage(generatedAt)
    };
  }

  async rebuildProjection(
    scope: WorkflowLineageRequestScope = {},
    options: PlatformWorkflowLineageProjectionRebuildOptions = {}
  ) {
    return rebuildWorkflowLineageRelationshipsProjection(
      this.runtime().id,
      this.persistence,
      scope,
      options
    );
  }

  async compactProjection(
    scope: WorkflowLineageRequestScope = {},
    options: PlatformWorkflowLineageProjectionCompactOptions = {}
  ) {
    return compactWorkflowLineageRelationshipsProjection(
      this.runtime().id,
      this.persistence,
      scope,
      options
    );
  }

  private async validWorkflowLineageNodeIds(
    locale: string,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<Set<string>> {
    const lineage = await this.lineage(locale, scope);
    return new Set(lineage.nodes.map((node) => node.id));
  }

  private async existingWorkflowLineageEdgeIds(
    locale: string,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<Set<string>> {
    const lineage = await this.lineage(locale, scope);
    return new Set(lineage.edges.map((edge) => edge.id));
  }

  private runtime(): PlatformRuntime {
    return typeof this.runtimeProvider === "function" ? this.runtimeProvider() : this.runtimeProvider;
  }

  private async workflowLineagePrimitiveRead(
    runtimeId: string,
    scope: WorkflowLineageRequestScope = {}
  ): Promise<WorkflowLineagePrimitiveRead> {
    if (!this.persistence) return {};
    const dataset = platformDatasetKernelDatasetRefFromWorkflowLineage(runtimeId, scope.projectId);
    const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
      dataset,
      {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
        limit: 1
      },
      { proofMode: "projection_head" }
    );
    const readResult = await executePlatformDatasetKernelReadPlan(this.persistence, readPlan);
    return {
      ...(readResult.read.status === "ready" && readResult.read.activeView ? { activeView: readResult.read.activeView } : {}),
      kernelRead: workflowLineageDatasetKernelReadDiagnostic(readResult)
    };
  }
}

function workflowLineageRunStatus(run: LogicFunctionRunRecord): WorkflowLineageRunHistoryStatus {
  if (run.status === "completed") return "success";
  if (run.status === "failed") return "failure";
  if (run.status === "blocked") return "blocked";
  return "running";
}

function workflowLineageRunTimestamp(run: LogicFunctionRunRecord): string {
  return run.completedAt ?? run.startedAt;
}

function workflowLineageRunDurationMs(run: LogicFunctionRunRecord): number | undefined {
  if (!run.completedAt) return undefined;
  const started = Date.parse(run.startedAt);
  const completed = Date.parse(run.completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(completed)) return undefined;
  return Math.max(0, completed - started);
}

function workflowLineageRunFailureType(run: LogicFunctionRunRecord): string | undefined {
  const problem = run.problems.find((candidate) => candidate.severity === "error") ?? run.problems[0];
  if (!problem) return undefined;
  if (problem.details && typeof problem.details === "object" && !Array.isArray(problem.details)) {
    const failureType = (problem.details as Record<string, unknown>).failureType;
    if (typeof failureType === "string" && failureType.trim()) return failureType.trim();
  }
  return problem.code.trim() || undefined;
}

function workflowLineageRunMatchesStatus(
  run: LogicFunctionRunRecord,
  status: WorkflowLineageRunHistoryStatus | undefined
): boolean {
  return !status || workflowLineageRunStatus(run) === status;
}

function workflowLineageRunMatchesQuery(
  run: LogicFunctionRunRecord,
  query: WorkflowLineageRunHistoryQuery
): boolean {
  if (query.sourceExecutor && query.sourceExecutor !== "logic") return false;
  if (!workflowLineageRunMatchesStatus(run, query.status)) return false;
  if (query.functionId && run.functionId !== query.functionId) return false;
  if (query.resourceId && run.resourceId !== query.resourceId) return false;
  if (query.caller && workflowLineageRunCallerKey(run.caller) !== query.caller) return false;
  if (query.user && (run.actor ?? "") !== query.user) return false;
  if (query.version && (run.functionVersion ?? "") !== query.version) return false;
  const timestamp = Date.parse(workflowLineageRunTimestamp(run));
  if (!Number.isFinite(timestamp)) return false;
  if (query.from && timestamp < Date.parse(query.from)) return false;
  if (query.to && timestamp > Date.parse(query.to)) return false;
  const durationMs = workflowLineageRunDurationMs(run);
  if (query.minRuntimeMs !== undefined && (durationMs === undefined || durationMs < query.minRuntimeMs)) return false;
  if (query.maxRuntimeMs !== undefined && (durationMs === undefined || durationMs > query.maxRuntimeMs)) return false;
  if (query.failureType && (workflowLineageRunFailureType(run) ?? "") !== query.failureType) return false;
  return true;
}

function workflowLineageRunRecord(run: LogicFunctionRunRecord): WorkflowLineageRunHistoryRecord {
  const durationMs = workflowLineageRunDurationMs(run);
  const failureType = workflowLineageRunFailureType(run);
  return {
    runId: run.runId,
    functionId: run.functionId,
    ...(run.functionVersion ? { functionVersion: run.functionVersion } : {}),
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    status: workflowLineageRunStatus(run),
    mode: run.mode,
    startedAt: run.startedAt,
    ...(run.completedAt ? { completedAt: run.completedAt } : {}),
    timestamp: workflowLineageRunTimestamp(run),
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(run.actor ? { user: run.actor } : {}),
    ...(run.caller ? { caller: run.caller } : {}),
    sourceExecutor: "logic",
    ...(failureType ? { failureType } : {})
  };
}

function workflowLineageRunCallerKey(
  caller: LogicFunctionRunRecord["caller"]
): string | undefined {
  if (!caller?.resourceType || !caller.resourceId) return undefined;
  return `${caller.resourceType}:${caller.resourceId}`;
}

function workflowLineageOntologyResourceIdentity(node: WorkflowLineageResponse["nodes"][number]): { kind: "object_type" | "action_type"; resourceId: string } | null {
  if (node.kind !== "ontology" && node.kind !== "action") return null;
  const payload = node.payload && typeof node.payload === "object" && !Array.isArray(node.payload)
    ? node.payload as Record<string, unknown>
    : {};
  const governance = payload.workflowLineageGovernance && typeof payload.workflowLineageGovernance === "object" && !Array.isArray(payload.workflowLineageGovernance)
    ? payload.workflowLineageGovernance as Record<string, unknown>
    : {};
  const resourceId = node.kind === "action"
    ? (typeof governance.actionTypeId === "string" ? governance.actionTypeId : typeof payload.id === "string" ? payload.id : "")
    : (typeof payload.id === "string" ? payload.id : "");
  return resourceId.trim() ? { kind: node.kind === "action" ? "action_type" : "object_type", resourceId: resourceId.trim() } : null;
}

function workflowLineageEffectiveResourcePermission(
  projectRole: WorkflowLineageSecurityPrincipal["projectRole"],
  permissions: readonly string[]
): WorkflowLineageSecurityAnalysisResponse["resourcePermissions"][number]["effectivePermission"] {
  if (permissions.some((permission) => permission.toLowerCase() === "platform.admin")) return "platform_admin";
  if (projectRole === "owner") return "owner";
  if (projectRole === "member") return "editor";
  if (projectRole === "viewer") return "viewer";
  return "no_access";
}

function workflowLineageEffectiveOntologyPermission(
  projectRole: WorkflowLineageSecurityPrincipal["projectRole"],
  permissions: readonly string[]
): WorkflowLineageSecurityAnalysisResponse["permissions"][number]["effectivePermission"] {
  if (permissions.some((permission) => permission.toLowerCase() === "platform.admin")) return "platform_admin";
  if (projectRole === "owner") return "owner";
  if (projectRole === "member") return "editor";
  if (projectRole === "viewer") return "viewer";
  return "no_access";
}

function workflowLineageDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): NonNullable<WorkflowLineageStorageKernelMetadata["kernelRead"]> {
  return {
    kind: "workflow_lineage_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {})
  };
}

export function canWriteWorkflowLineage(user: PlatformWorkflowLineageUser): boolean {
  const permissions = new Set(user.permissions.map((permission) => permission.toLowerCase()));
  return permissions.has(PLATFORM_PERMISSION_PLATFORM_ADMIN)
    || permissions.has(PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE)
    || permissions.has("workflow-lineage.manage");
}

function workflowLineageRelationshipsKernel(options: {
  generatedAt: string;
  runtimeId: string;
  scope?: WorkflowLineageRequestScope;
  relationships: WorkflowLineageRelationships;
  relationshipRecords?: WorkflowLineageRelationshipsResponse["relationshipRecords"];
}): WorkflowLineageRelationshipsResponse["kernel"] {
  const kernel = platformDatasetKernelReadModelFromWorkflowLineageRelationships({
    generatedAt: options.generatedAt,
    runtimeId: options.runtimeId,
    ...(options.scope?.projectId ? { projectId: options.scope.projectId } : {}),
    relationships: options.relationships,
    ...(options.relationshipRecords ? { relationshipRecords: options.relationshipRecords } : {})
  });
  return kernel;
}

function workflowLineageRelationshipsStorage(
  generatedAt: string
): WorkflowLineageRelationshipsResponse["storage"] {
  return workflowLineageStorageMetadata({
    source: "workflow_lineage_relationships",
    generatedAt
  });
}
