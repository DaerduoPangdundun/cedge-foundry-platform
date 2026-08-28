import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { CodeProjectContext, CodeRepository, CodeRepositorySettings } from "#shared/code";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PostgresCodeFileMetadata } from "../repositories/code_persistence.js";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  POSTGRES_CODE_BRANCH_COMMIT_READ_CONCURRENCY,
  PostgresCodeRepositoryProvider,
  resolveCodeRepositoryFallbackBranches
} from "./postgres_code.js";

type ProjectResourceSearchOptions = NonNullable<Parameters<NonNullable<PlatformProjectService["searchResources"]>>[0]>;

describe("PostgresCodeRepositoryProvider", () => {
  it("bounds branch commit reads and reuses the default branch snapshot", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-branch-fanout-test" };
      const provider = new PostgresCodeRepositoryProvider(appRoot, storage, persistence);
      await provider.createRepository({
        repoId: "large-branch-repo",
        name: "Large Branch Repo",
        kind: "analysis",
        actor: "author"
      });
      await persistence.writeBatch(Array.from({ length: 23 }, (_, index) => ({
        kind: "code.branch.upsert" as const,
        namespace: storage.namespace,
        branch: {
          repoId: "large-branch-repo",
          name: `feature/branch-${String(index).padStart(2, "0")}`,
          createdAt: `2026-08-13T00:00:${String(index).padStart(2, "0")}.000Z`,
          createdBy: "author",
          storageRepoId: `large-branch-repo:branch:${index}`
        }
      })));
      const codePersistence = persistence.code!;
      const originalListCommits = codePersistence.listCommits.bind(codePersistence);
      let commitReadCalls = 0;
      let activeCommitReads = 0;
      let peakCommitReads = 0;
      codePersistence.listCommits = async (...args) => {
        commitReadCalls += 1;
        activeCommitReads += 1;
        peakCommitReads = Math.max(peakCommitReads, activeCommitReads);
        await Promise.resolve();
        const commits = await originalListCommits(...args);
        activeCommitReads -= 1;
        return commits;
      };

      const branches = await provider.listBranches("large-branch-repo");

      assert.equal(branches.length, 24);
      assert.equal(commitReadCalls, branches.length);
      assert.equal(peakCommitReads, POSTGRES_CODE_BRANCH_COMMIT_READ_CONCURRENCY);
      assert.equal(branches[0]?.name, "master");
      assert.equal(branches[0]?.current, true);
    });
  });

  it("uses the default branch as an automatic fallback and honors explicit overrides", () => {
    const settings: CodeRepositorySettings = {
      defaultBranch: "master",
      mergeModes: ["squash"],
      protectedBranches: [],
      fallbackBranches: [{
        branch: "feature/custom",
        fallbackBranches: ["release", "master"]
      }]
    };
    assert.deepEqual(resolveCodeRepositoryFallbackBranches(settings, "feature/automatic"), ["master"]);
    assert.deepEqual(resolveCodeRepositoryFallbackBranches(settings, "master"), []);
    assert.deepEqual(
      resolveCodeRepositoryFallbackBranches(settings, "feature/custom"),
      ["release", "master"]
    );
  });

  it("isolates identical repository and file ids between tenants", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-tenant-test" };
      const tenantOne = { organizationId: "org-one", spaceId: "space-one" };
      const tenantTwo = { organizationId: "org-two", spaceId: "space-two" };
      const first = new PostgresCodeRepositoryProvider(appRoot, storage, persistence, undefined, tenantOne);
      const second = new PostgresCodeRepositoryProvider(appRoot, storage, persistence, undefined, tenantTwo);

      await first.createRepository({ repoId: "shared-repo", name: "First tenant", kind: "analysis", actor: "first" });
      await second.createRepository({ repoId: "shared-repo", name: "Second tenant", kind: "analysis", actor: "second" });
      await first.saveFile("shared-repo", { path: "src/shared.sql", content: "select 'first';\n", actor: "first" });
      await second.saveFile("shared-repo", { path: "src/shared.sql", content: "select 'second';\n", actor: "second" });

      assert.equal((await first.getRepository("shared-repo")).name, "First tenant");
      assert.equal((await second.getRepository("shared-repo")).name, "Second tenant");
      assert.equal((await first.readFile("shared-repo", "src/shared.sql")).content, "select 'first';\n");
      assert.equal((await second.readFile("shared-repo", "src/shared.sql")).content, "select 'second';\n");
    });
  });

  it("stores repositories and files in persistence records, not local git workspaces", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-provider-test" };
      const provider = new PostgresCodeRepositoryProvider(appRoot, storage, persistence);

      const workspace = await provider.getWorkspace();
      assert.equal(workspace.provider, "postgres");
      assert.equal(workspace.root, "postgres://postgres-code-provider-test/code");

      const created = await provider.createRepository({
        repoId: "ops-pipeline",
        name: "Ops Pipeline",
        kind: "pipeline",
        actor: "admin"
      });
      assert.equal(created.repo.provider, "postgres");
      assert.equal(created.repo.root, "postgres://postgres-code-provider-test/code/repos/ops-pipeline");
      await provider.createBranch("ops-pipeline", {
        name: "feature/provider-storage",
        checkout: true,
        actor: "admin"
      });

      const saved = await provider.saveFile("ops-pipeline", {
        path: "transforms/pipeline/manual.sql",
        content: "select 1 as ok;\n",
        actor: "admin"
      });
      assert.equal(saved.file.language, "sql");

      const read = await provider.readFile("ops-pipeline", "transforms/pipeline/manual.sql");
      assert.equal(read.content, "select 1 as ok;\n");

      const changesAfterSave = await provider.getChanges("ops-pipeline");
      assert.equal(changesAfterSave.dirty, true);
      assert.deepEqual(changesAfterSave.files.map((file) => [file.path, file.status]), [
        ["transforms/pipeline/manual.sql", "modified"]
      ]);
      assert.equal(changesAfterSave.summary.changedFiles, 1);

      const originalListFiles = persistence.code!.listFiles;
      persistence.code!.listFiles = async () => {
        throw new Error("tree and search should use metadata queries, not full file payload scans");
      };
      try {
        const tree = await provider.getTree("ops-pipeline", "transforms", true);
        assert.equal(tree.root.kind, "directory");
        assert.ok(tree.root.children?.some((item) => item.path === "transforms/pipeline"));

        const search = await provider.searchFiles("ops-pipeline", "manual");
        assert.deepEqual(search.files.map((file) => file.path), ["transforms/pipeline/manual.sql"]);

        const originalListFileMetadata = persistence.code!.listFileMetadata;
        const metadataLimits: number[] = [];
        persistence.code!.listFileMetadata = async (_namespace, _repoId, options = {}) => {
          metadataLimits.push(options.limit ?? 0);
          return Array.from({ length: 2001 }, (_value, index): PostgresCodeFileMetadata => ({
            repoId: "ops-pipeline",
            path: `src/file-${String(index).padStart(4, "0")}.ts`,
            language: "typescript",
            size: 1,
            modifiedAt: "2026-06-20T00:00:00.000Z",
            deleted: false
          }));
        };
        try {
          const largeTree = await provider.getTree("ops-pipeline", "", true);
          assert.deepEqual(metadataLimits, [2001]);
          assert.equal(largeTree.root.truncated, true);
          assert.equal(largeTree.root.children?.[0]?.path, "src");
        } finally {
          persistence.code!.listFileMetadata = originalListFileMetadata;
        }
      } finally {
        persistence.code!.listFiles = originalListFiles;
      }

      const commit = await provider.createCommit("ops-pipeline", { actor: "admin", message: "Checkpoint" });
      assert.equal(commit.commit.message, "Checkpoint");
      assert.equal(commit.changes.dirty, false);
      assert.equal(commit.changes.summary.changedFiles, 0);
      assert.equal((await provider.listCommits("ops-pipeline"))[0]?.hash, commit.commit.hash);

      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "foundry-code", "repos")), false);
    });
  });

  it("requires pull requests for protected branches and safely deletes sandbox branches", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        { namespace: "postgres-code-branch-governance-test" },
        persistence
      );
      await provider.createRepository({
        repoId: "governed-repo",
        name: "Governed Repo",
        kind: "analysis",
        actor: "owner"
      });
      await provider.saveFile("governed-repo", {
        path: "src/change.sql",
        content: "select 1;\n",
        actor: "owner"
      });
      await provider.saveFile("governed-repo", {
        path: "src/removed.sql",
        content: "select 'remove me';\n",
        actor: "owner"
      });

      await assert.rejects(
        () => provider.createCommit("governed-repo", { actor: "owner", message: "Direct master change" }),
        /protected branch master can only be modified through a pull request/
      );

      await provider.createBranch("governed-repo", {
        name: "feature/reviewed-change",
        checkout: true,
        actor: "owner"
      });
      await provider.saveFile("governed-repo", {
        path: "src/change.sql",
        content: "select 2;\n",
        actor: "owner"
      });
      await provider.saveFile("governed-repo", {
        path: "src/added.sql",
        content: "select 'added';\n",
        actor: "owner"
      });
      await provider.deleteFile("governed-repo", {
        path: "src/removed.sql",
        actor: "owner"
      });
      await provider.saveFile("governed-repo", {
        path: "repoSettings.json",
        content: `${JSON.stringify({
          tagNameValidation: {
            regex: "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$",
            errorMessage: "Tag name must use semantic versioning."
          }
        }, null, 2)}\n`,
        actor: "owner"
      });
      const commit = await provider.createCommit("governed-repo", {
        actor: "owner",
        message: "Reviewed branch change"
      });
      assert.equal(commit.commit.message, "Reviewed branch change");
      const tagged = await provider.createTag("governed-repo", {
        name: "1.0.0",
        sourceBranch: "feature/reviewed-change",
        commitHash: commit.commit.hash,
        actor: "owner"
      });
      assert.equal(tagged.tag.commitHash, commit.commit.hash);
      assert.equal(tagged.tag.sourceBranch, "feature/reviewed-change");
      const tagRecord = (await persistence.code!.listBranches(
        "postgres-code-branch-governance-test",
        "governed-repo"
      )).find((record) => record.kind === "tag" && record.tagName === "1.0.0");
      assert.ok(tagRecord?.storageRepoId);
      assert.equal(
        (await persistence.code!.getFile(
          "postgres-code-branch-governance-test",
          tagRecord.storageRepoId,
          "src/change.sql"
        ))?.content,
        "select 2;\n"
      );
      await provider.saveFile("governed-repo", {
        path: "src/change.sql",
        content: "select 3;\n",
        actor: "owner"
      });
      assert.equal(
        (await persistence.code!.getFile(
          "postgres-code-branch-governance-test",
          tagRecord.storageRepoId,
          "src/change.sql"
        ))?.content,
        "select 2;\n"
      );
      await assert.rejects(
        () => provider.createTag("governed-repo", {
          name: "1.0.0",
          sourceBranch: "feature/reviewed-change",
          actor: "owner"
        }),
        /tag already exists/
      );
      await assert.rejects(
        () => provider.createTag("governed-repo", {
          name: "release",
          sourceBranch: "feature/reviewed-change",
          commitHash: commit.commit.hash,
          actor: "owner"
        }),
        /Tag name must use semantic versioning/
      );
      await provider.saveFile("governed-repo", {
        path: "src/change.sql",
        content: "select 2;\n",
        actor: "owner"
      });
      const comparison = await provider.compareBranches("governed-repo", "master", "feature/reviewed-change");
      assert.deepEqual(comparison.files.map((file) => [file.path, file.status]), [
        ["repoSettings.json", "added"],
        ["src/added.sql", "added"],
        ["src/change.sql", "modified"],
        ["src/removed.sql", "deleted"]
      ]);
      assert.match(comparison.diff, /select 1/);
      assert.match(comparison.diff, /select 2/);
      assert.equal(comparison.ahead, 1);

      await provider.checkoutBranch("governed-repo", { name: "master" });
      assert.equal((await provider.readFile("governed-repo", "src/change.sql")).content, "select 1;\n");
      assert.equal((await provider.readFile("governed-repo", "src/removed.sql")).content, "select 'remove me';\n");
      await assert.rejects(
        () => provider.readFile("governed-repo", "src/added.sql"),
        /file does not exist/
      );

      const merged = await provider.mergeBranch("governed-repo", {
        source: "feature/reviewed-change",
        target: "master",
        proposalId: "proposal-approved",
        actor: "owner"
      });
      assert.equal(merged.merged, true);
      assert.equal((await provider.readFile("governed-repo", "src/change.sql")).content, "select 2;\n");
      assert.equal((await provider.readFile("governed-repo", "src/added.sql")).content, "select 'added';\n");
      await assert.rejects(
        () => provider.readFile("governed-repo", "src/removed.sql"),
        /file does not exist/
      );
      assert.equal((await provider.getChanges("governed-repo")).dirty, false);

      await provider.createBranch("governed-repo", {
        name: "feature/disposable",
        actor: "owner"
      });
      const deleted = await provider.deleteBranch("governed-repo", {
        name: "feature/disposable",
        actor: "owner"
      });
      assert.equal(deleted.branch, "feature/disposable");
      assert.equal(deleted.branches.some((branch) => branch.name === "feature/disposable"), false);

      await assert.rejects(
        () => provider.deleteBranch("governed-repo", { name: "master", actor: "owner" }),
        /current branch cannot be deleted/
      );
    });
  });

  it("restricts stable Function versions to protected branches while allowing prereleases", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        { namespace: "postgres-code-function-stable-tag-test" },
        persistence
      );
      const created = await provider.createRepository({
        repoId: "governed-function",
        name: "Governed Function",
        kind: "function",
        actor: "owner"
      });
      assert.equal(created.repo.kind, "function");
      await provider.createBranch("governed-function", {
        name: "feature/release-candidate",
        checkout: false,
        actor: "owner"
      });
      await provider.updateRepository("governed-function", {
        actor: "owner",
        settings: {
          defaultBranch: "master",
          mergeModes: ["squash"],
          protectedBranches: [{
            branch: "master",
            requireSuccessfulChecks: true,
            requireApproval: true,
            requireNoRejections: true
          }],
          restrictStableVersionTagsToProtectedBranches: true
        }
      });

      await assert.rejects(
        () => provider.createTag("governed-function", {
          name: "1.2.3",
          sourceBranch: "feature/release-candidate",
          actor: "owner"
        }),
        /stable version tags can only be created from a protected branch/
      );
      await assert.doesNotReject(() => provider.createTag("governed-function", {
        name: "1.2.3-rc1",
        sourceBranch: "feature/release-candidate",
        actor: "owner"
      }));
      await assert.doesNotReject(() => provider.createTag("governed-function", {
        name: "1.2.3",
        sourceBranch: "master",
        actor: "owner"
      }));

      await provider.createRepository({
        repoId: "analysis-repo",
        name: "Analysis",
        kind: "analysis",
        actor: "owner"
      });
      await assert.rejects(
        () => provider.updateRepository("analysis-repo", {
          actor: "owner",
          settings: {
            defaultBranch: "master",
            mergeModes: ["squash"],
            protectedBranches: [{
              branch: "master",
              requireSuccessfulChecks: true,
              requireApproval: true,
              requireNoRejections: true
            }],
            restrictStableVersionTagsToProtectedBranches: true
          }
        }),
        /only available for Functions repositories/
      );
    });
  });

  it("enforces project scoped repository visibility", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(appRoot, { namespace: "postgres-code-scope-test" }, persistence);
      await provider.createRepository({
        repoId: "project-one-repo",
        name: "Project One Repo",
        kind: "analysis",
        actor: "admin",
        projectContext: {
          projectId: "project-one",
          name: "Project One",
          portfolio: "Ops",
          location: "Projects / Project One",
          pathSegments: ["Projects", "Project One"]
        }
      });

      assert.equal((await provider.listRepositories({ projectId: "project-one", name: "Project One", portfolio: "Ops", location: "", pathSegments: [] })).length, 1);
      assert.equal((await provider.listRepositories({ projectId: "project-two", name: "Project Two", portfolio: "Ops", location: "", pathSegments: [] })).length, 0);
      await assert.rejects(
        () => provider.getRepository("project-one-repo", { projectId: "project-two", name: "Project Two", portfolio: "Ops", location: "", pathSegments: [] }),
        /code repository not found/
      );
    });
  });

  it("paginates repository list reads through the persistence cursor", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(appRoot, { namespace: "postgres-code-pagination-test" }, persistence);
      const projectContext = testProjectContext("project-one");
      const updatedAt = "2026-06-20T00:00:00.000Z";
      await persistence.writeBatch(Array.from({ length: 505 }, (_value, index) => ({
        kind: "code.repository.upsert" as const,
        namespace: "postgres-code-pagination-test",
        repository: codeRepositoryRecord(`repo-${String(index).padStart(4, "0")}`, "Bulk Repo", projectContext),
        createdAt: updatedAt,
        updatedAt
      })));

      const originalListRepositories = persistence.code!.listRepositories.bind(persistence.code!);
      const calls: Array<{
        limit?: number;
        cursor?: { name: string; repoId: string };
        projectId?: string;
        includeArchived?: boolean;
      }> = [];
      persistence.code!.listRepositories = async (namespace, limit, filters = {}) => {
        if (filters.projectId === projectContext.projectId) {
          calls.push({
            limit,
            cursor: filters.cursor,
            projectId: filters.projectId,
            includeArchived: filters.includeArchived
          });
        }
        return originalListRepositories(namespace, limit, filters);
      };

      try {
        const repositories = await provider.listRepositories(projectContext, { includeArchived: true });

        assert.equal(repositories.length, 505);
        assert.equal(repositories.some((repository) => repository.repoId === "repo-0504"), true);
        assert.deepEqual(calls, [
          {
            limit: 500,
            cursor: undefined,
            projectId: "project-one",
            includeArchived: true
          },
          {
            limit: 500,
            cursor: { name: "Bulk Repo", repoId: "repo-0499" },
            projectId: "project-one",
            includeArchived: true
          }
        ]);
      } finally {
        persistence.code!.listRepositories = originalListRepositories;
      }
    });
  });

  it("syncs project resources through exact and projection reads", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-project-resource-test" };
      const projects = createProjectResourceSyncHarness(appRoot, storage, persistence);
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        storage,
        persistence,
        projects.service
      );
      const projectContext = {
        projectId: "project-one",
        name: "Project One",
        portfolio: "Ops",
        location: "Projects / Project One",
        pathSegments: ["Projects", "Project One"]
      };

      const created = await provider.createRepository({
        repoId: "ops-pipeline",
        name: "Ops Pipeline",
        kind: "pipeline",
        actor: "admin",
        projectAccess: codeProjectTestAccess(),
        projectContext
      });
      assert.ok(created.repo.resourceId);
      assert.equal(projects.calls.searchResources, 1);
      assert.equal(projects.calls.getResourceCreateOperations, 1);
      assert.equal(projects.calls.createResource, 0);
      assert.equal(projects.calls.listResources, 0);

      const updated = await provider.updateRepository("ops-pipeline", {
        actor: "admin",
        projectAccess: codeProjectTestAccess(),
        name: "Ops Pipeline Runtime",
        settings: {
          defaultBranch: "master",
          mergeModes: ["squash"],
          protectedBranches: [{
            branch: "master",
            requireSuccessfulChecks: true,
            requireApproval: true,
            requireNoRejections: true,
            requiredReviewers: [{ principalId: "user-admin", principalType: "user" }],
            advancedApprovalPolicy: {
              operator: "ALL",
              rules: [{
                ruleId: "dataset-code",
                name: "Dataset code owners",
                operator: "ANY",
                filePathRegexes: ["datasets/.*\\.py"],
                requiredReviewers: [{ principalId: "group-data-owners", principalType: "group" }]
              }]
            }
          }]
        },
        projectContext
      });
      assert.equal(updated.repo.resourceId, created.repo.resourceId);
      assert.deepEqual(updated.repo.settings?.mergeModes, ["squash"]);
      assert.deepEqual(
        updated.repo.settings?.protectedBranches[0]?.advancedApprovalPolicy?.rules[0],
        {
          ruleId: "dataset-code",
          name: "Dataset code owners",
          operator: "ANY",
          filePathRegexes: ["datasets/.*\\.py"],
          requiredReviewers: [{ principalId: "group-data-owners", principalType: "group" }]
        }
      );
      assert.equal((await provider.listBranches("ops-pipeline"))[0]?.protected, true);
      assert.equal(projects.calls.getResource, 1);
      assert.equal(projects.calls.getResourceUpdateOperations, 1);
      assert.equal(projects.calls.updateResource, 0);
      assert.equal(projects.calls.listResources, 0);
      assert.equal(
        (await projects.readResource("project-one", created.repo.resourceId!)).name,
        "Ops Pipeline Runtime"
      );

      const deleted = await provider.deleteRepository("ops-pipeline", {
        actor: "admin",
        projectAccess: codeProjectTestAccess(),
        projectContext
      });
      assert.equal(deleted.repo.status, "archived");
      assert.equal(projects.calls.getResource, 2);
      assert.equal(projects.calls.getResourceUpdateOperations, 2);
      assert.equal(projects.calls.updateResource, 0);
      assert.equal(projects.calls.listResources, 0);
      assert.equal(
        (await projects.readResource("project-one", created.repo.resourceId!)).status,
        "archived"
      );
    });
  });

  it("commits project resources and Code repository lifecycles in one atomic batch", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-project-resource-atomic-test" };
      const projects = createProjectResourceSyncHarness(appRoot, storage, persistence);
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        storage,
        persistence,
        projects.service
      );
      const projectContext = {
        projectId: "project-one",
        name: "Project One",
        portfolio: "Ops",
        location: "Projects / Project One",
        pathSegments: ["Projects", "Project One"]
      };
      const originalWriteBatch = persistence.writeBatch.bind(persistence);
      let rejectedOperations: string[] = [];
      persistence.writeBatch = async (operations) => {
        rejectedOperations = operations.map((operation) => operation.kind);
        throw new Error("code persistence unavailable");
      };

      await assert.rejects(
        provider.createRepository({
          repoId: "compensated-create",
          name: "Compensated Create",
          kind: "pipeline",
          actor: "admin",
          projectAccess: codeProjectTestAccess(),
          projectContext
        }),
        /code persistence unavailable/
      );
      assert.equal(rejectedOperations.includes("project-resource.upsert"), true);
      assert.equal(rejectedOperations.includes("code.repository.upsert"), true);
      assert.equal(projects.calls.createResource, 0);
      assert.equal(projects.calls.deleteResource, 0);
      assert.equal(
        (await projects.searchPersistedResources({
          projectId: "project-one",
          resourceType: "code-repository",
          status: null,
          ...projectTestServiceAccessElevation("code-provider-test", "inspect compensated project resource")
        })).items.length,
        0
      );
      assert.equal(await persistence.code!.getRepository(storage.namespace!, "compensated-create"), null);

      persistence.writeBatch = originalWriteBatch;
      const created = await provider.createRepository({
        repoId: "compensated-update",
        name: "Original Name",
        kind: "pipeline",
        actor: "admin",
        projectAccess: codeProjectTestAccess(),
        projectContext
      });
      await provider.listRepositories(projectContext);
      persistence.writeBatch = async () => {
        throw new Error("code update unavailable");
      };

      await assert.rejects(
        provider.updateRepository(created.repo.repoId, {
          actor: "admin",
          projectAccess: codeProjectTestAccess(),
          name: "Uncommitted Name",
          projectContext
        }),
        /code update unavailable/
      );
      assert.equal(
        (await projects.readResource("project-one", created.repo.resourceId!)).name,
        "Original Name"
      );
      assert.equal((await provider.getRepository(created.repo.repoId)).name, "Original Name");
      assert.equal(projects.calls.updateResource, 0);

      persistence.writeBatch = async (operations) => {
        await originalWriteBatch(operations);
        throw new Error("commit acknowledgement lost");
      };
      await assert.rejects(
        provider.createRepository({
          repoId: "committed-without-ack",
          name: "Committed Without Ack",
          kind: "pipeline",
          actor: "admin",
          projectAccess: codeProjectTestAccess(),
          projectContext
        }),
        /commit acknowledgement lost/
      );
      assert.equal(projects.calls.deleteResource, 0);
      assert.equal(
        (await projects.searchPersistedResources({
          projectId: "project-one",
          query: "committed-without-ack",
          resourceType: "code-repository",
          status: null,
          ...projectTestServiceAccessElevation("code-provider-test", "inspect committed project resource")
        })).items.some((resource) => resource.metadata?.repoId === "committed-without-ack"),
        true
      );
      assert.equal(
        (await persistence.code!.getRepository(
          storage.namespace!,
          "committed-without-ack"
        ))?.repoId,
        "committed-without-ack"
      );
    });
  });

  it("rejects project-bound repository writes when atomic project-resource planning is unavailable", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "postgres-code-project-resource-capability-test" };
      const projects = createProjectResourceSyncHarness(appRoot, storage, persistence);
      const nonAtomicProjects = {
        ...projects.service,
        getResourceCreateOperations: undefined,
        getResourceUpdateOperations: undefined
      } as unknown as PlatformProjectService;
      const provider = new PostgresCodeRepositoryProvider(appRoot, storage, persistence, nonAtomicProjects);

      await assert.rejects(provider.createRepository({
        repoId: "non-atomic-project-repository",
        name: "Non-atomic project repository",
        kind: "pipeline",
        actor: "admin",
        projectAccess: codeProjectTestAccess(),
        projectContext: testProjectContext("project-one")
      }), /atomic project resource creation is unavailable/);
      assert.equal(await persistence.code!.getRepository(storage.namespace, "non-atomic-project-repository"), null);
    });
  });

  it("publishes repository lifecycle writes through DatasetKernel receipts", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        { namespace: "postgres-code-kernel-write-test" },
        persistence
      );
      const projectContext = {
        projectId: "project-one",
        name: "Project One",
        portfolio: "Ops",
        location: "Projects / Project One",
        pathSegments: ["Projects", "Project One"]
      };

      const created = await provider.createRepository({
        repoId: "ops-pipeline",
        name: "Ops Pipeline",
        kind: "pipeline",
        actor: "admin",
        projectContext
      });

      assert.equal(created.writeProjection.projectionPlan.provider, "code_repository");
      assert.equal(created.writeProjection.transactions[0]?.operation, "append");
      assert.equal(created.writeProjection.rowEvents[0]?.operation, "upsert");
      assert.equal(created.publishReceipt.provider, "code_repository");
      assert.equal(created.activeView.dataset.projectId, "project-one");
      assert.equal(created.activeView.rowCount, 1);
      assert.equal(created.activeView.schemaDigest, created.writeProjection.schemaGovernance?.schemaDigest);

      const updated = await provider.updateRepository("ops-pipeline", {
        actor: "admin",
        name: "Ops Pipeline Runtime",
        projectContext
      });

      assert.equal(updated.writeProjection.projectionPlan.provider, "code_repository");
      assert.equal(updated.writeProjection.transactions[0]?.operation, "update");
      assert.equal(updated.publishReceipt.provider, "code_repository");
      assert.equal(updated.activeView.dataset.projectId, "project-one");
      assert.equal(updated.activeView.rowCount, 1);

      const deleted = await provider.deleteRepository("ops-pipeline", {
        actor: "admin",
        projectContext
      });

      assert.equal(deleted.repo.status, "archived");
      assert.equal(deleted.writeProjection.projectionPlan.provider, "code_repository");
      assert.equal(deleted.writeProjection.transactions[0]?.operation, "delete");
      assert.equal(deleted.writeProjection.rowEvents[0]?.operation, "delete");
      assert.equal(deleted.publishReceipt.provider, "code_repository");
      assert.equal(deleted.activeView.dataset.projectId, "project-one");
      assert.equal(deleted.activeView.rowCount, 0);
      assert.equal(deleted.activeView.schemaDigest, deleted.writeProjection.schemaGovernance?.schemaDigest);
    });
  });

  it("rebuilds Code repository active views beyond the first repository page", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const provider = new PostgresCodeRepositoryProvider(
        appRoot,
        { namespace: "postgres-code-active-view-pagination-test" },
        persistence
      );
      const projectContext = testProjectContext("project-active-view");
      const updatedAt = "2026-06-20T00:00:00.000Z";
      await persistence.writeBatch(Array.from({ length: 501 }, (_value, index) => ({
        kind: "code.repository.upsert" as const,
        namespace: "postgres-code-active-view-pagination-test",
        repository: codeRepositoryRecord(`repo-${String(index).padStart(4, "0")}`, "Active Repo", projectContext),
        createdAt: updatedAt,
        updatedAt
      })));

      const originalListRepositories = persistence.code!.listRepositories.bind(persistence.code!);
      const calls: Array<{
        includeArchived?: boolean;
        limit?: number;
        cursor?: { name: string; repoId: string };
      }> = [];
      persistence.code!.listRepositories = async (namespace, limit, filters = {}) => {
        if (filters.projectId === projectContext.projectId) {
          calls.push({ includeArchived: filters.includeArchived, limit, cursor: filters.cursor });
        }
        return originalListRepositories(namespace, limit, filters);
      };

      try {
        const updated = await provider.updateRepository("repo-0500", {
          actor: "admin",
          name: "Active Repo Updated",
          projectContext
        });
        const deleted = await provider.deleteRepository("repo-0500", {
          actor: "admin",
          projectContext
        });

        assert.equal(updated.activeView.dataset.projectId, "project-active-view");
        assert.equal(updated.activeView.rowCount, 501);
        assert.equal(deleted.activeView.rowCount, 500);
        assert.deepEqual(
          calls.filter((call) => call.includeArchived).slice(0, 2).map((call) => ({
            limit: call.limit,
            cursor: call.cursor
          })),
          [
            { limit: 500, cursor: undefined },
            { limit: 500, cursor: { name: "Active Repo", repoId: "repo-0499" } }
          ]
        );
        assert.equal(calls.filter((call) => call.includeArchived).length >= 4, true);
      } finally {
        persistence.code!.listRepositories = originalListRepositories;
      }
    });
  });
});

