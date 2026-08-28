import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import { parameterUpdatesFromToolCalls } from "./platform_agent_parameter_updates.js";

const variables: PlatformAgentApplicationVariable[] = [
  { variableId: "region", kind: "string", name: "Region", accessMode: "READ_WRITE" },
  { variableId: "orders", kind: "objectSet", name: "Selected orders", accessMode: "READ_WRITE" },
  { variableId: "readonly", kind: "string", name: "Read-only value", accessMode: "READ_ONLY" }
];

function updateCall(
  patch: Record<string, unknown>,
  ok = true
): PlatformAgentTestRunResponse["toolCalls"][number] {
  return {
    name: "agent.update_application_variable",
    permission: "write",
    ok,
    resultSummary: "Prepared application variable update.",
    resultPreview: { patch }
  };
}

describe("Agent parameter updates", () => {
  it("emits official map-shaped updates only for configured variables and valid values", () => {
    const updates = parameterUpdatesFromToolCalls(variables, [
      updateCall({ variableId: "region", value: "Singapore" }),
      updateCall({
        name: "Selected orders",
        value: {
          savedObjectSetId: "ri.object-set.main.temporary-object-set.orders-1"
        }
      }),
      updateCall({ variableId: "unknown", value: "ignored" }),
      updateCall({ variableId: "region", value: 42 }),
      updateCall({ variableId: "region", value: null }),
      updateCall({ variableId: "orders", value: { filters: [] } }),
      updateCall({ variableId: "readonly", value: "blocked" }),
      updateCall({ variableId: "region", value: "failed" }, false)
    ]);

    assert.deepEqual(updates, {
      region: { type: "string", value: "Singapore" },
      orders: {
        type: "objectSet",
        value: "ri.object-set.main.temporary-object-set.orders-1"
      }
    });
  });

  it("returns no update contract when no governed patch is applicable", () => {
    assert.equal(parameterUpdatesFromToolCalls(variables, [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Read objects.",
      resultPreview: { rows: [] }
    }]), undefined);
  });
});
