import assert from "node:assert/strict";
import test from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  listMachineryProcessLogSetupOptions,
  machineryOntology,
  preflightMachineryProcessLogSetup,
} from "./machinery_process_log_setup.js";

test("accepts the governed Singapore PortCall Process Log contract", async () => {
  const response = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projects(true)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    logObjectTypeId: "PortCallProcessLog"
  });
  assert.equal(response.status, "ready");
  assert.equal(response.ok, true);
  assert.equal(response.binding?.fields.processId, "portCallId");
  assert.equal(response.binding?.fields.timestamp, "timestamp");
  assert.equal(response.artifacts.processObject, "ready");
  assert.equal(response.artifacts.processLogObject, "ready");
  assert.equal(response.artifacts.ontologyLink, "ready");
  assert.equal(response.artifacts.pipeline, "ready");
  assert.equal(response.platformEditHistory.status, "adapter_unavailable");
});

test("requires installation when the process is valid but no log Object exists", async () => {
  const response = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projects(false)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog"
  });
  assert.equal(response.status, "installation_required");
  assert.equal(response.ok, false);
  assert.equal(response.issues.length, 0);
  assert.equal(response.artifacts.processLogObject, "missing");
});

test("fails closed when edit history is not enabled or a selected log is incompatible", async () => {
  const editHistory = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projects(false)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "object_edit_history"
  });
  assert.equal(editHistory.status, "blocked");
  assert.match(editHistory.issues.join(" "), /edit history is not enabled/);

  const enabledRegistry = registry();
  const enabledProcess = enabledRegistry.objectTypes.find((objectType) => objectType.id === "PortCall");
  if (!enabledProcess) throw new Error("PortCall fixture is missing.");
  enabledProcess.sourceBlueprint = {
    userEditPolicy: {
      historyEnabled: true,
      storeAllProperties: true,
      requireActionLogs: false,
      conflictResolution: []
    }
  };
  const unavailableAdapter = await preflightMachineryProcessLogSetup({
    ontology: { registry: () => enabledRegistry },
    projects: projects(false)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "object_edit_history"
  });
  assert.equal(unavailableAdapter.status, "blocked");
  assert.match(unavailableAdapter.issues.join(" "), /indexed Object edit-history datasource adapter/);

  const incompatible = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projects(false)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    logObjectTypeId: "IncompleteLog"
  });
  assert.equal(incompatible.status, "blocked");
  assert.match(incompatible.issues.join(" "), /missing compatible fields/);
});

test("allows a strict custom Process Log without managed Pipeline or link ownership", async () => {
  const response = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projects(false)
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "custom",
    source: "external_changelog",
    logObjectTypeId: "PortCallProcessLog"
  });
  assert.equal(response.status, "ready");
  assert.equal(response.artifacts.ontologyLink, "not_required");
  assert.equal(response.artifacts.pipeline, "not_required");
});

test("discovers and validates the official external changelog dataset schema", async () => {
  const options = await listMachineryProcessLogSetupOptions({ projects: projectsWithChangelog() }, context());
  assert.deepEqual(options.changelogDatasets.map((dataset) => dataset.resourceId), ["port-call-changelog"]);
  assert.equal(options.platformEditHistory.status, "adapter_unavailable");
  assert.deepEqual(options.changelogDatasets[0]?.columns.map((column) => [column.id, column.type]), [
    ["processId", "string"],
    ["state", "string"],
    ["timestamp", "timestamp"],
    ["isDeleted", "boolean"]
  ]);
  const valid = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projectsWithChangelog()
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    sourceDatasetResourceId: "port-call-changelog",
    changelogFields: {
      processId: "processId",
      state: "state",
      timestamp: "timestamp",
      isDeleted: "isDeleted"
    }
  });
  assert.equal(valid.status, "installation_required");
  assert.deepEqual(valid.issues, []);
  const invalid = await preflightMachineryProcessLogSetup({
    ontology: { registry },
    projects: projectsWithChangelog()
  }, context(), {
    processObjectTypeId: "PortCall",
    statePropertyId: "state",
    mode: "managed",
    source: "external_changelog",
    sourceDatasetResourceId: "port-call-changelog",
    changelogFields: { processId: "timestamp", state: "state", timestamp: "processId" }
  });
  assert.equal(invalid.status, "blocked");
  assert.match(invalid.issues.join(" "), /processId.*must be string.*timestamp.*must be timestamp/);
});

test("uses the durable Object Index read model instead of trusting a stale schema registry", async () => {
  const source = registry();
  const schemaOnly = {
    ...source,
    objectIndex: undefined,
    objectTypes: source.objectTypes.map(({ objectCount, objectCountStatus, ...objectType }) => objectType)
  } as OntologyRegistryResponse;
  const ontology = await machineryOntology({
    ontology: { registry: () => schemaOnly },
    projects: projects(true),
    objectIndex: async () => ({
      state: {
        status: "ready",
        activeOntologyVersionId: "ontology-port-call",
        snapshotId: "snapshot-port-call",
        snapshotOntologyVersionId: "ontology-port-call"
      },
      objectTypes: { PortCall: 12, PortCallProcessLog: 24 }
    })
  }, context());
  assert.equal(ontology.objectIndex?.status, "ready");
  assert.equal(ontology.objectTypes.find((item) => item.id === "PortCallProcessLog")?.objectCount, 24);
  assert.equal(ontology.objectTypes.find((item) => item.id === "PortCallProcessLog")?.objectCountStatus, "ready");
});

