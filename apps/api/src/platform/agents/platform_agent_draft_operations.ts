import { randomUUID } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentProjectBinding,
  PlatformAgentRunFeedback,
  PlatformAgentVoiceModeReadinessRequest,
  PlatformAgentVoiceModeReadinessResponse
} from "#shared/agents";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import {
  agentDraftResponse,
  defaultGovernance,
  defaultInstructions,
  defaultPublishSettings,
  mergeGovernance,
  mergeObjectSetIds,
  normalizeAgentPublishSettings,
  normalizeAgentOutputContract,
  normalizeAgentProjectBinding,
  normalizeAgentType,
  normalizeRunFeedbackRating,
  normalizeStringList,
  normalizeTemperature,
  normalizeToolBindings,
  normalizeVariables,
  nowIso,
  PlatformAgentError,
  stringValue
} from "./platform_agent_model.js";
import { platformAgentVoiceModeReadiness } from "./platform_agent_voice_mode.js";
import { validateAgentDraft } from "./platform_agent_validation.js";
import { platformAgentPublishedFunctionSummary } from "./platform_agent_published_functions.js";
import {
  assertAgentProjectResource,
  assertAgentScopeMatchesDraft,
  prepareAgentProjectResourceCreate,
  projectBindingFromResource,
  requireAgentTenantScope,
  requestHasResourceId,
  requestProjectId,
  requireVerifiedAgentActor
} from "./platform_agent_service_scope.js";
import { agentErrorMessage } from "./platform_agent_service_support.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { createPlatformAgentDraftStore } from "./platform_agent_draft_store.js";
import { createPlatformAgentRunStore } from "./platform_agent_run_store.js";
import { createPlatformAgentRunExecutor } from "./platform_agent_run_execution.js";
import { createPlatformAgentHarnessExecutor } from "./platform_agent_harness_execution.js";

type DraftStore = ReturnType<typeof createPlatformAgentDraftStore>;
type RunStore = ReturnType<typeof createPlatformAgentRunStore>;
type RunExecutor = ReturnType<typeof createPlatformAgentRunExecutor>;
type HarnessExecutor = ReturnType<typeof createPlatformAgentHarnessExecutor>;

type DraftOperationKeys =
  | "create"
  | "get"
  | "getVoiceModeReadiness"
  | "update"
  | "publish"
  | "testRun"
  | "runHarness"
  | "run"
  | "deleteTestRun"
  | "deleteConversation"
  | "submitRunFeedback";

