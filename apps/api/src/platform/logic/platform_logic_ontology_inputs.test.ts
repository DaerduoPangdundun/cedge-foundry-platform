import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import { logicRequestWithResolvedOntologyInputs } from "./platform_logic_ontology_inputs.js";

describe("Logic Ontology inputs", () => {
  it("rehydrates client identities from the governed object service", async () => {
    let receivedAccess: Parameters<PlatformObjectService["get"]>[2];
    const objects = {
      get: async (objectTypeId: string, objectId: string, access: Parameters<PlatformObjectService["get"]>[2]) => {
        receivedAccess = access;
        return {
          objectTypeId,
          objectId,
          displayName: "Server record",
          properties: { status: "authoritative" }
        };
      }
    } as unknown as PlatformObjectService;
    const resolved = await logicRequestWithResolvedOntologyInputs(
      definition(),
      request({
        observation: {
          objectTypeId: "Observation",
          objectId: "observation-one",
          properties: { status: "client-tampered" }
        }
      }),
      objects,
      {
        tenant: { organizationId: "org-one", spaceId: "space-one" },
        principal: { id: "user-one", source: "verified_session" }
      }
    );

    assert.deepEqual(resolved.input.observation, {
      status: "authoritative",
      objectTypeId: "Observation",
      objectId: "observation-one",
      displayName: "Server record",
      properties: { status: "authoritative" }
    });
    assert.equal(receivedAccess!.projectId, "project-one");
    assert.equal(receivedAccess!.principal?.id, "user-one");
  });

  it("rejects type drift and hidden objects without exposing client snapshots", async () => {
    const objects = { get: async () => null } as unknown as PlatformObjectService;
    await assert.rejects(
      logicRequestWithResolvedOntologyInputs(
        definition(),
        request({ observation: { objectTypeId: "Other", objectId: "one" } }),
        objects,
        {
          tenant: { organizationId: "org-one", spaceId: "space-one" },
          principal: { id: "user-one", source: "verified_session" }
        }
      ),
      /matching objectTypeId and objectId/i
    );
    await assert.rejects(
      logicRequestWithResolvedOntologyInputs(
        definition(),
        request({ observation: { objectTypeId: "Observation", objectId: "hidden" } }),
        objects,
        {
          tenant: { organizationId: "org-one", spaceId: "space-one" },
          principal: { id: "user-one", source: "verified_session" }
        }
      ),
      /unavailable in the authorized project scope/i
    );
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.ontology-input",
    inputs: [{ id: "observation", label: "Observation", type: "object", objectTypeId: "Observation", required: true }],
    projectBinding: { projectId: "project-one", resourceId: "logic-one" }
  } as LogicFunctionDefinition;
}

function request(input: Record<string, unknown>): LogicFunctionRunRequest {
  return { functionId: "logic.ontology-input", input, actor: "user-one" };
}
