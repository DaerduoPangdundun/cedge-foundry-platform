import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { dataConnectionService } from "../core/service_test_support.js";
import { executePipelineDeployment } from "./deployment.js";

const csv = [
  "processId,state,timestamp,isDeleted",
  "call-1,planned,2026-08-13T00:00:00.000Z,false",
  "call-1,planned,2026-08-13T00:05:00.000Z,false",
  "call-1,arrived,2026-08-13T01:00:00.000Z,false",
  "call-2,planned,2026-08-13T00:30:00.000Z,false",
  "call-2,cancelled,2026-08-13T02:00:00.000Z,true",
  ""
].join("\n");

test("canonical Pipeline output computes ordered Machinery Process Log rows from the current dataset", async () => {
  const execution = await executePipelineDeployment(
    workspace(),
    {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["process-log-output"],
      syncCount: 0,
      syncIds: []
    },
    {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      actor: "tester"
    },
    { dataConnection: dataConnectionService(), projects: projects(), namespace: "test" }
  );
  const artifact = execution.artifacts[0]!;
  assert.equal(artifact.rowCount, 3);
  assert.deepEqual(artifact.rows.map((row) => row.slice(1, 8)), [
    ["call-1", "", "planned", "2026-08-13T00:00:00.000Z", "false", "3600000", '["planned"]'],
    ["call-1", "planned", "arrived", "2026-08-13T01:00:00.000Z", "true", "", '["planned","arrived"]'],
    ["call-2", "", "planned", "2026-08-13T00:30:00.000Z", "true", "", '["planned"]']
  ]);
  assert.equal(artifact.rows.every((row) => row[0]?.startsWith("process-log-")), true);
  assert.match(artifact.provenance.diagnostics.join(" "), /current governed project dataset file/);
});

test("honors optional Process Log columns when an existing log Object omits them", async () => {
  const minimal = workspace();
  const output = minimal.localOutputs[0]!;
  const columns = output.preview.columns.slice(0, 5);
  output.preview = { ...output.preview, columns };
  output.ontologyOutput = {
    ...output.ontologyOutput!,
    fields: columns.map((column) => ({
      columnKey: column.key,
      displayName: column.label,
      type: column.type,
      ...(column.key === "logId" ? { primaryKey: true } : {})
    }))
  };
  const execution = await executePipelineDeployment(
    minimal,
    { mode: "selectedOutputs", outputCount: 1, outputIds: ["process-log-output"], syncCount: 0, syncIds: [] },
    { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline", actor: "tester" },
    { dataConnection: dataConnectionService(), projects: projects(), namespace: "test" }
  );
  assert.equal(execution.artifacts[0]?.columns.length, 5);
  assert.equal(execution.artifacts[0]?.rows[0]?.length, 5);
  assert.deepEqual(execution.artifacts[0]?.rows[0]?.slice(1), ["call-1", "", "planned", "2026-08-13T00:00:00.000Z"]);
});

function workspace(): PipelineWorkspaceState {
  const inputColumns = [
    { key: "processId", label: "Process ID", type: "String" },
    { key: "state", label: "State", type: "String" },
    { key: "timestamp", label: "Timestamp", type: "Timestamp" },
    { key: "isDeleted", label: "Deleted", type: "Boolean" }
  ];
  const outputColumns = [
    { key: "logId", label: "Log ID", type: "String" },
    { key: "processId", label: "Process ID", type: "String" },
    { key: "oldState", label: "Old state", type: "String" },
    { key: "newState", label: "New state", type: "String" },
    { key: "timestamp", label: "Timestamp", type: "Timestamp" },
    { key: "isLatest", label: "Latest", type: "Boolean" },
    { key: "durationMillis", label: "Duration", type: "Long" },
    { key: "path", label: "Path", type: "String" },
    { key: "actionTypeRid", label: "Action type RID", type: "String" },
    { key: "owningRid", label: "Owning RID", type: "String" }
  ];
  return {
    version: 1,
    projectBinding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
    layout: { pipelineStarted: true, localDeploymentStatus: "dirty" },
    localUploads: [{
      resourceId: "changelog",
      resourceName: "Changelog",
      uploadedAt: "2026-08-13T00:00:00.000Z",
      files: [{
        kind: "tabular",
        fileName: "changelog.csv",
        sizeBytes: Buffer.byteLength(csv),
        columns: inputColumns,
        rows: [],
        rowCount: 5,
        datasetName: "Changelog",
        datasetReference: {
          datasetId: "changelog",
          projectId: "project-1",
          resourceId: "changelog",
          resourceType: "upload-files",
          fileName: "changelog.csv"
        }
      }]
    }],
    localTransforms: [],
    localJoins: [],
    localOutputs: [{
      id: "process-log-output",
      sourceNodeId: "local-upload:changelog:0",
      targetName: "Process Log",
      createdAt: "2026-08-13T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "process-log.dataset",
        sizeBytes: 0,
        columns: outputColumns,
        rows: [],
        rowCount: 0,
        datasetName: "Process Log"
      },
      processLogOutput: {
        processIdColumnKey: "processId",
        stateColumnKey: "state",
        timestampColumnKey: "timestamp",
        isDeletedColumnKey: "isDeleted",
        owningRid: "pipeline-1"
      },
      ontologyOutput: {
        objectTypeName: "Process Log",
        objectTypeId: "ProcessLog",
        primaryKeyColumnKey: "logId",
        fields: outputColumns.map((column) => ({
          columnKey: column.key,
          displayName: column.label,
          type: column.type,
          ...(column.key === "logId" ? { primaryKey: true } : {})
        }))
      }
    }]
  };
}

function projects(): PlatformProjectService {
  const file = {
    projectId: "project-1",
    resourceId: "changelog",
    fileId: "file-changelog",
    fileName: "changelog.csv",
    mimeType: "text/csv",
    sizeBytes: Buffer.byteLength(csv),
    sha256: "current-sha256",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBy: "tester"
  };
  return {
    listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-08-13T00:00:00.000Z",
    total: 1,
    items: [file],
    page: { limit: 500, nextCursor: null }
}),
    readResourceFile: async () => ({ file, content: Buffer.from(csv, "utf8") })
  } as unknown as PlatformProjectService;
}
