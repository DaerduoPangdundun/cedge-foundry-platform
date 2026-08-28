import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type {
  WorkshopDraftPayload,
  WorkshopDraftPublishRequest,
  WorkshopDraftRecord,
  WorkshopPublishedAppRecord,
} from "#shared/workshop";
import type { PlatformWorkshopService } from "../core/runtime/platform_runtime_services.js";
import { WorkshopDraftError } from "./workshop.js";
import { publishValidatedWorkshopDraft } from "./workshop_publish_service.js";
import { validateWorkshopPublishPayload } from "./workshop_publish_validation.js";

describe("canonical Workshop publish service", () => {
  it("validates and publishes the current module contract", async () => {
    const requests: WorkshopDraftPublishRequest[] = [];
    const result = await publishValidatedWorkshopDraft("draft-1", { notes: "Ready" }, {
      workshop: workshopService(workshopDraft(basePayload()), requests),
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.validation.ok, true);
    assert.equal(result.body.published.notes, "Ready");
    assert.equal(requests.length, 1);
  });

  it("blocks a module whose widget port references an unknown variable", async () => {
    const payload = basePayload({
      widgets: [{
        id: "table",
        kind: "objectTable",
        name: "Table",
        inputs: { objects: { variableId: "missing" } },
        outputs: {},
        configuration: {},
      }],
      layout: layoutWithWidget("table"),
    });
    const result = await validateWorkshopPublishPayload(payload);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((issue) => issue.message.includes("unknown variable missing")));
  });

  it("validates ontology and saved ObjectSet bindings from variable definitions", async () => {
    const payload = objectSetPayload({ requiredForPublish: false });
    const result = await validateWorkshopPublishPayload(payload, {
      ontology: { registry: () => ({ objectTypes: [objectType("Vessel")] }) } as never,
      objects: {
        getSavedObjectSet: async () => ({
          objectSet: {
            objectSetId: "vessels",
            sourceObjectSetId: "vessels",
            name: "Vessels",
            query: { objectType: "Vessel" },
            objectTypeId: "Vessel",
            total: 3,
            objectIds: ["v-1", "v-2", "v-3"],
            membershipVersion: "m1",
            savedAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
          },
        }),
      } as never,
    });

    assert.equal(result.ok, true);
    assert.equal(result.summary.variables, 1);
    assert.equal(result.summary.savedObjectSets, 1);
  });

  it("blocks unknown object types and required empty ObjectSets", async () => {
    const payload = objectSetPayload({ requiredForPublish: true });
    const result = await validateWorkshopPublishPayload(payload, {
      ontology: { registry: () => ({ objectTypes: [] }) } as never,
      objects: {
        getSavedObjectSet: async () => ({
          objectSet: {
            objectSetId: "vessels",
            sourceObjectSetId: "vessels",
            name: "Vessels",
            query: { objectType: "Vessel" },
            objectTypeId: "Vessel",
            total: 0,
            objectIds: [],
            membershipVersion: "empty",
            savedAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
          },
        }),
      } as never,
    });

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((issue) =>
      issue.message === "ObjectSet variable references an unknown ontology object type."
    ));
    assert.ok(result.issues.some((issue) =>
      issue.message === "Required production ObjectSet is empty."
    ));
  });

  it("fails closed when a referenced publish dependency is not attached", async () => {
    const requests: WorkshopDraftPublishRequest[] = [];
    const result = await publishValidatedWorkshopDraft(
      "draft-1",
      { notes: "Ready" },
      {
        workshop: workshopService(workshopDraft(objectSetPayload({ requiredForPublish: false })), requests)
      }
    );

    assert.equal(result.status, 422);
    assert.equal(requests.length, 0);
    assert.ok(result.body.validation);
    const validation = result.body.validation!;
    assert.ok(validation.issues.some((issue) =>
      issue.severity === "error" && issue.message.includes("Ontology registry is unavailable")
    ));
    assert.ok(validation.issues.some((issue) =>
      issue.severity === "error" && issue.message.includes("Saved ObjectSet service is unavailable")
    ));
  });

  it("validates Action references from widget configuration against draft project scope", async () => {
    const payload = basePayload({
      widgets: [{
        id: "action",
        kind: "actionForm",
        name: "Action",
        inputs: {},
        outputs: {},
        configuration: { actionTypeId: "route-vessel" },
      }],
      layout: layoutWithWidget("action"),
    });
    const result = await validateWorkshopPublishPayload(payload, {
      projectId: "project-one",
      actions: {
        registry: () => ({ actionTypes: [actionType("route-vessel", "project-two")] }),
      } as never,
    });

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((issue) => issue.message.includes("must belong to the Workshop project")));
  });

  it("binds map viewport state through a typed variable port", async () => {
    const payload = basePayload({
      variables: [{
        id: "viewport-bounds",
        name: "Viewport bounds",
        type: { kind: "string" },
        definition: { kind: "static", value: "" },
      }],
      widgets: [{
        id: "situation-map",
        kind: "map",
        name: "Situation map",
        inputs: { viewport_bounds: { variableId: "viewport-bounds" } },
        outputs: {},
        configuration: { sourceMode: "local" },
      }],
      layout: layoutWithWidget("situation-map"),
    });
    const result = await validateWorkshopPublishPayload(payload);

    assert.equal(result.ok, true);
    assert.equal(result.summary.widgets, 1);
  });

  it("keeps missing draft errors at the service boundary", async () => {
    await assert.rejects(
      () => publishValidatedWorkshopDraft("missing", {}, {
        workshop: workshopService(null, []),
      }),
      (error) => error instanceof WorkshopDraftError
        && error.status === 404
        && error.message === "workshop draft not found",
    );
  });
});

