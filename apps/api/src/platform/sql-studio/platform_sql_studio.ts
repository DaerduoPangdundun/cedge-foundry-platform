import {createSqlStudioReadService} from "./read/platform_sql_studio_read.js";
import { randomUUID } from "node:crypto";
import type {
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioWorksheetDraftStageRequest,
  SqlStudioWorksheetDraftStageResponse
} from "#shared/sql-studio";
import type { PlatformSqlStudioService } from "../../core/runtime/platform_runtime_services.js";
import {
  normalizeSqlStudioRowLimit,
  numberBodyValue,
  optionalNumberValue,
  optionalStringValue,
  slug,
  sqlIdentifier,
  SqlStudioServiceError,
  stringBodyValue,
  stringBodyValueAllowEmpty,
  type SqlStudioServiceOptions
} from "./support/platform_sql_studio_internal.js";
import {
  generateSqlSuggestionWithModel,
  resolveSqlStudioAiModel,
  sqlStudioAuthoritativeAiRequest
} from "./workspace/platform_sql_studio_ai.js";
import {
  executeSql,
  isObjectModeRunnableSql,
  isObjectModeSql
} from "./dialect/platform_sql_studio_data_sql.js";
import {
  dataConnectionMirrorTables,
  sqlStudioWorkspacePreviewTables
} from "./catalog/platform_sql_studio_mirror_tables.js";
import {
  executeObjectSql,
  sqlStudioObjectTypeTables
} from "./dialect/platform_sql_studio_object_sql.js";
import {
  persistState,
  projectContextForScope,
  sqlStudioPersistenceNamespace,
  stateForProject,
  workspaceResponse
} from "./workspace/platform_sql_studio_workspace.js";
import {
  requireSqlStudioActor,
  saveWorksheet,
  stageWorksheetDraft
} from "./workspace/platform_sql_studio_worksheet.js";
import { publishSqlStudioOntologyFunction } from "./catalog/platform_sql_studio_ontology_function.js";
import {
  normalizeSqlStudioTimeout,
  runWithSqlExecutionBudget
} from "./read/platform_sql_studio_execution_budget.js";

const SQL_STUDIO_DEFAULT_ROW_LIMIT = 1000;

