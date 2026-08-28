import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { CodeBuildRecord } from "#shared/code";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { withFunctionBuildQueryMetadata } from "./platform_logic_isolated_execution.js";
import {
  assertOntologyQueryDefinition,
  assertUniqueOntologyQueryApiName
} from "./platform_logic_function_model.js";

describe("Ontology query publication", () => {
  it("rejects an invalid API name before publication", async () => {
    await withService([], async (logic) => {
      await assert.rejects(
        logic.upsertDraft({
          draftId: "invalid-api-name",
          status: "publish_ready",
          definition: queryDefinition("invalid-name", "Not-Lower-Camel"),
          validationProblems: [],
          actor: "functions-author"
        }),
        /apiName must be lowerCamelCase/
      );
    });
  });

  it("rejects write-capable API queries before publication", async () => {
    await withService([], async (logic) => {
      const definition = queryDefinition("write-query", "writeQuery");
      definition.actionBindings = [{
        actionTypeId: "action.update",
        mode: "execute",
        reviewPolicy: "none"
      }];
      await assert.rejects(
        logic.upsertDraft({
          draftId: "write-query",
          status: "publish_ready",
          definition,
          validationProblems: [],
          actor: "functions-author"
        }),
        /must be read-only/
      );
    });
  });

  it("enforces API-name uniqueness inside an Ontology before publication", async () => {
    const existing = {
      ...queryDefinition("existing-query", "getSupportScore"),
      id: "logic.published.existing-query",
      status: "stable" as const
    };
    await withService([existing], async (logic) => {
      await assert.rejects(
        logic.upsertDraft({
          draftId: "duplicate-query",
          status: "publish_ready",
          definition: queryDefinition("duplicate-query", "getSupportScore"),
          validationProblems: [],
          actor: "functions-author"
        }),
        /already published in an imported Ontology scope/
      );
    });
  });

  it("checks uniqueness across Ontologies imported by the repository", () => {
    const existing = queryDefinition("existing-imported-query", "getSupportScore");
    existing.publication!.ontologySpaceId = "ontology-secondary";
    existing.source = { kind: "runtime", ontologyImports: ["ontology-shared"] };
    const candidate = queryDefinition("candidate-imported-query", "getSupportScore");
    candidate.source = { kind: "runtime", ontologyImports: ["ontology-shared"] };
    assert.throws(
      () => assertUniqueOntologyQueryApiName(candidate, [existing]),
      /already published in an imported Ontology scope/
    );
  });

  it("requires a repository query to import an Ontology", () => {
    const definition = queryDefinition("missing-import", "missingImport");
    definition.source = { kind: "code_repository", repositoryId: "queries" };
    assert.throws(
      () => assertOntologyQueryDefinition(definition),
      /must import at least one Ontology/
    );
  });

  it("binds the API name and function export from the immutable source declaration", () => {
    const definition = queryDefinition("repository-query", "temporaryName");
    delete definition.apiName;
    definition.runtime = {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    };
    definition.source = {
      kind: "code_repository",
      language: "typescript",
      repositoryId: "queries",
      ontologyImports: ["ontology-main"],
      artifact: {
        buildId: "build-query",
        artifactSha256: "a".repeat(64),
        entrypoint: "src/query.js"
      }
    };
    const bound = withFunctionBuildQueryMetadata(definition, buildRecord());
    assert.equal(bound.apiName, "getSupportScore");
    assert.equal(bound.source?.artifact?.functionName, "default");
  });

  it("binds FunctionsResult custom errors from the immutable query declaration", () => {
    const definition = queryDefinition("repository-result-query", "temporaryName");
    delete definition.apiName;
    definition.runtime = {
      kind: "typescript_v1",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: false,
      configurableResources: [],
      isolated: true
    };
    definition.source = {
      kind: "code_repository",
      language: "typescript",
      repositoryId: "queries",
      ontologyImports: ["ontology-main"],
      artifact: {
        buildId: "build-query",
        artifactSha256: "a".repeat(64),
        entrypoint: "src/query.js",
        functionName: "PublishedQueries.getSupportScore"
      }
    };
    const build = buildRecord();
    build.artifact!.queries = [{
      apiName: "getSupportScore",
      entrypoint: "src/query.js",
      functionName: "PublishedQueries.getSupportScore",
      runtime: "typescript_v1",
      returnsResult: true,
      errorTypes: [{ name: "CaseNotFound", valueType: "string" }]
    }];

    const bound = withFunctionBuildQueryMetadata(definition, build);
    assert.equal(bound.returnsResult, true);
    assert.deepEqual(bound.errorTypes, [{ name: "CaseNotFound", valueType: "string" }]);
  });

  it("binds a Function interface implementation from the immutable source declaration", () => {
    const definition = queryDefinition("registered-chat-model", "registeredChatModel");
    definition.runtime = {
      kind: "typescript_v1",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: false,
      configurableResources: [],
      isolated: true
    };
    definition.source = {
      kind: "code_repository",
      language: "typescript",
      repositoryId: "queries",
      artifact: {
        buildId: "build-query",
        artifactSha256: "a".repeat(64),
        entrypoint: "src/query.js"
      }
    };
    const build = buildRecord();
    build.artifact!.queries = [];
    build.artifact!.functions = [{
      kind: "function",
      entrypoint: "src/query.js",
      functionName: "Models.complete",
      runtime: "typescript_v1",
      functionInterface: {
        rid: "ri.function-interface.platform.chat-completion",
        version: "1.0.0",
        decorator: "ChatCompletion",
        inputs: ["messages", "params"],
        outputType: "Promise<FunctionsGenericChatCompletionResponse>"
      }
    }];
    const bound = withFunctionBuildQueryMetadata(definition, build);
    assert.equal(bound.source?.artifact?.functionName, "Models.complete");
    assert.equal(bound.functionInterface?.decorator, "ChatCompletion");
    assert.equal(bound.functionInterface?.version, "1.0.0");
  });
});

