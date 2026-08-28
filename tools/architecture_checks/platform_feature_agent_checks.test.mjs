import assert from "node:assert/strict";
import test from "node:test";

import { checkAgentStudioBackendBoundary } from "./platform_feature_agent_checks.mjs";

test("checkAgentStudioBackendBoundary rejects unbounded Agent awareness catalog fanout", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agent_awareness_provider.ts",
    [
      "const applicationResults = await Promise.allSettled(applicationScopes.map(readApplication));",
      "const codeRows = await Promise.all(repositories.map(readRepository));",
      "const agentCatalog = await Promise.all(agentCatalogScopes.map(readAgent));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /shared bounded concurrency contract/);
  assert.match(errors.join("\n"), /must not restore unbounded project or repository fanout/);
});

test("checkAgentStudioBackendBoundary rejects cross-tenant fallback harness claims", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agent_harness_store.ts",
    [
      "platformTenantScope(run)",
      "platformTenantScope(suite)",
      "agents.agent.harness.completed",
      "harnessStoreKey",
      "agent-harness-run.upsert",
      "agent-harness-suite.upsert",
      "claimDueAgentHarnessSuites",
      "recordScheduledJobResult"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /fallback scheduler claims must filter suites by tenant scope/);
  assert.match(errors.join("\n"), /completion must update the suite in the completed job tenant/);
});

test("checkAgentStudioBackendBoundary rejects tenant loss in queued Agent execution", () => {
  const cases = [
    {
      file: "apps/api/src/platform/agents/platform_agent_job_execution.ts",
      source: "createPlatformAgentJobExecutor executeNextJob claimNextRuntimeDynamicNodes executePlatformAgentPlanDag prepareClaimedAgentRunJobResume executeClaimedHarnessSuiteJob",
      expected: /claimed job tenant/
    },
    {
      file: "apps/api/src/platform/agents/platform_agent_run_job_resume.ts",
      source: "prepareClaimedAgentRunJobResume platformAgentJobRuntimeContinuationWorkItems selectPlatformAgentRuntimeContinuation claimPlatformAgentRuntimeDynamicSubplanLease consumeAgentRunJobContext",
      expected: /resumed Agent jobs/
    },
    {
      file: "apps/api/src/platform/agents/platform_agent_harness_suite_job_execution.ts",
      source: "executeClaimedHarnessSuiteJob executeAgentHarness updateHarnessSuiteCaseProgress recordScheduledJobResult finalizeAgentJobAttemptHistory",
      expected: /queued harness workers/
    }
  ];

  for (const candidate of cases) {
    const errors = [];
    checkAgentStudioBackendBoundary(candidate.file, candidate.source, errors);
    assert.match(errors.join("\n"), candidate.expected);
  }
});

test("checkAgentStudioBackendBoundary rejects cross-tenant progress fanout", () => {
  for (const file of [
    "apps/api/src/platform/agents/platform_agent_progress_hub.ts",
    "apps/api/src/platform/agents/platform_agent_progress_redis.ts"
  ]) {
    const errors = [];
    checkAgentStudioBackendBoundary(
      file,
      "progressPublicationMatchesScope(publication, filters)",
      errors
    );
    assert.match(errors.join("\n"), /progress subscriptions must isolate tenant fanout/);
  }
});

test("checkAgentStudioBackendBoundary rejects fixed-window published function lookups", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agents.ts",
    [
      "export function createPlatformAgentStudioService() {",
      "  return {",
      "    getPublishedFunction: async (functionId, filters = {}) => {",
      "      const drafts = await listPublishedFunctionDrafts(500, filters);",
      "      return drafts.find((candidate) => candidate.publishedFunction?.functionId === functionId);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /published function id reads must use exact draft lookup/);
  assert.match(errors.join("\n"), /must not scan a fixed 500 draft window/);
});

test("checkAgentStudioBackendBoundary requires paged published function registry scans", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agent_draft_store.ts",
    [
      "export function createPlatformAgentDraftStore() {",
      "  return {",
      "    listPublishedFunctionDrafts: async (limit, filters = {}) => {",
      "      return (await listDraftRecords(limit, filters))",
      "        .filter((draft) => draft.status === \"published\" && Boolean(draft.publishedFunction));",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /registry must page published drafts/);
  assert.match(errors.join("\n"), /listAgentDraftsPage/);
  assert.match(errors.join("\n"), /seenCursors/);
});

test("checkAgentStudioBackendBoundary rejects compensated Agent project-resource creation", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agents.ts",
    [
      "const resource = await options.projects.createResource(projectId, request);",
      "try { await save(draft, 'agents.agent.created'); } catch (error) {",
      "  await options.projects.deleteResource(projectId, resource.resourceId);",
      "  throw new Error('agent create failed and its auto-created project resource could not be compensated');",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must commit its draft and project resource atomically/);
  assert.match(errors.join("\n"), /prepareAgentProjectResourceCreate/);
  assert.match(errors.join("\n"), /projectResourceOperations/);
});

test("checkAgentStudioBackendBoundary rejects Agent run entrypoints that bypass Handle and Driver", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agent_run_execution.ts",
    [
      "createPlatformAgentRunExecutor",
      "runPublishedAgentFunction",
      "executePublishedAgentRunRecord",
      "executeAgentTestRun",
      'import { runAgentWithToolRuntime } from "./platform_agent_runtime.js";',
      "agents.agent.tested",
      "requireDraft(agentId, platformTenantScope(request",
      "requireDraft(agentId, platformTenantScope(request"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /governed Handle\/Driver boundary/);
});

test("checkAgentStudioBackendBoundary requires the default Driver to own runtime cancellation", () => {
  const errors = [];

  checkAgentStudioBackendBoundary(
    "apps/api/src/platform/agents/platform_agent_runtime_driver.ts",
    "createPlatformAgentHandle PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID runAgentWithToolRuntime",
    errors
  );

  assert.match(errors.join("\n"), /context\.signal/);
  assert.match(errors.join("\n"), /handle\.cancel/);
  assert.match(errors.join("\n"), /resumePlatformAgentHandle/);
  assert.match(errors.join("\n"), /resolvePlatformAgentRuntimeProfile/);
});
