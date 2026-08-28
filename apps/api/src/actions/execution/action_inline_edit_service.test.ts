import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type {
  PlatformObjectRecord,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import {
  actionInlineEditEligibility,
  prepareActionInlineEditBatch
} from "./action_inline_edit_service.js";

describe("Action inline edit service", () => {
  it("recognizes the official single-object, current-object-default contract", () => {
    const eligibility = actionInlineEditEligibility(inlineAction());

    assert.equal(eligibility.eligible, true);
    assert.equal(eligibility.objectTypeId, "Document");
    assert.equal(eligibility.objectParameterId, "document");
    assert.deepEqual(eligibility.editablePropertyIds, ["title"]);
  });

  it("rejects side effects and non-object-property defaults", () => {
    const definition = inlineAction();
    definition.parameters[1]!.defaultValue = { kind: "current_user" };
    definition.effects.push({
      id: "notify",
      kind: "notify",
      target: "Document",
      description: "Notify"
    });

    const eligibility = actionInlineEditEligibility(definition);

    assert.equal(eligibility.eligible, false);
    assert.ok(eligibility.issues.some((issue) => issue.code === "side_effect_not_supported"));
    assert.ok(eligibility.issues.some((issue) => issue.code === "missing_object_property_default"));
  });

  it("expands current-object defaults and evaluates submission criteria for every row before creating one batch", async () => {
    const definition = inlineAction();
    const result = await prepareActionInlineEditBatch({
      question: "Edit titles",
      actionTypeId: definition.id,
      inlineEditBatch: {
        mode: "inline_edit",
        rows: [{
          rowId: "row-1",
          objectId: "DOC-1",
          parameters: { title: "Updated one" }
        }, {
          rowId: "row-2",
          objectId: "DOC-2",
          parameters: { title: "Updated two" }
        }]
      }
    }, definition, {
      actionType: definition,
      objects: objectService([
        objectRecord("DOC-1", "Open", "Old one"),
        objectRecord("DOC-2", "Open", "Old two")
      ]),
      principal: { id: "editor", groups: [] }
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.request.inlineEditBatch?.rows.length, 2);
    assert.deepEqual(result.request.inlineEditBatch?.rows.map((row) => row.fields), [
      { title: "Updated one" },
      { title: "Updated two" }
    ]);
    assert.deepEqual(
      result.request.inlineEditBatch?.rows[0]?.parameters.document,
      {
        objectTypeId: "Document",
        objectId: "DOC-1",
        properties: { status: "Open", title: "Old one" }
      }
    );
  });

  it("rejects duplicate objects and fails the entire batch when one row fails criteria", async () => {
    const definition = inlineAction();
    const duplicate = await prepareActionInlineEditBatch({
      question: "Edit titles",
      actionTypeId: definition.id,
      inlineEditBatch: {
        mode: "inline_edit",
        rows: [
          { rowId: "row-1", objectId: "DOC-1", parameters: { title: "One" } },
          { rowId: "row-2", objectId: "DOC-1", parameters: { title: "Two" } }
        ]
      }
    }, definition, {
      actionType: definition,
      objects: objectService([objectRecord("DOC-1", "Open", "Old")]),
      principal: { id: "editor", groups: [] }
    });
    assert.equal(duplicate.ok, false);
    assert.match(duplicate.ok ? "" : duplicate.body.error, /more than once/);

    const criteriaFailure = await prepareActionInlineEditBatch({
      question: "Edit titles",
      actionTypeId: definition.id,
      inlineEditBatch: {
        mode: "inline_edit",
        rows: [
          { rowId: "row-1", objectId: "DOC-1", parameters: { title: "One" } },
          { rowId: "row-2", objectId: "DOC-2", parameters: { title: "Two" } }
        ]
      }
    }, definition, {
      actionType: definition,
      objects: objectService([
        objectRecord("DOC-1", "Open", "Old one"),
        objectRecord("DOC-2", "Closed", "Old two")
      ]),
      principal: { id: "editor", groups: [] }
    });
    assert.equal(criteriaFailure.ok, false);
    assert.match(criteriaFailure.ok ? "" : criteriaFailure.body.error, /row-2.*Document must be open/);
  });
});

function inlineAction(): ActionTypeDefinition {
  return {
    id: "update-document-title",
    version: "1.0.0",
    title: "Update document title",
    description: "Updates one document",
    operation: "update",
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: ["Document"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [{
      id: "document",
      label: "Document",
      type: "object_ref",
      objectType: "Document",
      required: false,
      defaultValue: { kind: "current_object" }
    }, {
      id: "title",
      label: "Title",
      type: "string",
      required: false,
      defaultValue: {
        kind: "object_property",
        objectParameterId: "document",
        propertyId: "title"
      }
    }],
    submissionCriteria: {
      logic: "all",
      conditions: [{
        id: "open",
        left: {
          source: "parameter",
          parameterId: "document",
          propertyId: "status"
        },
        operator: "is",
        right: { source: "static", value: "Open" }
      }],
      failureMessage: "Document must be open."
    },
    validationRules: [],
    effects: [{
      id: "update-document",
      kind: "update",
      target: "Document",
      targetObjectTypeId: "Document",
      objectParameterId: "document",
      description: "Update document",
      propertyMappings: [{
        propertyId: "title",
        value: { source: "parameter", parameterId: "title" }
      }]
    }],
    requiredToolboxes: [],
    guardrails: []
  };
}

function objectService(records: PlatformObjectRecord[]): PlatformObjectService {
  return {
    async get(objectTypeId: string, objectId: string): Promise<PlatformObjectRecord | null> {
      return records.find((record) =>
        record.objectTypeId === objectTypeId && record.objectId === objectId
      ) ?? null;
    }
  } as unknown as PlatformObjectService;
}

function objectRecord(
  objectId: string,
  status: string,
  title: string
): PlatformObjectRecord {
  return {
    objectTypeId: "Document",
    objectId,
    displayName: objectId,
    properties: { status, title }
  };
}
