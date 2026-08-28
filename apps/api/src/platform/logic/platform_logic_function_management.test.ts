import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  assertImmutableFunctionArtifact,
  assertFunctionRuntimeDescriptor,
  assertRequestedFunctionVersion,
  assertRuntimeConfigurationSupported,
  compareFunctionVersions,
  functionExecutionMemoryMb,
  functionRuntime,
  functionRuntimeCapabilities,
  functionVersionSatisfiesRange,
  functionSignatureCompatibilityProblems,
  parseFunctionVersion,
  withFunctionExecutionTimeout
} from "./platform_logic_function_management.js";
import { withPublicationSurfaces } from "./platform_logic_function_model.js";

test("parses and orders immutable semantic Function versions", () => {
  assert.deepEqual(parseFunctionVersion("1.2.3-rc1"), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: "rc1"
  });
  assert.ok(compareFunctionVersions("1.2.3", "1.2.3-rc1") > 0);
  assert.ok(compareFunctionVersions("2.0.0", "1.99.99") > 0);
  assert.ok(compareFunctionVersions("1.2.3-beta.10", "1.2.3-beta.2") > 0);
  assert.ok(compareFunctionVersions("1.2.3-beta", "1.2.3-2") > 0);
});

test("fails closed when a pinned Function version is unavailable", () => {
  const definition = functionDefinition();
  assert.throws(
    () => assertRequestedFunctionVersion(definition, "1.1.0"),
    /version 1\.1\.0 is not available/
  );
});

test("resolves official caret and comparator Function version ranges", () => {
  assert.equal(functionVersionSatisfiesRange("1.9.0", "^1.2.3"), true);
  assert.equal(functionVersionSatisfiesRange("2.0.0", "^1.2.3"), false);
  assert.equal(functionVersionSatisfiesRange("0.2.9", "^0.2.3"), true);
  assert.equal(functionVersionSatisfiesRange("0.3.0", "^0.2.3"), false);
  assert.equal(functionVersionSatisfiesRange("0.0.4", "^0.0.4"), true);
  assert.equal(functionVersionSatisfiesRange("0.0.5", "^0.0.4"), false);
  assert.equal(functionVersionSatisfiesRange("1.2.0", ">=1.0.0 <2.0.0"), true);
  assert.equal(functionVersionSatisfiesRange("1.2.0-rc.1", ">=1.0.0 <2.0.0"), false);
  assert.throws(() => functionVersionSatisfiesRange("1.0.0", "latest"), /unsupported/);
});

test("requires a system ontology or project binding before publishing Function surfaces", () => {
  const definition = functionDefinition();
  assert.throws(
    () => withPublicationSurfaces(definition, ["api"]),
    /requires an ontology space or project binding/
  );
  assert.equal(withPublicationSurfaces({
    ...definition,
    projectBinding: {
      projectId: "project-system",
      resourceId: "logic-resource",
      resourceType: "runtime-logic"
    }
  }, ["api"]).publication?.ontologySpaceId, "project-system");
});

test("rejects runtime controls that the current AIP Logic executor cannot enforce", () => {
  const definition = functionDefinition();
  assert.doesNotThrow(() => assertRuntimeConfigurationSupported(definition, { timeoutMs: 30_000 }));
  assert.throws(
    () => assertRuntimeConfigurationSupported(definition, { memoryMb: 1024 }),
    /does not support memory overrides/
  );
  assert.throws(
    () => assertRuntimeConfigurationSupported(definition, { retryCount: 2 }),
    /not supported Foundry Function runtime overrides/
  );
});

test("uses official runtime memory defaults and fixed deployed Python memory", () => {
  const base = functionDefinition();
  const typescriptV1: LogicFunctionDefinition = {
    ...base,
    runtime: {
      kind: "typescript_v1",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: true
    }
  };
  const typescriptV2: LogicFunctionDefinition = {
    ...base,
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory"],
      isolated: true
    }
  };
  const deployedPython: LogicFunctionDefinition = {
    ...base,
    runtime: {
      kind: "python",
      deployment: "deployed",
      language: "python",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory"],
      isolated: true
    }
  };

  assert.equal(functionExecutionMemoryMb(typescriptV1), 128);
  assert.equal(functionExecutionMemoryMb(typescriptV2), 1_024);
  assert.equal(functionExecutionMemoryMb({
    ...typescriptV2,
    runtimeConfiguration: { memoryMb: 4_096 }
  }), 4_096);
  assert.equal(functionExecutionMemoryMb(deployedPython), 2_048);
  assert.throws(
    () => assertRuntimeConfigurationSupported(deployedPython, { memoryMb: 1_024 }),
    /fixed 2048 MiB runtime/
  );
});

