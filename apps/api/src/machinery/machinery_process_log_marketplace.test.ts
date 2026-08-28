import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformPipelineService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  initializeManagedMachineryProcessLog,
  standardMachineryProcessLogProduct
} from "./machinery_process_log_marketplace.js";

test("packages an existing Process Log Object as a typed target without duplicating it", () => {
  const processObject = objectType("PortCall", [
    { id: "portCallId", type: "string" },
    { id: "state", type: "string" }
  ], "portCallId");
  const logObject = objectType("PortCallProcessLog", [
    { id: "logId", type: "string" },
    { id: "portCallId", type: "string" },
    { id: "oldState", type: "string" },
    { id: "newState", type: "string" },
    { id: "occurredAt", type: "timestamp" },
    { id: "isLatest", type: "boolean" }
  ], "logId");
  const product = standardMachineryProcessLogProduct(processObject, {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    logObjectTypeId: "PortCallProcessLog",
    sourceDatasetResourceId: "port-call-changelog",
    changelogFields: { processId: "processId", state: "state", timestamp: "timestamp" }
  }, logObject, {
    logId: "logId",
    processId: "portCallId",
    oldState: "oldState",
    newState: "newState",
    timestamp: "occurredAt",
    latest: "isLatest"
  });
  assert.equal(product.content.ontologyObjects.length, 0);
  assert.ok(product.inputs.some((input) =>
    input.id === "ontology-object:ProcessLogObject"
    && input.ontologyObjectDependency?.sourceObjectTypeId === "ProcessLogObject"
  ));
  const output = product.content.pipelinePackages?.[0]?.workspace.localOutputs[0];
  assert.equal(output?.ontologyOutput?.objectTypeId, "ProcessLogObject");
  assert.equal(output?.ontologyOutput?.primaryKeyColumnKey, "logId");
  assert.equal(output?.ontologyOutput?.fields?.find((field) => field.columnKey === "timestamp")?.propertyId, "occurredAt");
  assert.equal(output?.ontologyOutput?.fields?.some((field) => field.columnKey === "durationMillis"), false);
  assert.equal(output?.ontologyOutput?.fields?.some((field) => field.columnKey === "path"), false);
  const link = product.content.ontologyLinks?.[0]?.definition;
  assert.equal(link?.from, "ProcessLogObject");
  assert.equal(link?.to, "ProcessObject");
  assert.equal(link?.sourceProperty, "portCallId");
});

test("initialization deploys the first build and creates a datasource-triggered schedule", async () => {
  const projects = projectService();
  let deployed = false;
  let scheduled = false;
  const pipeline = {
    workspace: async () => ({
      ok: true,
      kind: "pipeline_workspace",
      generatedAt: "2026-08-13T00:00:00.000Z",
      projectBinding: {
        projectId: "project-singapore-maritime",
        resourceId: "pipeline-port-call-log",
        resourceType: "data-pipeline",
        resourceName: "Port call log pipeline"
      },
      workspace: {
        version: 1,
        layout: { pipelineStarted: true, localDeploymentStatus: "idle" },
        localUploads: [{
          resourceId: "port-call-changelog",
          resourceName: "Port call changelog",
          sourceDataset: { resourceId: "port-call-changelog" },
          files: []
        }],
        localTransforms: [],
        localJoins: [],
        localOutputs: [{
          id: "port-call-log-output",
          sourceNodeId: "local-upload:port-call-changelog:0",
          targetName: "Port call Process Log",
          createdAt: "2026-08-13T00:00:00.000Z",
          preview: { kind: "tabular", fileName: "log.csv", sizeBytes: 0, columns: [], rows: [], rowCount: 0, datasetName: "PortCallProcessLog" },
          ontologyOutput: { objectTypeName: "Port call Process Log", objectTypePluralName: "Port call Process Logs", objectTypeId: "PortCallProcessLog", primaryKeyColumnKey: "logId", fields: [] },
          processLogOutput: { processIdColumnKey: "processId", stateColumnKey: "state", timestampColumnKey: "timestamp" },
          governance: { dataClass: "governed", requiredForDeploy: true }
        }]
      }
    }),
    deployWorkspace: async () => {
      deployed = true;
      return { ok: true, kind: "pipeline_workspace_deployment", generatedAt: "2026-08-13T00:00:00.000Z", workspace: { deployment: { status: "succeeded", artifacts: [{ targetId: "port-call-log-output" }] } } };
    },
    schedules: async () => ({ ok: true, kind: "pipeline_build_schedules", generatedAt: "2026-08-13T00:00:00.000Z", schedules: [] }),
    mutateSchedule: async () => {
      scheduled = true;
      return { ok: true, kind: "pipeline_build_schedule_mutation", generatedAt: "2026-08-13T00:00:00.000Z", operation: "create", schedule: { scheduleId: "schedule-1" } };
    }
  } as unknown as PlatformPipelineService;
  const result = await initializeManagedMachineryProcessLog({
    ontology: { registry: () => ontology() },
    projects,
    pipeline,
    marketplace: {},
    objectIndex: async () => ({
      state: {
        status: "ready",
        activeOntologyVersionId: "ontology-port-call",
        snapshotId: "snapshot-port-call",
        snapshotOntologyVersionId: "ontology-port-call"
      },
      objectTypes: { PortCallProcessLog: 2 }
    })
  }, {
    projectId: "project-singapore-maritime",
    projectAccess: { actor: "tester" }
  }, {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    logObjectTypeId: "PortCallProcessLog",
    sourceDatasetResourceId: "port-call-changelog",
    changelogFields: { processId: "processId", state: "state", timestamp: "timestamp" }
  }, "tester", undefined);
  assert.equal(deployed, true);
  assert.equal(scheduled, true);
  assert.equal(result.build, "built");
  assert.equal(result.schedule, "created");
  assert.equal(result.status, "ready");
});

