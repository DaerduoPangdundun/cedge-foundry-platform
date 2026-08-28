import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  createFoundryCodeBuild,
  createFoundryCodeProposal,
  FoundryCodeError,
  getFoundryCodeChanges,
  getFoundryCodeBuild,
  getFoundryCodeWorkspace,
  listFoundryCodeChecks,
  listFoundryCodeBuilds,
  readFoundryCodeFile,
  saveFoundryCodeFile
} from "../core/foundry_code.js";
import {
  codePersistenceNamespace
} from "../core/foundry_code_model.js";
import type { FoundryCodeBuildRecord } from "../core/foundry_code_model.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";

describe("Foundry Code PostgreSQL storage", () => {
  it("stores build and proposal state in persistence records, not local JSON directories", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-storage-test" };
      const namespace = codePersistenceNamespace(storage);

      const { build } = await createFoundryCodeBuild(appRoot, "runtime-config", { actor: "admin" }, storage, persistence);
      const persistedBuild = await persistence.code?.getBuild(namespace, build.buildId);

      assert.deepEqual(persistedBuild, build);
      assert.deepEqual(await getFoundryCodeBuild(appRoot, build.buildId, storage, persistence), build);
      assert.deepEqual((await listFoundryCodeBuilds(appRoot, { repoId: "runtime-config" }, storage, persistence))[0], build);

      const { proposal } = await createFoundryCodeProposal(appRoot, "runtime-config", {
        actor: "admin",
        sourceBranch: "feature/storage-test",
        targetBranch: "master"
      }, storage, persistence);
      const persistedProposal = await persistence.code?.getProposal(namespace, proposal.proposalId);

      assert.deepEqual(persistedProposal, proposal);
      assert.equal(proposal.branch, "feature/storage-test");
      assert.equal(proposal.targetBranch, "master");
      const workspace = await getFoundryCodeWorkspace(appRoot, storage, persistence);
      assert.equal(workspace.root, "postgres://code-storage-test/code");
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "transforms/runtime/postgres_only.sql",
        content: "select 1 as postgres_only;\n",
        actor: "admin"
      }, storage, persistence);
      assert.equal(
        (await readFoundryCodeFile(appRoot, "runtime-config", "transforms/runtime/postgres_only.sql", storage, persistence)).content,
        "select 1 as postgres_only;\n"
      );
      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "foundry-code", "builds")), false);
      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "foundry-code", "proposals")), false);
      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "foundry-code", "repos")), false);
    });
  });

  it("rejects same-branch and duplicate active pull requests", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-storage-proposal-uniqueness" };

      await assert.rejects(
        createFoundryCodeProposal(appRoot, "runtime-config", {
          actor: "admin",
          sourceBranch: "master",
          targetBranch: "master"
        }, storage, persistence),
        (error: unknown) => error instanceof FoundryCodeError && error.status === 400
      );

      await createFoundryCodeProposal(appRoot, "runtime-config", {
        actor: "admin",
        sourceBranch: "feature/review",
        targetBranch: "master"
      }, storage, persistence);

      await assert.rejects(
        createFoundryCodeProposal(appRoot, "runtime-config", {
          actor: "admin",
          sourceBranch: "feature/review",
          targetBranch: "master"
        }, storage, persistence),
        (error: unknown) => error instanceof FoundryCodeError && error.status === 409
      );
    });
  });

  it("records pull request changes from the authoritative branch comparison", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-storage-proposal-comparison" };
      const { proposal } = await createFoundryCodeProposal(appRoot, "runtime-config", {
        actor: "admin",
        sourceBranch: "feature/review",
        targetBranch: "master"
      }, storage, persistence, {}, {
        repoId: "runtime-config",
        base: "master",
        head: "feature/review",
        generatedAt: "2026-07-28T00:00:00.000Z",
        ahead: 1,
        behind: 0,
        files: [{
          path: "transforms/runtime/main.py",
          status: "modified",
          language: "python"
        }],
        commits: [],
        diff: "diff --foundry a/transforms/runtime/main.py b/transforms/runtime/main.py\n-old\n+new"
      });

      assert.equal(proposal.changeSummary.branch, "feature/review");
      assert.equal(proposal.changeSummary.summary.changedFiles, 1);
      assert.equal(proposal.changeSummary.files[0]?.path, "transforms/runtime/main.py");
    });
  });

  it("analyzes and lists changes through bounded metadata candidates instead of full file payload scans", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-storage-scale-test" };

      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "transforms/runtime/support_requests.py",
        content: [
          "from transforms.api import Input, Output, transform_df",
          "",
          "@transform_df(",
          "  Output(\"ri.foundry.main.dataset.support_requests_clean\"),",
          "  source=Input(\"ri.foundry.main.dataset.support_requests_raw\"),",
          ")",
          "def compute(source):",
          "  return source",
          ""
        ].join("\n"),
        actor: "admin"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "transforms/runtime/support_requests.json",
        content: JSON.stringify({
          name: "support_requests_json",
          inputs: ["ri.foundry.main.dataset.support_requests_clean"],
          outputs: ["ri.foundry.main.dataset.support_requests_export"]
        }),
        actor: "admin"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "docs/runtime/support_requests.md",
        content: "# Support requests\n\nOperational notes stay out of transform analysis.\n",
        actor: "admin"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "queries/runtime/support_requests.sql",
        content: "select * from support_requests;\n",
        actor: "admin"
      }, storage, persistence);

      const code = persistence.code;
      assert.ok(code);
      const originalListFiles = code.listFiles;
      const originalGetFile = code.getFile;
      const readPaths: string[] = [];
      code.listFiles = async () => {
        throw new Error("Foundry Code analysis must not scan full file payloads");
      };
      code.getFile = async (namespace, repoId, path, tenant) => {
        readPaths.push(path);
        return originalGetFile(namespace, repoId, path, tenant);
      };
      try {
        const checks = await listFoundryCodeChecks(appRoot, "runtime-config", storage, persistence);
        assert.ok(checks.some((check) => check.checkId === "transform-contracts" && check.status === "passing"));
        assert.ok(readPaths.length > 0);
        assert.ok(readPaths.every((path) => path.endsWith(".py") || path.endsWith(".json")));
        assert.ok(!readPaths.some((path) => path.endsWith(".md") || path.endsWith(".sql")));

        readPaths.length = 0;
        const changes = await getFoundryCodeChanges(appRoot, "runtime-config", undefined, storage, persistence);
        assert.equal(changes.repoId, "runtime-config");
        assert.ok(readPaths.length > 0);
        assert.ok(readPaths.every((path) => path.endsWith(".py") || path.endsWith(".json")));
        assert.ok(!readPaths.some((path) => path.endsWith(".md") || path.endsWith(".sql")));
      } finally {
        code.listFiles = originalListFiles;
        code.getFile = originalGetFile;
      }
    });
  });

  it("filters build history in persistence before applying the page limit", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-storage-build-pages" };
      const namespace = codePersistenceNamespace(storage);

      await persistence.writeBatch([
        {
          kind: "code.build.upsert",
          namespace,
          build: buildRecord("target-build", "target-repo", "2026-06-06T00:00:00.000Z")
        },
        ...Array.from({ length: 500 }, (_, index) => ({
          kind: "code.build.upsert" as const,
          namespace,
          build: buildRecord(
            `other-build-${String(index).padStart(3, "0")}`,
            "other-repo",
            `2026-06-07T00:${String(index % 60).padStart(2, "0")}:00.000Z`
          )
        }))
      ]);

      const targetBuilds = await listFoundryCodeBuilds(appRoot, { repoId: "target-repo", limit: 5 }, storage, persistence);
      assert.deepEqual(targetBuilds.map((build) => build.buildId), ["target-build"]);
    });
  });
});

async function withTempAppRoot(task: (appRoot: string) => Promise<void>): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-code-storage-"));
  try {
    await task(appRoot);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function buildRecord(buildId: string, repoId: string, requestedAt: string): FoundryCodeBuildRecord {
  return {
    buildId,
    repoId,
    branch: "main",
    status: "succeeded",
    requestedAt,
    completedAt: requestedAt,
    requestedBy: "admin",
    durationMs: 1,
    summary: {
      filesChecked: 0,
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
      repoId,
      generatedAt: requestedAt,
      transforms: [],
      nodes: [],
      edges: [],
      diagnostics: []
    },
    logs: []
  };
}