export type PlatformAgentDraftOperationsContext = Pick<DraftStore, "save" | "load" | "loadInScope"> &
  Pick<
    RunStore,
    | "loadRunRecord"
    | "deleteTestRunRecord"
    | "deleteConversationRunRecords"
    | "saveRunFeedback"
    | "agentRunResponseFromRecord"
  > &
  Pick<RunExecutor, "executePublishedAgentRunRecord" | "executeAgentTestRun"> &
  Pick<HarnessExecutor, "executeAgentHarness"> & {
    storage: PlatformStorageOptions;
    persistence?: PlatformPersistenceService;
    options: PlatformAgentStudioServiceOptions;
    requireDraft(agentId: string, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentDraftRecord>;
    defaultModel(tenant?: PlatformTenantScope): Promise<string>;
  };

export function createPlatformAgentDraftOperations(
  context: PlatformAgentDraftOperationsContext
): Pick<PlatformAgentStudioService, DraftOperationKeys> {
  const {
    storage,
    persistence,
    options,
    requireDraft,
    defaultModel,
    save,
    load,
    loadInScope,
    loadRunRecord,
    deleteTestRunRecord,
    deleteConversationRunRecords,
    saveRunFeedback,
    agentRunResponseFromRecord,
    executePublishedAgentRunRecord,
    executeAgentTestRun,
    executeAgentHarness
  } = context;

  return {
    create: async (request, context) => {
      const createdAt = nowIso();
      const name = stringValue(request.name, "Untitled agent");
      const actor = requireVerifiedAgentActor(request.actor, "create");
      const agentId = randomUUID();
      const hasProjectResource = requestHasResourceId(request);

      let projectBinding: PlatformAgentProjectBinding;
      let projectResourceCreateOperations: PlatformPersistenceWriteOperation[] | undefined;
      if (options.projects && !hasProjectResource) {
        if (!persistence) {
          throw new PlatformAgentError("agent project resource auto-creation requires persistence", 503);
        }
        const plannedResource = await prepareAgentProjectResourceCreate(
          options.projects,
          requestProjectId(request),
          name,
          agentId,
          actor,
          requireAgentTenantScope(request as PlatformTenantScope),
          undefined,
          undefined,
          context?.projectAccess
        );
        projectResourceCreateOperations = plannedResource.operations;
        projectBinding = projectBindingFromResource(plannedResource.resource);
      } else {
        projectBinding = normalizeAgentProjectBinding(request, {});
      }

      if (!hasProjectResource && !options.projects) {
        throw new PlatformAgentError("agent create requires a runtime-agent project resource", 400);
      }

      // Only assert if the resource was externally provided (not auto-created just now)
      if (options.projects && hasProjectResource) {
        await assertAgentProjectResource(
          options.projects,
          projectBinding,
          actor,
          requireAgentTenantScope(request as PlatformTenantScope),
          context?.principal?.groups,
          context?.projectAccess
        );
      }
      const initialToolBindings = normalizeToolBindings(
        request.toolBindings ?? options.toolBindings,
        options.toolNames ?? []
      );
      const draft: PlatformAgentDraftRecord = {
        agentId,
        name,
        description: stringValue(request.description, ""),
        agentType: normalizeAgentType(request.agentType),
        status: "draft",
        projectId: projectBinding.projectId,
        resourceId: projectBinding.resourceId,
        resourceType: projectBinding.resourceType,
        projectBinding,
        locationPath: stringValue(request.locationPath, "/Foundry Platform/Agents"),
        createdAt,
        updatedAt: createdAt,
        createdBy: actor,
        updatedBy: actor,
        version: 1,
        model: stringValue(request.model, await defaultModel(request)),
        speechModel: stringValue(request.speechModel, ""),
        temperature: 0,
        executionMode: request.executionMode === "evidence_first" ? "evidence_first" : "tool_loop",
        outputContract: normalizeAgentOutputContract(request.outputContract),
        instructions: stringValue(request.instructions, defaultInstructions()),
        variables: [],
        toolNames: initialToolBindings.map((binding) => binding.toolName),
        toolBindings: initialToolBindings,
        objectSetIds: [],
        governance: defaultGovernance(),
        publishSettings: normalizeAgentPublishSettings(request.publishSettings, defaultPublishSettings())
      };
      let saved: PlatformAgentDraftRecord;
      try {
        saved = await save(draft, "agents.agent.created", {
          projectAccess: context?.projectAccess,
          tenant: request as PlatformAgentProjectResourceFilters,
          ...(projectResourceCreateOperations ? { projectResourceOperations: projectResourceCreateOperations } : {})
        });
      } catch (error) {
        if (!projectResourceCreateOperations) throw error;
        let committed: PlatformAgentDraftRecord | null;
        try {
          committed = await load(agentId, request as PlatformAgentProjectResourceFilters);
        } catch (readError) {
          throw new PlatformAgentError(
            "agent create persistence outcome could not be confirmed; the auto-created project resource was preserved",
            503,
            {
              writeError: agentErrorMessage(error),
              confirmationError: agentErrorMessage(readError),
              projectId: projectBinding.projectId,
              resourceId: projectBinding.resourceId,
              agentId
            }
          );
        }
        if (committed) {
          saved = committed;
        } else {
          throw error;
        }
      }
      return agentDraftResponse(saved);
    },
    get: async (agentId, filters = {}) => loadInScope(agentId, filters),
    getVoiceModeReadiness: async (
      agentId: string,
      request: PlatformAgentVoiceModeReadinessRequest
    ): Promise<PlatformAgentVoiceModeReadinessResponse> => {
      const draft = await loadInScope(agentId, request);
      if (!draft) throw new PlatformAgentError("agent draft not found", 404);
      return platformAgentVoiceModeReadiness(draft, request, {
        appRoot: options.appRoot ?? process.cwd(),
        storage,
        persistence,
        modelResources: options.modelResources
      });
    },
    update: async (agentId, request, context) => {
      const current = await requireDraft(agentId, request);
      const updatedAt = nowIso();
      const actor = requireVerifiedAgentActor(request.actor, "update");
      const projectBinding = assertAgentScopeMatchesDraft(request, current);
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          projectBinding,
          actor,
          requireAgentTenantScope(request as PlatformTenantScope),
          context?.principal?.groups,
          context?.projectAccess
        );
      }
      const name = stringValue(request.name, current.name);
      const variables = request.variables === undefined ? current.variables : normalizeVariables(request.variables);
      const requestedToolNames =
        request.toolNames === undefined ? current.toolNames : normalizeStringList(request.toolNames);
      const toolBindings =
        request.toolBindings === undefined
          ? normalizeToolBindings(current.toolBindings, requestedToolNames)
          : normalizeToolBindings(request.toolBindings, requestedToolNames);
      const draft: PlatformAgentDraftRecord = {
        ...current,
        name,
        description: typeof request.description === "string" ? request.description : current.description,
        projectId: projectBinding.projectId,
        resourceId: projectBinding.resourceId,
        resourceType: projectBinding.resourceType,
        projectBinding,
        locationPath: stringValue(request.locationPath, current.locationPath),
        updatedAt,
        updatedBy: actor,
        version: current.version + 1,
        model: stringValue(request.model, current.model),
        speechModel:
          request.speechModel === undefined
            ? stringValue(current.speechModel, "")
            : stringValue(request.speechModel, ""),
        temperature:
          request.temperature === undefined ? current.temperature : normalizeTemperature(request.temperature),
        executionMode:
          request.executionMode === undefined
            ? (current.executionMode ?? "tool_loop")
            : request.executionMode === "evidence_first"
              ? "evidence_first"
              : "tool_loop",
        outputContract:
          request.outputContract === undefined
            ? current.outputContract
            : normalizeAgentOutputContract(request.outputContract),
        instructions: typeof request.instructions === "string" ? request.instructions : current.instructions,
        variables,
        toolNames: toolBindings.map((binding) => binding.toolName),
        toolBindings,
        objectSetIds: mergeObjectSetIds(
          variables,
          request.objectSetIds === undefined ? current.objectSetIds : normalizeStringList(request.objectSetIds)
        ),
        governance: mergeGovernance(current.governance, request.governance),
        publishSettings:
          request.publishSettings === undefined
            ? normalizeAgentPublishSettings(current.publishSettings)
            : normalizeAgentPublishSettings(request.publishSettings, current.publishSettings)
      };
      const validation = await validateAgentDraft(
        draft,
        context?.objects ?? options.objects,
        context?.tools ?? options.tools,
        context?.actions ?? options.actions,
        context?.logic ?? options.logic,
        "draft",
        context?.objectAccess
      );
      const saved = await save(draft, "agents.agent.updated", {
        projectAccess: context?.projectAccess,
        tenant: request as PlatformTenantScope
      });
      return agentDraftResponse(saved, validation);
    },
    publish: async (agentId, request, context) => {
      const current = await requireDraft(agentId, request);
      const publishedAt = nowIso();
      const actor = requireVerifiedAgentActor(request.actor, "publish");
      const projectBinding = assertAgentScopeMatchesDraft(request, current);
      const validation = await validateAgentDraft(
        current,
        context?.objects ?? options.objects,
        context?.tools ?? options.tools,
        context?.actions ?? options.actions,
        context?.logic ?? options.logic,
        "publish",
        context?.objectAccess
      );
      if (!validation.ok) {
        const firstError = validation.issues.find((issue) => issue.severity === "error");
        const message = firstError
          ? `agent publish validation failed: ${firstError.message}`
          : "agent publish validation failed";
        throw new PlatformAgentError(message, 422, { validation });
      }
      const publishSettings =
        request.publishSettings === undefined
          ? normalizeAgentPublishSettings(current.publishSettings)
          : normalizeAgentPublishSettings(request.publishSettings, current.publishSettings);
      const publishedFunction = platformAgentPublishedFunctionSummary(
        {
          ...current,
          projectId: projectBinding.projectId,
          resourceId: projectBinding.resourceId,
          resourceType: projectBinding.resourceType,
          projectBinding
        },
        publishSettings.function,
        publishedAt,
        actor
      );
      const draft: PlatformAgentDraftRecord = {
        ...current,
        projectId: projectBinding.projectId,
        resourceId: projectBinding.resourceId,
        resourceType: projectBinding.resourceType,
        projectBinding,
        status: "published",
        updatedAt: publishedAt,
        updatedBy: actor,
        version: current.version + 1,
        publishedAt,
        publishedBy: actor,
        publishSettings,
        publishedFunction
      };
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          projectBinding,
          actor,
          requireAgentTenantScope(request as PlatformTenantScope),
          context?.principal?.groups,
          context?.projectAccess
        );
      }
      const saved = await save(draft, "agents.agent.published", {
        projectAccess: context?.projectAccess,
        tenant: request as PlatformTenantScope
      });
      return agentDraftResponse(saved, validation);
    },
    testRun: executeAgentTestRun,
    runHarness: executeAgentHarness,
    run: async (agentId, request, context, hooks) => {
      return agentRunResponseFromRecord(await executePublishedAgentRunRecord(agentId, request, context, hooks));
    },
    deleteTestRun: async (agentId, runId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      assertAgentScopeMatchesDraft(filters, draft);
      const deleted = await deleteTestRunRecord(runId, filters);
      if (deleted.agentId !== agentId) {
        throw new PlatformAgentError("agent test run not found", 404);
      }
      return {
        ok: true,
        kind: "agent_test_run_deleted",
        generatedAt: nowIso(),
        agentId,
        runId
      };
    },
    deleteConversation: async (agentId, conversationId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      assertAgentScopeMatchesDraft(filters, draft);
      const deleted = await deleteConversationRunRecords(agentId, conversationId, filters);
      return {
        ok: true,
        kind: "agent_conversation_deleted",
        generatedAt: nowIso(),
        agentId,
        conversationId,
        deletedRunIds: deleted.map((run) => run.runId)
      };
    },
    submitRunFeedback: async (agentId, runId, request) => {
      const draft = await requireDraft(agentId, request);
      if (!draft.governance.feedbackEnabled) {
        throw new PlatformAgentError("agent run feedback is disabled for this agent", 409);
      }
      assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          draft.projectBinding,
          requireVerifiedAgentActor(request.actor, "feedback"),
          request
        );
      }
      const tenant = requireAgentTenantScope(request);
      const run = await loadRunRecord(runId, tenant);
      if (!run || run.agentId !== agentId) {
        throw new PlatformAgentError("agent run not found", 404);
      }
      assertAgentScopeMatchesDraft(request, run);
      const createdAt = nowIso();
      const feedback: PlatformAgentRunFeedback = {
        rating: normalizeRunFeedbackRating(request.rating),
        actor: requireVerifiedAgentActor(request.actor, "feedback"),
        createdAt,
        ...(typeof request.comment === "string" && request.comment.trim()
          ? { comment: request.comment.trim().slice(0, 1000) }
          : {})
      };
      const saved = await saveRunFeedback(run, feedback, tenant);
      return {
        ok: true,
        kind: "agent_run_feedback",
        generatedAt: createdAt,
        agentId,
        runId,
        feedback,
        run: saved
      };
    }
  };
}
