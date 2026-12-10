import type { PlatformAgentDraftRecord } from "#shared/agents";
import { pageEnvelope } from "#shared";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunResponse,
  LogicRegistryResponse
} from "#shared/logic";
import {
  buildPlatformAgentPublishedAppResponse,
  buildPlatformAgentPublishedAppsResponse
} from "../support/platform_agent_apps.js";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "../platform_agent_contract.js";
import {
  AGENT_RESOURCE_TYPE,
  nowIso,
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";
import {
  agentPublishedFunctionDefinition,
  logicRunRecordFromAgentRun
} from "./platform_agent_published_functions.js";
import {
  assertAgentProjectResource,
  requireVerifiedAgentActor
} from "../access/platform_agent_service_scope.js";
import { createPlatformAgentDraftStore } from "./platform_agent_draft_store.js";
import { createPlatformAgentRunExecutor } from "../runtime/platform_agent_run_execution.js";
import { assertProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";

type DraftStore = ReturnType<typeof createPlatformAgentDraftStore>;
type RunExecutor = ReturnType<typeof createPlatformAgentRunExecutor>;

type RegistryOperationKeys =
  | "list"
  | "listPublishedApps"
  | "listPublishedFunctions"
  | "getPublishedFunction"
  | "updatePublishedFunctionPublicationSurfaces"
  | "runPublishedFunction"
  | "getPublishedApp";

export type PlatformAgentRegistryOperationsContext =
  Pick<DraftStore,
    "save" | "listDraftRecords" | "listDraftRecordsPage" | "listPublishedFunctionDrafts" | "loadPublishedFunctionDraft"> &
  Pick<RunExecutor, "runPublishedAgentFunction"> & {
    options: PlatformAgentStudioServiceOptions;
    loadPublishedAppDraft(
      appOrAgentId: string,
      filters: PlatformAgentProjectResourceFilters
    ): Promise<PlatformAgentDraftRecord | null>;
  };

export function createPlatformAgentRegistryOperations(
  context: PlatformAgentRegistryOperationsContext
): Pick<PlatformAgentStudioService, RegistryOperationKeys> {
  const {
    options,
    save,
    listDraftRecords,
    listDraftRecordsPage,
    listPublishedFunctionDrafts,
    loadPublishedFunctionDraft,
    loadPublishedAppDraft,
    runPublishedAgentFunction
  } = context;

  return {
    list: async (limit, filters = {}) => {
      const projectId = stringValue(filters.projectId, "");
      const resourceId = stringValue(filters.resourceId, "");
      const resourceType = stringValue(filters.resourceType, "");
      const page = await listDraftRecordsPage(limit, filters);
      const agents = page.drafts;
      return {
        ok: true,
        kind: "agent_registry",
        generatedAt: nowIso(),
        total: agents.length,
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType === AGENT_RESOURCE_TYPE ? { resourceType } : {}),
        ...pageEnvelope(agents, limit, page.nextCursor)
      };
    },
    listPublishedApps: async (limit, filters = {}) => buildPlatformAgentPublishedAppsResponse(
      await listDraftRecords(limit, filters),
      {
        ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
        ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
        ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {})
      }
    ),
    listPublishedFunctions: async (limit, filters = {}): Promise<LogicRegistryResponse> => {
      const functions = (await listPublishedFunctionDrafts(limit, filters))
        .map(agentPublishedFunctionDefinition)
        .filter((definition): definition is LogicFunctionDefinition => Boolean(definition));
      return {
        ok: true,
        generatedAt: nowIso(),
        version: `${options.runtimeId}-agent-functions-v1`,
        functions,
        evalSuites: [],
        gaps: [],
        nextActions: []
      };
    },
    getPublishedFunction: async (functionId, filters = {}) => {
      const draft = await loadPublishedFunctionDraft(functionId, filters);
      return draft ? agentPublishedFunctionDefinition(draft) : null;
    },
    updatePublishedFunctionPublicationSurfaces: async (functionId, surfaces, updateOptions = {}) => {
      const actor = requireVerifiedAgentActor(updateOptions.actor, "function publication surfaces update");
      const draft = await loadPublishedFunctionDraft(functionId, updateOptions.filters);
      if (!draft?.publishedFunction) {
        throw new PlatformAgentError("published agent function not found", 404);
      }
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          draft.projectBinding,
          actor,
          updateOptions.filters ?? {},
          updateOptions.filters?.actorGroups,
          updateOptions.filters
        );
      }
      const updatedAt = nowIso();
      const updated: PlatformAgentDraftRecord = {
        ...draft,
        updatedAt,
        updatedBy: actor,
        version: draft.version + 1,
        publishedFunction: {
          ...draft.publishedFunction,
          publicationSurfaces: surfaces
        }
      };
      const saved = await save(updated, "agents.agent.function.publication_surfaces_updated", {
        projectAccess: updateOptions.filters,
        tenant: updateOptions.filters
      });
      const definition = agentPublishedFunctionDefinition(saved);
      if (!definition) {
        throw new PlatformAgentError("published agent function is not available", 404);
      }
      return definition;
    },
    runPublishedFunction: async (functionId, request, context): Promise<LogicFunctionRunResponse> => {
      const loaded = await loadPublishedFunctionDraft(
        functionId,
        request as PlatformAgentProjectResourceFilters
      );
      const draft = loaded ? structuredClone(loaded) : null;
      if (!draft?.publishedFunction) {
        throw new PlatformAgentError("published agent function not found", 404);
      }
      const definition = agentPublishedFunctionDefinition(draft);
      if (!definition) {
        throw new PlatformAgentError("published agent function is not available", 404);
      }
      if (request.version !== undefined && request.version !== definition.version) throw new PlatformAgentError("published Agent function version does not match the requested version", 409);
      const agentRun = await runPublishedAgentFunction(draft, request, context);
      return {
        ok: true,
        run: logicRunRecordFromAgentRun(definition, request, agentRun)
      };
    },
    getPublishedApp: async (agentId, filters = {}) => {
      assertProjectAccessElevation(filters, "agent.public-link.verify", filters);
      return buildPlatformAgentPublishedAppResponse(await loadPublishedAppDraft(agentId, filters));
    },
  };
}
