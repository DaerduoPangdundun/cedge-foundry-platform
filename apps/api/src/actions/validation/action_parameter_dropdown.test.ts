import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { matchesPlatformObjectPropertyFilters, type PlatformObjectRecord } from "#shared/objects";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import {
  actionParameterOptions,
  validateActionParameterDropdownSelection
} from "./action_parameter_dropdown.js";

const records: PlatformObjectRecord[] = [
  {
    objectTypeId: "Employee",
    objectId: "employee-1",
    displayName: "Ada",
    properties: { department: "Engineering", status: "Active" }
  },
  {
    objectTypeId: "Employee",
    objectId: "employee-2",
    displayName: "Grace",
    properties: { department: "Research", status: "Active" }
  }
];

const action = {
  id: "assign-owner",
  version: "1",
  title: "Assign owner",
  description: "Test",
  operation: "update_document",
  objectTypes: ["Ticket", "Employee"],
  ontology: {
    primaryObjectType: "Ticket",
    affectedObjectTypes: ["Ticket", "Employee"],
    effectObjectTypes: ["Ticket"]
  },
  riskLevel: "medium",
  executionMode: "proposal_only",
  approvalRequired: false,
  realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
  parameters: [
    { id: "department", label: "Department", type: "string", required: true },
    {
      id: "owner",
      label: "Owner",
      type: "object_ref",
      objectType: "Employee",
      required: true,
      dropdown: {
        source: "object_set",
        objectTypeId: "Employee",
        filters: [{
          id: "same-department",
          propertyId: "department",
          values: [{ source: "parameter", parameterId: "department" }]
        }]
      }
    }
  ],
  validationRules: [],
  effects: [],
  requiredToolboxes: [],
  guardrails: []
} satisfies ActionTypeDefinition;

describe("Action parameter dropdowns", () => {
  it("lists only permission-visible objects matching resolved filters", async () => {
    const result = await actionParameterOptions(
      action,
      "owner",
      { parameters: { department: "Engineering" } },
      { objects: objectService(records) }
    );

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.value.options, [{
      value: "employee-1",
      label: "Ada",
      objectTypeId: "Employee",
      objectId: "employee-1"
    }]);
  });

  it("rejects a submitted object that is outside the authorized filtered set", async () => {
    const result = await validateActionParameterDropdownSelection(
      action,
      action.parameters[1]!,
      { department: "Engineering", owner: "employee-2" },
      { objects: objectService(records) }
    );

    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 422);
  });

  it("accepts an authorized object that still matches at submission time", async () => {
    const result = await validateActionParameterDropdownSelection(
      action,
      action.parameters[1]!,
      { department: "Engineering", owner: "employee-1" },
      { objects: objectService(records) }
    );

    assert.deepEqual(result, { ok: true, value: true });
  });
});

function objectService(visibleRecords: PlatformObjectRecord[]): PlatformObjectService {
  return {
    query: async (request) => {
      const matching = visibleRecords.filter((record) =>
        (!request.objectTypeId || record.objectTypeId === request.objectTypeId)
        && matchesPlatformObjectPropertyFilters(record.properties, request.filters)
      );
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-25T00:00:00.000Z",
        objectTypeId: request.objectTypeId,
        total: matching.length,
        items: matching.slice(0, request.limit), page: { limit: Math.max(1, matching.slice(0, request.limit).length), nextCursor: null }
      };
    },
    get: async (objectTypeId, objectId) =>
      visibleRecords.find((record) => record.objectTypeId === objectTypeId && record.objectId === objectId) ?? null
  } as PlatformObjectService;
}
