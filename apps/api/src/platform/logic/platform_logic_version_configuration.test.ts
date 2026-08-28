import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import type { LogicIsolatedArtifactExecutor } from "./platform_logic_isolated_execution.js";

const TENANT = {
  organizationId: "version-config-org",
  spaceId: "version-config-space"
};

describe("platform Logic version configuration", () => {
  it("publishes inherited configuration and updates a historical version independently", async () => {
    const persistence = createMemoryPlatformPersistence();
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "logic-version-configuration-test" },
      version: "logic-version-configuration-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: artifactExecutor,
      persistence
    });
    const first = await logic.upsertDraft({
      draftId: "versioned-function",
      status: "publish_ready",
      definition: definition("1.0.0", {
        timeoutMs: 90_000,
        source: "version_override"
      }),
      validationProblems: [],
      actor: "publisher",
      ...TENANT
    });
    const functionId = first.draft.publishedFunctionId!;

    await logic.upsertDraft({
      draftId: first.draft.draftId,
      status: "publish_ready",
      definition: definition("1.1.0"),
      validationProblems: [],
      actor: "publisher",
      ...TENANT
    });

    const publishedVersions = await logic.listFunctionVersions!(functionId, TENANT);
    assert.deepEqual(
      publishedVersions.map((record) => [record.version, record.runtimeConfiguration]),
      [
        ["1.1.0", {
          timeoutMs: 90_000,
          source: "inherited",
          inheritedFromVersion: "1.0.0",
          updatedAt: publishedVersions[0]?.runtimeConfiguration?.updatedAt,
          updatedBy: "publisher"
        }],
        ["1.0.0", {
          timeoutMs: 90_000,
          source: "version_override",
          updatedAt: publishedVersions[1]?.runtimeConfiguration?.updatedAt,
          updatedBy: "publisher"
        }]
      ]
    );

    const updatedHistorical = await logic.updateFunctionRuntimeConfiguration(functionId, {
      timeoutMs: 180_000
    }, {
      actor: "manager",
      version: "1.0.0",
      filters: TENANT
    });
    assert.equal(updatedHistorical.version, "1.0.0");
    assert.equal(updatedHistorical.runtimeConfiguration?.timeoutMs, 180_000);

    const afterUpdate = await logic.listFunctionVersions!(functionId, TENANT);
    assert.equal(afterUpdate.find((record) => record.version === "1.0.0")?.runtimeConfiguration?.timeoutMs, 180_000);
    assert.equal(afterUpdate.find((record) => record.version === "1.1.0")?.runtimeConfiguration?.timeoutMs, 90_000);
    assert.equal((await logic.getFunction(functionId, TENANT))?.version, "1.1.0");
    assert.equal((await logic.getFunction(functionId, TENANT))?.runtimeConfiguration?.timeoutMs, 90_000);
  });

  it("fails closed when a requested configuration version was not published", async () => {
    const persistence = createMemoryPlatformPersistence();
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "logic-version-configuration-missing-test" },
      version: "logic-version-configuration-missing-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: artifactExecutor,
      persistence
    });
    const published = await logic.upsertDraft({
      draftId: "versioned-function",
      status: "publish_ready",
      definition: definition("1.0.0"),
      validationProblems: [],
      actor: "publisher",
      ...TENANT
    });

    await assert.rejects(
      logic.updateFunctionRuntimeConfiguration(published.draft.publishedFunctionId!, {
        timeoutMs: 120_000
      }, {
        actor: "manager",
        version: "0.9.0",
        filters: TENANT
      }),
      /version not found/
    );
  });
});

function definition(
  version: string,
  runtimeConfiguration?: LogicFunctionDefinition["runtimeConfiguration"]
): LogicFunctionDefinition {
  return {
    id: "logic.versioned.source",
    familyId: "logic.versioned.source",
    title: "Versioned Function",
    description: "Function used to prove version-scoped runtime configuration.",
    version,
    status: "stable",
    source: {
      kind: "code_repository",
      repositoryId: "versioned-function-repository",
      language: "typescript",
      artifact: {
        buildId: `build-${version}`,
        artifactSha256: (version.startsWith("1.0") ? "a" : "b").repeat(64),
        entrypoint: "main.js"
      }
    },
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
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    },
    ...(runtimeConfiguration ? { runtimeConfiguration } : {}),
    evalSuiteIds: [],
    tags: [],
    updatedAt: `2026-07-25T${version.startsWith("1.0") ? "00" : "01"}:00:00.000Z`
  };
}

function artifactExecutor(): LogicIsolatedArtifactExecutor {
  return {
    getBuild: async (buildId) => {
      const version = buildId.replace(/^build-/, "");
      return {
        buildId,
        repoId: "versioned-function-repository",
        status: "succeeded",
        artifact: {
          sha256: (version.startsWith("1.0") ? "a" : "b").repeat(64),
          entrypoints: ["main.js"]
        }
      } as Awaited<ReturnType<LogicIsolatedArtifactExecutor["getBuild"]>>;
    },
    executeBuild: async () => {
      throw new Error("version configuration tests do not execute artifacts");
    }
  };
}