function basePayload(overrides: Partial<WorkshopDraftPayload> = {}): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "operations",
    name: "Operations",
    description: "Governed operations module",
    variables: [],
    widgets: [],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: { id: "root", kind: "container", direction: "columns", children: [] },
      }],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
    },
    ...overrides,
  };
}

function layoutWithWidget(widgetId: string): WorkshopDraftPayload["layout"] {
  return {
    pages: [{
      id: "main",
      title: "Main",
      root: {
        id: "root",
        kind: "container",
        direction: "columns",
        children: [{ id: `${widgetId}-slot`, kind: "widget", widgetId }],
      },
    }],
    overlays: [],
  };
}

function objectSetPayload(settings: { requiredForPublish: boolean }): WorkshopDraftPayload {
  return basePayload({
    variables: [{
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: {
        kind: "ontology_object_set",
        objectTypeIds: ["Vessel"],
        savedObjectSetId: "vessels",
      },
      settings,
    }],
  });
}

function workshopDraft(payload: WorkshopDraftPayload): WorkshopDraftRecord {
  return {
    draftId: "draft-1",
    appId: "workshop",
    projectId: "project-one",
    title: payload.name,
    purpose: payload.description ?? "",
    payload,
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z",
    savedBy: "tester",
    version: 1,
  };
}

function workshopService(
  draft: WorkshopDraftRecord | null,
  requests: WorkshopDraftPublishRequest[],
): PlatformWorkshopService {
  return {
    getDraft: async () => draft,
    publishDraft: async (_draftId: string, request: WorkshopDraftPublishRequest) => {
      requests.push(request);
      if (!draft) throw new Error("missing draft");
      return {
        ...draft,
        publishedAt: "2026-08-13T00:00:00.000Z",
        publishedBy: "tester",
        draftVersion: draft.version,
        version: 1,
        notes: typeof request.notes === "string" ? request.notes : "",
        validation: request.validation,
      } as WorkshopPublishedAppRecord;
    },
  } as unknown as PlatformWorkshopService;
}

function objectType(id: string): OntologyObjectTypeDefinition {
  return {
    id,
    label: { default: id },
    description: { default: "" },
    category: "test",
    primaryKey: "id",
    displayField: "id",
    dataSources: [],
    properties: [{ id: "id", label: "ID", type: "string", required: true }],
    tools: [],
  };
}

function actionType(id: string, projectId: string): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: "Route vessel",
    description: "",
    projectId,
    operation: id,
    objectTypes: ["Vessel"],
    ontology: {
      primaryObjectType: "Vessel",
      affectedObjectTypes: ["Vessel"],
      effectObjectTypes: [],
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
  };
}
