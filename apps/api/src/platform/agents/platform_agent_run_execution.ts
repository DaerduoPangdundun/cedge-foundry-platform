import { randomUUID } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest,
  PlatformAgentTestRunRequest,
  PlatformAgentTestRunResponse,
  PlatformAgentValidationResult
} from "#shared/agents";
import type { LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  type PlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import {
  requireAgentTenantScope as platformTenantScope
} from "./platform_agent_tenant_scope.js";
import type {
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import {
  agentFunctionInputText,
  agentFunctionSession,
  agentFunctionVariables
} from "./platform_agent_published_functions.js";
import { executePlatformAgentRuntimeWithHandle } from "./platform_agent_runtime_driver.js";
import type { PlatformAgentRuntimeResumeState } from "./platform_agent_runtime_driver.js";
import type { PlatformAgentRuntimeProfileId } from "./platform_agent_runtime_profile.js";
import { runtimeVariablesFromParameterInputs } from "./platform_agent_parameter_inputs.js";
import type {
  AgentToolRuntimeResult,
  PlatformAgentRuntimeHooks
} from "./platform_agent_runtime_types.js";
import {
  assertAgentProjectResource,
  assertAgentScopeMatchesDraft,
  PLATFORM_AGENT_AREA,
  requireVerifiedAgentActor
} from "./platform_agent_service_scope.js";
import { isPlatformAgentLitePublicRequest } from "./platform_agent_lite_public_access.js";
import { parameterUpdatesFromToolCalls } from "./platform_agent_parameter_updates.js";
import { agentRunWithSessionLogs } from "./platform_agent_session_logging.js";
import { validateAgentDraft } from "./platform_agent_validation.js";
import {
  nowIso,
  PlatformAgentError,
  stringValue
} from "./platform_agent_model.js";

export interface PlatformAgentRunExecutionHooks {
  beforeValidation?: () => Promise<void>;
  executeValidation?: (
    execute: () => Promise<PlatformAgentValidationResult>,
    draft: PlatformAgentDraftRecord
  ) => Promise<PlatformAgentValidationResult>;
  afterValidation?: (validation: PlatformAgentValidationResult, draft: PlatformAgentDraftRecord) => Promise<void>;
  beforeRuntime?: () => Promise<void>;
  executeRuntime?: (
    execute: () => Promise<AgentToolRuntimeResult>,
    draft: PlatformAgentDraftRecord
  ) => Promise<AgentToolRuntimeResult>;
  afterRuntime?: () => Promise<void>;
  beforePersist?: () => Promise<void>;
  executePersist?: (
    execute: () => Promise<PlatformAgentRunRecord>,
    run: PlatformAgentRunRecord
  ) => Promise<PlatformAgentRunRecord>;
  afterPersist?: (run: PlatformAgentRunRecord) => Promise<void>;
  resumeValidation?: PlatformAgentValidationResult;
  runtime?: PlatformAgentRuntimeHooks;
  runtimeProfileId?: PlatformAgentRuntimeProfileId;
  runtimeResumeState?: PlatformAgentRuntimeResumeState;
}

interface PlatformAgentRunExecutorDependencies {
  namespace: string;
  storage: PlatformStorageOptions;
  persistence: PlatformPersistenceService | undefined;
  options: PlatformAgentStudioServiceOptions;
  requireDraft: (
    agentId: string,
    tenant?: PlatformTenantScope
  ) => Promise<PlatformAgentDraftRecord>;
  saveRun: (run: PlatformAgentRunRecord, tenantScope?: PlatformTenantScope) => Promise<PlatformAgentRunRecord>;
  listConversationRunRecords: (
    agentId: string,
    conversationId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ) => Promise<PlatformAgentRunRecord[]>;
  nextAgentRunTimestamp: () => string;
  runtimeOptionsForDraft: (
    draft: PlatformAgentDraftRecord,
    tenant?: PlatformTenantScope
  ) => Promise<PlatformAgentStudioServiceOptions>;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function createPlatformAgentRunExecutor({
  namespace,
  storage,
  persistence,
  options,
  requireDraft,
  saveRun,
  listConversationRunRecords,
  nextAgentRunTimestamp,
  runtimeOptionsForDraft
}: PlatformAgentRunExecutorDependencies) {
  async function executionRuntimeOptions(
    draft: PlatformAgentDraftRecord,
    tenant: PlatformTenantScope,
    runtimeProfileId?: PlatformAgentRuntimeProfileId
  ): Promise<PlatformAgentStudioServiceOptions> {
    const runtimeOptions = await runtimeOptionsForDraft(draft, tenant);
    return runtimeProfileId
      ? {
          ...runtimeOptions,
          runtimeProfile: () => ({ id: runtimeProfileId, plugins: [] })
        }
      : runtimeOptions;
  }

  async function runPublishedAgentFunction(
    draft: PlatformAgentDraftRecord,
    request: LogicFunctionRunRequest,
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentRunRecord> {
    const generatedAt = nextAgentRunTimestamp();
    const actor = requireVerifiedAgentActor(request.actor, "function run");
    const inputRecord = recordValue(request.input);
    const input = agentFunctionInputText(inputRecord);
    const variables = agentFunctionVariables(inputRecord, draft.variables);
    const session = agentFunctionSession(inputRecord);
    if (options.projects) {
      await assertAgentProjectResource(
        options.projects,
        draft.projectBinding,
        actor,
        request,
        context?.principal?.groups,
        context?.projectAccess
      );
    }
    const validation = await validateAgentDraft(
      draft,
      context?.objects ?? options.objects,
      context?.tools ?? options.tools,
      context?.actions ?? options.actions,
      context?.logic ?? options.logic,
      "run",
      context?.objectAccess
    );
    if (!validation.ok) {
      throw new PlatformAgentError("published agent function validation failed", 422);
    }
    const conversationHistory = session.continuing
      ? (await listConversationRunRecords(
          draft.agentId,
          session.sessionRid,
          100,
          request as PlatformAgentProjectResourceFilters
        ))
          .map((run) => ({ input: run.input, answer: run.answer }))
      : [];
    if (session.continuing && !conversationHistory.length) {
      throw new PlatformAgentError("published chatbot sessionRid was not found in the authorized project scope", 404);
    }
    const execution = await executePlatformAgentRuntimeWithHandle({
      draft,
      input,
      variables,
      request: {
        ...platformTenantScope(request as PlatformTenantScope),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        actor,
        credentialActor: request.credentialActor,
        conversationId: session.sessionRid,
        conversationHistory,
        variables,
        dryRun: request.dryRun
      },
      options: await executionRuntimeOptions(draft, platformTenantScope(request as PlatformTenantScope)),
      storage,
      persistence,
      tools: context?.tools ?? options.tools,
      objects: context?.objects ?? options.objects,
      objectAccess: context?.objectAccess
    });
    const parameterUpdates = parameterUpdatesFromToolCalls(draft.variables, execution.toolCalls);
    const run: PlatformAgentRunRecord = {
      ok: true,
      kind: "agent_run",
      createdAt: generatedAt,
      generatedAt,
      runId: randomUUID(),
      conversationId: session.sessionRid,
      runMode: "published",
      agentId: draft.agentId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      status: execution.status,
      input,
      answer: execution.answer,
      ...(execution.structuredOutput ? { structuredOutput: execution.structuredOutput } : {}),
      ...(execution.outputValidation ? { outputValidation: execution.outputValidation } : {}),
      ...(parameterUpdates ? { parameterUpdates } : {}),
      ...(execution.mediaOutputs ? { mediaOutputs: execution.mediaOutputs } : {}),
      toolCalls: execution.toolCalls,
      trace: execution.trace,
      ...(execution.runtimeSession ? { runtimeSession: execution.runtimeSession } : {}),
      validation,
      llm: {
        used: execution.used,
        dryRun: execution.dryRun,
        model: execution.model,
        ...(execution.provider ? { provider: execution.provider } : {}),
        ...(execution.error ? { error: execution.error } : {}),
        ...(execution.providerCalls !== undefined ? { providerCalls: execution.providerCalls } : {}),
        ...(execution.usage ? { usage: execution.usage } : {}),
        ...(execution.cost ? { cost: execution.cost } : {})
      },
      audit: {
        actor,
        persisted: Boolean(persistence),
        variables: draft.variables.length,
        objectSets: draft.objectSetIds.length,
        toolCalls: execution.toolCalls.length,
        resultRefs: execution.toolCalls
          .map((call) => call.resultRef?.resultId)
          .filter((value): value is string => Boolean(value))
      }
    };
    return saveRun(agentRunWithSessionLogs(draft, run, request.functionId), platformTenantScope(request));
  }

  async function executePublishedAgentRunRecord(
    agentId: string,
    request: PlatformAgentRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: PlatformAgentRunExecutionHooks
  ): Promise<PlatformAgentRunRecord> {
    const draft = await requireDraft(agentId, platformTenantScope(request));
    if (draft.status !== "published") {
      throw new PlatformAgentError("agent must be published before it can run", 409);
    }
    const generatedAt = nextAgentRunTimestamp();
    const actor = requireVerifiedAgentActor(request.actor, "run");
    const input = request.interactionMode === "voice"
      ? stringValue(request.input, "")
      : stringValue(request.input, "Run the published platform agent.");
    assertAgentScopeMatchesDraft(request, draft);
    if (options.projects && !isPlatformAgentLitePublicRequest(request)) {
      await assertAgentProjectResource(
        options.projects,
        draft.projectBinding,
        actor,
        request,
        context?.principal?.groups,
        context?.projectAccess
      );
    }
    const executeValidation = () => validateAgentDraft(
      draft,
      context?.objects ?? options.objects,
      context?.tools ?? options.tools,
      context?.actions ?? options.actions,
      context?.logic ?? options.logic,
      "run",
      context?.objectAccess
    );
    if (!hooks?.executeValidation) {
      await hooks?.beforeValidation?.();
    }
    const validation = hooks?.resumeValidation ??
      (hooks?.executeValidation
        ? await hooks.executeValidation(executeValidation, draft)
        : await executeValidation());
    if (!validation.ok) {
      throw new PlatformAgentError("agent run validation failed", 422);
    }
    await hooks?.afterValidation?.(validation, draft);
    const runtimeVariables = runtimeVariablesFromParameterInputs(draft, request);
    const executeRuntime = async () => executePlatformAgentRuntimeWithHandle({
        draft,
        input,
        variables: runtimeVariables,
        request,
        options: await executionRuntimeOptions(draft, platformTenantScope(request), hooks?.runtimeProfileId),
        storage,
        persistence,
        tools: context?.tools ?? options.tools,
        objects: context?.objects ?? options.objects,
        hooks: hooks?.runtime,
        ...(hooks?.runtimeResumeState ? { resumeState: hooks.runtimeResumeState } : {}),
        objectAccess: context?.objectAccess
      });
    if (!hooks?.executeRuntime) {
      await hooks?.beforeRuntime?.();
    }
    const execution = hooks?.executeRuntime
      ? await hooks.executeRuntime(executeRuntime, draft)
      : await executeRuntime();
    await hooks?.afterRuntime?.();
    const parameterUpdates = parameterUpdatesFromToolCalls(draft.variables, execution.toolCalls);
    const runId = randomUUID();
    const conversationId = stringValue(request.conversationId, "") || `ri.aip-agents..session.${randomUUID()}`;
    const run: PlatformAgentRunRecord = {
      ok: true,
      kind: "agent_run",
      createdAt: generatedAt,
      generatedAt,
      runId,
      conversationId,
      runMode: "published",
      agentId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      status: execution.status,
      input,
      answer: execution.answer,
      ...(execution.structuredOutput ? { structuredOutput: execution.structuredOutput } : {}),
      ...(execution.outputValidation ? { outputValidation: execution.outputValidation } : {}),
      ...(parameterUpdates ? { parameterUpdates } : {}),
      ...(execution.mediaOutputs ? { mediaOutputs: execution.mediaOutputs } : {}),
      toolCalls: execution.toolCalls,
      trace: execution.trace,
      ...(execution.runtimeSession ? { runtimeSession: execution.runtimeSession } : {}),
      validation,
      llm: {
        used: execution.used,
        dryRun: execution.dryRun,
        model: execution.model,
        ...(execution.provider ? { provider: execution.provider } : {}),
        ...(execution.error ? { error: execution.error } : {}),
        ...(execution.providerCalls !== undefined ? { providerCalls: execution.providerCalls } : {}),
        ...(execution.usage ? { usage: execution.usage } : {}),
        ...(execution.cost ? { cost: execution.cost } : {})
      },
      audit: {
        actor,
        persisted: Boolean(persistence),
        variables: draft.variables.length,
        objectSets: draft.objectSetIds.length,
        toolCalls: execution.toolCalls.length,
        resultRefs: execution.toolCalls
          .map((call) => call.resultRef?.resultId)
          .filter((value): value is string => Boolean(value)),
        ...(hooks?.runtime?.auditEvidence?.situationScope
          ? { situationScope: hooks.runtime.auditEvidence.situationScope }
          : {})
      }
    };
    const loggedRun = agentRunWithSessionLogs(draft, run, draft.agentId);
    if (!hooks?.executePersist) {
      await hooks?.beforePersist?.();
    }
    const saved = hooks?.executePersist
      ? await hooks.executePersist(() => saveRun(loggedRun, platformTenantScope(request)), loggedRun)
      : await saveRun(loggedRun, platformTenantScope(request));
    await hooks?.afterPersist?.(saved);
    return saved;
  }

  async function executeAgentTestRun(
    agentId: string,
    request: PlatformAgentTestRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: { runtime?: PlatformAgentRuntimeHooks; runtimeProfileId?: PlatformAgentRuntimeProfileId }
  ): Promise<PlatformAgentTestRunResponse> {
    const draft = await requireDraft(agentId, platformTenantScope(request as PlatformTenantScope));
    const generatedAt = nowIso();
    const actor = requireVerifiedAgentActor(request.actor, "test-run");
    const input = request.interactionMode === "voice"
      ? stringValue(request.input, "")
      : stringValue(request.input, "Run a platform agent smoke test.");
    assertAgentScopeMatchesDraft(request, draft);
    if (options.projects) {
      await assertAgentProjectResource(
        options.projects,
        draft.projectBinding,
        actor,
        request,
        context?.principal?.groups,
        context?.projectAccess
      );
    }
    const validation = await validateAgentDraft(
      draft,
      context?.objects ?? options.objects,
      context?.tools ?? options.tools,
      context?.actions ?? options.actions,
      context?.logic ?? options.logic,
      "test-run",
      context?.objectAccess
    );
    if (!validation.ok) {
      throw new PlatformAgentError("agent test-run validation failed", 422);
    }
    const runtimeVariables = runtimeVariablesFromParameterInputs(draft, request);
    const execution = await executePlatformAgentRuntimeWithHandle({
      draft,
      input,
      variables: runtimeVariables,
      request,
      options: await executionRuntimeOptions(
        draft,
        platformTenantScope(request as PlatformTenantScope),
        hooks?.runtimeProfileId
      ),
      storage,
      persistence,
      tools: context?.tools ?? options.tools,
      objects: context?.objects ?? options.objects,
      hooks: hooks?.runtime,
      objectAccess: context?.objectAccess
    });
    const parameterUpdates = parameterUpdatesFromToolCalls(draft.variables, execution.toolCalls);
    const runId = randomUUID();
    const conversationId = stringValue(request.conversationId, "") || `conversation-${runId}`;
    if (persistence) {
      await persistence.appendEvent({
        ...platformTenantScope(request as PlatformTenantScope),
        namespace,
        area: PLATFORM_AGENT_AREA,
        eventType: "agents.agent.tested",
        recordId: agentId,
        payload: {
          agentId,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          actor,
          generatedAt,
          variableKeys: Object.keys(runtimeVariables ?? {}),
          inputLength: input.length
        }
      });
    }
    const response: PlatformAgentTestRunResponse = {
      ok: true,
      kind: "agent_test_run",
      generatedAt,
      runId,
      conversationId,
      runMode: "test",
      agentId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      status: execution.status,
      input,
      answer: execution.answer,
      ...(execution.structuredOutput ? { structuredOutput: execution.structuredOutput } : {}),
      ...(execution.outputValidation ? { outputValidation: execution.outputValidation } : {}),
      ...(parameterUpdates ? { parameterUpdates } : {}),
      ...(execution.mediaOutputs ? { mediaOutputs: execution.mediaOutputs } : {}),
      toolCalls: execution.toolCalls,
      trace: execution.trace,
      validation,
      llm: {
        used: execution.used,
        dryRun: false,
        model: execution.model,
        ...(execution.provider ? { provider: execution.provider } : {}),
        ...(execution.error ? { error: execution.error } : {}),
        ...(execution.providerCalls !== undefined ? { providerCalls: execution.providerCalls } : {}),
        ...(execution.usage ? { usage: execution.usage } : {}),
        ...(execution.cost ? { cost: execution.cost } : {})
      },
      audit: {
        actor,
        persisted: Boolean(persistence),
        variables: draft.variables.length,
        objectSets: draft.objectSetIds.length
      }
    };
    if (persistence) {
      await saveRun({
        ...response,
        kind: "agent_run",
        createdAt: generatedAt,
        ...(execution.runtimeSession ? { runtimeSession: execution.runtimeSession } : {}),
        llm: response.llm ?? {
          used: false,
          dryRun: false,
          model: ""
        },
        audit: {
          ...response.audit,
          toolCalls: execution.toolCalls.length,
          resultRefs: execution.toolCalls
            .map((call) => call.resultRef?.resultId)
            .filter((value): value is string => Boolean(value))
        }
      }, platformTenantScope(request as PlatformTenantScope));
    }
    return response;
  }

  return {
    runPublishedAgentFunction,
    executePublishedAgentRunRecord,
    executeAgentTestRun
  };
}
