import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  CodeBranchDeleteRequest,
  CodeFile,
  CodeFileSaveRequest,
  CodeBuildRecord,
  CodeBuildExecuteRequest,
  CodeChangeSummary,
  CodeProjectContext,
  CodeProposalCreateRequest,
  CodeProposalRecord,
  CodeRepository,
  CodeRepositoryCreateRequest,
  CodeRepositoryCreateResult,
  CodeRepositoryUpdateRequest,
  CodeRepositoryTemplate
} from "#shared/code";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleCodeRoutes } from "./code.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("code routes", () => {
  it("enforces project membership before scoped Code reads and writes", async () => {
    const viewerCode = testCodeService();
    await withCodeApi(viewerCode.service, async ({ request }) => {
      const repos = await request("/api/code/repos?projectId=project-one&projectName=Project%20One");
      assert.equal(repos.status, 200);
      assert.deepEqual(viewerCode.listRepositoryProjectContext, projectContext());

      const blockedCreate = await request("/api/code/repos?projectId=project-one&projectName=Project%20One", {
        method: "POST",
        body: {
          name: "Runtime config",
          actor: "body-spoof"
        } satisfies CodeRepositoryCreateRequest
      });
      assert.equal(blockedCreate.status, 403);
      assert.equal(blockedCreate.body.error, "code project write access is forbidden");
      assert.equal(viewerCode.createRepositoryRequest, undefined);
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const memberCode = testCodeService();
    await withCodeApi(memberCode.service, async ({ request }) => {
      const created = await request("/api/code/repos?projectId=project-one&projectName=Project%20One", {
        method: "POST",
        body: {
          name: "Runtime config",
          actor: "body-spoof"
        } satisfies CodeRepositoryCreateRequest
      });
      assert.equal(created.status, 201);
      assert.equal((created.body.repo as JsonObject).repoId, "runtime-config");
      assert.equal(memberCode.createRepositoryRequest?.actor, "member_user");
      assert.deepEqual(memberCode.createRepositoryRequest?.projectContext, projectContext());
      assert.equal((memberCode.createRepositoryRequest as JsonObject | undefined)?.projectBinding, undefined);
      assert.equal((memberCode.createRepositoryRequest as JsonObject | undefined)?.resourceId, undefined);

      const saved = await request("/api/code/repos/runtime-config/file?projectId=project-one&projectName=Project%20One", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1",
          actor: "body-spoof"
        } satisfies CodeFileSaveRequest
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.ok, true);
      assert.equal(memberCode.savedFileRequest?.actor, "member_user");

      const proposals = await request("/api/code/repos/runtime-config/proposals?projectId=project-one&projectName=Project%20One");
      assert.equal(proposals.status, 200);
      assert.equal((proposals.body.proposals as unknown[]).length, 1);

      const commented = await request("/api/code/repos/runtime-config/proposals/proposal-one/comments?projectId=project-one", {
        method: "POST",
        body: { body: "Please verify the transform.", actor: "body-spoof" }
      });
      assert.equal(commented.status, 201);
      assert.equal(((commented.body.proposal as JsonObject).comments as JsonObject[])[0]?.createdBy, "member_user");

      const approved = await request("/api/code/repos/runtime-config/proposals/proposal-one/reviews?projectId=project-one", {
        method: "POST",
        body: { state: "approved", actor: "body-spoof", actorGroups: ["group-spoof"] }
      });
      assert.equal(approved.status, 201);
      assert.deepEqual(
        ((approved.body.proposal as JsonObject).reviews as JsonObject[])[0]?.reviewerGroups,
        ["group-verified"]
      );

      const merged = await request("/api/code/repos/runtime-config/proposals/proposal-one/merge?projectId=project-one", {
        method: "POST",
        body: { mode: "squash", actor: "body-spoof" }
      });
      assert.equal(merged.status, 200);
      assert.equal((merged.body.proposal as JsonObject).status, "merged");
    }, {
      auth: authService("member_user", [], ["group-verified"]),
      projects: projectService("member", "member_user")
    });
  });

  it("strips client-supplied repository project bindings after project access is checked", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const created = await request("/api/code/repos?projectId=project-one&projectName=Project%20One", {
        method: "POST",
        body: {
          name: "Runtime config",
          projectBinding: {
            projectId: "project-two",
            resourceId: "repo-two",
            resourceType: "code-repository"
          },
          resourceId: "repo-two",
          resourceType: "code-repository",
          actor: "body-spoof"
        } as CodeRepositoryCreateRequest
      });

      assert.equal(created.status, 201);
      assert.equal(code.createRepositoryRequest?.actor, "member_user");
      assert.deepEqual(code.createRepositoryRequest?.projectContext, projectContext());
      assert.equal((code.createRepositoryRequest as JsonObject | undefined)?.projectBinding, undefined);
      assert.equal((code.createRepositoryRequest as JsonObject | undefined)?.resourceId, undefined);
      assert.equal((code.createRepositoryRequest as JsonObject | undefined)?.resourceType, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("allows only owners to configure verified project reviewers", async () => {
    const ownerCode = testCodeService();
    const settings = {
      defaultBranch: "main",
      mergeModes: ["squash"] as const,
      protectedBranches: [{
        branch: "main",
        requireSuccessfulChecks: true,
        requireApproval: true,
        requireNoRejections: true,
        requiredReviewers: [{ principalId: "owner_user", principalType: "user" as const }]
      }]
    };
    await withCodeApi(ownerCode.service, async ({ request }) => {
      const updated = await request("/api/code/repos/runtime-config?projectId=project-one", {
        method: "PATCH",
        body: { settings }
      });
      assert.equal(updated.status, 200);
      assert.deepEqual(ownerCode.updateRepositoryRequest?.settings, settings);

      const nonMemberReviewer = await request("/api/code/repos/runtime-config?projectId=project-one", {
        method: "PATCH",
        body: {
          settings: {
            ...settings,
            protectedBranches: [{
              ...settings.protectedBranches[0],
              requiredReviewers: [{ principalId: "outsider_user", principalType: "user" }]
            }]
          }
        }
      });
      assert.equal(nonMemberReviewer.status, 409);
      assert.equal(
        nonMemberReviewer.body.error,
        "required reviewer does not have write access to this project: outsider_user"
      );
    }, {
      auth: authService("owner_user"),
      projects: projectService("owner", "owner_user")
    });

    const memberCode = testCodeService();
    await withCodeApi(memberCode.service, async ({ request }) => {
      const denied = await request("/api/code/repos/runtime-config?projectId=project-one", {
        method: "PATCH",
        body: { settings }
      });
      assert.equal(denied.status, 403);
      assert.equal(denied.body.error, "only repository owners can change repository settings");
      assert.equal(memberCode.updateRepositoryRequest, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("creates pull requests only between verified repository branches", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const created = await request("/api/code/repos/runtime-config/proposals?projectId=project-one&projectName=Project%20One", {
        method: "POST",
        body: {
          sourceBranch: "feature/review",
          targetBranch: "main",
          title: "Review runtime changes",
          actor: "body-spoof"
        } satisfies CodeProposalCreateRequest
      });

      assert.equal(created.status, 201);
      assert.equal((created.body.proposal as JsonObject).branch, "feature/review");
      assert.equal((created.body.proposal as JsonObject).targetBranch, "main");
      assert.equal(code.proposalCreateRequest?.actor, "member_user");
      assert.equal(code.proposalCreateRequest?.sourceBranch, "feature/review");
      assert.equal(code.proposalCreateRequest?.targetBranch, "main");

      const missingSource = await request("/api/code/repos/runtime-config/proposals?projectId=project-one", {
        method: "POST",
        body: {
          sourceBranch: "feature/missing",
          targetBranch: "main"
        } satisfies CodeProposalCreateRequest
      });
      assert.equal(missingSource.status, 404);
      assert.equal(missingSource.body.error, "pull request source branch not found: feature/missing");

      const deleted = await request("/api/code/repos/runtime-config/branches?projectId=project-one", {
        method: "DELETE",
        body: {
          name: "feature/review",
          actor: "body-spoof"
        } satisfies CodeBranchDeleteRequest
      });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.branch, "feature/review");
      assert.equal(code.branchDeleteRequest?.actor, "member_user");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires a verified session before exposing Code workspace metadata", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const workspace = await request("/api/code/workspaces");
      assert.equal(workspace.status, 401);
      assert.equal(workspace.body.error, "authentication required");

      const templates = await request("/api/code/repository-templates");
      assert.equal(templates.status, 401);
      assert.equal(templates.body.error, "authentication required");
    });
  });

  it("rejects scoped Code access for non-members", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/repos?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "code project access is forbidden");
      assert.equal(code.listRepositoryProjectContext, undefined);
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("requires project scope for Code reads when auth is configured", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/repos");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "code read access requires projectId");
      assert.equal(code.listRepositoryProjectContext, undefined);

      const nameOnly = await request("/api/code/repos?projectName=Project%20One");
      assert.equal(nameOnly.status, 400);
      assert.equal(nameOnly.body.error, "code read access requires projectId");
      assert.equal(code.listRepositoryProjectContext, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for Code writes when auth is configured", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/repos/runtime-config/file", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1"
        } satisfies CodeFileSaveRequest
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "code write access requires projectId");
      assert.equal(code.savedFileRequest, undefined);

      const createWithNameOnly = await request("/api/code/repos", {
        method: "POST",
        body: {
          name: "Runtime config"
        }
      });
      assert.equal(createWithNameOnly.status, 400);
      assert.equal(createWithNameOnly.body.error, "code write access requires projectId");
      assert.equal(code.createRepositoryRequest, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("verifies repository project visibility before repo-scoped Code operations", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/repos/other-repo/file?projectId=project-one&projectName=Project%20One", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1"
        } satisfies CodeFileSaveRequest
      });

      assert.equal(response.status, 404);
      assert.equal(response.body.error, "code repository not found in requested project scope");
      assert.equal(code.savedFileRequest, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires platform admin before exposing global Code build history", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      let response = await request("/api/code/builds");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "code global build access requires platform admin permission");

      response = await request("/api/code/builds/build-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "code global build access requires platform admin permission");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });

    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/builds");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.builds, []);
    }, {
      auth: authService("admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      projects: projectService("member", "admin_user")
    });
  });

  it("requires platform admin and forwards verified identity for artifact execution", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/builds/build-one/execute", {
        method: "POST",
        body: { entrypoint: "main.js", input: { value: 2 } }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "code artifact execution requires platform admin permission");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });

    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/builds/build-one/execute", {
        method: "POST",
        body: { entrypoint: "main.js", input: { value: 2 } }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.status, "succeeded");
      assert.equal(code.executionActor, "admin_user");
      assert.deepEqual(code.executionOptions, {
        expectedArtifactSha256: "a".repeat(64),
        functionRuntime: {
          isolation: "container",
          runtimeKind: "typescript_v2",
          deployment: "serverless",
          memoryMb: 512,
          snapshotMode: "default"
        }
      });
    }, {
      auth: authService("admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      projects: projectService("member", "admin_user")
    });
  });

  it("runs Checks before Commit and blocks a failed Function unit test", async () => {
    const code = testCodeService();
    code.service.builds.runChecks = async () => ({
      build: buildRecord() as unknown as CodeBuildRecord,
      checks: [{
        checkId: "function-unit-tests",
        name: "Function unit tests",
        status: "failed",
        category: "test",
        description: "1 failed",
        target: "functions",
        updatedAt: "2026-06-05T00:00:00.000Z",
        diagnostics: [{ severity: "error", message: "expected 42" }]
      }]
    });
    code.service.repositories.createCommit = async () => {
      throw new Error("commit must not run after failed tests");
    };
    await withCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/code/repos/runtime-config/commits?projectId=project-one", {
        method: "POST",
        body: { message: "Should be blocked" }
      });
      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /Function unit tests/);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("keeps repository Build, Check, and Debug lifecycles inside project scope", async () => {
    const code = testCodeService();
    await withCodeApi(code.service, async ({ request }) => {
      let response = await request("/api/code/repos/runtime-config/builds?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 201);

      response = await request("/api/code/repos/runtime-config/checks?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 201);

      response = await request("/api/code/repos/runtime-config/debug-sessions?projectId=project-one", {
        method: "POST",
        body: { mode: "function", entrypoint: "main.js", breakpoints: [] }
      });
      assert.equal(response.status, 201);

      response = await request("/api/code/debug-sessions/session-one?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.sessionId, "session-one");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

function testCodeService(): {
  service: PlatformCodeService;
  listRepositoryProjectContext?: CodeProjectContext;
  createRepositoryRequest?: CodeRepositoryCreateRequest;
  savedFileRequest?: CodeFileSaveRequest;
  proposalCreateRequest?: CodeProposalCreateRequest;
  branchDeleteRequest?: CodeBranchDeleteRequest;
  updateRepositoryRequest?: CodeRepositoryUpdateRequest;
  executionActor?: string;
  executionOptions?: unknown;
} {
  const state: {
    listRepositoryProjectContext?: CodeProjectContext;
    createRepositoryRequest?: CodeRepositoryCreateRequest;
    savedFileRequest?: CodeFileSaveRequest;
    proposalCreateRequest?: CodeProposalCreateRequest;
    branchDeleteRequest?: CodeBranchDeleteRequest;
    updateRepositoryRequest?: CodeRepositoryUpdateRequest;
    executionActor?: string;
    executionOptions?: unknown;
  } = {};
  const file: CodeFile = {
    repoId: "runtime-config",
    path: "pipeline.sql",
    language: "sql",
    content: "select 1",
    size: 8,
    modifiedAt: "2026-06-05T00:00:00.000Z"
  };
  let proposal = proposalRecord();
  const repositories = {
    kind: "postgres",
    getWorkspace: async () => ({
      ok: true,
      kind: "code_workspace",
      generatedAt: "2026-06-05T00:00:00.000Z",
      root: "",
      defaultRepoId: "runtime-config",
      capabilities: [],
      nextActions: []
    }),
    listRepositoryTemplates: async () => [repositoryTemplate()],
    listRepositories: async (projectContext?: CodeProjectContext) => {
      state.listRepositoryProjectContext = projectContext;
      return [repository(projectContext)];
    },
    createRepository: async (request: CodeRepositoryCreateRequest): Promise<CodeRepositoryCreateResult> => {
      state.createRepositoryRequest = request;
      return {
        ok: true,
        repo: repository(request.projectContext),
        template: repositoryTemplate(),
        createdAt: "2026-06-05T00:00:00.000Z",
        writeProjection: datasetKernelWriteProjection(),
        publishReceipt: datasetKernelPublishReceipt(),
        activeView: datasetKernelActiveView()
      };
    },
    updateRepository: async (_repoId: string, request: CodeRepositoryUpdateRequest) => {
      state.updateRepositoryRequest = request;
      return {
        ok: true as const,
        repo: {
          ...repository(request.projectContext),
          ...(request.name ? { name: request.name } : {}),
          ...(request.description !== undefined ? { description: request.description } : {}),
          ...(request.settings ? { settings: request.settings } : {})
        },
        updatedAt: "2026-06-05T00:00:00.000Z",
        writeProjection: datasetKernelWriteProjection(),
        publishReceipt: datasetKernelPublishReceipt(),
        activeView: datasetKernelActiveView()
      };
    },
    getRepository: async (repoId: string, projectContext?: CodeProjectContext) => {
      if (repoId !== "runtime-config") {
        const error = new Error("code repository not found in requested project scope") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return repository(projectContext);
    },
    getTree: async () => ({ repoId: "runtime-config", path: "", root: { name: "", path: "", kind: "directory", modifiedAt: "2026-06-05T00:00:00.000Z" } }),
    readFile: async () => file,
    saveFile: async (_repoId: string, request: CodeFileSaveRequest) => {
      state.savedFileRequest = request;
      return { ok: true, file, savedAt: "2026-06-05T00:00:00.000Z" };
    },
    discardFile: async () => ({ ok: true, repoId: "runtime-config", path: "pipeline.sql", deleted: false, discardedAt: "2026-06-05T00:00:00.000Z", changes: changeSummary() }),
    renameFile: async () => ({ ok: true, repoId: "runtime-config", path: "pipeline.sql", newPath: "renamed.sql", renamedAt: "2026-06-05T00:00:00.000Z", file, changes: changeSummary() }),
    deleteFile: async () => ({ ok: true, repoId: "runtime-config", path: "pipeline.sql", deletedAt: "2026-06-05T00:00:00.000Z", changes: changeSummary() }),
    searchFiles: async () => ({ repoId: "runtime-config", query: "", limit: 50, generatedAt: "2026-06-05T00:00:00.000Z", files: [], truncated: false }),
    listBranches: async () => [
      branch("main", true),
      branch("feature/review", false)
    ],
    createBranch: async () => ({ ok: true, branch: branch(), branches: [branch()] }),
    deleteBranch: async (_repoId: string, request: CodeBranchDeleteRequest) => {
      state.branchDeleteRequest = request;
      return {
        ok: true as const,
        repoId: "runtime-config",
        branch: request.name ?? "",
        deletedAt: "2026-06-05T00:00:00.000Z",
        branches: [branch()]
      };
    },
    checkoutBranch: async () => ({ ok: true, branch: branch(), branches: [branch()] }),
    compareBranches: async (_repoId: string, base: string, head: string) => ({
      repoId: "runtime-config",
      base,
      head,
      generatedAt: "2026-06-05T00:00:00.000Z",
      ahead: 1,
      behind: 0,
      files: [{ path: "pipeline.sql", status: "modified" as const, language: "sql" }],
      commits: [],
      diff: "diff --foundry a/pipeline.sql b/pipeline.sql\n-old\n+new"
    }),
    mergeBranch: async () => ({
      ok: true,
      repoId: "runtime-config",
      source: proposal.branch,
      target: proposal.targetBranch,
      dryRun: false,
      merged: true,
      fastForward: true,
      generatedAt: "2026-06-05T00:00:00.001Z",
      branches: [branch()],
      changes: changeSummary()
    }),
    getChanges: async () => changeSummary(),
    getDiff: async () => ({ repoId: "runtime-config", branch: "main", generatedAt: "2026-06-05T00:00:00.000Z", diff: "" }),
    listCommits: async () => [],
    createCommit: async () => ({ ok: true, commit: { hash: "hash", shortHash: "hash", authorName: "member_user", authorEmail: "member_user@example.test", committedAt: "2026-06-05T00:00:00.000Z", message: "Commit" }, changes: changeSummary() })
  };
  return {
    get listRepositoryProjectContext() {
      return state.listRepositoryProjectContext;
    },
    get createRepositoryRequest() {
      return state.createRepositoryRequest;
    },
    get savedFileRequest() {
      return state.savedFileRequest;
    },
    get proposalCreateRequest() {
      return state.proposalCreateRequest;
    },
    get branchDeleteRequest() {
      return state.branchDeleteRequest;
    },
    get updateRepositoryRequest() {
      return state.updateRepositoryRequest;
    },
    get executionActor() {
      return state.executionActor;
    },
    get executionOptions() {
      return state.executionOptions;
    },
    service: {
      repositories,
      builds: {
        listBuilds: async () => [],
        getBuild: async () => buildRecord(),
        createBuild: async () => ({ build: buildRecord() }),
        executeBuild: async (_buildId: string, _request: CodeBuildExecuteRequest, actor: string, options?: unknown) => {
          state.executionActor = actor;
          state.executionOptions = options;
          return {
            ok: true,
            buildId: "build-one",
            artifactSha256: "a".repeat(64),
            entrypoint: "main.js",
            runtime: "node",
            status: "succeeded",
            startedAt: "2026-06-05T00:00:00.000Z",
            completedAt: "2026-06-05T00:00:00.001Z",
            durationMs: 1,
            output: { value: 4 },
            logs: []
          };
        },
        listChecks: async () => [],
        runChecks: async () => ({ build: buildRecord(), checks: [] }),
        startDebugSession: async () => ({ sessionId: "session-one", status: "paused" }),
        getDebugSession: () => ({ sessionId: "session-one", status: "paused" }),
        commandDebugSession: async () => ({ sessionId: "session-one", status: "paused" }),
        evaluateDebugSession: async () => ({ sessionId: "session-one", value: 4 }),
        previewTypescriptV2Migration: async () => ({ repoId: "runtime-config", status: "ready" }),
        getLineage: async () => ({ repoId: "runtime-config", nodes: [], edges: [], diagnostics: [] }),
        preview: async () => ({ ok: true, repoId: "runtime-config", dataset: "default", source: "mock_preview", columns: [], rows: [] }),
        createProposal: async (_repoId: string, request: CodeProposalCreateRequest) => {
          state.proposalCreateRequest = request;
          proposal = {
            ...proposal,
            branch: request.sourceBranch ?? proposal.branch,
            targetBranch: request.targetBranch ?? proposal.targetBranch,
            createdBy: request.actor ?? proposal.createdBy
          };
          return { proposal };
        },
        listProposals: async () => [proposal],
        getProposal: async () => proposal,
        commentOnProposal: async (_repoId: string, _proposalId: string, request: { body?: string; actor?: string }) => {
          proposal = {
            ...proposal,
            comments: [...proposal.comments, {
              commentId: "comment-one",
              body: request.body ?? "",
              createdAt: "2026-06-05T00:00:00.000Z",
              createdBy: request.actor ?? ""
            }]
          };
          return { proposal };
        },
        reviewProposal: async (
          _repoId: string,
          _proposalId: string,
          request: { state?: "approved" | "rejected"; actor?: string; actorGroups?: string[] }
        ) => {
          proposal = {
            ...proposal,
            reviews: [{
              reviewId: "review-one",
              state: request.state ?? "approved",
              createdAt: "2026-06-05T00:00:00.000Z",
              createdBy: request.actor ?? "",
              reviewerGroups: request.actorGroups
            }]
          };
          return { proposal };
        },
        assertProposalMergeAllowed: () => undefined,
        completeProposalMerge: async () => {
          proposal = {
            ...proposal,
            status: "merged",
            mergedAt: "2026-06-05T00:00:00.001Z",
            mergedBy: "member_user",
            mergeMode: "squash"
          };
          return {
            proposal,
            merge: {
              ok: true,
              repoId: "runtime-config",
              source: "main",
              target: "main",
              dryRun: false,
              merged: true,
              fastForward: true,
              generatedAt: "2026-06-05T00:00:00.001Z",
              branches: [branch()],
              changes: changeSummary()
            }
          };
        }
      },
      foundry: {}
    } as unknown as PlatformCodeService
  };
}

async function withCodeApi(
  code: PlatformCodeService,
  callback: (client: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: { auth?: PlatformAuthService; projects?: PlatformProjectService } = {}
): Promise<void> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const handled = await handleCodeRoutes(request, response, url, {
      code,
      auth: options.auth,
      projects: options.projects
    });
    if (!handled) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address() as AddressInfo;
    await callback({
      request: (path, options = {}) => requestJson(address.port, path, options)
    });
  } finally {
    await closeServer(server);
  }
}

async function requestJson(port: number, path: string, options: ApiRequestOptions): Promise<ApiResponse> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const body = await response.json() as JsonObject;
  return { status: response.status, body };
}

function projectContext(): CodeProjectContext {
  return {
    projectId: "project-one",
    name: "Project One",
    portfolio: "Runtime Workspace",
    location: "/Runtime Workspace/Project One",
    pathSegments: ["Runtime Workspace", "Project One"]
  };
}

function repository(projectContext?: CodeProjectContext): CodeRepository {
  return {
    repoId: "runtime-config",
    name: "Runtime config",
    branch: "main",
    root: "",
    managed: true,
    provider: "postgres",
    status: "active",
    languages: ["sql"],
    updatedAt: "2026-06-05T00:00:00.000Z",
    capabilities: [],
    settings: {
      defaultBranch: "main",
      mergeModes: ["squash", "merge", "fast-forward"],
      protectedBranches: [{
        branch: "main",
        requireSuccessfulChecks: true,
        requireApproval: true,
        requireNoRejections: true
      }]
    },
    ...(projectContext ? { projectContext, projectId: projectContext.projectId } : {})
  };
}

function repositoryTemplate(): CodeRepositoryTemplate {
  return {
    templateId: "blank",
    kind: "general",
    name: "Blank",
    description: "Blank repository",
    defaultName: "Runtime config",
    languages: ["sql"],
    capabilities: [],
    tags: []
  };
}

function changeSummary(): CodeChangeSummary {
  return {
    repoId: "runtime-config",
    branch: "main",
    dirty: false,
    generatedAt: "2026-06-05T00:00:00.000Z",
    files: [],
    summary: {
      changedFiles: 0
    }
  };
}

function branch(name = "main", current = name === "main") {
  return {
    name,
    current,
    protected: name === "main",
    ahead: 0,
    behind: 0,
    description: name === "main" ? "Main" : "Review branch"
  };
}

function datasetKernelActiveView(): CodeRepositoryCreateResult["activeView"] {
  return {
    dataset: { datasetId: "code-repositories", projectId: "project-one", resourceType: "code-repository" },
    viewId: "code-repositories:active-view:project-one",
    transactionId: "code-repository:create:runtime-config",
    transactionCommittedAt: "2026-06-05T00:00:00.000Z",
    rowCount: 1,
    contentDigest: "code-repositories:test",
    schemaDigest: "code-repositories:test-schema",
    generatedAt: "2026-06-05T00:00:00.000Z"
  } as CodeRepositoryCreateResult["activeView"];
}

function datasetKernelPublishReceipt(): CodeRepositoryCreateResult["publishReceipt"] {
  return {
    provider: "code_repository",
    status: "published",
    publishedAt: "2026-06-05T00:00:00.000Z",
    activeView: datasetKernelActiveView()
  } as unknown as CodeRepositoryCreateResult["publishReceipt"];
}

function datasetKernelWriteProjection(): CodeRepositoryCreateResult["writeProjection"] {
  return {
    generatedAt: "2026-06-05T00:00:00.000Z",
    activeView: datasetKernelActiveView(),
    transactions: [],
    rowEvents: [],
    lineage: {
      upstream: [],
      downstream: [{ datasetId: "code-repositories", projectId: "project-one", resourceType: "code-repository" }],
      evidence: ["code-repository:runtime-config"]
    },
    projectionPlan: {
      provider: "code_repository",
      status: "ready",
      blockers: [],
      commitContract: {
        provider: "code_repository",
        dataset: { datasetId: "code-repositories", projectId: "project-one", resourceType: "code-repository" },
        transactionId: "code-repository:create:runtime-config",
        decision: "commit",
        blockers: [],
        primitiveTableIds: [],
        requiredPrimitives: [],
        rowEventCount: 0,
        activeView: { viewId: "code-repositories:active-view:project-one", transactionId: "code-repository:create:runtime-config" },
        lineage: { upstreamCount: 0, downstreamCount: 1 }
      }
    }
  } as unknown as CodeRepositoryCreateResult["writeProjection"];
}

function buildRecord() {
  return {
    buildId: "build-one",
    repoId: "runtime-config",
    branch: "feature/review",
    status: "succeeded",
    requestedAt: "2026-06-05T00:00:00.000Z",
    completedAt: "2026-06-05T00:00:00.000Z",
    requestedBy: "member_user",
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
      repoId: "runtime-config",
      nodes: [],
      edges: [],
      diagnostics: []
    },
    artifact: {
      sha256: "a".repeat(64),
      languages: ["typescript"],
      entrypoints: ["main.js"]
    } as CodeBuildRecord["artifact"],
    logs: []
  };
}

function proposalRecord(): CodeProposalRecord {
  return {
    proposalId: "proposal-one",
    repoId: "runtime-config",
    branch: "main",
    targetBranch: "main",
    title: "Proposal",
    description: "",
    status: "open",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "member_user",
    changeSummary: changeSummary(),
    checks: [],
    comments: [],
    reviews: []
  };
}

function authService(userId: string, permissions: string[] = [], groups: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: "org-code-routes-test",
        defaultSpaceId: "space-code-routes-test",
        roles: [],
        groups,
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups,
        permissions,
        source: "verified_session"
      },
      session: {
        sessionId: `session-${userId}`,
        userId,
        issuedAt: "2026-06-05T00:00:00.000Z",
        expiresAt: "2026-06-05T01:00:00.000Z",
        lastSeenAt: "2026-06-05T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor"
      },
      auth: {
        ok: true
      }
    }),
    resolveProjectPrincipal: async (principalId: string) => ({
      principalId,
      principalType: principalId.startsWith("group-") ? "group" : "user",
      displayName: principalId,
      status: "active"
    })
  } as unknown as PlatformAuthService;
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: 0,
      items: [],
      page: { limit: 100, nextCursor: null }}),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