async function withService(
  functions: LogicFunctionDefinition[],
  run: (logic: ReturnType<typeof createStaticLogicService>) => Promise<void>
): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-functions-query-publication-"));
  try {
    const logic = createStaticLogicService({
      appRoot,
      storage: { namespace: "functions-query-publication" },
      persistence: createMemoryPlatformPersistence(),
      version: "functions-query-publication-v1",
      functions,
      evalSuites: [],
      gaps: [],
      nextActions: []
    });
    await run(logic);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function queryDefinition(id: string, apiName: string): LogicFunctionDefinition {
  return {
    id,
    apiName,
    title: "Support score",
    description: "Returns a support score.",
    version: "1.0.0",
    status: "draft",
    inputs: [{ id: "caseId", label: "Case ID", type: "string", required: true }],
    outputs: [{ id: "score", label: "Score", type: "integer", required: true }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    publication: {
      ontologySpaceId: "ontology-main",
      objectTypeIds: [],
      surfaces: ["api"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function buildRecord(): CodeBuildRecord {
  return {
    buildId: "build-query",
    repoId: "queries",
    branch: "main",
    status: "succeeded",
    requestedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:01.000Z",
    requestedBy: "functions-author",
    durationMs: 1_000,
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
      repoId: "queries",
      generatedAt: "2026-07-28T00:00:01.000Z",
      transforms: [],
      nodes: [],
      edges: [],
      diagnostics: []
    },
    logs: [],
    artifact: {
      formatVersion: 1,
      artifactRef: "memory://query-artifact",
      sha256: "a".repeat(64),
      sourceDigest: "b".repeat(64),
      sizeBytes: 100,
      mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
      files: 1,
      compiledFiles: 1,
      entrypoints: ["src/query.js"],
      languages: ["javascript"],
      queries: [{
        apiName: "getSupportScore",
        entrypoint: "src/query.js",
        functionName: "default",
        runtime: "typescript_v2"
      }],
      publishedAt: "2026-07-28T00:00:01.000Z"
    }
  };
}
