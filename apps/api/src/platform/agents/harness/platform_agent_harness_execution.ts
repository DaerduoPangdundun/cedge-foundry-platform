import { randomUUID } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessCase,
  PlatformAgentHarnessCaseResult,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessRunRequest,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentTestRunRequest,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import type {
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters
} from "../platform_agent_contract.js";
import type { PlatformAgentRuntimeProfileId } from "../runtime/platform_agent_runtime_profile.js";
import type { PlatformAgentRuntimeHooks } from "../runtime/platform_agent_runtime_types.js";
import {
  aggregateAgentHarnessLlm,
  evaluateAgentHarnessAggregate,
  evaluateAgentHarnessCase
} from "./platform_agent_harness_evaluation.js";
import {
  nowIso,
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";
import {
  assertAgentScopeMatchesDraft,
  requireVerifiedAgentActor
} from "../access/platform_agent_service_scope.js";

export interface PlatformAgentHarnessExecutionHooks {
  beforeCase?: (testCase: PlatformAgentHarnessCase) => Promise<void>;
  afterCase?: (testCase: PlatformAgentHarnessCase, result: PlatformAgentHarnessCaseResult) => Promise<void>;
  progress?: () => Promise<PlatformAgentJobProgress | undefined>;
  job?: () => Promise<PlatformAgentJobRecord | undefined>;
  runtimeProfileId?: PlatformAgentRuntimeProfileId;
}

interface PlatformAgentHarnessExecutorDependencies {
  namespace: string;
  persistence: PlatformPersistenceService | undefined;
  requireDraft: (
    agentId: string,
    tenant?: PlatformTenantScope
  ) => Promise<PlatformAgentDraftRecord>;
  executeAgentTestRun: (
    agentId: string,
    request: PlatformAgentTestRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: { runtime?: PlatformAgentRuntimeHooks; runtimeProfileId?: PlatformAgentRuntimeProfileId }
  ) => Promise<PlatformAgentTestRunResponse>;
  saveHarnessRun: (run: PlatformAgentHarnessRunRecord) => Promise<PlatformAgentHarnessRunRecord>;
  listRuntimeDynamicNodeQueueResponse: (
    limit: number | undefined,
    filters?: PlatformAgentProjectResourceFilters
  ) => Promise<PlatformAgentRuntimeDynamicNodeQueueResponse>;
}

export function createPlatformAgentHarnessExecutor({
  requireDraft,
  executeAgentTestRun,
  saveHarnessRun,
  listRuntimeDynamicNodeQueueResponse
}: PlatformAgentHarnessExecutorDependencies) {
  async function executeAgentHarness(
    agentId: string,
    request: PlatformAgentHarnessRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: PlatformAgentHarnessExecutionHooks
  ): Promise<PlatformAgentHarnessRunRecord> {
    const draft = await requireDraft(agentId, request as PlatformTenantScope);
    const generatedAt = nowIso();
    const actor = requireVerifiedAgentActor(request.actor, "harness");
    assertAgentScopeMatchesDraft(request, draft);
    const cases = Array.isArray(request.cases) ? request.cases : [];
    if (!cases.length) {
      throw new PlatformAgentError("agent harness requires at least one case", 400);
    }
    if (cases.length > 25) {
      throw new PlatformAgentError("agent harness supports at most 25 cases per run", 400);
    }
    const results: PlatformAgentHarnessCaseResult[] = [];
    for (const testCase of cases) {
      await hooks?.beforeCase?.(testCase);
      const caseRuntimeBudget = testCase.runtimeBudget ?? request.runtimeBudget;
      const caseRuntimeBudgetSource = testCase.runtimeBudget
        ? "case"
        : request.runtimeBudget
          ? "run"
          : "default";
      const run = await executeAgentTestRun(agentId, {
        ...platformTenantScope(request),
        projectId: request.projectId,
        resourceId: request.resourceId,
        resourceType: request.resourceType,
        projectBinding: request.projectBinding,
        actor,
        credentialActor: request.credentialActor,
        input: stringValue(testCase.input, "Run a platform agent harness case."),
        variables: testCase.variables,
        ...(caseRuntimeBudget
          ? { runtimeBudget: caseRuntimeBudget }
          : {})
      }, context, {
        runtimeProfileId: hooks?.runtimeProfileId ?? "test_harness"
      });
      const needsHarnessJob = Boolean(testCase.expect?.runtimeDynamicNodeQueue);
      const needsRuntimeDynamicNodeQueueResponse = Boolean(
        testCase.expect?.runtimeDynamicNodeQueue?.terminalEvidenceNodeIds ||
        testCase.expect?.runtimeDynamicNodeQueue?.terminalEvidenceOwnerJobIds ||
        testCase.expect?.runtimeDynamicNodeQueue?.terminalEvidenceKinds ||
        testCase.expect?.runtimeDynamicNodeQueue?.terminalEvidenceStatuses
      );
      const needsHarnessProgress = Boolean(
        testCase.expect?.contextCompaction ||
        testCase.expect?.progressMetadata?.length ||
        testCase.expect?.runtimeDynamicSubplan ||
        testCase.expect?.runtimeContinuation ||
        needsHarnessJob
      );
      const harnessJob = needsHarnessJob
        ? await hooks?.job?.()
        : undefined;
      const progress = needsHarnessProgress
        ? harnessJob?.progress ?? await hooks?.progress?.()
        : undefined;
      const runtimeDynamicNodeQueue = needsRuntimeDynamicNodeQueueResponse
        ? await listRuntimeDynamicNodeQueueResponse(25, {
            ...platformTenantScope(request),
            projectId: request.projectId,
            resourceId: request.resourceId,
            resourceType: request.resourceType
          })
        : undefined;
      const assertions = evaluateAgentHarnessCase(testCase, run, progress, harnessJob, runtimeDynamicNodeQueue);
      const result: PlatformAgentHarnessCaseResult = {
        caseId: stringValue(testCase.caseId, run.runId),
        ...(testCase.title ? { title: testCase.title } : {}),
        input: run.input,
        passed: assertions.every((assertion) => assertion.passed),
        runtimeBudget: {
          source: caseRuntimeBudgetSource,
          ...(caseRuntimeBudget ? { budget: caseRuntimeBudget } : {})
        },
        assertions,
        run
      };
      results.push(result);
      await hooks?.afterCase?.(testCase, result);
    }
    const passed = results.filter((result) => result.passed).length;
    const aggregate = aggregateAgentHarnessLlm(results);
    const aggregateAssertions = evaluateAgentHarnessAggregate(request.aggregateExpect, aggregate);
    const aggregatePassed = aggregateAssertions.every((assertion) => assertion.passed);
    const tenant = platformTenantScope({
      organizationId: request.organizationId ?? request.credentialActor?.organizationId,
      spaceId: request.spaceId ?? request.credentialActor?.spaceId
    });
    const harnessRecord: PlatformAgentHarnessRunRecord = {
      ok: true,
      kind: "agent_harness_run",
      createdAt: generatedAt,
      generatedAt,
      harnessRunId: randomUUID(),
      agentId,
      actor,
      ...tenant,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      status: passed === results.length && aggregatePassed ? "passed" : "failed",
      total: results.length,
      passed,
      failed: results.length - passed,
      ...(aggregateAssertions.length ? { assertions: aggregateAssertions } : {}),
      aggregate,
      cases: results
    };
    return saveHarnessRun(harnessRecord);
  }

  return {
    executeAgentHarness
  };
}
