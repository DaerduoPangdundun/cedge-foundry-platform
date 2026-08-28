import { describe, expect, it } from "vitest";
import type { PlatformAgentPublishedFunctionSummary } from "#shared/agents";
import {
  actionTypeRequestFromPublishedFunction,
  logicFunctionDefinitionFromPublishedFunction
} from "./publishedFunctionProjection";

describe("published chatbot Function projection", () => {
  it("uses the official input/output names and projects application variables", () => {
    const definition = logicFunctionDefinitionFromPublishedFunction({
      agentDescription: "Answers port readiness questions.",
      agentName: "Port readiness chatbot",
      agentVariables: [
        { variableId: "region", kind: "string", name: "Region", accessMode: "READ_WRITE" },
        { variableId: "shipments", kind: "objectSet", name: "Shipments", accessMode: "READ_ONLY" },
        { variableId: "markdownResponse", kind: "string", name: "Reserved collision" }
      ],
      objectTypeIds: ["Shipment"],
      publishedFunction: publishedFunction()
    });

    expect(definition.inputs.map(({ id, type, required }) => ({ id, type, required }))).toEqual([
      { id: "userInput", type: "string", required: true },
      { id: "sessionRid", type: "string", required: false },
      { id: "region", type: "string", required: false },
      { id: "shipments", type: "object_set", required: false }
    ]);
    expect(definition.outputs.map(({ id, type, required }) => ({ id, type, required }))).toEqual([
      { id: "markdownResponse", type: "string", required: true },
      { id: "sessionRid", type: "string", required: true },
      { id: "region", type: "string", required: false },
      { id: "shipments", type: "object_set", required: false }
    ]);
    expect(definition.blocks[0]?.outputKey).toBe("markdownResponse");
    expect(definition.evalSuiteIds).toEqual([
      "agent-eval:agent-function:agent-one:portReadiness"
    ]);
  });

  it("keeps generated Action inputs aligned with the published Function signature", () => {
    const request = actionTypeRequestFromPublishedFunction({
      agentVariables: [
        { variableId: "region", kind: "string", name: "Region" },
        { variableId: "shipments", kind: "objectSet", name: "Shipments" }
      ],
      objectTypeIds: ["Shipment"],
      publishedFunction: publishedFunction(),
      userInputLabel: "Question",
      resourceName: "Port readiness chatbot",
      title: "Port readiness action"
    });

    expect(request.publishedFunction?.inputs).toEqual([
      { id: "userInput", label: "Question", type: "string", required: true },
      { id: "sessionRid", label: "Session RID", type: "string", required: false },
      { id: "region", label: "Region", type: "string", required: false },
      { id: "shipments", label: "Shipments", type: "object_set", required: false }
    ]);
  });
});

function publishedFunction(): PlatformAgentPublishedFunctionSummary {
  return {
    functionId: "agent-function:agent-one:portReadiness",
    agentId: "agent-one",
    ontologyId: "ontology-main",
    functionName: "Port readiness chatbot",
    apiName: "portReadiness",
    description: "Answers port readiness questions.",
    version: "2",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    publicationSurfaces: ["api", "workshop"],
    publishedAt: "2026-08-01T00:00:00.000Z",
    publishedBy: "tester"
  };
}
