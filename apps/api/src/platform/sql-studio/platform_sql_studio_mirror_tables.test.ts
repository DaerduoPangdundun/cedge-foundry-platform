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
import { createSqlStudioService as createPlatformSqlStudioService } from "./platform_sql_studio.js";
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

describe("SQL Studio mirror tables", () => {
  it("surfaces Data Connection mirrored datasets as project SQL tables", async () => {
    const documentsResourceId = "data-connection-mirror-project-mirror-windchill-documents";
    const documentsDatasetId = `dataset:project-mirror:${documentsResourceId}`;
    const partsResourceId = "data-connection-mirror-project-mirror-windchill-parts";
    const partsDatasetId = `dataset:project-mirror:${partsResourceId}`;
    const persistence = fakePersistence({
      dataConnectionAudit: sourceMirrorCheckpointPersistence([
        windchillCheckpoint({
          targetObjectTypeId: "entityset:DocMgmt/Documents"
        }),
        windchillCheckpoint({
          checkpointId: "checkpoint-windchill-principals",
          mirrorId: "source-mirror:project-mirror:source-windchill-wrs-core:sync-windchill-principal-directory",
          targetObjectTypeId: "entityset:PrincipalMgmt/Principals",
          checkpoint: "2026-07-06T18:00:00.000Z",
          lastSuccessfulRunAt: "2026-07-06T18:00:00.000Z",
          updatedAt: "2026-07-06T18:01:00.000Z"
        })
      ]),
      dataConnectionMirrorDataset: mirrorDatasetPersistence([
        mirroredWindchillRow({
          rowId: "mirrored-row-doc-1",
          resourceId: documentsResourceId,
          resourceType: "dataset",
          sourcePrimaryKey: "windchill:documents:1",
          targetDatasetId: documentsDatasetId,
          targetObjectTypeId: "entityset:DocMgmt/Documents",
          payload: {
            "Object ID": "OR:wt.doc.WTDocument:1",
            Number: "0000000273",
            Name: "WCAI-CREO-CHANNEL - channel",
            State: "In Work",
            Version: "A.1",
            "Modified At": "2026-05-02T22:26:15+08:00"
          }
        }),
        mirroredWindchillRow({
          rowId: "mirrored-row-doc-2",
          resourceId: documentsResourceId,
          resourceType: "dataset",
          sourcePrimaryKey: "windchill:documents:2",
          targetDatasetId: documentsDatasetId,
          targetObjectTypeId: "entityset:DocMgmt/Documents",
          payload: {
            "Object ID": "OR:wt.doc.WTDocument:2",
            Number: "0000000279",
            Name: "WCAI-CREO-N2-PIPE-PRT - n2_pipe.prt",
            State: "In Work",
            Version: "A.1",
            "Modified At": "2026-05-02T22:26:45+08:00"
          }
        }),
        mirroredWindchillRow({
          rowId: "mirrored-row-part-1",
          resourceId: partsResourceId,
          resourceType: "dataset",
          sourcePrimaryKey: "windchill:parts:1",
          targetDatasetId: partsDatasetId,
          targetObjectTypeId: "entityset:ProdMgmt/Parts",
          payload: {
            Number: "WCAI-ROB-OT-ACTUATOR",
            Name: "OpenTorque actuator"
          }
        })
      ])
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([
        mirrorDatasetResource({
          resourceId: documentsResourceId,
          metadata: { dataConnection: {
            kind: "data_connection.mirror_output_dataset",
            sourceId: "source-windchill-wrs-core",
            targetDatasetId: documentsDatasetId,
            targetObjectTypeId: "entityset:DocMgmt/Documents"
          } }
        }),
        mirrorDatasetResource({
          resourceId: partsResourceId,
          metadata: { dataConnection: {
            kind: "data_connection.mirror_output_dataset",
            sourceId: "source-windchill-wrs-core",
            targetDatasetId: partsDatasetId,
            targetObjectTypeId: "entityset:ProdMgmt/Parts"
          } }
        })
      ])
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const rawTables = workspace.folders.find((folder) => folder.id === "raw_data")?.tables ?? [];
    const documents = rawTables.find((table) => table.id === "windchill_wrs_core_entityset_docmgmt_documents");
    const parts = rawTables.find((table) => table.id === "windchill_wrs_core_entityset_prodmgmt_parts");

    assert.ok(documents);
    assert.ok(parts);
    assert.equal(documents.name, "Windchill Documents");
    assert.equal(documents.createdAt, "2026-07-05T16:53:51.695Z");
    assert.equal(documents.updatedAt, "2026-07-05T16:53:51.695Z");
    assert.equal(documents.updatedVia, "Data Connection mirror");
    assert.equal(documents.sourceId, "source-windchill-wrs-core");
    assert.equal(documents.resourceId, documentsResourceId);
    assert.equal(documents.syncId, "sync-windchill-documents-content");
    assert.equal(documents.targetObjectTypeId, "entityset:DocMgmt/Documents");
    assert.equal(documents.mirrorId, "source-mirror:project-mirror:source-windchill-wrs-core:sync-windchill-documents-content");
    assert.equal(documents.lastRunId, "windchill-run-documents");
    assert.equal(documents.lastRunAt, "2026-07-05T16:53:51.695Z");
    assert.equal(documents.checkpointId, "checkpoint-windchill-documents");
    assert.equal(documents.checkpointCursor, "2026-07-05T16:53:51.695Z");
    assert.equal(documents.checkpointStatus, "ready");
    assert.equal(documents.checkpointUpdatedAt, "2026-07-05T16:54:00.000Z");
    assert.equal(documents.rowCount, 2);
    assert.deepEqual(documents.columns.map((column) => [column.id, column.label, column.type]).slice(0, 6), [
      ["object_id", "Object ID", "string"],
      ["number", "Number", "string"],
      ["name", "Name", "string"],
      ["state", "State", "string"],
      ["version", "Version", "string"],
      ["modified_at", "Modified At", "timestamp"]
    ]);
    assert.equal(documents.rows[0]?.number, "0000000273");
    assert.equal(workspace.lineage.nodes.some((node) => node.id === documents.id && node.label === "Windchill Documents"), true);

    const preview = await service.execute({
      sql: "SELECT number, name FROM windchill_wrs_core_entityset_docmgmt_documents LIMIT 1"
    }, { projectId: "project-mirror" });

    assert.equal(preview.execution.result.id, documents.id);
    assert.deepEqual(preview.execution.result.columns.map((column) => column.id), ["number", "name"]);
    assert.deepEqual(preview.execution.result.rows, [{
      number: "0000000273",
      name: "WCAI-CREO-CHANNEL - channel"
    }]);
    assert.equal(preview.execution.rowLimit, 1);
    assert.equal(preview.workspace.folders.find((folder) => folder.id === "raw_data")?.tables.some((table) => table.id === documents.id), true);
  });

  it("parses mirror sync identities when the authoritative source id contains colons", async () => {
    const sourceId = "data-connection-project-mirror-windchill-wrs-entityset:prodmgmt-parts";
    const resourceId = "data-connection-mirror-project-mirror-windchill-parts";
    const targetDatasetId = `dataset:project-mirror:${resourceId}`;
    const mirrorId = [
      "source-mirror",
      "project-mirror",
      "dataset",
      resourceId,
      sourceId,
      sourceId,
      "sync-windchill-parts-bom"
    ].join(":");
    const persistence = fakePersistence({
      dataConnectionMirrorDataset: mirrorDatasetPersistence([
        mirroredWindchillRow({
          mirrorId,
          resourceId,
          resourceType: "dataset",
          sourceId,
          sourceInstanceId: `source-instance:${sourceId}`,
          targetDatasetId,
          targetObjectTypeId: "entityset:ProdMgmt/Parts",
          payload: {
            Number: "SHIP-PART-001",
            Name: "Port call readiness actuator"
          }
        })
      ])
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-colon-source-id-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([
        mirrorDatasetResource({
          resourceId,
          metadata: { dataConnection: {
            kind: "data_connection.mirror_output_dataset",
            sourceId,
            targetDatasetId,
            targetObjectTypeId: "entityset:ProdMgmt/Parts"
          } }
        })
      ])
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const parts = workspace.folders
      .find((folder) => folder.id === "raw_data")
      ?.tables.find((table) => table.sourceId === sourceId);

    assert.ok(parts);
    assert.equal(parts.mirrorId, mirrorId);
    assert.equal(parts.syncId, "sync-windchill-parts-bom");
  });

  it("uses project resource lookup instead of scanning all resources for a scoped table preview", async () => {
    const targetResource = serviceVisitsMirrorResource();
    const projects = projectServiceWithMirrorDatasetResources([targetResource]);
    const searchResources = projects.searchResources!;
    const getResource = projects.getResource!;
    let searchCalls = 0;
    let getCalls = 0;
    projects.searchResources = async (options = {}) => {
      searchCalls += 1;
      return searchResources(options);
    };
    projects.getResource = async (projectId, resourceId, options = {}) => {
      getCalls += 1;
      return getResource(projectId, resourceId, options);
    };
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-scoped-resource-test" },
      persistence: fakePersistence(),
      projects
    });

    const workspace = await service.workspace({
      projectId: "project-one",
      resourceId: targetResource.resourceId,
      actor: "viewer-user",
      organizationId: "platform",
      spaceId: "platform-default"
    });
    const mirrorTables = workspace.folders
      .find((folder) => folder.id === "raw_data")
      ?.tables.filter((table) => table.updatedVia === "Data Connection mirror") ?? [];

    assert.equal(getCalls, 1);
    assert.equal(searchCalls, 0);
    assert.equal(mirrorTables.length, 1);
    assert.equal(mirrorTables[0]?.resourceId, targetResource.resourceId);
    assert.equal(mirrorTables[0]?.rows.length, 25);
  });

  it("bounds concurrent workspace previews while keeping full SQL mirror reads serial", async () => {
    const resources = Array.from({ length: 4 }, (_, index) => {
      const resourceId = `mirror-preview-resource-${index}`;
      const targetDatasetId = `dataset:project-mirror:${resourceId}`;
      const targetObjectTypeId = `entityset:Custom/Table${index}`;
      return mirrorDatasetResource({
        resourceId,
        metadata: { dataConnection: {
          kind: "data_connection.mirror_output_dataset",
          sourceId: "source-windchill-wrs-core",
          targetDatasetId,
          targetObjectTypeId
        } }
      });
    });
    const rows = resources.map((resource, index) => mirroredWindchillRow({
      rowId: `preview-row-${index}`,
      resourceId: resource.resourceId,
      resourceType: "dataset",
      targetDatasetId: `dataset:project-mirror:${resource.resourceId}`,
      targetObjectTypeId: `entityset:Custom/Table${index}`,
      payload: { Number: `ROW-${index}` }
    }));
    const baseMirrorDataset = mirrorDatasetPersistence(rows);
    const listRowsPage = baseMirrorDataset.listRowsPage.bind(baseMirrorDataset);
    let activeReads = 0;
    let maxActiveReads = 0;
    const measuredMirrorDataset: DataConnectionMirrorDatasetPersistence = {
      ...baseMirrorDataset,
      listRowsPage: async (...args) => {
        activeReads += 1;
        maxActiveReads = Math.max(maxActiveReads, activeReads);
        await new Promise((resolve) => setTimeout(resolve, 5));
        try {
          return await listRowsPage(...args);
        } finally {
          activeReads -= 1;
        }
      }
    };
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-preview-concurrency-test" },
      persistence: fakePersistence({ dataConnectionMirrorDataset: measuredMirrorDataset }),
      projects: projectServiceWithMirrorDatasetResources(resources)
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const tableId = workspace.folders.find((folder) => folder.id === "raw_data")?.tables[0]?.id;
    assert.ok(tableId);
    assert.equal(maxActiveReads, 2);

    maxActiveReads = 0;
    await service.execute({ sql: `SELECT * FROM \`${tableId}\` LIMIT 1` }, { projectId: "project-mirror" });
    assert.equal(maxActiveReads, 1);
  });

  it("keeps workspace mirror previews bounded while full SQL execution still paginates every row", async () => {
    const docsResourceId = "data-connection-mirror-project-mirror-windchill-documents";
    const docsDatasetId = `dataset:project-mirror:${docsResourceId}`;
    const partRows = Array.from({ length: 1000 }, (_, index) => mirroredWindchillRow({
      rowId: `mirrored-row-part-${index}`,
      resourceId: "data-connection-mirror-project-mirror-windchill-parts",
      resourceType: "dataset",
      sourcePrimaryKey: `windchill:parts:${index}`,
      targetDatasetId: "dataset:project-mirror:data-connection-mirror-project-mirror-windchill-parts",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      updatedAt: `2026-07-05T16:${String(Math.floor(index / 100)).padStart(2, "0")}:51.695Z`,
      payload: {
        Number: `PART-${String(index).padStart(4, "0")}`,
        Name: `Part ${index}`
      }
    }));
    const documentRows = Array.from({ length: 1005 }, (_, index) => mirroredWindchillRow({
      rowId: `mirrored-row-doc-${index}`,
      resourceId: docsResourceId,
      resourceType: "dataset",
      sourcePrimaryKey: `windchill:documents:${index}`,
      targetDatasetId: docsDatasetId,
      targetObjectTypeId: "entityset:DocMgmt/Documents",
      updatedAt: `2026-07-05T15:${String(Math.floor(index / 100)).padStart(2, "0")}:51.695Z`,
      payload: {
        Number: `DOC-${String(index).padStart(4, "0")}`,
        Name: `Document ${index}`
      }
    }));
    const persistence = fakePersistence({
      dataConnectionAudit: sourceMirrorCheckpointPersistence([]),
      dataConnectionMirrorDataset: mirrorDatasetPersistence([
        ...partRows,
        ...documentRows
      ])
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([
        mirrorDatasetResource({
          resourceId: docsResourceId,
          name: "Windchill Documents mirror",
          metadata: {
            dataConnection: {
              kind: "data_connection.mirror_output_dataset",
              sourceId: "source-windchill-wrs-core",
              targetDatasetId: docsDatasetId,
              targetObjectTypeId: "entityset:DocMgmt/Documents"
            }
          }
        })
      ])
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const rawTables = workspace.folders.find((folder) => folder.id === "raw_data")?.tables ?? [];
    const documents = rawTables.find((table) => table.id === "windchill_wrs_core_entityset_docmgmt_documents");

    assert.ok(documents);
    assert.equal(documents.rowCount, 1005);
    assert.equal(documents.rows.length, 25);
    assert.equal(documents.rows[0]?.number, "DOC-0000");
    assert.equal(documents.rows[24]?.number, "DOC-0024");

    const fullPreview = await service.execute({
      sql: "SELECT number FROM windchill_wrs_core_entityset_docmgmt_documents LIMIT 1005",
      rowLimit: 10000
    }, { projectId: "project-mirror" });
    assert.equal(fullPreview.execution.result.rows.length, 1005);
    assert.equal(fullPreview.execution.result.rows[1004]?.number, "DOC-1004");
  });

  it("rejects incomplete mirror pagination instead of exposing a truncated SQL table", async () => {
    const resourceId = "data-connection-mirror-project-mirror-incomplete";
    const datasetId = `dataset:project-mirror:${resourceId}`;
    const row = mirroredWindchillRow({
      rowId: "incomplete-row-1",
      resourceId,
      resourceType: "dataset",
      targetDatasetId: datasetId,
      targetObjectTypeId: "entityset:DocMgmt/Documents"
    });
    const persistence = fakePersistence({
      dataConnectionAudit: sourceMirrorCheckpointPersistence([]),
      dataConnectionMirrorDataset: {
        listRows: async () => [row],
        listRowsPage: async () => ({
          rows: [row],
          limit: 1000,
          summary: { total: 2, active: 2, deleted: 0 }
        }),
        listRowEvents: async () => []
      }
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([mirrorDatasetResource({
        resourceId,
        metadata: { dataConnection: {
          kind: "data_connection.mirror_output_dataset",
          sourceId: "source-windchill-wrs-core",
          targetDatasetId: datasetId,
          targetObjectTypeId: "entityset:DocMgmt/Documents"
        } }
      })])
    });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM windchill_wrs_core_entityset_docmgmt_documents"
      }, { projectId: "project-mirror" }),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 409);
        assert.match((error as Error).message, /returned 1 active rows while persistence reports 2/);
        return true;
      }
    );
  });

  it("discovers mirror resources and checkpoint evidence beyond their first pages", async () => {
    const resources = Array.from({ length: 201 }, (_, index) => {
      const resourceId = `mirror-resource-${String(index).padStart(3, "0")}`;
      const datasetId = `dataset:project-mirror:${resourceId}`;
      const objectTypeId = `entityset:Custom/Table${index}`;
      return mirrorDatasetResource({
        resourceId,
        name: `Mirror table ${index}`,
        metadata: { dataConnection: {
          kind: "data_connection.mirror_output_dataset",
          sourceId: "source-windchill-wrs-core",
          targetDatasetId: datasetId,
          targetObjectTypeId: objectTypeId
        } }
      });
    });
    const rows = resources.map((resource, index) => {
      const metadata = (resource.metadata?.dataConnection ?? {}) as Record<string, string>;
      return mirroredWindchillRow({
        rowId: `paged-resource-row-${index}`,
        resourceId: resource.resourceId,
        resourceType: resource.resourceType,
        targetDatasetId: metadata.targetDatasetId,
        targetObjectTypeId: metadata.targetObjectTypeId,
        payload: { Number: `ROW-${index}` }
      });
    });
    const checkpoints = [
      ...Array.from({ length: 1000 }, (_, index) => windchillCheckpoint({
        checkpointId: `noise-checkpoint-${String(index).padStart(4, "0")}`,
        targetObjectTypeId: `entityset:Noise/Table${index}`,
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
      })),
      windchillCheckpoint({
        checkpointId: "checkpoint-second-page-table-200",
        targetDatasetId: "dataset:project-mirror:mirror-resource-200",
        targetObjectTypeId: "entityset:Custom/Table200",
        lastRunId: "run-second-page-table-200",
        lastSuccessfulRunId: "run-second-page-table-200",
        updatedAt: "2026-07-12T06:00:00.000Z"
      })
    ];
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence({
        dataConnectionAudit: sourceMirrorCheckpointPersistence(checkpoints),
        dataConnectionMirrorDataset: mirrorDatasetPersistence(rows)
      }),
      projects: projectServiceWithMirrorDatasetResources(resources)
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const tables = workspace.folders.find((folder) => folder.id === "raw_data")?.tables ?? [];
    const finalTable = tables.find((table) => table.targetObjectTypeId === "entityset:Custom/Table200");
    assert.equal(tables.length, 201);
    assert.equal(finalTable?.checkpointId, "checkpoint-second-page-table-200");
    assert.equal(finalTable?.checkpointUpdatedAt, "2026-07-12T06:00:00.000Z");
  });

  it("selects the newest mirror resource when multiple resources map to the same SQL table", async () => {
    const currentResourceId = "data-connection-mirror-project-mirror-windchill-source-current";
    const staleResourceId = "data-connection-mirror-project-mirror-windchill-source-stale";
    const objectTypeId = "source-windchill-wrs-core";
    const currentDatasetId = `dataset:project-mirror:${currentResourceId}`;
    const staleDatasetId = `dataset:project-mirror:${staleResourceId}`;
    const persistence = fakePersistence({
      dataConnectionAudit: sourceMirrorCheckpointPersistence([]),
      dataConnectionMirrorDataset: mirrorDatasetPersistence([
        mirroredWindchillRow({
          rowId: "mirrored-row-current",
          resourceId: currentResourceId,
          resourceType: "dataset",
          targetDatasetId: currentDatasetId,
          targetObjectTypeId: objectTypeId,
          lastRunId: "run-current",
          updatedAt: "2026-07-11T15:51:32.841Z",
          payload: { Domain: "ProdMgmt", Status: "ready", "Entity Sets": "Parts" }
        }),
        mirroredWindchillRow({
          rowId: "mirrored-row-stale",
          resourceId: staleResourceId,
          resourceType: "dataset",
          targetDatasetId: staleDatasetId,
          targetObjectTypeId: objectTypeId,
          lastRunId: "run-stale",
          updatedAt: "2026-07-11T15:48:01.251Z",
          payload: { Domain: "ProdMgmt", Status: "partial", "Entity Sets": "Configured profile: Parts" }
        })
      ])
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([
        mirrorDatasetResource({
          resourceId: currentResourceId,
          metadata: { dataConnection: {
            kind: "data_connection.mirror_output_dataset",
            sourceId: "source-windchill-wrs-core",
            targetDatasetId: currentDatasetId,
            targetObjectTypeId: objectTypeId
          } }
        }),
        mirrorDatasetResource({
          resourceId: staleResourceId,
          metadata: { dataConnection: {
            kind: "data_connection.mirror_output_dataset",
            sourceId: "source-windchill-wrs-core",
            targetDatasetId: staleDatasetId,
            targetObjectTypeId: objectTypeId
          } }
        })
      ])
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const table = workspace.folders.find((folder) => folder.id === "raw_data")?.tables
      .find((candidate) => candidate.id === "windchill_wrs_core_source_windchill_wrs_core");

    assert.ok(table);
    assert.equal(table.updatedAt, "2026-07-11T15:51:32.841Z");
    assert.equal(table.lastRunId, "run-current");
    assert.equal(table.rowCount, 1);
    assert.equal(table.rows[0]?.status, "ready");
    assert.equal(table.rows[0]?.entity_sets, "Parts");
  });

  it("does not expose legacy mirror rows without an authoritative project resource binding", async () => {
    const partsResourceId = "data-connection-mirror-project-mirror-windchill-parts";
    const partsDatasetId = `dataset:project-mirror:${partsResourceId}`;
    const dataAdminResourceId = "data-connection-mirror-project-mirror-windchill-data-admin";
    const dataAdminDatasetId = `dataset:project-mirror:${dataAdminResourceId}`;
    const persistence = fakePersistence({
      dataConnectionAudit: sourceMirrorCheckpointPersistence([]),
      dataConnectionMirrorDataset: mirrorDatasetPersistence([
        mirroredWindchillRow({
          rowId: "mirrored-row-part-resource-bound",
          resourceId: partsResourceId,
          resourceType: "dataset",
          sourcePrimaryKey: "windchill:parts:1",
          targetDatasetId: partsDatasetId,
          targetObjectTypeId: "entityset:ProdMgmt/Parts",
          payload: { Number: "PART-001", Name: "Part one" }
        }),
        mirroredWindchillRow({
          rowId: "mirrored-row-container-legacy",
          mirrorId: "source-mirror:project-mirror:source-windchill-wrs-core:sync-windchill-data-admin-metadata",
          sourcePrimaryKey: "windchill:containers:1",
          targetObjectTypeId: "entityset:DataAdmin/Containers",
          payload: { Name: "Site" }
        })
      ])
    });
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence,
      projects: projectServiceWithMirrorDatasetResources([
        mirrorDatasetResource({
          resourceId: partsResourceId,
          name: "Windchill Parts mirror",
          metadata: {
            dataConnection: {
              kind: "data_connection.mirror_output_dataset",
              sourceId: "source-windchill-wrs-core",
              targetDatasetId: partsDatasetId,
              targetObjectTypeId: "entityset:ProdMgmt/Parts"
            }
          }
        }),
        mirrorDatasetResource({
          resourceId: dataAdminResourceId,
          name: "Windchill DataAdmin mirror",
          metadata: {
            dataConnection: {
              kind: "data_connection.mirror_output_dataset",
              sourceId: "source-windchill-wrs-core",
              targetDatasetId: dataAdminDatasetId,
              targetObjectTypeId: "entityset:DataAdmin/Containers"
            }
          }
        })
      ])
    });

    const workspace = await service.workspace({ projectId: "project-mirror" });
    const mirrorTables = workspace.folders
      .find((folder) => folder.id === "raw_data")
      ?.tables.filter((table) => table.updatedVia === "Data Connection mirror") ?? [];

    assert.deepEqual(mirrorTables.map((table) => table.id), [
      "windchill_wrs_core_entityset_prodmgmt_parts"
    ]);
    assert.equal(mirrorTables.some((table) => table.id.endsWith("dataadmin_containers")), false);
    assert.equal(mirrorTables.find((table) => table.id.endsWith("prodmgmt_parts"))?.rowCount, 1);
  });

  it("propagates project resource search failures instead of rebuilding tables from mirror rows", async () => {
    const projects = projectServiceWithMirrorDatasetResources([]);
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence({
        dataConnectionAudit: sourceMirrorCheckpointPersistence([]),
        dataConnectionMirrorDataset: mirrorDatasetPersistence([])
      }),
      projects: {
        ...projects,
        searchResources: async () => {
          throw new Error("project resource search unavailable");
        }
      }
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-mirror" }),
      /project resource search unavailable/
    );
  });

  it("propagates checkpoint persistence failures instead of returning tables without checkpoint evidence", async () => {
    const audit = sourceMirrorCheckpointPersistence([]);
    audit.listSourceMirrorCheckpointsPage = async () => {
      throw new Error("checkpoint persistence unavailable");
    };
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence({
        dataConnectionAudit: audit,
        dataConnectionMirrorDataset: mirrorDatasetPersistence([])
      }),
      projects: projectServiceWithMirrorDatasetResources([mirrorDatasetResource()])
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-mirror" }),
      /checkpoint persistence unavailable/
    );
  });
});