function projectService(): PlatformProjectService {
  return {
    listResources: async () => ({
      items: [{
        projectId: "project-singapore-maritime",
        resourceId: "port-call-changelog",
        name: "Port call changelog",
        kind: "file",
        resourceType: "upload-files",
        icon: "database",
        status: "active",
        tags: [],
        metadata: { columns: [
          { id: "processId", type: "string" },
          { id: "state", type: "string" },
          { id: "timestamp", type: "timestamp" }
        ] },
        createdAt: "2026-08-13T00:00:00.000Z",
        createdBy: "tester",
        updatedAt: "2026-08-13T00:00:00.000Z",
        updatedBy: "tester"
      }, {
        projectId: "project-singapore-maritime",
        resourceId: "pipeline-port-call-log",
        name: "Port call log pipeline",
        kind: "workspace",
        resourceType: "data-pipeline",
        icon: "data-lineage",
        status: "active",
        tags: [],
        metadata: {
          pipelineWorkspace: {
            localOutputs: [{ ontologyOutput: { objectTypeId: "PortCallProcessLog" } }]
          }
        },
        createdAt: "2026-08-13T00:00:00.000Z",
        createdBy: "tester",
        updatedAt: "2026-08-13T00:00:00.000Z",
        updatedBy: "tester"
      }],
      total: 2,
      page: { limit: 100, nextCursor: null }
    })
  } as unknown as PlatformProjectService;
}

function ontology() {
  return {
    objectTypes: [
      {
        id: "PortCall",
        label: "Port call",
        description: "Port call",
        category: "Maritime",
        primaryKey: "portCallId",
        displayField: "portCallId",
        dataSources: [],
        properties: [
          { id: "portCallId", label: "Port call ID", type: "string" },
          { id: "state", label: "State", type: "enum" }
        ],
        tools: []
      },
      {
        id: "PortCallProcessLog",
        label: "Port call Process Log",
        description: "Process Log",
        category: "Maritime",
        primaryKey: "logId",
        displayField: "logId",
        dataSources: [],
        properties: [
          { id: "logId", label: "Log ID", type: "string" },
          { id: "portCallId", label: "Port call ID", type: "string" },
          { id: "oldState", label: "Old state", type: "string" },
          { id: "newState", label: "New state", type: "string" },
          { id: "timestamp", label: "Timestamp", type: "timestamp" }
        ],
        tools: []
      }
    ],
    links: [{ id: "port-call-log-process", label: "Process Log", from: "PortCallProcessLog", to: "PortCall", cardinality: "many_to_one", sourceProperty: "portCallId", targetProperty: "portCallId", dataSources: [], resolverTools: [], implemented: true }]
  } as never;
}

function objectType(id: string, properties: Array<{ id: string; type: string }>, primaryKey: string) {
  return {
    id,
    label: id,
    description: id,
    category: "Maritime" as const,
    primaryKey,
    displayField: primaryKey,
    dataSources: [],
    properties: properties.map((property) => ({
      ...property,
      label: property.id,
      required: property.id === primaryKey
    })),
    tools: []
  } as never;
}
