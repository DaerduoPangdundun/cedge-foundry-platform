import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { CodeBuildRecord } from "#shared/code";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { immutableFunctionVersionWriteOperation } from "./platform_logic_function_versions.js";
import {
  saveLogicFunctionDeployment,
  type LogicFunctionDeploymentRuntime
} from "./platform_logic_function_deployments.js";
import type { LogicIsolatedArtifactExecutor } from "./platform_logic_isolated_execution.js";

describe("Function version range dependencies", () => {
  it("resolves the maximum satisfying version at serverless execution time", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-functions-version-range-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "functions-version-range" };
      const tenant = { organizationId: "org-functions", spaceId: "space-functions" };
      for (const version of ["1.0.0", "1.4.0", "1.5.0", "2.0.0"]) {
        const operation = await immutableFunctionVersionWriteOperation(
          persistence,
          storage,
          definition(version),
          `2026-07-28T00:00:0${version === "2.0.0" ? "4" : "1"}.000Z`,
          "functions-author",
          tenant
        );
        await persistence.writeBatch([operation]);
      }
      const logic = createStaticLogicService({
        appRoot,
        storage,
        persistence,
        version: "functions-version-range-v1",
        functions: [definition("2.0.0")],
        evalSuites: [],
        gaps: [],
        nextActions: []
      });
      const response = await logic.runFunction({
        functionId: "logic.version-range",
        versionRange: "^1.0.0",
        input: {},
        mode: "read_only",
        ...tenant
      });
      assert.equal(response.run.functionVersion, "1.5.0");

      await assert.rejects(
        logic.runFunction({
          functionId: "logic.version-range",
          versionRange: "^3.0.0",
          input: {},
          mode: "read_only",
          ...tenant
        }),
        /has no version satisfying \^3\.0\.0/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("resolves a deployed range only to the currently running immutable version", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-functions-deployed-range-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "functions-deployed-range" };
      const tenant = { organizationId: "org-functions", spaceId: "space-functions" };
      const deployed = deployedDefinition("1.5.0", "build-1-5", "a".repeat(64));
      const latest = deployedDefinition("2.0.0", "build-2-0", "b".repeat(64));
      for (const item of [deployed, latest]) {
        await persistence.writeBatch([await immutableFunctionVersionWriteOperation(
          persistence,
          storage,
          item,
          "2026-07-28T00:00:00.000Z",
          "functions-author",
          tenant
        )]);
      }
      const builds = new Map([
        ["build-1-5", buildRecord(deployed)],
        ["build-2-0", buildRecord(latest)]
      ]);
      const artifactExecutor: LogicIsolatedArtifactExecutor = {
        getBuild: async (buildId) => builds.get(buildId)!,
        executeBuild: async () => {
          throw new Error("deployed execution must not use the serverless executor");
        }
      };
      const runtime: LogicFunctionDeploymentRuntime = {
        start: async () => ({ runtimeId: "runtime-deployed-range", replicas: 1 }),
        stop: async () => undefined,
        execute: async (_deployment, definition, request) => ({
          ok: true,
          buildId: request.buildId,
          artifactSha256: request.artifactSha256,
          entrypoint: request.entrypoint,
          runtime: "node",
          status: "succeeded",
          startedAt: "2026-07-28T00:00:00.000Z",
          completedAt: "2026-07-28T00:00:00.010Z",
          durationMs: 10,
          output: {},
          logs: [`executed ${definition.version}`]
        })
      };
      await saveLogicFunctionDeployment({
        persistence,
        storage,
        definition: deployed,
        configuration: {
          cpuCores: 1,
          gpuCount: 0,
          memoryMb: 1024,
          minReplicas: 1,
          maxReplicas: 1,
          environment: []
        },
        start: true,
        actor: "release-manager",
        tenantScope: tenant,
        artifactExecutor,
        runtime
      });
      const logic = createStaticLogicService({
        appRoot,
        storage,
        persistence,
        version: "functions-deployed-range-v1",
        functions: [latest],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        isolatedArtifactExecutor: () => artifactExecutor,
        deploymentRuntime: runtime
      });
      const response = await logic.runFunction({
        functionId: latest.id,
        versionRange: "^1.0.0",
        input: {},
        mode: "read_only",
        ...tenant
      });
      assert.equal(response.run.functionVersion, "1.5.0");
      await assert.rejects(
        logic.runFunction({
          functionId: latest.id,
          versionRange: "^2.0.0",
          input: {},
          mode: "read_only",
          ...tenant
        }),
        /does not satisfy range \^2\.0\.0/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function definition(version: string): LogicFunctionDefinition {
  return {
    id: "logic.version-range",
    familyId: "logic.version-range",
    title: "Version range",
    description: "Version range fixture",
    version,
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
    runtime: {
      kind: "aip_logic",
      deployment: "in_process",
      language: "aip_logic",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: false
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function deployedDefinition(version: string, buildId: string, digest: string): LogicFunctionDefinition {
  return {
    ...definition(version),
    source: {
      kind: "code_repository",
      repositoryId: "version-range-repository",
      language: "typescript",
      artifact: {
        buildId,
        artifactSha256: digest,
        entrypoint: "main.js"
      }
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "deployed",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    }
  };
}

function buildRecord(definition: LogicFunctionDefinition): CodeBuildRecord {
  const artifact = definition.source!.artifact!;
  return {
    buildId: artifact.buildId,
    repoId: definition.source!.repositoryId!,
    branch: "main",
    status: "succeeded",
    requestedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:00.001Z",
    requestedBy: "functions-author",
    durationMs: 1,
    summary: {
      filesChecked: 1,
      transforms: 0,
      inputs: 0,
      outputs: 0,
      diagnostics: 0,
      errors: 0,
      warnings: 0
    },
    diagnostics: [],
    transforms: [],
    lineage: {
      repoId: definition.source!.repositoryId!,
      generatedAt: "2026-07-28T00:00:00.001Z",
      transforms: [],
      nodes: [],
      edges: [],
      diagnostics: []
    },
    logs: [],
    artifact: {
      formatVersion: 1,
      artifactRef: `memory://${artifact.buildId}`,
      sha256: artifact.artifactSha256,
      sourceDigest: "c".repeat(64),
      sizeBytes: 100,
      mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
      files: 1,
      compiledFiles: 1,
      entrypoints: ["main.js"],
      languages: ["javascript"],
      publishedAt: "2026-07-28T00:00:00.001Z"
    }
  };
}
