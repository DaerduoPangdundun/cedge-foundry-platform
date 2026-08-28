import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicDraftRecord, LogicDraftUpsertRequest } from "#shared/logic";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import type { PlatformObjectQueryRequest } from "#shared/objects";
import type {
  PlatformLogicService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import type {
  SqlStudioServiceOptions,
  SqlStudioServiceState
} from "./platform_sql_studio_internal.js";
import { publishSqlStudioOntologyFunction } from "./platform_sql_studio_ontology_function.js";
import { executeObjectSql, sqlStudioObjectTypeTables } from "./platform_sql_studio_object_sql.js";
import { isObjectModeRunnableSql } from "./platform_sql_studio_data_sql.js";
import { fakePersistence } from "./platform_sql_studio_test_support.js";

describe("SQL Studio Ontology Function publication", () => {
  it("publishes a saved project Worksheet through the governed Logic registry", async () => {
    const logicRequests: LogicDraftUpsertRequest[] = [];
    const projectUpdates: unknown[] = [];
    const options = publicationOptions(logicRequests, projectUpdates);
    const response = await publishSqlStudioOntologyFunction(
      {
        worksheetId: "worksheet-animals",
        name: "Animals by type",
        apiName: "animalsByType"
      },
      {
        id: "project-one",
        name: "Project One",
        path: "/Tests/Project One",
        owner: "owner-one"
      },
      state(),
      options,
      requestFilters()
    );

    assert.equal(response.functionId, "logic.published.sql-studio-ontology-test");
    assert.equal(response.apiName, "animalsByType");
    assert.equal(projectUpdates.length, 1);
    const definition = logicRequests[0]!.definition;
    assert.equal(logicRequests[0]!.status, "publish_ready");
    assert.equal(definition.source?.kind, "sql_studio");
    assert.equal(definition.source?.language, "ontology_sql");
    assert.equal(definition.source?.resourceId, "worksheet-animals");
    assert.equal(definition.source?.code, projectWorksheet().sql);
    assert.deepEqual(definition.runtime, {
      kind: "ontology_sql",
      deployment: "in_process",
      language: "ontology_sql",
      supportsConfiguration: false,
      configurableResources: [],
      isolated: false
    });
    assert.deepEqual(definition.inputs, [{
      id: "animalParam",
      label: "animalParam",
      type: "string",
      required: true,
      description: "SQL parameter @animalParam"
    }]);
    assert.deepEqual(definition.outputs, [{
      id: "result",
      label: "Result",
      type: "list",
      required: true,
      elementType: "object",
      structFields: [{
        id: "animal",
        name: "animal",
        type: "string",
        required: false
      }, {
        id: "age",
        name: "age",
        type: "long",
        required: false
      }]
    }]);
    assert.deepEqual(definition.publication, {
      ontologySpaceId: "space-one",
      objectTypeIds: ["Animals"],
      surfaces: ["object_action", "automate", "workshop", "api"]
    });
    assert.deepEqual(definition.execution.allowedModes, ["read_only"]);
    assert.equal(definition.blocks[0]?.objectQuery?.ontologySql?.parameters[0]?.defaultValue, "dog");
  });

  it("rejects private and staged Worksheets before creating a Function resource", async () => {
    const logicRequests: LogicDraftUpsertRequest[] = [];
    const projectUpdates: unknown[] = [];
    const options = publicationOptions(logicRequests, projectUpdates);
    await assert.rejects(
      publishSqlStudioOntologyFunction(
        { worksheetId: "worksheet-animals", name: "Animals", apiName: "animals" },
        { id: "project-one", name: "Project One", path: "/Tests/Project One", owner: "owner-one" },
        state({ worksheet: { ...projectWorksheet(), scope: "private", ownerId: "user-one" } }),
        options,
        requestFilters()
      ),
      /saved to the project/u
    );
    await assert.rejects(
      publishSqlStudioOntologyFunction(
        { worksheetId: "worksheet-animals", name: "Animals", apiName: "animals" },
        { id: "project-one", name: "Project One", path: "/Tests/Project One", owner: "owner-one" },
        state({ staged: true }),
        options,
        requestFilters()
      ),
      /Save the staged Worksheet changes/u
    );
    assert.equal(logicRequests.length, 0);
    assert.equal(projectUpdates.length, 0);
  });

  it("runs DECLARE parameters with their defaults in the Object mode editor", async () => {
    const options = publicationOptions([], []);
    const worksheet = projectWorksheet();
    assert.equal(isObjectModeRunnableSql(worksheet.sql), true);
    const result = await executeObjectSql(
      { id: "project-one", name: "Project One", path: "/Tests/Project One", owner: "owner-one" },
      state(),
      worksheet.sql,
      worksheet.id,
      1000,
      sqlStudioObjectTypeTables(options.ontology, {
        id: "project-one",
        name: "Project One",
        path: "/Tests/Project One",
        owner: "owner-one"
      }),
      options,
      requestFilters(),
      { startedAtMs: 0, now: () => 1 }
    );

    assert.equal(result.status, "succeeded");
    assert.deepEqual(result.result.rows, [{ animal: "Milo", age: 4 }]);
  });

  it("reuses the Function family and creates a higher immutable version on republish", async () => {
    const logicRequests: LogicDraftUpsertRequest[] = [];
    const options = publicationOptions(logicRequests, []);
    const request = {
      worksheetId: "worksheet-animals",
      name: "Animals by type",
      apiName: "animalsByType"
    };
    const project = {
      id: "project-one",
      name: "Project One",
      path: "/Tests/Project One",
      owner: "owner-one"
    };
    const filters = requestFilters();

    const first = await publishSqlStudioOntologyFunction(request, project, state(), options, filters);
    const second = await publishSqlStudioOntologyFunction(request, project, state(), options, filters);
    const breakingWorksheet = {
      ...projectWorksheet(),
      sql: `
        DECLARE @animalParam STRING = 'dog';
        DECLARE @minimumAge INTEGER = 3;
        SELECT animal, age
        FROM \`ri.ontology.main.object-type.animals\`
        WHERE animalType = @animalParam AND age >= @minimumAge;
      `
    };
    const third = await publishSqlStudioOntologyFunction(
      request,
      project,
      state({ worksheet: breakingWorksheet }),
      options,
      filters
    );

    assert.equal(first.functionId, second.functionId);
    assert.equal(second.functionId, third.functionId);
    assert.equal(first.version, "1.0.0");
    assert.equal(second.version, "1.0.1");
    assert.equal(third.version, "2.0.0");
    assert.equal(logicRequests[0]?.draftId, logicRequests[1]?.draftId);
    assert.equal(logicRequests[1]?.resourceId, "resource-ontology-sql");
    await assert.rejects(
      publishSqlStudioOntologyFunction(
        { ...request, apiName: "renamedAnimalsByType" },
        project,
        state({ worksheet: breakingWorksheet }),
        options,
        filters
      ),
      /immutable API name animalsByType/u
    );
  });
});

function requestFilters() {
  return {
    projectId: "project-one",
    actor: "user-one",
    organizationId: "org-one",
    spaceId: "space-one",
    actorPermissions: [],
    principal: {
      id: "user-one",
      displayName: "User One",
      permissions: [],
      organizationIds: ["org-one"],
      attributes: {
        organizationId: "org-one",
        spaceId: "space-one",
        userId: "user-one"
      },
      source: "verified_session" as const
    }
  };
}

function publicationOptions(
  logicRequests: LogicDraftUpsertRequest[],
  projectUpdates: unknown[]
): SqlStudioServiceOptions {
  const storedDrafts: LogicDraftRecord[] = [];
  const resource = {
    resourceId: "resource-ontology-sql",
    projectId: "project-one",
    name: "Animals by type",
    kind: "repository",
    resourceType: "runtime-logic",
    status: "draft",
    icon: "function",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "user-one",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "user-one",
    tags: ["aip-logic"],
    section: "aipLogic",
    metadata: {}
  } as const;
  const projects = {
    createResource: async () => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-07-30T00:00:00.000Z",
      resource
    }),
    getResource: async () => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-07-30T00:00:00.000Z",
      resource
    }),
    updateResource: async (_projectId: string, _resourceId: string, request: unknown) => {
      projectUpdates.push(request);
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-07-30T00:00:00.000Z",
        resource: { ...resource, status: "active" }
      };
    }
  } as unknown as PlatformProjectService;
  const logic = {
    registry: async () => ({
      ok: true,
      generatedAt: "2026-07-30T00:00:00.000Z",
      functions: storedDrafts.map((draft) => draft.definition),
      evalSuites: [],
      runs: []
    }),
    listDrafts: async () => storedDrafts,
    upsertDraft: async (request: LogicDraftUpsertRequest) => {
      logicRequests.push(request);
      const draft: LogicDraftRecord = {
        draftId: request.draftId ?? "sql-studio-ontology-test",
        projectId: request.projectId,
        resourceId: request.resourceId,
        status: "publish_ready",
        title: request.title ?? request.definition.title,
        definition: request.definition,
        validationProblems: [],
        createdAt: "2026-07-30T00:00:00.000Z",
        updatedAt: "2026-07-30T00:00:00.000Z",
        publishedFunctionId: "logic.published.sql-studio-ontology-test"
      };
      const existingIndex = storedDrafts.findIndex((candidate) => candidate.draftId === draft.draftId);
      if (existingIndex >= 0) storedDrafts[existingIndex] = draft;
      else storedDrafts.push(draft);
      return {
        ok: true,
        generatedAt: "2026-07-30T00:00:00.000Z",
        draft
      };
    }
  } as unknown as PlatformLogicService;
  const objects = {
    query: async (request: PlatformObjectQueryRequest) => ({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-07-30T00:00:00.000Z",
      objectTypeId: "Animals",
      query: request.query,
      queryMode: "sql",
      total: 1,
      items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
      columns: ["animal", "age"],
      rows: [{ animal: "Milo", age: 4 }],
      storage: { source: "object_query_source", generatedAt: "2026-07-30T00:00:00.000Z" }
    })
  } as unknown as PlatformObjectService;
  return {
    persistence: fakePersistence(),
    projects,
    logic: () => logic,
    objects,
    ontology: {
      registry: () => ({
        ok: true,
        kind: "ontology_registry",
        generatedAt: "2026-07-30T00:00:00.000Z",
        version: "test",
        objectTypes: [{
          id: "Animals",
          rid: "ri.ontology.main.object-type.animals",
          apiName: "Animals",
          label: "Animals",
          description: "Animals",
          primaryKey: "animal",
          displayProperty: "animal",
          properties: [{
            id: "animal",
            apiName: "animal",
            label: "animal",
            type: "string",
            required: true
          }, {
            id: "age",
            apiName: "age",
            label: "age",
            type: "long",
            required: false
          }],
          interfaces: [],
          linkTypes: [],
          actionTypes: []
        }],
        linkTypes: [],
        actionTypes: [],
        interfaces: [],
        sharedPropertyTypes: [],
        ontology: {
          id: "space-one",
          rid: "ri.ontology.main.ontology.space-one",
          apiName: "SpaceOne",
          displayName: "Space One"
        }
      } as never)
    }
  };
}

function state(overrides: {
  worksheet?: SqlStudioWorksheet;
  staged?: boolean;
} = {}): SqlStudioServiceState {
  const worksheet = overrides.worksheet ?? projectWorksheet();
  return {
    savedWorksheets: [worksheet],
    worksheetDrafts: overrides.staged ? [{
      actor: "user-one",
      worksheetId: worksheet.id,
      sql: `${worksheet.sql}\n-- staged`,
      stagedAt: "2026-07-30T00:01:00.000Z",
      baseVersion: worksheet.version
    }] : [],
    savedResultTables: [],
    tableSnapshots: [],
    tableReferences: [],
    savedBuilds: [],
    historyItems: []
  };
}

function projectWorksheet(): SqlStudioWorksheet {
  const sql = "DECLARE @animalParam STRING = 'dog'; SELECT animal, age FROM `ri.ontology.main.object-type.animals` WHERE animalType = @animalParam;";
  return {
    id: "worksheet-animals",
    name: "Animals by type",
    scope: "project",
    location: "ontology",
    sql,
    version: 1,
    savedAt: "2026-07-30T00:00:00.000Z",
    versions: [{ version: 1, sql, savedAt: "2026-07-30T00:00:00.000Z" }]
  };
}
