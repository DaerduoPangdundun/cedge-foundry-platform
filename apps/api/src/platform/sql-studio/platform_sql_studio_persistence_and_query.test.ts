import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import type { SqlStudioHistoryItem, SqlStudioWorksheet } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  writeAipControlSettings as writeAipControlSettingsImpl,
  writeAipModelCredential as writeAipModelCredentialImpl
} from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import type { SqlStudioWorkspaceStateRecord } from "./platform_sql_studio_persistence.js";
import {
  SQL_AI_TEST_TENANT,
  createSqlStudioService,
  fakePersistence,
  inaccessibleProjectService,
  mirrorDatasetPersistence,
  mirrorDatasetResource,
  mirroredWindchillRow,
  projectServiceWithMirrorDatasetResources,
  serviceVisitsMirrorPersistence,
  serviceVisitsMirrorResource,
  serviceVisitsMirroredRows,
  sourceMirrorCheckpointPersistence,
  windchillCheckpoint,
  writeAipControlSettings,
  writeAipModelCredential
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio persistence and query execution", () => {
  it("initializes project workspace state through platform persistence", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence
    });

    const workspace = await service.workspace({ projectId: "project-one" });
    assert.equal(workspace.project.id, "project-one");
    assert.deepEqual(workspace.lineage.nodes.map((node) => node.id), ["service_visits"]);
    assert.equal(workspace.lineage.nodes.some((node) => ["contracts", "franchisees"].includes(node.id)), false);

    const persisted = await persistence.sqlStudio?.getWorkspaceState("sql-studio-test", "project-one");
    assert.equal(persisted?.projectId, "project-one");
    assert.deepEqual(persisted?.savedWorksheets, []);
  });

  it("rejects persisted worksheets without an exact version history", async () => {
    const persistence = fakePersistence({
      sqlStudio: {
        getWorkspaceState: async () => ({
          projectId: "project-one",
          updatedAt: "2026-07-12T00:00:00.000Z",
          savedWorksheets: [{
            id: "worksheet-invalid",
            name: "Invalid worksheet",
            scope: "private",
            location: "sql-studio",
            sql: "SELECT 1",
            version: 1,
            savedAt: "2026-07-12T00:00:00.000Z",
            versions: []
          }],
          savedResultTable: null,
          savedBuild: null
        }),
        listHistory: async () => []
      }
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-one" }),
      /worksheet worksheet-invalid has no version history/
    );
  });

  it("reloads saved result table and history from persistence instead of process memory", async () => {
    const persistence = fakePersistence();
    const firstService = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence
    });
    await firstService.execute({
      sql: "create or replace table monthly_visits_summary as select * from service_visits"
    }, { projectId: "project-one" });

    const secondService = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence
    });
    const reloaded = await secondService.workspace({ projectId: "project-one" });

    assert.equal(reloaded.history.length, 1);
    assert.equal(reloaded.history[0]?.sql, "create or replace table monthly_visits_summary as select * from service_visits");
    assert.equal(reloaded.builds[0]?.datasetId, "monthly_visits_summary");
    assert.equal(reloaded.folders.find((folder) => folder.id === "analytics_tables")?.tables[0]?.id, "monthly_visits_summary");
  });

  it("retains SQL execution history beyond the former twelve-item workspace limit", async () => {
    const persistence = fakePersistence();
    const firstService = createSqlStudioService({
      storage: { namespace: "sql-studio-history-retention" },
      persistence
    });

    for (let index = 0; index < 15; index += 1) {
      await firstService.execute({
        sql: `SELECT * FROM service_visits LIMIT ${index + 1}`
      }, { projectId: "project-history-retention" });
    }

    const restartedService = createSqlStudioService({
      storage: { namespace: "sql-studio-history-retention" },
      persistence
    });
    const workspace = await restartedService.workspace({ projectId: "project-history-retention" });

    assert.equal(workspace.history.length, 15);
    assert.equal(new Set(workspace.history.map((item) => item.id)).size, 15);
    const persistedSql = new Set(workspace.history.map((item) => item.sql));
    assert.equal(persistedSql.has("SELECT * FROM service_visits LIMIT 15"), true);
    assert.equal(persistedSql.has("SELECT * FROM service_visits LIMIT 1"), true);
  });

  it("records a real previous-build comparison when rebuilding an output table", async () => {
    const baseTime = Date.parse("2026-07-10T00:00:00.000Z");
    const times = [baseTime, baseTime + 25, baseTime + 1000, baseTime + 1025];
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence(),
      now: () => times.shift() ?? baseTime + 1025
    });
    const request = {
      sql: "create or replace table monthly_visits_summary as select * from service_visits"
    };

    const first = await service.execute(request, { projectId: "project-one" });
    const second = await service.execute(request, { projectId: "project-one" });

    assert.notEqual(second.execution.build?.id, first.execution.build?.id);
    assert.equal(first.workspace.history[0]?.buildId, first.execution.build?.id);
    assert.equal(second.workspace.history[0]?.buildId, second.execution.build?.id);
    assert.equal(second.workspace.history[1]?.buildId, first.execution.build?.id);
    assert.deepEqual(second.execution.build?.comparison, {
      baselineBuildId: first.execution.build?.id,
      durationDeltaMs: 0,
      rowsChanged: 0,
      schemaChanges: 0
    });
    assert.equal(second.execution.build?.stages.reduce((total, stage) => total + stage.durationMs, 0), 25);
  });

  it("runs saved result starter queries as previews instead of rebuilding the table", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await service.execute({
      sql: "CREATE OR REPLACE TABLE monthly_visits_summary AS SELECT * FROM service_visits"
    }, { projectId: "project-one" });

    const response = await service.execute({
      sql: [
        "SELECT *",
        "FROM `/Test/project-one/analytics_tables/monthly_visits_summary`",
        "LIMIT 100"
      ].join("\n")
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.id, "monthly_visits_summary");
    assert.equal(response.execution.savedTable, undefined);
    assert.equal(response.execution.build, undefined);
    assert.equal(response.execution.rowLimit, 100);
    assert.equal(response.execution.cached, true);
    assert.equal(response.workspace.builds.length, 1);
  });

  it("materializes the requested CTAS target from the actual SELECT result", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: "CREATE OR REPLACE TABLE copied_visits AS SELECT name FROM service_visits ORDER BY business_id DESC LIMIT 1"
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.id, "copied_visits");
    assert.equal(response.execution.savedTable?.id, "copied_visits");
    assert.equal(response.execution.build?.datasetId, "copied_visits");
    assert.equal(response.execution.result.path, "/Test/project-one/analytics_tables/copied_visits");
    assert.deepEqual(response.execution.result.columns.map((column) => column.id), ["name"]);
    assert.deepEqual(response.execution.result.rows, [{ name: "visit-72" }]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
    assert.equal(response.workspace.history[0]?.sourceTableId, "service_visits");
    assert.equal(response.workspace.history[0]?.resultTableId, "copied_visits");
    assert.equal(response.workspace.lineage.edges[0]?.from, "service_visits");
    assert.equal(response.workspace.lineage.edges[0]?.to, "copied_visits");
  });

  it("materializes a RIGHT JOIN CTAS with both governed inputs in lineage", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE OR REPLACE TABLE copied_visits AS SELECT name FROM service_visits LIMIT 1"
    }, { projectId: "project-one" });

    const response = await service.execute({
      sql: "CREATE OR REPLACE TABLE joined_visits AS SELECT visits.name FROM service_visits visits RIGHT JOIN copied_visits copied ON visits.name = copied.name"
    }, { projectId: "project-one" });

    const workspace = await service.workspace({ projectId: "project-one" });
    const analyticsTables = workspace.folders.find((folder) => folder.id === "analytics_tables")?.tables ?? [];
    const savedTable = analyticsTables.find((table) => table.id === "joined_visits");
    assert.equal(response.execution.savedTable?.id, "joined_visits");
    assert.equal(savedTable?.id, "joined_visits");
    assert.deepEqual(analyticsTables.map((table) => table.id), ["joined_visits", "copied_visits"]);
    assert.deepEqual(savedTable?.rows, [{ name: "visit-1" }]);
    assert.deepEqual(savedTable?.inputs, ["service_visits", "copied_visits"]);
    assert.equal(workspace.lineage.edges.some((edge) =>
      edge.from === "service_visits" && edge.to === "joined_visits"
    ), true);
    assert.equal(workspace.lineage.edges.some((edge) =>
      edge.from === "copied_visits" && edge.to === "joined_visits"
    ), true);
    assert.deepEqual(workspace.builds.map((build) => build.datasetId), ["joined_visits", "copied_visits"]);
    assert.equal(workspace.history.length, 2);
    assert.equal(workspace.history.every((item) => item.status === "succeeded"), true);
    assert.equal(workspace.history.some((item) => item.sql?.includes("RIGHT JOIN copied_visits")), true);
  });

  it("keeps same-name private and project worksheets separate", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const privateSave = await service.saveWorksheet({
      name: "Customer Query",
      location: "analytics_tables",
      scope: "private",
      sql: "SELECT * FROM customers"
    }, { projectId: "project-one", actor: "owner-one" });
    const projectSave = await service.saveWorksheet({
      name: "Customer Query",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT * FROM customers LIMIT 100"
    }, { projectId: "project-one", actor: "owner-one" });

    assert.notEqual(privateSave.worksheet.id, projectSave.worksheet.id);
    assert.equal(projectSave.workspace.worksheets.filter((worksheet) => worksheet.name === "Customer Query").length, 2);
    assert.equal(projectSave.workspace.worksheets.find((worksheet) => worksheet.id === privateSave.worksheet.id)?.scope, "private");
    assert.equal(projectSave.workspace.worksheets.find((worksheet) => worksheet.id === projectSave.worksheet.id)?.scope, "project");
  });

  it("isolates private worksheets by verified actor", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-private-ownership-test" },
      persistence
    });
    const ownerOne = { projectId: "project-one", actor: "owner-one" };
    const ownerTwo = { projectId: "project-one", actor: "owner-two" };
    const firstPrivate = await service.saveWorksheet({
      name: "Private Query",
      location: "analytics_tables",
      scope: "private",
      sql: "SELECT 1"
    }, ownerOne);
    const secondPrivate = await service.saveWorksheet({
      name: "Private Query",
      location: "analytics_tables",
      scope: "private",
      sql: "SELECT 2"
    }, ownerTwo);
    const projectWorksheet = await service.saveWorksheet({
      name: "Shared Query",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT 3"
    }, ownerOne);

    assert.equal(firstPrivate.worksheet.ownerId, "owner-one");
    assert.equal(secondPrivate.worksheet.ownerId, "owner-two");
    assert.notEqual(firstPrivate.worksheet.id, secondPrivate.worksheet.id);
    assert.deepEqual(
      (await service.workspace(ownerOne)).worksheets.map((worksheet) => worksheet.id).sort(),
      [firstPrivate.worksheet.id, projectWorksheet.worksheet.id].sort()
    );
    assert.deepEqual(
      (await service.workspace(ownerTwo)).worksheets.map((worksheet) => worksheet.id).sort(),
      [secondPrivate.worksheet.id, projectWorksheet.worksheet.id].sort()
    );
    assert.deepEqual(
      (await service.workspace({ projectId: "project-one" })).worksheets.map((worksheet) => worksheet.id),
      [projectWorksheet.worksheet.id]
    );

    await assert.rejects(
      () => service.saveWorksheet({
        id: firstPrivate.worksheet.id,
        name: firstPrivate.worksheet.name,
        location: firstPrivate.worksheet.location,
        scope: "private",
        sql: "SELECT stolen"
      }, ownerTwo),
      /was not found/
    );
    await assert.rejects(
      () => service.stageWorksheetDraft({
        worksheetId: firstPrivate.worksheet.id,
        sql: "SELECT stolen",
        baseVersion: firstPrivate.worksheet.version
      }, ownerTwo),
      /was not found/
    );
  });

  it("records worksheet version history on repeated saves", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const firstSave = await service.saveWorksheet({
      name: "Versioned Query",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT 1 AS value"
    }, { projectId: "project-one", actor: "owner-one" });
    const secondSave = await service.saveWorksheet({
      name: "Versioned Query",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT 2 AS value"
    }, { projectId: "project-one", actor: "owner-one" });

    assert.equal(secondSave.worksheet.id, firstSave.worksheet.id);
    assert.equal(secondSave.worksheet.version, 2);
    assert.equal(secondSave.worksheet.versions?.length, 2);
    assert.equal(secondSave.worksheet.versions?.[0]?.sql, "SELECT 1 AS value");
    assert.equal(secondSave.worksheet.versions?.[1]?.sql, "SELECT 2 AS value");
  });

  it("persists actor-scoped staged worksheet changes without creating a version", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-draft-test" },
      persistence
    });
    const tenant = {
      projectId: "project-one",
      actor: "editor-one",
      organizationId: "platform",
      spaceId: "platform-default"
    };
    const saved = await service.saveWorksheet({
      name: "Draft persistence",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT 1"
    }, tenant);

    const staged = await service.stageWorksheetDraft({
      worksheetId: saved.worksheet.id,
      sql: "SELECT 2",
      baseVersion: saved.worksheet.version
    }, tenant);

    assert.equal(staged.worksheet.sql, "SELECT 1");
    assert.equal(staged.worksheet.version, 1);
    assert.equal(staged.worksheet.versions.length, 1);
    assert.equal(staged.worksheet.staged?.sql, "SELECT 2");
    assert.equal(staged.worksheet.staged?.baseVersion, 1);

    const sameActor = await service.workspace(tenant);
    assert.equal(sameActor.worksheets[0]?.staged?.sql, "SELECT 2");
    const otherActor = await service.workspace({ ...tenant, actor: "editor-two" });
    assert.equal(otherActor.worksheets[0]?.staged, undefined);
  });

  it("rejects staging against an outdated worksheet version", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-draft-conflict-test" },
      persistence
    });
    const filters = {
      projectId: "project-one",
      actor: "editor-one",
      organizationId: "platform",
      spaceId: "platform-default"
    };
    const saved = await service.saveWorksheet({
      name: "Conflict",
      location: "analytics_tables",
      scope: "private",
      sql: "SELECT 1"
    }, filters);
    await service.saveWorksheet({
      id: saved.worksheet.id,
      baseVersion: 1,
      name: saved.worksheet.name,
      location: saved.worksheet.location,
      scope: saved.worksheet.scope,
      sql: "SELECT 2"
    }, filters);

    await assert.rejects(
      () => service.stageWorksheetDraft({
        worksheetId: saved.worksheet.id,
        sql: "SELECT stale",
        baseVersion: 1
      }, filters),
      /changed since version 1/
    );
  });

  it("moves an identified worksheet between scopes without breaking its version history", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const privateSave = await service.saveWorksheet({
      name: "Movable Query",
      location: "analytics_tables",
      scope: "private",
      sql: "SELECT 1 AS value"
    }, { projectId: "project-one", actor: "owner-one" });
    const movedSave = await service.saveWorksheet({
      id: privateSave.worksheet.id,
      name: "Movable Query",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT 2 AS value"
    }, { projectId: "project-one", actor: "owner-one" });

    assert.equal(movedSave.worksheet.id, privateSave.worksheet.id);
    assert.equal(movedSave.worksheet.scope, "project");
    assert.equal(movedSave.worksheet.version, 2);
    assert.deepEqual(movedSave.worksheet.versions?.map((version) => version.sql), [
      "SELECT 1 AS value",
      "SELECT 2 AS value"
    ]);
    assert.equal(movedSave.workspace.worksheets.filter((worksheet) => worksheet.id === privateSave.worksheet.id).length, 1);
  });

  it("rejects Object mode until an authoritative object-instance query service exists", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sourceMode: "objectTypes",
        sql: "SELECT name FROM OBJECT_TYPE(`ri.ontology.main.object-type.franchisee`) LIMIT 100"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const serviceError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(serviceError.status, 501);
        assert.equal(serviceError.details?.code, "sql_studio.object_query_unavailable");
        return true;
      }
    );
  });

  it("executes official Object Type RID SQL through the governed object query service", async () => {
    let ontologyScope: unknown;
    let objectRequest: PlatformObjectQueryRequest | undefined;
    let objectAccess: PlatformObjectSetAccessRequest | undefined;
    let maximumResponseRecords: number | undefined;
    const registry = {
      ok: true,
      kind: "ontology_registry",
      generatedAt: "2026-07-29T00:00:00.000Z",
      version: "sql-studio-object-test",
      objectTypes: [{
        id: "PortCall",
        apiName: "PortCall",
        rid: "ri.ontology.main.object-type.port-call",
        projectId: "project-one",
        label: "Port call",
        description: "Port call readiness object",
        category: "maritime",
        primaryKey: "portCallId",
        displayField: "vesselName",
        dataSources: [],
        tools: [],
        objectCount: 1,
        properties: [
          { id: "vesselName", apiName: "vesselName", label: "Vessel", type: "string" },
          { id: "readinessScore", apiName: "readinessScore", label: "Readiness", type: "double" }
        ]
      }],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sourceMappings: [],
      gaps: []
    } as unknown as OntologyRegistryResponse;
    const objectResponse: PlatformObjectQueryResponse = {
      ok: true,
      kind: "object_query",
      generatedAt: "2026-07-29T00:00:01.000Z",
      objectTypeId: "PortCall",
      query: "SELECT vesselName, readinessScore FROM `ri.ontology.main.object-type.port-call` LIMIT 100",
      queryMode: "sql",
      total: 1,
      items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
      columns: ["vesselName", "readinessScore"],
      rows: [{ vesselName: "JOLLY ROVER", readinessScore: 92.5 }]
    };
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-object-query-test" },
      persistence: fakePersistence(),
      ontology: {
        registry: (scope) => {
          ontologyScope = scope;
          return registry;
        }
      },
      objects: {
        query: async (request, access, options) => {
          objectRequest = request;
          objectAccess = access;
          maximumResponseRecords = options?.maximumResponseRecords;
          return objectResponse;
        }
      }
    });

    const workspace = await service.workspace({ projectId: "project-one" });
    assert.equal(workspace.objectTypes?.[0]?.targetObjectTypeId, "PortCall");
    assert.equal(workspace.objectTypes?.[0]?.columns[1]?.type, "double");
    assert.deepEqual(ontologyScope, { projectId: "project-one", scope: "project" });

    await assert.rejects(
      () => service.execute({
        sourceMode: "objectTypes",
        rowLimit: 100,
        sql: "SELECT vesselName FROM `ri.ontology.main.object-type.port-call` LIMIT 100"
      }, {
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one",
        actor: "port-operator",
        actorGroups: ["port-readiness"]
      }),
      (error: unknown) => {
        const serviceError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(serviceError.status, 403);
        assert.equal(serviceError.details?.code, "sql_studio.object_principal_unavailable");
        return true;
      }
    );

    const response = await service.execute({
      sourceMode: "objectTypes",
      rowLimit: 100,
      sql: "SELECT vesselName, readinessScore FROM `ri.ontology.main.object-type.port-call` LIMIT 100"
    }, {
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      actor: "port-operator",
      actorGroups: ["port-readiness"],
      principal: {
        id: "port-operator",
        groups: ["port-readiness"],
        permissions: ["ontology.object.read"],
        markingIds: ["port-operations"],
        classificationIds: ["internal"],
        attributes: { region: "hk" },
        source: "verified_session"
      }
    });

    assert.deepEqual(objectRequest, {
      objectTypeId: "PortCall",
      query: "SELECT vesselName, readinessScore FROM `ri.ontology.main.object-type.port-call` LIMIT 100",
      limit: 100,
      projectId: "project-one",
      scope: "project"
    });
    assert.deepEqual(objectAccess, {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      projectId: "project-one",
      scope: "project",
      principal: {
        id: "port-operator",
        groups: ["port-readiness"],
        permissions: ["ontology.object.read"],
        markingIds: ["port-operations"],
        classificationIds: ["internal"],
        attributes: { region: "hk" },
        source: "verified_session"
      }
    });
    assert.equal(maximumResponseRecords, 100);
    assert.equal(response.execution.result.folder, "object_types");
    assert.deepEqual(response.execution.result.rows, [{
      vesselName: "JOLLY ROVER",
      readinessScore: 92.5
    }]);
    assert.equal(response.workspace.history[0]?.label, "Object query executed");
  });

  it("honors configured preview row limits for ad hoc dataset queries", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      rowLimit: 10000,
      sql: "SELECT * FROM service_visits"
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.id, "service_visits");
    assert.equal(response.execution.rowLimit, 10000);
    assert.equal(response.workspace.history[0]?.sourceTableId, "service_visits");
  });

  it("resolves the primary FROM relation exactly and ignores table names in comments", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const commented = await service.execute({
      sql: [
        "-- reference only: clients",
        "SELECT name",
        "FROM service_visits",
        "/* contracts is not the source */",
        "LIMIT 1"
      ].join("\n")
    }, { projectId: "project-one" });
    assert.equal(commented.execution.result.id, "service_visits");
    assert.deepEqual(commented.execution.result.columns.map((column) => column.id), ["name"]);
    assert.deepEqual(commented.execution.result.rows, [{ name: "visit-1" }]);

    const byRid = await service.execute({
      sql: "SELECT name FROM `ri.foundry.main.dataset.service_visits` LIMIT 1"
    }, { projectId: "project-one" });
    assert.equal(byRid.execution.result.id, "service_visits");
  });

  it("executes supported WHERE predicates before applying the preview limit", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const empty = await service.execute({
      sql: "SELECT * FROM service_visits WHERE 1 = 0 LIMIT 100"
    }, { projectId: "project-one" });
    assert.equal(empty.execution.result.rowCount, 0);
    assert.deepEqual(empty.execution.result.rows, []);

    const filtered = await service.execute({
      sql: "SELECT name, status FROM service_visits WHERE status = 'missed' AND name LIKE 'visit-1%' LIMIT 10"
    }, { projectId: "project-one" });
    assert.equal(filtered.execution.result.rowCount, 2);
    assert.deepEqual(filtered.execution.result.rows, [
      { name: "visit-14", status: "missed" },
      { name: "visit-17", status: "missed" }
    ]);

    const nullRows = await service.execute({
      sql: "SELECT name FROM service_visits WHERE completed_at IS NULL LIMIT 100"
    }, { projectId: "project-one" });
    assert.equal(nullRows.execution.result.rowCount, 15);
  });

  it("executes ORDER BY, LIMIT zero, and OFFSET instead of returning source order", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const ordered = await service.execute({
      sql: "SELECT business_id FROM service_visits ORDER BY business_id DESC LIMIT 2 OFFSET 1"
    }, { projectId: "project-one" });
    assert.deepEqual(ordered.execution.result.rows, [
      { business_id: 71 },
      { business_id: 70 }
    ]);
    assert.equal(ordered.execution.result.rowCount, 2);

    const empty = await service.execute({
      sql: "SELECT * FROM service_visits LIMIT 0"
    }, { projectId: "project-one" });
    assert.equal(empty.execution.rowLimit, 0);
    assert.equal(empty.execution.result.rowCount, 0);
    assert.deepEqual(empty.execution.result.rows, []);
  });

  it("executes Spark SQL-style grouped aggregates with HAVING and ordering", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: `
        SELECT
          status,
          COUNT(*) AS visit_count,
          SUM(business_id) AS business_id_sum,
          AVG(business_id) AS business_id_avg,
          MIN(business_id) AS first_business_id,
          MAX(business_id) AS last_business_id
        FROM service_visits
        GROUP BY status
        HAVING COUNT(*) >= 4
        ORDER BY visit_count DESC, status ASC
        LIMIT 2
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => column.id), [
      "status",
      "visit_count",
      "business_id_sum",
      "business_id_avg",
      "first_business_id",
      "last_business_id"
    ]);
    assert.deepEqual(response.execution.result.rows.map((row) => row.status), ["completed", "missed"]);
    assert.deepEqual(response.execution.result.rows.map((row) => row.visit_count), [57, 9]);
    assert.equal(response.execution.result.rows[0]?.business_id_sum, 1996);
    assert.equal(response.execution.result.rows[0]?.first_business_id, 1);
    assert.equal(response.execution.result.rows[0]?.last_business_id, 71);

    const scalar = await service.execute({
      sql: "SELECT COUNT(*) AS total, AVG(business_id) AS mean_id FROM service_visits WHERE status = 'rescheduled'"
    }, { projectId: "project-one" });
    assert.deepEqual(scalar.execution.result.rows, [{ total: 6, mean_id: 42 }]);
    assert.deepEqual(scalar.execution.result.columns.map((column) => column.type), ["long", "double"]);

    await assert.rejects(
      () => service.execute({
        sql: "SELECT name, COUNT(*) AS visit_count FROM service_visits GROUP BY status"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape);
        return true;
      }
    );
  });

  it("executes a governed JOIN across a mirror table and materialized result", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: `
        CREATE OR REPLACE TABLE visit_subset AS
        SELECT business_id, name
        FROM service_visits
        ORDER BY business_id ASC
        LIMIT 3
      `
    }, { projectId: "project-one" });

    const response = await service.execute({
      sql: `
        SELECT
          visits.business_id,
          visits.status,
          subset.name AS subset_name
        FROM service_visits visits
        INNER JOIN visit_subset subset
          ON visits.business_id = subset.business_id
        WHERE visits.status = 'completed'
        ORDER BY visits.business_id DESC
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 3, status: "completed", subset_name: "visit-3" },
      { business_id: 2, status: "completed", subset_name: "visit-2" },
      { business_id: 1, status: "completed", subset_name: "visit-1" }
    ]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits", "visit_subset"]);

    const materialized = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE joined_visit_subset AS
        SELECT visits.business_id, subset.name AS subset_name
        FROM service_visits visits
        JOIN visit_subset subset ON visits.business_id = subset.business_id
      `
    }, { projectId: "project-one" });
    assert.deepEqual(materialized.execution.savedTable?.inputs, ["service_visits", "visit_subset"]);
  });

  it("rejects unsupported WHERE predicates instead of silently returning unfiltered rows", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM service_visits WHERE status ~~ 'missed'"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedFilter);
        return true;
      }
    );
  });

  it("rejects unsupported ordering and invalid pagination instead of using source defaults", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM service_visits ORDER BY lower(name)"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedOrdering);
        return true;
      }
    );

    for (const sql of [
      "SELECT * FROM service_visits LIMIT -1",
      "SELECT * FROM service_visits LIMIT 10 OFFSET nope"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedPagination);
          return true;
        }
      );
    }
  });

  it("rejects composed dataset queries instead of executing only one referenced table", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });
    const unsupportedQueries = [
      "SELECT * FROM service_visits, contracts"
    ];

    for (const sql of unsupportedQueries) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape);
          return true;
        }
      );
    }
  });

  it("rejects unsafe write shapes, read-only targets, and multi-statement SQL", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });
    const rejectedStatements: Array<[string, string]> = [
      [
        "DELETE FROM service_visits LIMIT 1",
        SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement
      ],
      [
        "UPDATE service_visits SET status = 'completed'",
        SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
      ],
      [
        "SELECT * FROM service_visits; SELECT * FROM clients",
        SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement
      ]
    ];

    for (const [sql, expectedCode] of rejectedStatements) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, expectedCode);
          const errorWorkspace = queryError.details?.workspace as { kind?: unknown; history?: Array<{ sql?: string; status?: string }> };
          assert.equal(errorWorkspace.kind, "sql_studio_workspace");
          assert.equal(errorWorkspace.history?.[0]?.status, "failed");
          assert.equal(errorWorkspace.history?.[0]?.sql, sql);
          return true;
        }
      );
    }

    const quotedSemicolon = await service.execute({
      sql: "SELECT name FROM service_visits WHERE name = 'visit;1';"
    }, { projectId: "project-one" });
    assert.equal(quotedSemicolon.execution.result.rowCount, 0);
    const workspace = await service.workspace({ projectId: "project-one" });
    const failedHistory = workspace.history.filter((item) => item.status === "failed");
    assert.equal(failedHistory.length, rejectedStatements.length);
    assert.equal(failedHistory.every((item) => item.label === "Query failed"), true);
    assert.equal(failedHistory.every((item) => Boolean(item.errorMessage)), true);
    assert.deepEqual(
      failedHistory.map((item) => item.sql).sort(),
      rejectedStatements.map(([sql]) => sql).sort()
    );
  });

  it("records measured execution timing in both the result and history", async () => {
    const baseTime = Date.parse("2026-07-10T03:15:00.000Z");
    const times = [baseTime, baseTime + 37];
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence(),
      now: () => times.shift() ?? baseTime + 37
    });

    const response = await service.execute({
      sql: "SELECT * FROM service_visits LIMIT 100"
    }, { projectId: "project-one" });

    assert.equal(response.execution.durationMs, 37);
    assert.equal(response.execution.startedAt, "2026-07-10T03:15:00.000Z");
    assert.equal(response.execution.completedAt, "2026-07-10T03:15:00.037Z");
    assert.equal(response.workspace.history[0]?.durationMs, 37);
    assert.equal(response.workspace.history[0]?.startedAt, response.execution.startedAt);
    assert.equal(response.workspace.history[0]?.completedAt, response.execution.completedAt);
  });

});