test("matches the official language capability matrix", () => {
  assert.deepEqual(functionRuntimeCapabilities("typescript_v1"), {
    ontologyObjects: true,
    ontologyEdits: true,
    workshop: true,
    semanticSearch: true,
    serverlessExecution: true,
    apiGateway: true,
    marketplace: true,
    ontologyInterfaces: false,
    pipelineBuilder: false,
    functionsOnModels: true,
    webhooks: true,
    externalApiCalls: true,
    deployedExecution: false,
    bringYourOwnModel: true
  });
  assert.equal(functionRuntimeCapabilities("typescript_v2").ontologyInterfaces, true);
  assert.equal(functionRuntimeCapabilities("typescript_v2").deployedExecution, true);
  assert.equal(functionRuntimeCapabilities("python").pipelineBuilder, true);
  assert.equal(functionRuntimeCapabilities("aip_logic").externalApiCalls, false);
  assert.deepEqual(functionRuntimeCapabilities("ontology_sql"), {
    ontologyObjects: true,
    ontologyEdits: false,
    workshop: true,
    semanticSearch: false,
    serverlessExecution: false,
    apiGateway: true,
    marketplace: false,
    ontologyInterfaces: false,
    pipelineBuilder: false,
    functionsOnModels: false,
    webhooks: false,
    externalApiCalls: false,
    deployedExecution: false,
    bringYourOwnModel: false
  });
  assert.equal(functionRuntime(functionDefinition()).capabilities?.serverlessExecution, true);
});

test("rejects unsupported or falsely non-isolated execution modes", () => {
  assert.throws(
    () => assertFunctionRuntimeDescriptor({
      ...functionDefinition(),
      runtime: {
        ...functionRuntime(functionDefinition()),
        kind: "typescript_v1",
        language: "typescript",
        deployment: "deployed",
        isolated: true
      }
    }),
    /does not support deployed execution/
  );
  assert.throws(
    () => assertFunctionRuntimeDescriptor({
      ...functionDefinition(),
      runtime: {
        ...functionRuntime(functionDefinition()),
        kind: "typescript_v2",
        language: "typescript",
        deployment: "serverless",
        isolated: false
      }
    }),
    /cannot claim serverless execution without an isolated executor/
  );
  assert.throws(
    () => assertImmutableFunctionArtifact({
      ...functionDefinition(),
      source: {
        kind: "code_repository",
        repositoryId: "repository-one",
        language: "typescript"
      },
      runtime: {
        ...functionRuntime(functionDefinition()),
        kind: "typescript_v2",
        language: "typescript",
        deployment: "serverless",
        isolated: true
      }
    }),
    /requires an immutable Code Repository build/
  );
  assert.doesNotThrow(
    () => assertImmutableFunctionArtifact({
      ...functionDefinition(),
      source: {
        kind: "code_repository",
        repositoryId: "repository-one",
        language: "typescript",
        artifact: {
          buildId: "build-one",
          artifactSha256: "a".repeat(64),
          entrypoint: "main.js"
        }
      },
      runtime: {
        ...functionRuntime(functionDefinition()),
        kind: "typescript_v2",
        language: "typescript",
        deployment: "serverless",
        isolated: true
      }
    })
  );
});

test("detects official breaking signature changes", () => {
  const previous = functionDefinition();
  const next = {
    ...functionDefinition(),
    version: "1.1.0",
    inputs: [
      { ...previous.inputs[1] },
      { ...previous.inputs[0], required: true }
    ],
    outputs: [{ ...previous.outputs[0], type: "number" as const }]
  };
  assert.deepEqual(functionSignatureCompatibilityProblems(previous, next), [
    "input query was reordered",
    "optional input query became required",
    "input limit was reordered",
    "output result changed contract"
  ]);
});

test("enforces the execution timeout even when a runtime ignores cancellation", async () => {
  const definition = {
    ...functionDefinition(),
    runtimeConfiguration: { timeoutMs: 1 }
  };
  await assert.rejects(
    withFunctionExecutionTimeout(definition, false, undefined, async () =>
      new Promise<never>(() => undefined)
    ),
    /execution exceeded 1ms/
  );
});

function functionDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.published.search",
    familyId: "search",
    title: "Search",
    description: "Search records",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "query", label: "Query", type: "string", required: false },
      { id: "limit", label: "Limit", type: "number", required: false }
    ],
    outputs: [{ id: "result", label: "Result", type: "string", required: true }],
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
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}