function context() {
  return { projectId: "project-singapore-maritime", projectAccess: { actor: "tester" } };
}

function projects(hasPipeline: boolean): PlatformProjectService {
  return {
    listResources: async () => ({
      items: hasPipeline ? [{
        projectId: "project-singapore-maritime",
        resourceId: "port-call-process-log-pipeline",
        name: "PortCall Process Log Pipeline",
        kind: "workspace",
        resourceType: "data-pipeline",
        icon: "data-lineage",
        status: "active",
        tags: [],
        metadata: {
          pipelineWorkspace: {
            localOutputs: [{ ontologyOutput: { objectTypeId: "PortCallProcessLog" } }],
            deployment: {
              status: "succeeded",
              artifacts: [{
                targetId: "port-call-process-log-output",
                nodeKind: "localOutput",
                ontologyOutput: { objectTypeId: "PortCallProcessLog" }
              }]
            }
          },
          pipelineDeployment: {
            status: "succeeded",
            artifacts: [{
              targetId: "port-call-process-log-output",
              nodeKind: "localOutput",
              ontologyOutput: { objectTypeId: "PortCallProcessLog" }
            }]
          },
          pipelineBuildSchedules: [{
            scheduleId: "port-call-process-log-schedule",
            targetOutputId: "port-call-process-log-output",
            targetOutputName: "PortCall Process Log",
            enabled: true,
            trigger: { kind: "parent_update", parentResourceId: "port-call-changelog" },
            createdAt: "2026-08-13T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-08-13T00:00:00.000Z",
            updatedBy: "tester"
          }]
        },
        createdAt: "2026-08-13T00:00:00.000Z",
        createdBy: "tester",
        updatedAt: "2026-08-13T00:00:00.000Z",
        updatedBy: "tester"
      }] : [],
      total: hasPipeline ? 1 : 0,
      page: { limit: 100, nextCursor: null }
    })
  } as unknown as PlatformProjectService;
}

function projectsWithChangelog(): PlatformProjectService {
  return {
    listResources: async (
      _projectId: string,
      options?: Parameters<PlatformProjectService["listResources"]>[1]
    ) => ({
      items: options?.metadataKeys?.includes("columns") ? [{
        projectId: "project-singapore-maritime",
        resourceId: "port-call-changelog",
        name: "Port call changelog",
        kind: "file",
        resourceType: "upload-files",
        icon: "database",
        status: "active",
        tags: [],
        metadata: {
          columns: [
            { id: "processId", type: "string" },
            { id: "state", type: "string" },
            { id: "timestamp", type: "timestamp" },
            { id: "isDeleted", type: "boolean" }
          ]
        },
        createdAt: "2026-08-13T00:00:00.000Z",
        createdBy: "tester",
        updatedAt: "2026-08-13T00:00:00.000Z",
        updatedBy: "tester"
      }] : [],
      total: options?.metadataKeys?.includes("columns") ? 1 : 0,
      page: { limit: 100, nextCursor: null }
    })
  } as unknown as PlatformProjectService;
}

function registry(): OntologyRegistryResponse {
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
          { id: "portCallId", label: "Port call ID", type: "string", required: true },
          { id: "state", label: "State", type: "string", required: true }
        ],
        tools: [],
        objectCountStatus: "ready"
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
          { id: "logId", label: "Log ID", type: "string", required: true },
          { id: "portCallId", label: "Port call ID", type: "string", required: true },
          { id: "oldState", label: "Old state", type: "string", required: true },
          { id: "newState", label: "New state", type: "string", required: true },
          { id: "timestamp", label: "Timestamp", type: "timestamp", required: true },
          { id: "isLatest", label: "Latest", type: "boolean" },
          { id: "durationMillis", label: "Duration", type: "long" },
          { id: "path", label: "Path", type: "string" }
        ],
        tools: [],
        objectCountStatus: "ready"
      },
      {
        id: "IncompleteLog",
        label: "Incomplete log",
        description: "Incomplete log",
        category: "Maritime",
        primaryKey: "logId",
        displayField: "logId",
        dataSources: [],
        properties: [{ id: "logId", label: "Log ID", type: "string", required: true }],
        tools: [],
        objectCountStatus: "ready"
      }
    ],
    links: [{
      id: "port-call-process-log-to-port-call",
      label: "Process Log to Port Call",
      from: "PortCallProcessLog",
      to: "PortCall",
      cardinality: "many_to_one",
      sourceProperty: "portCallId",
      targetProperty: "portCallId",
      description: "Process Log to Port Call",
      dataSources: [],
      resolverTools: [],
      implemented: true
    }],
    objectIndex: {
      status: "ready",
      activeOntologyVersionId: "ontology-port-call",
      snapshotId: "snapshot-port-call",
      snapshotOntologyVersionId: "ontology-port-call",
      indexedAt: "2026-08-13T00:00:00.000Z"
    }
  } as unknown as OntologyRegistryResponse;
}