async function withTempAppRoot(task: (appRoot: string) => Promise<void>): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "postgres-code-provider-"));
  try {
    await task(appRoot);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function testProjectContext(projectId: string): CodeProjectContext {
  return {
    projectId,
    name: projectId,
    portfolio: "Ops",
    location: `Projects / ${projectId}`,
    pathSegments: ["Projects", projectId]
  };
}

function codeProjectTestAccess() {
  return projectTestServiceAccessElevation(
    "code-provider-test",
    "synchronize test code project resource"
  );
}

function codeRepositoryRecord(
  repoId: string,
  name: string,
  projectContext = testProjectContext("project-one")
): CodeRepository {
  return {
    repoId,
    name,
    branch: "main",
    root: `postgres://test/code/repos/${repoId}`,
    managed: true,
    provider: "postgres",
    kind: "general",
    status: "active",
    languages: [],
    updatedAt: "2026-06-20T00:00:00.000Z",
    capabilities: [],
    projectId: projectContext.projectId,
    resourceId: `code:${repoId}`,
    resourceType: "code-repository",
    projectContext,
    projectBinding: {
      projectId: projectContext.projectId,
      resourceId: `code:${repoId}`,
      resourceType: "code-repository"
    }
  };
}

function createProjectResourceSyncHarness(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService
): {
  calls: {
    createResource: number;
    deleteResource: number;
    getResource: number;
    getResourceCreateOperations: number;
    getResourceUpdateOperations: number;
    listResources: number;
    searchResources: number;
    updateResource: number;
  };
  readResource(projectId: string, resourceId: string): Promise<PlatformProjectResourceRecord>;
  searchPersistedResources(options: ProjectResourceSearchOptions): Promise<Awaited<ReturnType<NonNullable<PlatformProjectService["searchResources"]>>>>;
  service: PlatformProjectService;
} {
  const calls = {
    createResource: 0,
    deleteResource: 0,
    getResource: 0,
    getResourceCreateOperations: 0,
    getResourceUpdateOperations: 0,
    listResources: 0,
    searchResources: 0,
    updateResource: 0
  };
  const base = createPlatformProjectService(appRoot, storage, persistence);
  const service = {
    ...base,
    listResources: async () => {
      calls.listResources += 1;
      throw new Error("Code repository project-resource sync must not scan project resource lists");
    },
    getResource: async (...args: Parameters<NonNullable<PlatformProjectService["getResource"]>>) => {
      calls.getResource += 1;
      return base.getResource!(...args);
    },
    searchResources: async (options: ProjectResourceSearchOptions = {}) => {
      calls.searchResources += 1;
      return base.searchResources!(options);
    },
    getResourceCreateOperations: async (
      ...args: Parameters<NonNullable<PlatformProjectService["getResourceCreateOperations"]>>
    ) => {
      calls.getResourceCreateOperations += 1;
      return base.getResourceCreateOperations!(...args);
    },
    getResourceUpdateOperations: async (
      ...args: Parameters<NonNullable<PlatformProjectService["getResourceUpdateOperations"]>>
    ) => {
      calls.getResourceUpdateOperations += 1;
      return base.getResourceUpdateOperations!(...args);
    },
    createResource: async (_projectId: string, _request: PlatformProjectResourceCreateRequest) => {
      calls.createResource += 1;
      throw new Error("Code repository project-resource sync must not commit resource creation separately");
    },
    deleteResource: async () => {
      calls.deleteResource += 1;
      throw new Error("Code repository project-resource sync must not compensate resource writes");
    },
    updateResource: async (_projectId: string, _resourceId: string, _request: PlatformProjectResourceUpdateRequest) => {
      calls.updateResource += 1;
      throw new Error("Code repository project-resource sync must not commit resource updates separately");
    }
  } as unknown as PlatformProjectService;
  return {
    calls,
    readResource: async (projectId, resourceId) => {
      const resource = await persistence.projectResources!.getResource(
        persistenceNamespace(storage.namespace),
        projectId,
        resourceId
      );
      if (!resource) throw new Error("expected persisted project resource");
      return resource;
    },
    searchPersistedResources: (options) => base.searchResources!(options),
    service
  };
}
