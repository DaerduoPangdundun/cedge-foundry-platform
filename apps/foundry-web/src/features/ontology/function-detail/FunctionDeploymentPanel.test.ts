import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "../../../shared/types";
import {
  deploymentConfiguration,
  deploymentForm,
  deploymentProjectQuery
} from "./FunctionDeploymentPanel";

describe("FunctionDeploymentPanel model", () => {
  it("round-trips enforceable resource and secret-reference configuration", () => {
    const deployment = {
      deploymentId: "deployment-one",
      repositoryId: "repository-one",
      buildId: "build-one",
      artifactSha256: "d".repeat(64),
      functionVersions: { "function.one": "1.0.0" },
      configuration: {
        cpuCores: 2,
        gpuCount: 1,
        memoryMb: 8_192,
        minReplicas: 2,
        maxReplicas: 6,
        environment: [{ name: "API_TOKEN", secretRef: "secret/functions/api-token" }]
      },
      desiredState: "running" as const,
      observedState: "running" as const,
      revision: 1,
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "manager",
      updatedAt: "2026-07-28T00:00:01.000Z",
      updatedBy: "manager"
    };

    expect(deploymentConfiguration(deploymentForm(deployment))).toEqual(
      deployment.configuration
    );
  });

  it("rejects a non-array environment before sending it", () => {
    expect(() => deploymentConfiguration({
      cpuCores: 1,
      gpuCount: 0,
      memoryMb: 2_048,
      minReplicas: 1,
      maxReplicas: 1,
      environment: "{}"
    })).toThrow(/JSON array/);
  });

  it("retains project and resource scope in deployment requests", () => {
    expect(deploymentProjectQuery(definition(), "fallback-project")).toBe(
      "?projectId=project-one&resourceId=resource-one"
    );
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "function.one",
    title: "Function one",
    description: "Deployment test",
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
      auditLevel: "full"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-logic"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}
