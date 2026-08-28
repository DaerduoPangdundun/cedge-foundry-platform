import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import { runtimeVariablesFromParameterInputs } from "./platform_agent_parameter_inputs.js";

const draft = {
  variables: [
    { variableId: "region", kind: "string", name: "Region" },
    { variableId: "orders", kind: "objectSet", name: "Orders" }
  ]
} as PlatformAgentDraftRecord;

describe("Agent parameter inputs", () => {
  it("normalizes the official discriminated parameterInputs map for runtime use", () => {
    assert.deepEqual(runtimeVariablesFromParameterInputs(draft, {
      parameterInputs: {
        region: { type: "string", value: "Singapore" },
        orders: {
          type: "objectSet",
          ontology: "maritime",
          objectSet: {
            type: "reference",
            reference: "ri.object-set.main.temporary-object-set.orders-1"
          }
        }
      }
    }), {
      region: "Singapore",
      orders: {
        type: "objectSet",
        ontology: "maritime",
        objectSet: {
          type: "reference",
          reference: "ri.object-set.main.temporary-object-set.orders-1"
        }
      }
    });
  });

  it("keeps legacy variables as a compatibility path", () => {
    assert.deepEqual(runtimeVariablesFromParameterInputs(draft, {
      variables: { region: "Singapore" }
    }), { region: "Singapore" });
  });

  it("rejects unknown parameters, type mismatches, and ambiguous dual contracts", () => {
    assert.throws(
      () => runtimeVariablesFromParameterInputs(draft, {
        parameterInputs: { unknown: { type: "string", value: "x" } }
      }),
      /InvalidParameter/
    );
    assert.throws(
      () => runtimeVariablesFromParameterInputs(draft, {
        parameterInputs: {
          orders: { type: "string", value: "not-an-object-set" }
        }
      }),
      /InvalidParameterType/
    );
    assert.throws(
      () => runtimeVariablesFromParameterInputs(draft, {
        parameterInputs: { region: { type: "string", value: "Singapore" } },
        variables: { region: "legacy" }
      }),
      /not both/
    );
  });
});
