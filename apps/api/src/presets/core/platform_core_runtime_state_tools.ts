import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL, PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreResourceManagementOperations, PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import { mapPlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";
import {
  agentIdFromAgentInput,
  agentRuntimeFiltersFromAgentInput,
  agentRuntimeProviderActorFromAgentInput,
  booleanValue,
  firstStringValue,
  numberLimit,
  projectIdsFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  stringValue,
  tenantScopeFromAgentInput,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

function jobStatusCounts(jobs: Array<{ status?: string }>) {
  const counts: Record<string, number> = {};
  for (const job of jobs) {
    const status = job.status ?? "unknown";
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

export async function createListRuntimeStateToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const agents = dependencies.agents?.();
  const agentId = agentIdFromAgentInput(input);
  const filters = agentRuntimeFiltersFromAgentInput(input);
  const limit = numberLimit(record.limit, 8, 50);
  const includeRuns = booleanValue(record.includeRuns, true);
  const includeJobs = booleanValue(record.includeJobs, true);
  const includeHarness = booleanValue(record.includeHarness, true);
  const includeProviderUsage = booleanValue(record.includeProviderUsage, true);
  const includeRuntimeBudgetPolicy = booleanValue(record.includeRuntimeBudgetPolicy, true);

  if (!agents || !agentId) {
    const missing = [
      !agents ? "core.agents unavailable" : "",
      !agentId ? "agentId" : ""
    ].filter(Boolean);
    return {
      tool: PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
        input,
        `Agent runtime state requires ${missing.join(", ")}.`
      ),
      result: {
        ok: false,
        agentId,
        filters,
        error: `missing ${missing.join(", ")}`
      }
    };
  }

  const notes: string[] = [];
  const noteError = (label: string, error: unknown) => {
    notes.push(`${label} unavailable: ${error instanceof Error ? error.message : String(error)}`);
  };
  try {
    const [
      runsResult,
      jobsResult,
      harnessRunsResult,
      harnessSuitesResult,
      providerUsageResult,
      runtimeBudgetPolicyResult
    ] = await Promise.allSettled([
      includeRuns ? agents.listRuns(agentId, limit, filters) : Promise.resolve(null),
      includeJobs ? agents.listJobs(agentId, limit, filters) : Promise.resolve(null),
      includeHarness ? agents.listHarnessRuns(agentId, limit, filters) : Promise.resolve(null),
      includeHarness ? agents.listHarnessSuites(agentId, limit, filters) : Promise.resolve(null),
      includeProviderUsage && agents.getProviderUsageSnapshot
        ? agents.getProviderUsageSnapshot(agentId, filters, agentRuntimeProviderActorFromAgentInput(input))
        : Promise.resolve(null),
      includeRuntimeBudgetPolicy && agents.getRuntimeBudgetPolicy
        ? agents.getRuntimeBudgetPolicy(agentId, filters)
        : Promise.resolve(null)
    ]);
    throwIfAborted(runOptions.signal);

    const runs = runsResult.status === "fulfilled" ? runsResult.value : null;
    const jobs = jobsResult.status === "fulfilled" ? jobsResult.value : null;
    const harnessRuns = harnessRunsResult.status === "fulfilled" ? harnessRunsResult.value : null;
    const harnessSuites = harnessSuitesResult.status === "fulfilled" ? harnessSuitesResult.value : null;
    const providerUsage = providerUsageResult.status === "fulfilled" ? providerUsageResult.value : null;
    const runtimeBudgetPolicy = runtimeBudgetPolicyResult.status === "fulfilled" ? runtimeBudgetPolicyResult.value : null;
    if (runsResult.status === "rejected") noteError("Agent runs", runsResult.reason);
    if (jobsResult.status === "rejected") noteError("Agent jobs", jobsResult.reason);
    if (harnessRunsResult.status === "rejected") noteError("Agent harness runs", harnessRunsResult.reason);
    if (harnessSuitesResult.status === "rejected") noteError("Agent harness suites", harnessSuitesResult.reason);
    if (providerUsageResult.status === "rejected") noteError("Agent provider usage", providerUsageResult.reason);
    if (runtimeBudgetPolicyResult.status === "rejected") noteError("Agent runtime budget policy", runtimeBudgetPolicyResult.reason);

    const jobRows = jobs?.jobs ?? [];
    const suiteRows = harnessSuites?.suites ?? [];
    const runRows = runs?.runs ?? [];
    return {
      tool: PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
        input,
        `Listed runtime state for agent ${agentId}: ${runRows.length} run(s), ${jobRows.length} job(s), ${suiteRows.length} harness suite(s).`
      ),
      result: {
        ok: true,
        agentId,
        filters,
        limit,
        ...(runs ? {
          runs: {
            total: runs.total,
            runs: runs.runs.slice(0, limit)
          }
        } : {}),
        ...(jobs ? {
          jobs: {
            total: jobs.total,
            statusCounts: jobStatusCounts(jobRows),
            jobs: jobRows.slice(0, limit)
          }
        } : {}),
        ...(harnessRuns || harnessSuites ? {
          harness: {
            ...(harnessSuites ? {
              suiteTotal: harnessSuites.total,
              suites: harnessSuites.suites.slice(0, limit)
            } : {}),
            ...(harnessRuns ? {
              runTotal: harnessRuns.total,
              runs: harnessRuns.runs.slice(0, limit)
            } : {})
          }
        } : {}),
        ...(providerUsage ? {
          providerUsage: {
            provider: providerUsage.provider,
            model: providerUsage.model,
            pressure: providerUsage.pressure,
            windows: providerUsage.windows
          }
        } : {}),
        ...(runtimeBudgetPolicy ? {
          runtimeBudgetPolicy: {
            configured: Boolean(runtimeBudgetPolicy.record),
            policy: runtimeBudgetPolicy.policy,
            ...(runtimeBudgetPolicy.record ? { record: runtimeBudgetPolicy.record } : {})
          }
        } : {}),
        ...(notes.length ? { notes } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL, input, `Agent runtime state failed: ${message}`),
      result: {
        ok: false,
        agentId,
        filters,
        error: message
      }
    };
  }
}

function combineAipUsageSummaries(
  summaries: Array<Awaited<ReturnType<PlatformCoreResourceManagementOperations["listAipUsage"]>>>
) {
  const records = summaries.flatMap((summary) => summary.records ?? []);
  return {
    status: summaries.some((summary) => summary.status === "connected") ? "connected" : "missing",
    generatedAt: summaries[0]?.generatedAt ?? new Date().toISOString(),
    totals: {
      requests: summaries.reduce((total, summary) => total + summary.totals.requests, 0),
      promptTokens: summaries.reduce((total, summary) => total + summary.totals.promptTokens, 0),
      completionTokens: summaries.reduce((total, summary) => total + summary.totals.completionTokens, 0),
      totalTokens: summaries.reduce((total, summary) => total + summary.totals.totalTokens, 0),
      rateLimitHits: summaries.reduce((total, summary) => total + summary.totals.rateLimitHits, 0),
      projectCount: new Set(records.map((record) => record.projectId).filter(Boolean)).size,
      resourceCount: new Set(records.map((record) => record.resourceId).filter(Boolean)).size,
      userCount: new Set(records.map((record) => record.userId).filter(Boolean)).size,
      modelCount: new Set(records.map((record) => record.modelId).filter(Boolean)).size
    },
    byModel: summaries.flatMap((summary) => summary.byModel ?? []).slice(0, 20),
    byProject: summaries.flatMap((summary) => summary.byProject ?? []).slice(0, 20),
    records
  };
}

export async function createListResourceManagementToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const resourceManagement = dependencies.resourceManagement?.();
  const tenantScope = tenantScopeFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project";
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const projectIds = projectIdsFromAgentInput(input).slice(0, projectLimit);
  const limit = numberLimit(record.limit, 100, 500);
  const includeAipUsage = booleanValue(record.includeAipUsage, true);
  const includeResourceQueues = booleanValue(record.includeResourceQueues, true);
  const includeUsageCost = booleanValue(record.includeUsageCost, false);
  const includeBudgets = booleanValue(record.includeBudgets, false);
  const includeAnomalyDetectors = booleanValue(record.includeAnomalyDetectors, false);
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  const modelId = stringValue(record.modelId);
  const userId = firstStringValue(record.userId, record.actor, recordValue(record.credentialActor).userId);

  if (!resourceManagement) {
    return {
      tool: PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL, input, "Resource Management service is unavailable for this runtime."),
      result: {
        ok: false,
        scope: accountScope ? "account" : "current_project",
        tenantScope,
        projectIds,
        error: "core.resourceManagement unavailable"
      }
    };
  }

  const notes: string[] = [];
  const noteError = (label: string, error: unknown) => {
    notes.push(`${label} unavailable: ${error instanceof Error ? error.message : String(error)}`);
  };
  if (includeUsageCost && !resourceManagement.listUsageCost) notes.push("Resource Management usage cost unavailable: service method listUsageCost is not registered.");
  if (includeBudgets && !resourceManagement.listBudgets) notes.push("Resource Management budgets unavailable: service method listBudgets is not registered.");
  if (includeAnomalyDetectors && !resourceManagement.listAnomalyDetectors) notes.push("Resource Management anomaly detection unavailable: service method listAnomalyDetectors is not registered.");
  const scopedProjectIds = projectIds.length ? projectIds : [undefined];
  try {
    const [
      aipUsageResult,
      resourceQueuesResult,
      usageCostResult,
      budgetsResult,
      anomalyDetectionResult
    ] = await Promise.allSettled([
      includeAipUsage
        ? mapPlatformCoreCatalogFanout(
            scopedProjectIds,
            (projectId) => resourceManagement.listAipUsage({
              ...tenantScope,
              ...(projectId ? { projectId } : {}),
              ...(resourceId ? { resourceId } : {}),
              ...(modelId ? { modelId } : {}),
              ...(userId ? { userId } : {}),
              limit
            })
          ).then(combineAipUsageSummaries)
        : Promise.resolve(null),
      includeResourceQueues ? resourceManagement.listResourceQueues(tenantScope) : Promise.resolve(null),
      includeUsageCost && resourceManagement.listUsageCost
        ? resourceManagement.listUsageCost({
            ...tenantScope,
            ...(projectIds[0] && !accountScope ? { projectId: projectIds[0] } : {}),
            ...(resourceId ? { resourceId } : {}),
            ...(resourceType ? { resourceType } : {}),
            ...(userId ? { userId } : {}),
            limit
          })
        : Promise.resolve(null),
      includeBudgets && resourceManagement.listBudgets
        ? resourceManagement.listBudgets(tenantScope)
        : Promise.resolve(null),
      includeAnomalyDetectors && resourceManagement.listAnomalyDetectors
        ? resourceManagement.listAnomalyDetectors(tenantScope)
        : Promise.resolve(null)
    ]);
    throwIfAborted(runOptions.signal);
    if (aipUsageResult.status === "rejected") noteError("Resource Management AIP usage", aipUsageResult.reason);
    if (resourceQueuesResult.status === "rejected") noteError("Resource Management queues", resourceQueuesResult.reason);
    if (usageCostResult.status === "rejected") noteError("Resource Management usage cost", usageCostResult.reason);
    if (budgetsResult.status === "rejected") noteError("Resource Management budgets", budgetsResult.reason);
    if (anomalyDetectionResult.status === "rejected") noteError("Resource Management anomaly detection", anomalyDetectionResult.reason);
    const aipUsage = aipUsageResult.status === "fulfilled" ? aipUsageResult.value : null;
    const resourceQueues = resourceQueuesResult.status === "fulfilled" ? resourceQueuesResult.value : null;
    const usageCost = usageCostResult.status === "fulfilled" ? usageCostResult.value : null;
    const budgets = budgetsResult.status === "fulfilled" ? budgetsResult.value : null;
    const anomalyDetection = anomalyDetectionResult.status === "fulfilled" ? anomalyDetectionResult.value : null;
    const queueCount = resourceQueues?.queues.length ?? 0;
    return {
      tool: PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
        input,
        `Listed Resource Management snapshot: ${aipUsage?.totals.requests ?? 0} AIP request(s), ${queueCount} queue(s).`
      ),
      result: {
        ok: true,
        scope: accountScope ? "account" : "current_project",
        tenantScope,
        projectIds,
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(aipUsage ? { aipUsage } : {}),
        ...(resourceQueues ? { resourceQueues } : {}),
        ...(usageCost ? { usageCost } : {}),
        ...(budgets ? { budgets } : {}),
        ...(anomalyDetection ? { anomalyDetection } : {}),
        ...(notes.length ? { notes } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL, input, `Resource Management snapshot failed: ${message}`),
      result: {
        ok: false,
        scope: accountScope ? "account" : "current_project",
        tenantScope,
        projectIds,
        error: message
      }
    };
  }
}
