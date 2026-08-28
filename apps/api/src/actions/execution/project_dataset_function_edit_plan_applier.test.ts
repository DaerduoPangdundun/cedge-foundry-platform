import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  createProjectDatasetFunctionEditPlanApplier
} from "./project_dataset_function_edit_plan_applier.js";
import type { LogicFunctionOntologyEditExecutionContext } from "./logic_function_action_executor.js";

describe("Project Dataset Function edit-plan applier", () => {
  it("creates a governed object and makes an outbox retry idempotent by primary key", async () => {
    const state = datasetState();
    const applier = createProjectDatasetFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      projects: state.projects
    });
    const context = executionContext();

    assert.deepEqual(await applier.validate(context), { ok: true, blockers: [], warnings: [] });
    const first = await applier.apply(context, {
      resolvePrincipal: async () => ({ id: "mobile-user", groups: ["farm-operators"] })
    });
    assert.equal(first.ok, true);
    assert.deepEqual(first.createdObjects, [{
      editId: "feeding-create-1",
      objectTypeId: "FeedingEvent",
      objectId: "FEED-2"
    }]);
    assert.match(state.content(), /FEED-2,FARM-1,12\.5/);

    const retry = await applier.apply(context, {
      resolvePrincipal: async () => ({ id: "mobile-user", groups: ["farm-operators"] })
    });
    assert.equal(retry.ok, true);
    assert.equal(state.content().split("FEED-2").length - 1, 1);
    assert.equal(state.rowCount(), 2);
  });

  it("fails closed when a create reuses a primary key with different values", async () => {
    const state = datasetState("eventId,farmId,amountKg\nFEED-2,FARM-1,99\n");
    const applier = createProjectDatasetFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      projects: state.projects
    });
    const result = await applier.apply(executionContext(), {
      resolvePrincipal: async () => ({ id: "mobile-user" })
    });
    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, false);
    assert.match(result.blockers.join(" "), /conflicts with existing object 'FEED-2'/);
    assert.match(state.content(), /FEED-2,FARM-1,99/);
  });
});

function executionContext(): LogicFunctionOntologyEditExecutionContext {
  return {
    actionTypeId: "mcsp.record-feeding",
    actionTypeVersion: "1.0.0",
    functionId: "mcsp.record-feeding.plan",
    requestedFunctionVersion: "1.0.0",
    resolvedFunctionVersion: "1.0.0",
    functionRunId: "function-run-1",
    editPlan: {
      version: "1",
      edits: [{
        id: "feeding-create-1",
        kind: "create_object",
        objectTypeId: "FeedingEvent",
        objectId: "FEED-2",
        properties: { farmId: "FARM-1", amountKg: 12.5 }
      }]
    },
    editPlanDigest: "edit-plan-digest",
    idempotencyKey: "action-outbox:outbox-1",
    actor: "mobile-user",
    projectId: "project-shrimp",
    resourceId: "shrimp-ontology",
    resourceType: "ontology",
    organizationId: "org-shrimp",
    spaceId: "space-shrimp"
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "FeedingEvent",
      label: { default: "Feeding event" },
      description: { default: "" },
      category: "event",
      primaryKey: "eventId",
      displayField: "eventId",
      dataSources: ["dataset:project-shrimp:feeding-dataset"],
      properties: [
        { id: "eventId", label: { default: "Event ID" }, type: "string", required: true, sourceField: "eventId" },
        { id: "farmId", label: { default: "Farm ID" }, type: "string", required: true, sourceField: "farmId" },
        { id: "amountKg", label: { default: "Amount" }, type: "double", required: true, sourceField: "amountKg" }
      ],
      tools: [],
      sourceBlueprint: {
        kind: "pipeline_output",
        outputName: "Feeding events",
        manualEditsAllowed: true,
        writeMode: "mutable"
      }
    }],
    links: [],
    sourceMappings: []
  } as unknown as OntologyRegistryResponse;
}

function datasetState(initial = "eventId,farmId,amountKg\nFEED-1,FARM-1,10\n") {
  let content = Buffer.from(initial, "utf8");
  let revision = 1;
  let resource: PlatformProjectResourceRecord = {
    resourceId: "feeding-dataset",
    projectId: "project-shrimp",
    name: "Feeding events",
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "panel-table",
    createdAt: "2026-08-25T00:00:00.000Z",
    createdBy: "installer",
    updatedAt: `2026-08-25T00:00:0${revision}.000Z`,
    updatedBy: "installer",
    tags: ["dataset", "pipeline-output"],
    metadata: {
      pipelineOutputKey: "pipeline-1:feeding-output",
      rowCount: 1,
      pipelineOutput: {
        outputId: "feeding-output",
        rowCount: 1,
        columns: [
          { key: "eventId", label: "Event ID", type: "String" },
          { key: "farmId", label: "Farm ID", type: "String" },
          { key: "amountKg", label: "Amount", type: "Double" }
        ]
      }
    }
  };
  const projects = {
    getResource: async () => ({ resource }),
    listResourceFiles: async () => ({
      items: [{ fileId: "feeding.csv", fileName: "feeding.csv", mimeType: "text/csv" }]
    }),
    readResourceFile: async () => ({
      file: { fileId: "feeding.csv", fileName: "feeding.csv", mimeType: "text/csv" },
      content
    }),
    replaceResourceFiles: async (_projectId: string, _resourceId: string, request: { expectedUpdatedAt?: string; files?: unknown }) => {
      assert.equal(request.expectedUpdatedAt, resource.updatedAt);
      const files = request.files as Array<{ contentBase64: string }>;
      content = Buffer.from(files[0]!.contentBase64, "base64");
      revision += 1;
      resource = { ...resource, updatedAt: `2026-08-25T00:00:0${revision}.000Z` };
      return { activeView: { transactionId: `tx-${revision}` } };
    },
    updateResource: async (_projectId: string, _resourceId: string, request: { metadataPatch?: unknown }) => {
      const patch = request.metadataPatch as Record<string, unknown>;
      resource = {
        ...resource,
        updatedAt: `2026-08-25T00:00:0${++revision}.000Z`,
        metadata: { ...resource.metadata, ...patch }
      };
      return { resource };
    }
  } as unknown as Pick<PlatformProjectService,
    "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "updateResource">;
  return {
    projects,
    content: () => content.toString("utf8"),
    rowCount: () => Number(resource.metadata?.rowCount)
  };
}
