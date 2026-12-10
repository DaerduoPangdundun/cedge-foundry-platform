import { createHash } from "node:crypto";
import {
  bindOntologySqlFunctionQuery,
  parseOntologySqlFunctionSource
} from "#shared";
import type {
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "#shared/logic";
import type {
  SqlStudioColumn,
  SqlStudioOntologyFunctionPublishRequest,
  SqlStudioOntologyFunctionPublishResponse
} from "#shared/sql-studio";
import {
  projectLogicBinding,
  projectLogicDraftUpsertRequest,
  projectLogicResourceCreateRequest,
  projectLogicResourceUpdateRequest
} from "../../projects/model/platform_project_logic_route_model.js";
import {
  SqlStudioServiceError,
  stringBodyValue,
  type SqlStudioProjectContext,
  type SqlStudioRequestContext,
  type SqlStudioServiceOptions,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { executeObjectSql, sqlStudioObjectTypeTables } from "../dialect/platform_sql_studio_object_sql.js";

const ONTOLOGY_FUNCTION_ROW_LIMIT = 1000;

export async function publishSqlStudioOntologyFunction(
  request: SqlStudioOntologyFunctionPublishRequest,
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  options: SqlStudioServiceOptions,
  filters: SqlStudioRequestContext | undefined
): Promise<SqlStudioOntologyFunctionPublishResponse> {
  const actor = filters?.actor?.trim();
  const ontologySpaceId = filters?.spaceId?.trim();
  const logic = options.logic?.();
  if (!actor) throw new SqlStudioServiceError("verified SQL Studio actor is required", 401);
  if (!ontologySpaceId) throw new SqlStudioServiceError("verified Ontology space scope is required", 400);
  if (!logic) throw new SqlStudioServiceError("Ontology Function publication service is unavailable", 503);
  if (!options.projects) throw new SqlStudioServiceError("project resource service is unavailable", 503);

  const worksheetId = stringBodyValue(request.worksheetId, "worksheetId");
  const name = stringBodyValue(request.name, "name").trim();
  const apiName = stringBodyValue(request.apiName, "apiName").trim();
  if (!/^[a-z][A-Za-z0-9]{0,98}$/u.test(apiName)) {
    throw new SqlStudioServiceError("apiName must be lowerCamelCase and under 100 characters", 400);
  }
  const worksheet = state.savedWorksheets.find((candidate) => candidate.id === worksheetId);
  if (!worksheet || worksheet.scope !== "project") {
    throw new SqlStudioServiceError("Ontology SQL Functions require a Worksheet saved to the project", 409);
  }
  const expectedVersion = request.worksheetVersion;
  if (expectedVersion !== undefined && (typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1)) {
    throw new SqlStudioServiceError("worksheetVersion must be a positive integer", 400);
  }
  if (expectedVersion !== undefined && worksheet.version !== expectedVersion) {
    throw new SqlStudioServiceError("The worksheet has changed. Refresh it and review the saved SQL before publishing.", 409, {
      code: "sql_studio_worksheet_version_changed"
    });
  }
  const staged = state.worksheetDrafts.find((draft) => draft.worksheetId === worksheetId && draft.actor === actor);
  if (staged) {
    throw new SqlStudioServiceError("Save the staged Worksheet changes before publishing", 409);
  }
  let source: ReturnType<typeof parseOntologySqlFunctionSource>;
  try {
    source = parseOntologySqlFunctionSource(worksheet.sql);
  } catch (error) {
    throw new SqlStudioServiceError(
      error instanceof Error ? error.message : "Ontology SQL Function source is invalid",
      400,
      {
        code: error && typeof error === "object" && "code" in error
          ? String((error as { code: unknown }).code)
          : "ontology_sql_source_invalid"
      }
    );
  }
  const testInput = Object.fromEntries(source.parameters.map((parameter) => [
    parameter.inputId,
    parameter.defaultValue
  ]));
  const boundQuery = bindOntologySqlFunctionQuery(source, testInput);
  const objectTypes = sqlStudioObjectTypeTables(options.ontology, project);
  const execution = await executeObjectSql(
    project,
    state,
    boundQuery,
    worksheet.id,
    ONTOLOGY_FUNCTION_ROW_LIMIT,
    objectTypes,
    options,
    filters,
    { startedAtMs: (options.now ?? Date.now)(), now: options.now }
  );
  const objectTypeId = execution.result.targetObjectTypeId;
  if (!objectTypeId) {
    throw new SqlStudioServiceError("Ontology SQL Function target Object Type could not be resolved", 400);
  }
  const access = {
    organizationId: filters?.organizationId,
    spaceId: filters?.spaceId,
    actor,
    ...(filters?.actorGroups?.length ? { actorGroups: filters.actorGroups } : {}),
    ...propagatedProjectAccessElevation(filters ?? {})
  };
  const projectDrafts = await logic.listDrafts(1000, {
    projectId: project.id,
    ...access
  });
  const existingDraft = projectDrafts.find((draft) =>
    draft.definition.source?.kind === "sql_studio"
    && draft.definition.source.resourceId === worksheet.id
  );
  if (existingDraft?.definition.apiName !== undefined && existingDraft.definition.apiName !== apiName) {
    throw new SqlStudioServiceError(
      `Worksheet is already published with immutable API name ${existingDraft.definition.apiName}`,
      409
    );
  }
  const registry = await logic.registry({ projectId: project.id, ...access });
  const conflictingApiName = registry.functions.find((candidate) =>
    candidate.apiName === apiName
    && candidate.publication?.ontologySpaceId === ontologySpaceId
    && candidate.source?.resourceId !== worksheet.id
  );
  if (conflictingApiName) {
    throw new SqlStudioServiceError(
      `API name ${apiName} is already bound to another Function in this Ontology`,
      409
    );
  }
  const draftId = existingDraft?.draftId ?? ontologySqlDraftId(project.id, worksheet.id);
  let definition = ontologySqlFunctionDefinition({
    apiName,
    draftId,
    name,
    objectTypeId,
    ontologySpaceId,
    projectId: project.id,
    worksheetId: worksheet.id,
    worksheetVersion: worksheet.version,
    source,
    columns: execution.result.columns
  });
  if (existingDraft) {
    definition = {
      ...definition,
      familyId: existingDraft.definition.familyId,
      version: nextOntologySqlFunctionVersion(existingDraft.definition, definition)
    };
  }
  const resource = existingDraft?.resourceId
    ? await existingSqlFunctionResource(
        options.projects,
        project.id,
        existingDraft,
        access
      )
    : (await options.projects.createResource(project.id, {
        ...projectLogicResourceCreateRequest({
          definition,
          resourceName: name,
          status: "publish_ready"
        }, actor),
        ...access
      })).resource;
  const binding = projectLogicBinding(project.id, resource.resourceId);
  const draftResult = await logic.upsertDraft({
    ...projectLogicDraftUpsertRequest({
      draftId,
      definition,
      resourceId: resource.resourceId,
      resourceName: name,
      status: "publish_ready",
      title: name
    }, actor, binding),
    ...access
  });
  await options.projects.updateResource(project.id, resource.resourceId, {
    ...projectLogicResourceUpdateRequest(draftResult.draft, resource.metadata, actor),
    ...access
  });
  const functionId = draftResult.draft.publishedFunctionId;
  if (!functionId) {
    throw new SqlStudioServiceError("Ontology SQL Function publication did not produce a Function version", 500);
  }
  return {
    ok: true,
    kind: "sql_studio_ontology_function_publish",
    generatedAt: new Date().toISOString(),
    projectId: project.id,
    worksheetId,
    functionId,
    resourceId: resource.resourceId,
    apiName,
    version: definition.version
  };
}

function ontologySqlDraftId(projectId: string, worksheetId: string): string {
  const digest = createHash("sha256")
    .update(projectId)
    .update("\0")
    .update(worksheetId)
    .digest("hex")
    .slice(0, 24);
  return `sql-studio-ontology-${digest}`;
}

async function existingSqlFunctionResource(
  projects: NonNullable<SqlStudioServiceOptions["projects"]>,
  projectId: string,
  draft: LogicDraftRecord,
  access: Record<string, unknown>
) {
  const resourceId = draft.resourceId;
  if (!resourceId) {
    throw new SqlStudioServiceError("Published Ontology SQL Function has no project resource binding", 409);
  }
  if (projects.getResource) {
    return (await projects.getResource(projectId, resourceId, access)).resource;
  }
  const resources = await projects.listResources(projectId, {
    limit: 1000,
    ...access
  });
  const resource = resources.items.find((candidate) => candidate.resourceId === resourceId);
  if (!resource) {
    throw new SqlStudioServiceError("Published Ontology SQL Function project resource is unavailable", 409);
  }
  return resource;
}

function nextOntologySqlFunctionVersion(
  previous: LogicFunctionDefinition,
  next: LogicFunctionDefinition
): string {
  const match = previous.version.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u);
  if (!match) {
    throw new SqlStudioServiceError(
      `Published Ontology SQL Function version ${previous.version} is not a stable semantic version`,
      409
    );
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const signatureChanged = JSON.stringify(functionSignature(previous))
    !== JSON.stringify(functionSignature(next));
  return signatureChanged ? `${major + 1}.0.0` : `${major}.${minor}.${patch + 1}`;
}

function functionSignature(definition: LogicFunctionDefinition) {
  const parameter = (value: LogicParameterDefinition) => ({
    id: value.id,
    type: value.type,
    required: value.required,
    elementType: value.elementType,
    structFields: value.structFields
  });
  return {
    inputs: definition.inputs.map(parameter),
    outputs: definition.outputs.map(parameter)
  };
}

function ontologySqlFunctionDefinition(input: {
  apiName: string;
  draftId: string;
  name: string;
  objectTypeId: string;
  ontologySpaceId: string;
  projectId: string;
  worksheetId: string;
  worksheetVersion: number;
  source: ReturnType<typeof parseOntologySqlFunctionSource>;
  columns: SqlStudioColumn[];
}): LogicFunctionDefinition {
  const output = ontologySqlOutput(input.columns);
  return {
    id: `logic.draft.${input.draftId}`,
    apiName: input.apiName,
    source: {
      kind: "sql_studio",
      language: "ontology_sql",
      projectId: input.projectId,
      resourceId: input.worksheetId,
      worksheetVersion: input.worksheetVersion,
      code: input.source.statement
    },
    runtime: {
      kind: "ontology_sql",
      deployment: "in_process",
      language: "ontology_sql",
      supportsConfiguration: false,
      configurableResources: [],
      isolated: false
    },
    title: input.name,
    description: `Read-only Ontology SQL Function published from SQL Studio.`,
    version: "1.0.0",
    status: "beta",
    inputs: input.source.parameters.map((parameter): LogicParameterDefinition => ({
      id: parameter.inputId,
      label: parameter.name,
      type: parameter.valueType,
      required: true,
      description: `SQL parameter @${parameter.name}`
    })),
    outputs: [output],
    blocks: [{
      id: "ontology-sql-query",
      kind: "query_objects",
      label: "Run Ontology SQL",
      outputKey: output.id,
      objectQuery: {
        objectTypeId: input.objectTypeId,
        ontologySql: input.source,
        limit: ONTOLOGY_FUNCTION_ROW_LIMIT,
        resultMode: "records"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [input.objectTypeId],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: input.ontologySpaceId,
      objectTypeIds: [input.objectTypeId],
      surfaces: ["object_action", "automate", "workshop", "api"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: ["ontology-sql", "sql-studio", "read-only"],
    updatedAt: new Date().toISOString()
  };
}

function ontologySqlOutput(columns: SqlStudioColumn[]): LogicParameterDefinition {
  if (columns.length === 1) {
    return {
      id: "result",
      label: "Result",
      type: "list",
      required: true,
      elementType: logicTypeForSqlColumn(columns[0]!)
    };
  }
  return {
    id: "result",
    label: "Result",
    type: "list",
    required: true,
    elementType: "object",
    structFields: columns.map((column) => ({
      id: column.id,
      name: column.label,
      type: logicTypeForSqlColumn(column),
      required: column.nullable === false
    }))
  };
}

function logicTypeForSqlColumn(column: SqlStudioColumn): LogicParameterDefinition["type"] {
  if (column.type === "boolean") return "boolean";
  if (column.type === "long") return "long";
  if (column.type === "double") return "double";
  if (column.type === "date") return "date";
  if (column.type === "timestamp") return "timestamp";
  if (column.type === "array") return "array";
  if (column.type === "map") return "map";
  if (column.type === "struct") return "object";
  return "string";
}
