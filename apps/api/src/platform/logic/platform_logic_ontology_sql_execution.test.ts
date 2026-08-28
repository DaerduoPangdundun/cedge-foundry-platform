import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOntologySqlFunctionSource } from "#shared";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import { executeOntologySqlBlock } from "./platform_logic_ontology_sql_execution.js";
import { executeObjectQueryBlock } from "./platform_logic_object_query_execution.js";

describe("Logic Ontology SQL execution", () => {
  it("binds typed inputs and returns a single-column list through governed Object SQL", async () => {
    const calls: Array<{
      request: PlatformObjectQueryRequest;
      access: PlatformObjectSetAccessRequest;
    }> = [];
    const run = await executeOntologySqlBlock(
      blockBase(),
      ontologySqlBlock(),
      definition(),
      request({ animalParam: "dog' OR 1 = 1 --" }),
      {
        ...verifiedRuntime(),
        objects: objectService(async (query, access) => {
          calls.push({ request: query, access });
          return {
            ok: true,
            kind: "object_query",
            generatedAt: "2026-07-30T00:00:00.000Z",
            objectTypeId: "Animals",
            query: query.query,
            queryMode: "sql",
            total: 1,
            items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
            columns: ["animal"],
            rows: [{ animal: "Milo" }],
            storage: { source: "object_query_source", generatedAt: "2026-07-30T00:00:00.000Z" }
          };
        })
      }
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(run.outputPreview, ["Milo"]);
    assert.match(calls[0]!.request.query ?? "", /animalType = 'dog'' OR 1 = 1 --'/u);
    assert.equal(calls[0]!.access.mode, "read");
    assert.equal(calls[0]!.access.principal?.id, "user-one");
    assert.equal(calls[0]!.access.principal?.source, "verified_session");
    assert.equal(calls[0]!.access.projectId, "project-one");
    assert.equal(calls[0]!.access.spaceId, "space-one");
  });

  it("returns row structs for multi-column projections and rejects target drift", async () => {
    const block = ontologySqlBlock(`
      DECLARE @animalParam STRING = 'dog';
      SELECT animal, age FROM Animals WHERE animalType = @animalParam;
    `);
    const completed = await executeOntologySqlBlock(
      blockBase(),
      block,
      definition(),
      request({ animalParam: "dog" }),
      {
        ...verifiedRuntime(),
        objects: objectService(async (query) => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-07-30T00:00:00.000Z",
          objectTypeId: "Animals",
          query: query.query,
          queryMode: "sql",
          total: 1,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
          columns: ["animal", "age"],
          rows: [{ animal: "Milo", age: 4 }],
          storage: { source: "object_query_source", generatedAt: "2026-07-30T00:00:00.000Z" }
        }))
      }
    );
    assert.deepEqual(completed.outputPreview, [{ animal: "Milo", age: 4 }]);

    const drifted = await executeOntologySqlBlock(
      blockBase(),
      block,
      definition(),
      request({ animalParam: "dog" }),
      {
        ...verifiedRuntime(),
        objects: objectService(async (query) => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-07-30T00:00:00.000Z",
          objectTypeId: "People",
          query: query.query,
          queryMode: "sql",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
          columns: [],
          rows: [],
          storage: { source: "object_query_source", generatedAt: "2026-07-30T00:00:00.000Z" }
        }))
      }
    );
    assert.equal(drifted.status, "failed");
    assert.equal(drifted.diagnostics?.[0]?.code, "logic_ontology_sql_response_invalid");
  });

  it("preserves complete principal and datasource proof through the parent query block", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    const runtime = verifiedRuntime();
    const run = await executeObjectQueryBlock(
      blockBase(),
      ontologySqlBlock(),
      definition(),
      request({ animalParam: "dog" }),
      {},
      {
        ...runtime,
        objects: objectService(async (_query, access) => {
          capturedAccess = access;
          return {
            objectTypeId: "Animals",
            queryMode: "sql",
            records: [],
            columns: ["animal"],
            rows: [{ animal: "Milo" }]
          };
        })
      }
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(capturedAccess?.principal?.groups, ["group-sql-readers"]);
    assert.deepEqual(capturedAccess?.datasourceAccess?.projectIds, ["project-one"]);
  });
});

function ontologySqlBlock(statement = `
  DECLARE @animalParam STRING = 'dog';
  SELECT animal FROM Animals WHERE animalType = @animalParam;
`): LogicBlockDefinition {
  return {
    id: "ontology-sql-query",
    kind: "query_objects",
    label: "Run Ontology SQL",
    outputKey: "result",
    objectQuery: {
      objectTypeId: "Animals",
      ontologySql: parseOntologySqlFunctionSource(statement),
      limit: 1000,
      resultMode: "records"
    }
  };
}

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.published.animalsByType",
    apiName: "animalsByType",
    title: "Animals by type",
    description: "Test",
    version: "1.0.0",
    status: "beta",
    inputs: [{ id: "animalParam", label: "animalParam", type: "string", required: true }],
    outputs: [{ id: "result", label: "Result", type: "list", required: true, elementType: "string" }],
    blocks: [ontologySqlBlock()],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Animals"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "resource-one" },
    updatedAt: "2026-07-30T00:00:00.000Z"
  };
}

function request(input: Record<string, unknown>): LogicFunctionRunRequest {
  return {
    functionId: "logic.published.animalsByType",
    input,
    mode: "read_only",
    actor: "user-one"
  };
}

function verifiedRuntime() {
  const principal = {
    id: "user-one",
    roles: ["operations"],
    groups: ["group-sql-readers"],
    permissions: ["ontology:objects:read"],
    source: "verified_session" as const
  };
  return {
    tenant: { organizationId: "org-one", spaceId: "space-one" },
    principal,
    objectAccess: {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      mode: "use" as const,
      principal,
      datasourceAccess: { source: "project_acl" as const, projectIds: ["project-one"] }
    }
  };
}

function blockBase() {
  return {
    blockId: "ontology-sql-query",
    kind: "query_objects" as const,
    label: "Run Ontology SQL",
    startedAt: "2026-07-30T00:00:00.000Z",
    inputPreview: {},
    outputKey: "result"
  };
}

function objectService(
  query: (
    request: PlatformObjectQueryRequest,
    access: PlatformObjectSetAccessRequest
  ) => Promise<unknown>
): PlatformObjectService {
  return { query } as unknown as PlatformObjectService;
}
