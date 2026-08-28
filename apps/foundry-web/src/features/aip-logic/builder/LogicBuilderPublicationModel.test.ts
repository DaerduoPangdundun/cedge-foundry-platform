import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "../../../shared/types";
import {
  definitionWithPublishConfiguration,
  publishConfigurationFromDefinition
} from "./LogicBuilderPublicationModel";

describe("LogicBuilderPublicationModel execution scope", () => {
  it("reads execution scope from the policy instead of legacy security tags", () => {
    const definition = logicFunction();
    definition.tags = ["security:project_scoped"];
    expect(publishConfigurationFromDefinition(definition, "Test", "Docs", "ontology").securityScope).toBe("user");

    definition.execution.scope = "project_scoped";
    expect(publishConfigurationFromDefinition(definition, "Test", "Docs", "ontology").securityScope).toBe("project");
  });

  it("writes explicit execution scope and removes legacy security tags", () => {
    const definition = logicFunction();
    definition.tags = ["security:user_scoped", "keep"];
    const updated = definitionWithPublishConfiguration(definition, {
      ontologySpaceId: "ontology",
      objectTypeIds: [],
      surfaces: ["api"],
      name: "Scope test",
      apiName: "scopeTest",
      documentation: "Scope contract",
      securityScope: "project"
    });

    expect(updated.execution.scope).toBe("project_scoped");
    expect(updated.tags).toContain("keep");
    expect(updated.tags.some((tag) => tag.startsWith("security:"))).toBe(false);
  });

  it("imports Query objects types and Search Around links at publication", () => {
    const definition = logicFunction();
    definition.blocks = [{
      id: "query-observations",
      kind: "query_objects",
      label: "Query observations",
      objectQuery: {
        objectTypeId: "Observation",
        searchAround: {
          sourceRef: "vessel",
          linkTypeId: "vessel-observations",
          direction: "outgoing",
          sourceLimit: 1
        },
        limit: 20,
        resultMode: "records"
      }
    }];
    const updated = definitionWithPublishConfiguration(definition, {
      ontologySpaceId: "ontology",
      objectTypeIds: [],
      surfaces: ["api"],
      name: "Query test",
      apiName: "queryTest",
      documentation: "Ontology binding contract",
      securityScope: "user"
    });

    expect(updated.ontologyBinding.objectTypeIds).toEqual(["Observation"]);
    expect(updated.ontologyBinding.linkTypeIds).toEqual(["vessel-observations"]);
    expect(updated.publication?.objectTypeIds).toEqual(["Observation"]);
  });
});

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.scope.test",
    title: "Scope test",
    description: "Execution scope fixture",
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z"
  };
}