export function createSqlStudioService(options: SqlStudioServiceOptions): PlatformSqlStudioService {
  const namespace = sqlStudioPersistenceNamespace(options.storage?.namespace);
  return {
    ...createSqlStudioReadService(options),
    workspace: async (filters) => {
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      const mirrorTables = await dataConnectionMirrorTables(project, options, namespace, filters, true);
      const objectTypes = sqlStudioObjectTypeTables(options.ontology, project);
      return workspaceResponse(project, state, {
        ai: { model: await resolveSqlStudioAiModel(options, filters) },
        mirrorTables,
        objectTypes,
        actor: filters?.actor
      });
    },
    execute: async (request, filters) => {
      const startedAtMs = (options.now ?? Date.now)();
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      const mirrorTables = await dataConnectionMirrorTables(project, options, namespace, filters);
      const objectTypes = sqlStudioObjectTypeTables(options.ontology, project);
      const sql = stringBodyValue(request.sql, "sql");
      const sourceMode = optionalStringValue(request.sourceMode);
      const worksheetId = optionalStringValue(request.worksheetId);
      const rowLimit = normalizeSqlStudioRowLimit(optionalNumberValue(request.rowLimit));
      const timeoutMs = normalizeSqlStudioTimeout(optionalNumberValue(request.timeoutMs));
      let result: SqlStudioExecution;
      try {
        if (sourceMode === "objectTypes" && !isObjectModeRunnableSql(sql)) {
          throw new SqlStudioServiceError("Object mode only supports read-only ontology object queries.", 400);
        }
        if (sourceMode === "objectTypes") {
          result = await executeObjectSql(
            project,
            state,
            sql,
            worksheetId,
            rowLimit ?? SQL_STUDIO_DEFAULT_ROW_LIMIT,
            objectTypes,
            options,
            filters,
            {
              startedAtMs,
              now: options.now
            }
          );
        } else {
          if (sourceMode === "datasources" && isObjectModeSql(sql)) {
            throw new SqlStudioServiceError("Data mode does not run ontology object queries. Switch to Object mode.", 400);
          }
          result = runWithSqlExecutionBudget(timeoutMs, () => executeSql(
            project,
            state,
            sql,
            worksheetId,
            rowLimit,
            mirrorTables,
            { startedAtMs, now: options.now }
          ));
        }
      } catch (error) {
        const completedAtMs = (options.now ?? Date.now)();
        const failedHistoryItem: SqlStudioHistoryItem = {
          id: `history-${randomUUID()}`,
          label: "Query failed",
          status: "failed",
          durationMs: Math.max(0, completedAtMs - startedAtMs),
          startedAt: new Date(startedAtMs).toISOString(),
          completedAt: new Date(completedAtMs).toISOString(),
          sql,
          ...(worksheetId ? { worksheetId } : {}),
          errorMessage: error instanceof Error ? error.message : "SQL execution failed"
        };
        state.historyItems = [failedHistoryItem, ...state.historyItems];
        await persistState(project, state, "sql-studio.query.failed", options.persistence, namespace, filters, failedHistoryItem);
        const errorWorkspace = workspaceResponse(project, state, {
          ai: { model: await resolveSqlStudioAiModel(options, filters) },
          mirrorTables: sqlStudioWorkspacePreviewTables(mirrorTables),
          objectTypes,
          actor: filters?.actor
        });
        if (error instanceof SqlStudioServiceError) {
          throw new SqlStudioServiceError(error.message, error.status, {
            ...error.details,
            workspace: errorWorkspace
          }, error.publicMessage);
        }
        throw error;
      }
      const historyItem = state.historyItems.find((item) => item.id === result.id);
      if (!historyItem) throw new SqlStudioServiceError("SQL execution history record was not created", 500);
      await persistState(project, state, "sql-studio.query.executed", options.persistence, namespace, filters, historyItem);
      return {
        ok: true,
        kind: "sql_studio_execute",
        generatedAt: new Date().toISOString(),
        execution: result,
        workspace: workspaceResponse(project, state, {
          ai: { model: await resolveSqlStudioAiModel(options, filters) },
          mirrorTables: sqlStudioWorkspacePreviewTables(mirrorTables),
          objectTypes,
          actor: filters?.actor
        })
      };
    },
    saveWorksheet: async (request, filters) => {
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      const mirrorTables = await dataConnectionMirrorTables(project, options, namespace, filters, true);
      const objectTypes = sqlStudioObjectTypeTables(options.ontology, project);
      const name = stringBodyValue(request.name, "name");
      const sql = stringBodyValue(request.sql, "sql");
      const id = optionalStringValue(request.id);
      const baseVersion = optionalNumberValue(request.baseVersion);
      const location = optionalStringValue(request.location) ?? "analytics_tables";
      const scope = request.scope === "project" ? "project" : "private";
      const actor = filters?.actor?.trim() || undefined;
      const worksheet = saveWorksheet(state, name, location, scope, sql, id, actor, baseVersion);
      await persistState(project, state, "sql-studio.worksheet.saved", options.persistence, namespace, filters);
      return {
        ok: true,
        kind: "sql_studio_worksheet_save",
        generatedAt: new Date().toISOString(),
        worksheet,
        workspace: workspaceResponse(project, state, {
          ai: { model: await resolveSqlStudioAiModel(options, filters) },
          mirrorTables,
          objectTypes,
          ...(actor ? { actor } : {})
        })
      };
    },
    stageWorksheetDraft: async (
      request: SqlStudioWorksheetDraftStageRequest,
      filters
    ): Promise<SqlStudioWorksheetDraftStageResponse> => {
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      const mirrorTables = await dataConnectionMirrorTables(project, options, namespace, filters, true);
      const objectTypes = sqlStudioObjectTypeTables(options.ontology, project);
      const worksheetId = stringBodyValue(request.worksheetId, "worksheetId");
      const sql = stringBodyValueAllowEmpty(request.sql, "sql");
      const baseVersion = numberBodyValue(request.baseVersion, "baseVersion");
      const actor = requireSqlStudioActor(filters);
      stageWorksheetDraft(state, worksheetId, sql, baseVersion, actor);
      await persistState(
        project,
        state,
        "sql-studio.worksheet.draft-staged",
        options.persistence,
        namespace,
        filters
      );
      const workspace = workspaceResponse(project, state, {
        actor,
        mirrorTables,
        objectTypes,
        ai: { model: await resolveSqlStudioAiModel(options, filters) }
      });
      const worksheet = workspace.worksheets.find((item) => item.id === worksheetId);
      if (!worksheet) throw new SqlStudioServiceError(`worksheet ${worksheetId} was not found`, 404);
      return {
        ok: true,
        kind: "sql_studio_worksheet_draft_stage",
        generatedAt: new Date().toISOString(),
        worksheet,
        workspace
      };
    },
    publishOntologyFunction: async (request, filters) => {
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      return publishSqlStudioOntologyFunction(request, project, state, options, filters);
    },
    aiSuggestion: async (request, filters) => {
      const project = await projectContextForScope(filters, options.projects);
      const state = await stateForProject(project, options.persistence, namespace, filters);
      const sourceMode = optionalStringValue(request.sourceMode);
      const authoritativeTables = sourceMode === "objectTypes"
        ? sqlStudioObjectTypeTables(options.ontology, project)
        : [
            ...state.savedResultTables,
            ...await dataConnectionMirrorTables(project, options, namespace, filters, true)
          ];
      const groundedRequest = sqlStudioAuthoritativeAiRequest(request, authoritativeTables);
      const llm = await generateSqlSuggestionWithModel(project, groundedRequest, options, filters);
      return {
        ok: true,
        kind: "sql_studio_ai_suggestion",
        generatedAt: new Date().toISOString(),
        model: llm.model,
        suggestion: llm.suggestion
      };
    }
  };
}
