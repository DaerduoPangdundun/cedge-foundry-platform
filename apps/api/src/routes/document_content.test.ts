import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DocumentContentBatchResponse,
  DocumentContentExtractResponse,
  DocumentContentIndexResponse,
  DocumentContentSearchResponse
} from "#shared/content";
import type { PlatformDocumentContentService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleDocumentContentRoutes } from "./document_content.js";

type JsonObject = Record<string, unknown>;

describe("document content routes", () => {
  it("requires a verified session for reads and platform admin for extraction", async () => {
    let capturedSearchScope: unknown;
    let capturedExtractScope: unknown;
    const service = documentContentService({
      onSearchScope: (scope) => {
        capturedSearchScope = scope;
      },
      onExtractScope: (scope) => {
        capturedExtractScope = scope;
      }
    });
    await withDocumentContentApi(service, async ({ request }) => {
      const anonymousRead = await request("/api/document-content");
      assert.equal(anonymousRead.status, 401);
      assert.equal(anonymousRead.body.error, "authentication required");
    });

    await withDocumentContentApi(service, async ({ request }) => {
      const read = await request("/api/document-content/search?q=quality");
      assert.equal(read.status, 400);
      assert.equal(read.body.error, "document content access requires projectId");

      const scopedRead = await request("/api/document-content/search?q=quality&projectId=project-one");
      assert.equal(scopedRead.status, 200);
      assert.equal(scopedRead.body.kind, "document_content_search");
      assert.equal((capturedSearchScope as JsonObject).projectId, "project-one");
      assert.equal((capturedSearchScope as JsonObject).actor, "reader");

      const write = await request("/api/document-content/extract?projectId=project-one", {
        method: "POST",
        body: { limit: 1 }
      });
      assert.equal(write.status, 403);
      assert.equal(write.body.error, "document content extraction requires platform admin permission");
    }, authService("reader"), projectService("reader"));

    await withDocumentContentApi(service, async ({ request }) => {
      const read = await request("/api/document-content/search?q=quality&projectId=project-one");
      assert.equal(read.status, 200);
      assert.equal(read.body.kind, "document_content_search");

      const write = await request("/api/document-content/extract", {
        method: "POST",
        body: { limit: 1 }
      });
      assert.equal(write.status, 400);
      assert.equal(write.body.error, "document content access requires projectId");

      const scopedWrite = await request("/api/document-content/extract?projectId=project-one", {
        method: "POST",
        body: { limit: 1 }
      });
      assert.equal(scopedWrite.status, 200);
      assert.equal(scopedWrite.body.kind, "document_content_extract");
      assert.equal((capturedExtractScope as JsonObject).projectId, "project-one");
      assert.equal((capturedExtractScope as JsonObject).unrestricted, true);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]), projectService("admin"));
  });
});

async function withDocumentContentApi(
  documentContent: PlatformDocumentContentService,
  run: (context: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  auth?: PlatformAuthService,
  projects?: PlatformProjectService
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleDocumentContentRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { documentContent, auth, projects }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function documentContentService(callbacks: {
  onSearchScope?: (scope: unknown) => void;
  onExtractScope?: (scope: unknown) => void;
} = {}): PlatformDocumentContentService {
  const index = (): DocumentContentIndexResponse => ({
    ok: true,
    kind: "document_content_index",
    root: "test",
    summary: {
      totalDocuments: 0,
      documentsWithPrimaryContent: 0,
      supportedCandidates: 0,
      indexedRecords: 0,
      failedRecords: 0,
      skippedRecords: 0,
      searchableRecords: 0,
      totalTextChars: 0,
      byExtension: {},
      generatedAt: "2026-06-06T00:00:00.000Z"
    },
    records: [],
    candidates: [],
    nextActions: []
  });
  return {
    index: async () => index(),
    search: async (query, limit, scope): Promise<DocumentContentSearchResponse> => {
      callbacks.onSearchScope?.(scope);
      return {
      ok: true,
      kind: "document_content_search",
      query,
      limit,
      results: [],
      indexedRecords: 0,
      searchableRecords: 0
      };
    },
    extract: async (requested, scope): Promise<DocumentContentExtractResponse> => {
      callbacks.onExtractScope?.(scope);
      return {
      ok: true,
      kind: "document_content_extract",
      root: "test",
      requested,
      extracted: [],
      summary: index().summary,
      warnings: [],
      nextActions: []
      };
    },
    batch: async (request): Promise<DocumentContentBatchResponse> => ({
      ok: true,
      kind: "document_content_batch",
      root: "test",
      job: {
        jobId: "job-one",
        createdAt: "2026-06-06T00:00:00.000Z",
        completedAt: "2026-06-06T00:00:00.000Z",
        status: "completed",
        request,
        plan: [],
        extracted: [],
        summary: index().summary,
        warnings: []
      },
      nextActions: []
    }),
    listJobs: async () => ({
      ok: true,
      kind: "document_content_jobs",
      root: "test",
      jobs: []
    }),
    getJob: async () => null
  };
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z"
      },
      session: {
        organizationId: "platform",
        spaceId: "platform-default",
        assurance: "multi_factor"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.actor === memberUserId || options.unrestricted ? projectRecord(projectId, memberUserId) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "owner",
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
