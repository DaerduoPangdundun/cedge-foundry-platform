function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

export function checkAgentStudioBackendBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts") {
    for (const token of [
      "AGENT_AWARENESS_SCOPE_READ_CONCURRENCY",
      "AGENT_AWARENESS_CODE_REPOSITORY_READ_CONCURRENCY",
      "settleMapWithConcurrency",
      "mapWithConcurrency"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent awareness catalog fanout must use the shared bounded concurrency contract (${token})`);
      }
    }
    if ((source.match(/settleMapWithConcurrency\(/g)?.length ?? 0) < 18) {
      errors.push(`${file}: every project-scoped Agent awareness catalog fanout must remain independently settled and concurrency-bounded`);
    }
    if (/Promise\.allSettled\(\s*[A-Za-z_$][\w$]*\.map\(/s.test(source)
      || /Promise\.all\(\s*(?:agentCatalogScopes|repositories)\.map\(/s.test(source)) {
      errors.push(`${file}: Agent awareness must not restore unbounded project or repository fanout`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agents.ts") {
    // The service is intentionally a composition root.  Persistence, draft
    // validation, registry reads, and queued execution live in their bounded
    // operation/store modules; keeping the old inline-token requirements here
    // made the gate report false positives after the split.
    for (const token of [
      "PlatformAgentStudioService",
      "PlatformPersistenceService",
      "requireAgentDedicatedPersistence",
      "createPlatformAgentJobExecutor",
      "createPlatformAgentHarnessExecutor",
      "createPlatformAgentRunExecutor",
      "createPlatformAgentDraftOperations",
      "createPlatformAgentRegistryOperations",
      "createPlatformAgentSessionOperations",
      "createPlatformAgentJobOperations",
      "requireAgentTenantScope",
      "providerUsageAlertRecord",
      "persistence.writeBatch"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio composition root must wire the persisted platform contract (${token})`);
      }
    }
    const registryDelegated = source.includes("createPlatformAgentRegistryOperations");
    if (!registryDelegated && !source.includes("loadPublishedFunctionDraft(functionId")) {
      errors.push(`${file}: Agent Studio published function id reads must use exact draft lookup instead of bounded list scans`);
    }
    if (source.includes("listPublishedFunctionDrafts(500")) {
      errors.push(`${file}: Agent Studio published function id reads must not scan a fixed 500 draft window`);
    }
    if (source.includes("requireDraft(agentId);")) {
      errors.push(`${file}: authenticated Agent operations must not load drafts without tenant scope`);
    }
    if (!source.includes("createPlatformAgentJobOperations")) {
      const scheduledHarnessStart = source.indexOf("enqueueDueHarnessSuiteJobs: async");
      const scheduledHarnessEnd = source.indexOf("listJobs: async", scheduledHarnessStart);
      const scheduledHarnessSource = scheduledHarnessStart >= 0
        ? source.slice(scheduledHarnessStart, scheduledHarnessEnd >= 0 ? scheduledHarnessEnd : undefined)
        : "";
      if (!scheduledHarnessSource.includes("...platformTenantScope(suite)")
        && !scheduledHarnessSource.includes("...requireAgentTenantScope(suite)")) {
        errors.push(`${file}: scheduled Agent harness jobs must reload drafts in the claimed suite tenant`);
      }
    }
    for (const token of ["#windchill", "#agent/windchill", "plugins/windchill"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio platform service must stay source-neutral and must not import ${token}`);
      }
    }
    if (!source.includes("createPlatformAgentDraftOperations")) {
      for (const token of ["prepareAgentProjectResourceCreate", "projectResourceCreateOperations", "projectResourceOperations"]) {
        if (!source.includes(token)) {
          errors.push(`${file}: Agent creation must delegate atomic project-resource planning to the draft operation boundary (${token})`);
        }
      }
      for (const token of [
        "options.projects.deleteResource(",
        "options.projects.archiveResource(",
        "could not be compensated",
        "compensationError"
      ]) {
        if (source.includes(token)) {
          errors.push(`${file}: Agent creation must commit its draft and project resource atomically instead of compensating split writes (${token})`);
        }
      }
    }
    for (const token of [
      "async function runPublishedAgentFunction",
      "async function executePublishedAgentRunRecord",
      "async function executeAgentTestRun",
      "async function executeAgentHarness",
      "executeNextJob: async",
      "function assertAgentProjectResource",
      "function appendAgentJobAttemptHistory"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio service must delegate extracted run/scope/job helper owner token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_draft_operations.ts") {
    for (const token of [
      "agents.agent.created",
      "agents.agent.updated",
      "agents.agent.published",
      "validateAgentDraft",
      "prepareAgentProjectResourceCreate",
      "projectResourceCreateOperations",
      "projectResourceOperations",
      "agent publish validation failed",
      "await defaultModel(request)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent draft operations must own persisted create/update/publish behavior (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_registry_operations.ts") {
    for (const token of ["listPublishedApps", "getPublishedApp", "loadPublishedFunctionDraft(functionId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent published registry operations must use the exact scoped draft lookup (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_operations.ts") {
    const scheduledHarnessStart = source.indexOf("enqueueDueHarnessSuiteJobs: async");
    const scheduledHarnessEnd = source.indexOf("listJobs: async", scheduledHarnessStart);
    const scheduledHarnessSource = scheduledHarnessStart >= 0
      ? source.slice(scheduledHarnessStart, scheduledHarnessEnd >= 0 ? scheduledHarnessEnd : undefined)
      : "";
    if (!scheduledHarnessSource.includes("...platformTenantScope(suite)")
      && !scheduledHarnessSource.includes("...requireAgentTenantScope(suite)")) {
      errors.push(`${file}: scheduled Agent harness jobs must reload drafts in the claimed suite tenant`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_persistence.ts") {
    if (!source.includes("getAgentDraftByPublishedFunctionId")) {
      errors.push(`${file}: Agent Studio persistence must expose exact published function draft lookup`);
    }
    if (!source.includes("listAgentDraftsPage")) {
      errors.push(`${file}: Agent Studio persistence must expose paged draft reads for registry scans`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_execution.ts") {
    for (const token of [
      "createPlatformAgentJobExecutor",
      "executeNextJob",
      "claimNextRuntimeDynamicNodes",
      "executePlatformAgentPlanDag",
      "prepareClaimedAgentRunJobResume",
      "executeClaimedHarnessSuiteJob"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio job execution module must own queued worker token ${token}`);
      }
    }
    if ((source.match(/\.\.\.platformTenantScope\(claimedWithAttempt\)/g)?.length ?? 0) < 2) {
      errors.push(`${file}: queued Agent workers must preserve the claimed job tenant for job reloads and runs`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_run_job_resume.ts") {
    for (const token of [
      "prepareClaimedAgentRunJobResume",
      "platformAgentJobRuntimeContinuationWorkItems",
      "selectPlatformAgentRuntimeContinuation",
      "claimPlatformAgentRuntimeDynamicSubplanLease",
      "consumeAgentRunJobContext"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio run job resume module must own resume and dynamic lease token ${token}`);
      }
    }
    if (!source.includes("...platformTenantScope(claimedWithAttempt)")) {
      errors.push(`${file}: resumed Agent jobs must reload drafts in the claimed job tenant`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_harness_suite_job_execution.ts") {
    for (const token of [
      "executeClaimedHarnessSuiteJob",
      "executeAgentHarness",
      "updateHarnessSuiteCaseProgress",
      "recordScheduledJobResult",
      "finalizeAgentJobAttemptHistory"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio harness suite job execution module must own suite worker token ${token}`);
      }
    }
    if ((source.match(/\.\.\.platformTenantScope\(claimedWithAttempt\)/g)?.length ?? 0) < 2) {
      errors.push(`${file}: queued harness workers must preserve the claimed job tenant for suite reads and runs`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_harness_execution.ts") {
    if (source.includes("persistence.appendEvent")) {
      errors.push(`${file}: Agent harness execution must not split completion audit from harness record persistence`);
    }
    for (const token of [
      "createPlatformAgentHarnessExecutor",
      "executeAgentHarness",
      "evaluateAgentHarnessCase",
      "aggregateAgentHarnessLlm"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio harness execution module must own harness orchestration token ${token}`);
      }
    }
    if (!source.includes("listRuntimeDynamicNodeQueueResponse(25, {\n            ...platformTenantScope(request)")) {
      errors.push(`${file}: Agent harness runtime queue assertions must read the active run tenant`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_progress_hub.ts") {
    for (const token of [
      "progressSubscriptionKey",
      "platformTenantScope(publication.job)",
      "platformTenantScope(filters)",
      "scopeFiltersOverlap"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: in-process Agent progress subscriptions must isolate tenant fanout (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_progress_redis.ts") {
    for (const token of [
      "platformTenantScope(publication.job)",
      "platformTenantScope(filters)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis Agent progress subscriptions must isolate tenant fanout (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_harness_store.ts") {
    for (const token of [
      "platformTenantScope(run)",
      "platformTenantScope(suite)",
      "agents.agent.harness.completed",
      "harnessStoreKey"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent harness state and completion audit must commit atomically with tenant isolation (${token})`);
      }
    }
    const claimStart = source.indexOf("async function claimDueHarnessSuiteRecords");
    const claimEnd = source.indexOf("function normalizeHarnessCases", claimStart);
    const claimSource = claimStart >= 0 ? source.slice(claimStart, claimEnd >= 0 ? claimEnd : undefined) : "";
    if (!claimSource.includes(".filter((suite) => harnessTenantMatches(suite, scopedFilters))")) {
      errors.push(`${file}: Agent harness fallback scheduler claims must filter suites by tenant scope`);
    }
    const resultStart = source.indexOf("async function recordScheduledJobResult");
    const resultEnd = source.indexOf("return {", resultStart);
    const resultSource = resultStart >= 0 ? source.slice(resultStart, resultEnd >= 0 ? resultEnd : undefined) : "";
    if (!resultSource.includes("...platformTenantScope(job)")) {
      errors.push(`${file}: scheduled Agent harness completion must update the suite in the completed job tenant`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_store.ts") {
    for (const token of [
      "platformTenantScope(job)",
      "platformTenantScope(filters)",
      "agents.agent.job.saved",
      "jobKey"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent job state and audit must commit atomically with tenant isolation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_run_execution.ts") {
    for (const token of [
      "createPlatformAgentRunExecutor",
      "runPublishedAgentFunction",
      "executePublishedAgentRunRecord",
      "executeAgentTestRun",
      "executePlatformAgentRuntimeWithHandle",
      "agents.agent.tested"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio run execution module must own published/test run token ${token}`);
      }
    }
    if (source.includes('from "./platform_agent_runtime.js"')) {
      errors.push(`${file}: production Agent run entrypoints must route through the governed Handle/Driver boundary`);
    }
    if (source.split("executePlatformAgentRuntimeWithHandle({").length - 1 < 3) {
      errors.push(`${file}: every Agent run entrypoint must route through the governed Handle/Driver boundary`);
    }
    if (
      !source.includes("runtimeOptionsForDraft(draft, tenant)")
      || source.split("await executionRuntimeOptions(").length - 1 < 3
    ) {
      errors.push(`${file}: every Agent run entrypoint must resolve runtime budget policy in the authenticated tenant`);
    }
    const tenantAwareDraftLoad = "requireDraft(agentId, platformTenantScope(request";
    if (source.split(tenantAwareDraftLoad).length - 1 < 2) {
      errors.push(`${file}: published and test Agent runs must load drafts in the authenticated tenant`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_driver.ts") {
    for (const token of [
      "createPlatformAgentHandle",
      "resumePlatformAgentHandle",
      "PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID",
      "runAgentWithToolRuntime",
      "resolvePlatformAgentRuntimeProfile",
      "capabilities.resume",
      "context.signal",
      "handle.cancel"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: default Agent Driver must own governed runtime boundary token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_service_scope.ts") {
    for (const token of [
      "PLATFORM_AGENT_AREA",
      "requireVerifiedAgentActor",
      "assertAgentScopeMatchesDraft",
      "prepareAgentProjectResourceCreate",
      "getResourceCreateOperations",
      "requireAgentTenantScope(tenant)",
      "atomic agent project resource creation is unavailable",
      "assertAgentProjectResource",
      "projectBindingFromResource"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio service scope module must own project scope token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_attempts.ts") {
    for (const token of [
      "appendAgentJobAttemptHistory",
      "finalizeAgentJobAttemptHistory",
      "attemptHistory"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio job attempt module must own attempt history token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_draft_store.ts") {
    for (const token of [
      "agent-draft.upsert",
      "normalizeAgentDraftRecord",
      "projectResourceOperations",
      "getResourceUpdateOperations",
      "projectContextMatches",
      "platformTenantScope(saveOptions.tenant)",
      "platformTenantScope(filters)",
      "draftKey",
      "fallbackDrafts",
      "listAgentDraftsPage",
      "status: \"published\"",
      "publishedFunctionDraftCursorKey",
      "seenCursors"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio draft store must own draft persistence token ${token}`);
      }
    }
    if (source.includes("return (await listDraftRecords(limit, filters))")) {
      errors.push(`${file}: Agent Studio published function registry must page published drafts instead of reusing bounded draft lists`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_run_store.ts") {
    for (const token of [
      "agent-run.upsert",
      "agents.agent.run.completed",
      "agents.agent.run.feedback",
      "runKey",
      "fallbackRunsForTenant",
      "platformTenantScope(tenantScope)",
      "agentRunResponseFromRecord"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio run store must own run persistence token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_session_store.ts") {
    for (const token of ["agent-runtime-session.upsert", "writeBatch", "agents.agent.session.created"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent runtime session state and audit must commit atomically (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_session_file_store.ts") {
    for (const token of ["agent-runtime-session-files.upsert", "writeBatch", "agents.agent.session.files_uploaded"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent runtime session file metadata and audit must commit atomically (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_provider_usage_ledger.ts") {
    for (const token of ["providerUsageKey", "providerOrganizationUsageKey", "providerUserUsageKey", "providerTeamUsageKey", "platformTenantScope(scope)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent provider usage windows must include complete tenant identity (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_harness_store.ts") {
    for (const token of [
      "agent-harness-run.upsert",
      "agent-harness-suite.upsert",
      "claimDueAgentHarnessSuites",
      "recordScheduledJobResult"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio harness store must own harness persistence token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_budget_store.ts") {
    for (const token of [
      "agent-runtime-budget-policy.upsert",
      "agents.agent.runtime_budget_policy.upserted",
      "mergeRuntimeBudgetPolicies",
      "platformTenantScope(filters)",
      "platformTenantScope(tenant)",
      "policyKey",
      "writeBatch",
      "runtimeBudgetPolicyResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime budget store must own budget policy persistence token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_contract.ts") {
    for (const token of [
      "PlatformAgentOperationContext",
      "PlatformAgentStudioService",
      "PlatformAgentStudioServiceOptions",
      "PlatformObjectService",
      "PlatformToolService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio contract module must expose runtime service interfaces (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_model.ts") {
    for (const token of [
      "PlatformAgentError",
      "normalizeVariables",
      "objectSetIdsFromVariables",
      "mergeObjectSetIds",
      "defaultGovernance",
      "defaultInstructions",
      "isLegacyRuntimeAssistantAgent",
      "agentDraftResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio model module must own draft normalization token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_validation.ts") {
    for (const token of [
      "validateAgentDraft",
      "getSavedObjectSet",
      "agentObjectReadAccess",
      "pushValidationIssue"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio validation module must own saved ObjectSet validation token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime.ts") {
    for (const token of [
      "OpenAICompatibleChat",
      "createAipLlmProviderConfig",
      "runAgentModelToolLoopRuntime",
      "runAgentWithToolRuntime"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime module must own tool and LLM execution token ${token}`);
      }
    }
    for (const token of [
      "function bindingObjectScope",
      "function collectAgentObjectSchemaContext",
      "export async function runAgentPreModelRuntimeContext",
      "export async function runAgentObjectSchemaRuntimeContext",
      "async function executeModelToolCall",
      "export async function runAgentModelToolCallBatch",
      "export async function runAgentModelToolCallWorkItem",
      "export async function runAgentModelToolLoopContinuationWorkItems",
      "export async function runAgentModelToolLoopDurableDynamicSubplanWorkItems",
      "export async function runAgentStandaloneDynamicSubplanWorkItems",
      "function runtimeDynamicToolCallCheckpoint"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime module must not reabsorb extracted runtime ownership (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_context.ts") {
    for (const token of [
      "runAgentPreModelRuntimeContext",
      "runAgentPreModelRuntimeDag",
      "runAgentObjectSchemaRuntimeContext",
      "runAgentLongTurnMemoryRuntimeContext",
      "validateDynamicQueryObjectTypeSelection"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime context module must own pre-model context token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_tool_calls.ts") {
    for (const token of [
      "executeModelToolCall",
      "runAgentModelToolCallBatch",
      "runAgentModelToolCallWorkItem",
      "validateDynamicQueryObjectTypeSelection",
      "agentToolRunInput",
      "readToolCheckpoint"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime tool-call module must own model-requested tool execution token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_work_items.ts") {
    for (const token of [
      "runAgentModelToolLoopContinuationWorkItems",
      "runAgentModelToolLoopDurableDynamicSubplanWorkItems",
      "runAgentStandaloneDynamicSubplanWorkItems",
      "runtimeDynamicToolCallCheckpoint",
      "runAgentModelToolCallBatch",
      "runAgentModelToolCallWorkItem"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime work-item module must own continuation and dynamic subplan token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_messages.ts") {
    for (const token of [
      "buildAgentToolLoopMessages",
      "toolDefinitionsForBindings",
      "deterministicAgentAnswer",
      "finalAgentAnswer"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime messages module must own message and answer token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime_tools.ts") {
    for (const token of [
      "runBoundAgentTools",
      "runConfiguredPostQueryCommandTools",
      "runConfiguredLongTurnMemoryTools",
      "agentRequestToolArguments",
      "agentToolRunInput"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio runtime tools module must own tool execution token ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_apps.ts") {
    for (const token of [
      "#shared/agents",
      "PlatformAgentPublishedAppsResponse",
      "platformAgentPublishedAppSummary",
      "references",
      "assetReferences",
      "ontology_object_type",
      "saved_object_set",
      "tool",
      "agent.published"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio published app read model must expose normalized application asset metadata (${token})`);
      }
    }
  }
}
