import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryProposalCursor,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryRejectRequest,
  PlatformMemorySkillCursor,
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryIngestRequest
} from "#shared/memory";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformMemoryService
} from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { handleMemoryRoutes } from "./memory.js";

type JsonObject = Record<string, unknown>;

describe("memory routes", () => {
  it("requires platform admin for memory reads and proposal mutations", async () => {
    const proposalPageRequests: Array<{ limit: number; cursor?: PlatformMemoryProposalCursor }> = [];
    const skillPageRequests: Array<{ limit: number; cursor?: PlatformMemorySkillCursor }> = [];
    const memory = memoryService({ proposalPageRequests, skillPageRequests });
    await withMemoryApi(memory, async ({ request }) => {
      const anonymous = await request("/api/memory");
      assert.equal(anonymous.status, 401);
      assert.equal(anonymous.body.error, "authentication required");
    });

    await withMemoryApi(memory, async ({ request }) => {
      const read = await request("/api/memory/search?q=agent");
      assert.equal(read.status, 403);
      assert.equal(read.body.error, "memory search requires platform admin permission");

      const create = await request("/api/memory/proposals", {
        method: "POST",
        body: { scope: "runtime", title: "Runtime rule", content: "Use verified sessions." }
      });
      assert.equal(create.status, 403);
      assert.equal(create.body.error, "memory proposal creation requires platform admin permission");
    }, authService("reader"));

    await withMemoryApi(memory, async ({ request }) => {
      const read = await request("/api/memory/search?q=agent");
      assert.equal(read.status, 200);
      assert.equal(read.body.ok, true);

      const skills = await request("/api/memory/skills?limit=2&cursorName=runtime-cursor");
      assert.equal(skills.status, 200);
      assert.deepEqual((skills.body.page as JsonObject).nextCursor, { name: "runtime-session" });
      assert.deepEqual(skillPageRequests[0], {
        organizationId: "org-session",
        spaceId: "space-session",
        limit: 2,
        cursor: { name: "runtime-cursor" }
      });

      const proposals = await request("/api/memory/proposals?limit=2&cursorCreatedAt=2026-06-05T00%3A00%3A00.000Z&cursorProposalId=proposal-cursor");
      assert.equal(proposals.status, 200);
      assert.deepEqual((proposals.body.page as JsonObject).nextCursor, {
        createdAt: "2026-06-06T00:00:00.000Z",
        proposalId: "proposal-one"
      });
      assert.deepEqual(proposalPageRequests[0], {
        organizationId: "org-session",
        spaceId: "space-session",
        limit: 2,
        cursor: {
          createdAt: "2026-06-05T00:00:00.000Z",
          proposalId: "proposal-cursor"
        }
      });

      const create = await request("/api/memory/proposals", {
        method: "POST",
        body: { scope: "runtime", title: "Runtime rule", content: "Use verified sessions." }
      });
      assert.equal(create.status, 200);
      assert.equal((create.body.proposal as JsonObject).proposalId, "proposal-one");

      const badCursor = await request("/api/memory/proposals?cursorProposalId=proposal-one");
      assert.equal(badCursor.status, 400);
      assert.equal(badCursor.body.error, "cursorCreatedAt and cursorProposalId must be provided together");
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
      organizationId: "org-session",
      spaceId: "space-session"
    }));
  });

  it("requires project scope for long-turn memory access", async () => {
    const memory = memoryService();
    const searchRequests: NonNullable<Parameters<typeof memoryService>[0]>["longTurnSearchRequests"] = [];
    const memoryWithSearches = memoryService({ longTurnSearchRequests: searchRequests });
    const deleteRequests: NonNullable<Parameters<typeof memoryService>[0]>["longTurnDeleteRequests"] = [];
    const memoryWithDeletes = memoryService({ longTurnDeleteRequests: deleteRequests });
    await withMemoryApi(memory, async ({ request }) => {
      const missingScope = await request("/api/memory/long-turn/search?q=agent");
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "long-turn memory access requires projectId");

      const scoped = await request("/api/memory/long-turn/search?projectId=project-a&q=agent");
      assert.equal(scoped.status, 200);
      assert.equal(scoped.body.projectId, "project-a");

      const createJob = await request("/api/memory/long-turn/ingest-jobs?projectId=project-a", {
        method: "POST",
        body: {
          datasetId: "dataset-a",
          documents: [{ title: "Doc", text: "Long-turn job body." }]
        }
      });
      assert.equal(createJob.status, 202);
      assert.equal((createJob.body.job as JsonObject).status, "queued");

      const jobs = await request("/api/memory/long-turn/ingest-jobs?projectId=project-a");
      assert.equal(jobs.status, 200);
      assert.equal(Array.isArray(jobs.body.jobs), true);

      const metrics = await request("/api/memory/long-turn/ingest-jobs/metrics?projectId=project-a");
      assert.equal(metrics.status, 200);
      assert.equal(metrics.body.total, 1);

      const drain = await request("/api/memory/long-turn/ingest-jobs/drain?projectId=project-a", {
        method: "POST"
      });
      assert.equal(drain.status, 200);
      assert.equal(drain.body.processed, 1);

      const replay = await request("/api/memory/long-turn/ingest-jobs/job-one/replay?projectId=project-a", {
        method: "POST",
        body: { resetProgress: true }
      });
      assert.equal(replay.status, 200);
      assert.equal((replay.body.job as JsonObject).status, "queued");
    }, authService("project-member"), projectService());

    await withMemoryApi(memoryWithSearches, async ({ request }) => {
      const searched = await request("/api/memory/long-turn/search?projectId=project-a&resourceId=agent-one&resourceType=runtime-agent&indexId=platform_long_turn_memory&datasetId=dataset-a&collectionName=agent_ephemeral_kb&vectorNamespace=agent_ephemeral_kb&q=agent");
      assert.equal(searched.status, 200);
      assert.deepEqual(searchRequests, [{
        query: "agent",
        datasetId: "dataset-a",
        limit: 10,
        scope: {
          organizationId: "platform",
          spaceId: "platform-default",
          projectId: "project-a",
          resourceId: "agent-one",
          resourceType: "runtime-agent",
          indexId: "platform_long_turn_memory"
        },
        options: {
          collectionName: "agent_ephemeral_kb",
          vectorNamespace: "agent_ephemeral_kb"
        }
      }]);
    }, authService("project-member"), projectService({
      resources: [projectResource({
        resourceId: "agent-one",
        name: "Agent One",
        resourceType: "runtime-agent"
      })]
    }));

    await withMemoryApi(memoryWithDeletes, async ({ request }) => {
      const deleted = await request("/api/memory/long-turn/datasets/dataset-a?projectId=project-a&resourceId=agent-one&resourceType=runtime-agent&indexId=platform_long_turn_memory&vectorNamespace=agent_ephemeral_kb", {
        method: "DELETE"
      });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.kind, "long_turn_memory_delete");
      assert.equal(deleted.body.datasetId, "dataset-a");
      assert.deepEqual(deleteRequests, [{
        datasetId: "dataset-a",
        scope: {
          organizationId: "platform",
          spaceId: "platform-default",
          projectId: "project-a",
          resourceId: "agent-one",
          resourceType: "runtime-agent",
          indexId: "platform_long_turn_memory"
        },
        options: {
          vectorNamespace: "agent_ephemeral_kb"
        }
      }]);
    }, authService("project-member"), projectService({
      resources: [projectResource({
        resourceId: "agent-one",
        name: "Agent One",
        resourceType: "runtime-agent"
      })]
    }));
  });

  it("queues long-turn ingestion from selected current project files under the agent scope", async () => {
    const longTurnIngestRequests: PlatformLongTurnMemoryIngestRequest[] = [];
    const readFileIds: string[] = [];
    const agentResource = projectResource({
      resourceId: "agent-one",
      name: "Microport comparison assistant",
      resourceType: "runtime-agent",
      fileCount: 0
    });
    const uploadResource = projectResource({
      resourceId: "customs-docs",
      name: "Customs declaration package",
      resourceType: "folder",
      status: "draft",
      fileCount: 5
    });
    const declarationFile = projectFile({
      resourceId: uploadResource.resourceId,
      fileId: "declaration-a",
      fileName: "declaration-a.txt",
      mimeType: "text/plain",
      sizeBytes: 54
    });
    const wordFile = projectFile({
      resourceId: uploadResource.resourceId,
      fileId: "declaration-brief-docx",
      fileName: "declaration-brief.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      sizeBytes: 256
    });
    const slidesFile = projectFile({
      resourceId: uploadResource.resourceId,
      fileId: "declaration-review-pptx",
      fileName: "declaration-review.pptx",
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      sizeBytes: 256
    });
    const imageFile = projectFile({
      resourceId: uploadResource.resourceId,
      fileId: "scan-a",
      fileName: "scan-a.png",
      mimeType: "image/png",
      sizeBytes: 4
    });
    const workbookFile = projectFile({
      resourceId: uploadResource.resourceId,
      fileId: "declaration-review-xlsx",
      fileName: "declaration-review.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 512
    });
    const memory = memoryService({ longTurnIngestRequests });

    await withMemoryApi(memory, async ({ request }) => {
      const response = await request(
        "/api/memory/long-turn/ingest-jobs/from-project-files?projectId=project-a&resourceId=agent-one&resourceType=runtime-agent&indexId=platform_long_turn_memory",
        {
          method: "POST",
          body: {
            title: "Customs declaration knowledge",
            collectionName: "agent_project_kb",
            vectorNamespace: "agent_project_kb",
            limit: 5,
            files: [{
              resourceId: uploadResource.resourceId,
              fileId: declarationFile.fileId
            }, {
              resourceId: uploadResource.resourceId,
              fileId: wordFile.fileId
            }, {
              resourceId: uploadResource.resourceId,
              fileId: slidesFile.fileId
            }, {
              resourceId: uploadResource.resourceId,
              fileId: workbookFile.fileId
            }, {
              resourceId: uploadResource.resourceId,
              fileId: imageFile.fileId
            }],
            embed: true
          }
        }
      );
      assert.equal(response.status, 202);
      assert.equal(response.body.kind, "long_turn_memory_project_files_ingest");
      assert.equal(response.body.datasetId, "agent-one-customs-declaration-knowledge");
      assert.equal(response.body.documents, 3);
      assert.equal(response.body.skipped, 2);
      assert.equal(response.body.filesScanned, 5);
      assert.equal((response.body.job as JsonObject).resourceId, "agent-one");
      assert.equal((response.body.job as JsonObject).resourceType, "runtime-agent");
      assert.equal(longTurnIngestRequests.length, 1);
      assert.equal(longTurnIngestRequests[0].projectId, "project-a");
      assert.equal(longTurnIngestRequests[0].resourceId, "agent-one");
      assert.equal(longTurnIngestRequests[0].resourceType, "runtime-agent");
      assert.equal(longTurnIngestRequests[0].indexId, "platform_long_turn_memory");
      assert.equal(longTurnIngestRequests[0].collectionName, "agent_project_kb");
      assert.equal(longTurnIngestRequests[0].vectorNamespace, "agent_project_kb");
      assert.equal(longTurnIngestRequests[0].documents.length, 3);
      assert.match(longTurnIngestRequests[0].documents[0].text, /\[Project file extraction\]/i);
      assert.match(longTurnIngestRequests[0].documents[0].text, /format=docx/i);
      assert.match(longTurnIngestRequests[0].documents.map((document) => document.text).join("\n"), /docx customs field/i);
      assert.match(longTurnIngestRequests[0].documents.map((document) => document.text).join("\n"), /pptx customs review/i);
      assert.match(longTurnIngestRequests[0].documents.map((document) => document.text).join("\n"), /xlsx customs review/i);
      assert.doesNotMatch(longTurnIngestRequests[0].documents.map((document) => document.text).join("\n"), /customs declaration number/i);
      assert.equal(longTurnIngestRequests[0].documents[0].metadata?.resourceId, "customs-docs");
      assert.deepEqual(readFileIds.sort(), [
        wordFile.fileId,
        slidesFile.fileId,
        workbookFile.fileId
      ].sort());
    }, authService("project-member"), projectService({
      resources: [agentResource, uploadResource],
      filesByResource: new Map([[uploadResource.resourceId, [declarationFile, wordFile, slidesFile, workbookFile, imageFile]]]),
      readFileIds,
      fileContents: new Map([
        [wordFile.fileId, minimalZipBuffer({
          "word/document.xml": Buffer.from([
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
            "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">",
            "<w:body><w:p><w:r><w:t>DOCX customs field: exporter and invoice total.</w:t></w:r></w:p></w:body>",
            "</w:document>"
          ].join(""), "utf8")
        })],
        [slidesFile.fileId, minimalZipBuffer({
          "ppt/slides/slide1.xml": Buffer.from([
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
            "<p:sld xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\">",
            "<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>PPTX customs review: quantity mismatch.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>",
            "</p:sld>"
          ].join(""), "utf8")
        })],
        [workbookFile.fileId, minimalZipBuffer({
          "xl/workbook.xml": Buffer.from("<workbook xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Review\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>", "utf8"),
          "xl/_rels/workbook.xml.rels": Buffer.from("<Relationships><Relationship Id=\"rId1\" Type=\"worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>", "utf8"),
          "xl/sharedStrings.xml": Buffer.from("<sst><si><t>XLSX customs review</t></si><si><t>invoice total confirmed</t></si></sst>", "utf8"),
          "xl/worksheets/sheet1.xml": Buffer.from("<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\" t=\"s\"><v>1</v></c></row></sheetData></worksheet>", "utf8")
        })]
      ])
    }));
  });

  it("fails closed when project file ingestion pagination stops advancing", async () => {
    const agent = projectResource({
      resourceId: "agent-one",
      resourceType: "runtime-agent",
      fileCount: 0
    });
    const folder = projectResource({ resourceId: "folder-one", resourceType: "folder", fileCount: 1 });
    const stalledResources = projectService({ resources: [agent] });
    let resourcePageCalls = 0;
    stalledResources.listResources = async () => {
      resourcePageCalls += 1;
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-06T00:00:00.000Z",
        total: 0,
        items: [],
        page: { limit: 100, nextCursor: "stalled-resource-cursor" }
      };
    };
    await withMemoryApi(memoryService(), async ({ request }) => {
      const response = await request(
        "/api/memory/long-turn/ingest-jobs/from-project-files?projectId=project-a&resourceId=agent-one&resourceType=runtime-agent&indexId=platform_long_turn_memory",
        { method: "POST", body: { limit: 5 } }
      );
      assert.equal(response.status, 500);
      assert.equal(resourcePageCalls, 2);
    }, authService("project-member"), stalledResources);

    const stalledFiles = projectService({ resources: [agent, folder] });
    let filePageCalls = 0;
    stalledFiles.listResourceFiles = async () => {
      filePageCalls += 1;
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-06-06T00:00:00.000Z",
    total: 0,
    items: [],
    page: { limit: 500, nextCursor: "stalled-file-cursor" }
};
    };
    await withMemoryApi(memoryService(), async ({ request }) => {
      const response = await request(
        "/api/memory/long-turn/ingest-jobs/from-project-files?projectId=project-a&resourceId=agent-one&resourceType=runtime-agent&indexId=platform_long_turn_memory",
        { method: "POST", body: { limit: 5, resourceIds: ["folder-one"] } }
      );
      assert.equal(response.status, 500);
      assert.equal(filePageCalls, 2);
    }, authService("project-member"), stalledFiles);
  });

  it("serves long-turn source media only from allowed local evidence folders", async () => {
    const mediaBytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const mediaUri = "movie/howtoaddlongturnmemory_frame_sheets/group_000.jpg";
    await withMemoryApi(memoryService({
      readLongTurnSourceMedia: async (sourceUri, scope) => {
        assert.equal(scope.projectId, "project-a");
        if (sourceUri === mediaUri) {
          return { ok: true, contentType: "image/jpeg", body: mediaBytes };
        }
        return { ok: false, status: 403 };
      }
    }), async ({ rawRequest }) => {
      const media = await rawRequest("/api/memory/long-turn/source-media?projectId=project-a&sourceUri=movie%2Fhowtoaddlongturnmemory_frame_sheets%2Fgroup_000.jpg");
      assert.equal(media.status, 200);
      assert.equal(media.contentType, "image/jpeg");
      assert.deepEqual(media.body, mediaBytes);

      const traversal = await rawRequest("/api/memory/long-turn/source-media?projectId=project-a&sourceUri=..%2Fpackage.json");
      assert.equal(traversal.status, 403);
    }, authService("project-member"), projectService());
  });
});

async function withMemoryApi(
  memory: PlatformMemoryService,
  run: (context: {
    request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }>;
    rawRequest: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: Buffer; contentType: string | null }>;
  }) => Promise<void>,
  auth?: PlatformAuthService,
  projects?: PlatformProjectService
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleMemoryRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { memory, auth, projects }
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
      },
      rawRequest: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: Buffer.from(await response.arrayBuffer()),
          contentType: response.headers.get("content-type")
        };
      }
    });
  } finally {
    await close(server);
  }
}

function memoryService(options: {
  readLongTurnSourceMedia?: NonNullable<PlatformMemoryService["readLongTurnSourceMedia"]>;
  longTurnIngestRequests?: PlatformLongTurnMemoryIngestRequest[];
  longTurnDeleteRequests?: Array<{
    datasetId: string;
    scope: PlatformLongTurnMemoryAccessScope;
    options: Parameters<PlatformMemoryService["deleteLongTurnDataset"]>[2];
  }>;
  longTurnSearchRequests?: Array<{
    query: string;
    datasetId: string | undefined;
    limit: number | undefined;
    scope: PlatformLongTurnMemoryAccessScope;
    options: Parameters<PlatformMemoryService["searchLongTurn"]>[4];
  }>;
  proposalPageRequests?: Array<{ limit: number; cursor?: PlatformMemoryProposalCursor } & PlatformTenantScope>;
  skillPageRequests?: Array<{ limit: number; cursor?: PlatformMemorySkillCursor } & PlatformTenantScope>;
} = {}): PlatformMemoryService {
  const proposal = proposalRecord();
  return {
    snapshot: async () => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      store: {
        version: "platform-memory-v1",
        updatedAt: "2026-06-06T00:00:00.000Z",
        frozenSnapshotCharLimit: 1000,
        maxEntries: 100,
        entries: []
      },
      frozenSnapshot: "",
      proposals: { draft: 0, approved: 0, rejected: 0 },
      skills: []
    }),
    search: async (query) => ({
      ok: true,
      query,
      results: []
    }),
    ingestLongTurn: async (request) => ({
      ok: true,
      datasetId: request.datasetId ?? "longturn-test",
      documents: request.documents.length,
      chunks: request.documents.length,
      embedded: 0,
      failedEmbeddings: 0,
      chunksPreview: []
    }),
    startLongTurnIngestJob: async (request) => {
      options.longTurnIngestRequests?.push(request);
      return {
        ok: true,
        job: {
          jobId: "job-one",
          datasetId: request.datasetId ?? "longturn-test",
          organizationId: request.organizationId ?? "platform",
          spaceId: request.spaceId ?? "platform-default",
          projectId: request.projectId ?? "project-a",
          ...(request.resourceId ? { resourceId: request.resourceId } : {}),
          ...(request.resourceType ? { resourceType: request.resourceType } : {}),
          ...(request.indexId ? { indexId: request.indexId } : {}),
          status: "queued",
          createdAt: "2026-06-06T00:00:00.000Z",
          updatedAt: "2026-06-06T00:00:00.000Z",
          requestedDocuments: request.documents.length,
          completedDocuments: 0,
          chunks: 0,
          embedded: 0,
          failedEmbeddings: 0
        }
      };
    },
    listLongTurnIngestJobs: async (scope) => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      jobs: [{
        jobId: "job-one",
        datasetId: "longturn-test",
        ...scope,
        status: "queued",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z",
        requestedDocuments: 1,
        completedDocuments: 0,
        chunks: 0,
        embedded: 0,
        failedEmbeddings: 0
      }]
    }),
    getLongTurnIngestJob: async (jobId, scope) => ({
      ok: true,
      job: {
        jobId,
        datasetId: "longturn-test",
        ...scope,
        status: "queued",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z",
        requestedDocuments: 1,
        completedDocuments: 0,
        chunks: 0,
        embedded: 0,
        failedEmbeddings: 0
      }
    }),
    getLongTurnIngestJobMetrics: async () => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      total: 1,
      byStatus: {
        queued: 1,
        running: 0,
        completed: 0,
        failed: 0
      },
      queued: 1,
      running: 0,
      staleRunning: 0,
      failed: 0,
      completed: 0,
      requestedDocuments: 1,
      completedDocuments: 0,
      chunks: 0,
      embedded: 0,
      failedEmbeddings: 0,
      vectorStoreFailures: 0,
      oldestQueuedAt: "2026-06-06T00:00:00.000Z",
      latestUpdatedAt: "2026-06-06T00:00:00.000Z"
    }),
    replayLongTurnIngestJob: async (jobId, request, scope) => ({
      ok: true,
      job: {
        jobId,
        datasetId: "longturn-test",
        ...scope,
        status: "queued",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:02.000Z",
        requestedDocuments: 1,
        completedDocuments: request.resetProgress ? 0 : 1,
        chunks: request.resetProgress ? 0 : 1,
        embedded: request.resetProgress ? 0 : 1,
        failedEmbeddings: 0
      }
    }),
    runLongTurnIngestJobs: async (scope) => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      processed: 1,
      completed: 1,
      failed: 0,
      jobs: [{
        jobId: "job-one",
        datasetId: "longturn-test",
        ...scope,
        status: "completed",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:01.000Z",
        startedAt: "2026-06-06T00:00:00.500Z",
        finishedAt: "2026-06-06T00:00:01.000Z",
        requestedDocuments: 1,
        completedDocuments: 1,
        chunks: 1,
        embedded: 1,
        failedEmbeddings: 0
      }]
    }),
    listLongTurn: async () => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      datasets: []
    }),
    readLongTurnDataset: async (datasetId, scope) => ({
      ok: true,
      datasetId,
      ...scope,
      chunks: []
    }),
    deleteLongTurnDataset: async (datasetId, scope, requestOptions) => {
      options.longTurnDeleteRequests?.push({ datasetId, scope, options: requestOptions });
      return {
        ok: true,
        kind: "long_turn_memory_delete",
        datasetId,
        entriesDeleted: 2,
        chunksDeleted: 2,
        vectorStore: {
          status: "deleted",
          collectionName: "platform_long_turn_memory",
          deleted: 2
        }
      };
    },
    searchLongTurn: async (query, datasetId, limit, scope, requestOptions) => {
      options.longTurnSearchRequests?.push({ query, datasetId, limit, scope, options: requestOptions });
      return {
        ok: true,
        query,
        ...(datasetId ? { datasetId } : {}),
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        ...(scope.indexId ? { indexId: scope.indexId } : {}),
        retrieval: "keyword",
        results: []
      };
    },
    ...(options.readLongTurnSourceMedia ? { readLongTurnSourceMedia: options.readLongTurnSourceMedia } : {}),
    listSkills: async () => [],
    listSkillsPage: async (request) => {
      const skill = {
        name: "runtime-session",
        title: "Runtime Session",
        summary: "Test skill",
        tags: [],
        path: "memory/test",
        bytes: 0,
        updatedAt: "2026-06-06T00:00:00.000Z"
      };
      options.skillPageRequests?.push(request);
      return {
        items: [skill],
        page: { limit: request.limit, nextCursor: { name: skill.name } }
      };
    },
    getSkill: async (name) => ({
      name,
      title: name,
      summary: "Test skill",
      tags: [],
      path: "memory/test",
      bytes: 0,
      updatedAt: "2026-06-06T00:00:00.000Z",
      content: ""
    }),
    listProposals: async () => [proposal],
    listProposalsPage: async (request) => {
      options.proposalPageRequests?.push(request);
      return {
        items: [proposal],
        page: {
          limit: request.limit,
          nextCursor: {
            createdAt: proposal.createdAt,
            proposalId: proposal.proposalId
          }
        }
      };
    },
    createProposal: async (_request: PlatformMemoryProposalRequest) => ({
      proposal,
      audit: { written: false }
    }),
    getProposal: async () => proposal,
    approveProposal: async (_proposalId: string, _request: PlatformMemoryApprovalRequest) => ({
      proposal: { ...proposal, status: "approved" },
      memory: {
        memoryId: "memory-one",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z",
        status: "active",
        scope: "runtime",
        title: "Runtime rule",
        content: "Use verified sessions.",
        tags: [],
        confidence: "operator_approved",
        source: { type: "operator" }
      },
      audit: { written: false }
    }),
    rejectProposal: async (_proposalId: string, _request: PlatformMemoryRejectRequest) => ({
      proposal: { ...proposal, status: "rejected" },
      audit: { written: false }
    })
  };
}

function proposalRecord(): PlatformMemoryProposalRecord {
  return {
    proposalId: "proposal-one",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z",
    status: "draft",
    proposedEntry: {
      scope: "runtime",
      title: "Runtime rule",
      content: "Use verified sessions.",
      tags: [],
      source: { type: "operator" }
    },
    rationale: "test",
    approvalRequired: true
  };
}

function authService(
  userId: string,
  permissions: string[] = [],
  activeSession?: { organizationId: string; spaceId: string }
): PlatformAuthService {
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
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      session: {
        organizationId: activeSession?.organizationId ?? "platform",
        spaceId: activeSession?.spaceId ?? "platform-default",
        assurance: "multi_factor"
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(options: {
  resources?: PlatformProjectResourceRecord[];
  filesByResource?: Map<string, PlatformProjectResourceFileRecord[]>;
  fileContents?: Map<string, Buffer>;
  readFileIds?: string[];
} = {}): PlatformProjectService {
  const resources = options.resources ?? [];
  return {
    getProject: async (projectId: string) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: {
        projectId,
        name: projectId,
        portfolio: "Test",
        role: "member",
        status: "active",
        icon: "folder-open",
        members: [{
          principalId: "project-member",
          displayName: "Project Member",
          role: "member",
          addedBy: "owner",
          addedAt: "2026-06-06T00:00:00.000Z"
        }],
        tags: [],
        createdAt: "2026-06-06T00:00:00.000Z",
        createdBy: "owner",
        updatedAt: "2026-06-06T00:00:00.000Z",
        updatedBy: "owner"
      }
    }),
    getResource: async (_projectId: string, resourceId: string) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-06T00:00:00.000Z",
      resource: resources.find((resource) => resource.resourceId === resourceId)
    }),
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-06T00:00:00.000Z",
      total: resources.length,
      items: resources,
      page: { limit: 100, nextCursor: null }}),
    listProjects: async () => ({ ok: true, projects: [] }),
    createProject: async () => ({ ok: true, project: undefined as never }),
    updateProjectMember: async () => ({ ok: true, project: undefined as never }),
    removeProjectMember: async () => ({ ok: true, project: undefined as never }),
    listProjectMembers: async () => ({ ok: true, members: [] }),
    listResourceTypes: async () => ({ ok: true, resourceTypes: [] }),
    createResource: async () => ({ ok: true, resource: undefined as never }),
    updateResource: async () => ({ ok: true, resource: undefined as never }),
    archiveResource: async () => ({ ok: true, resource: undefined as never }),
    listResourceFiles: async (_projectId: string, resourceId: string) => {
      const files = options.filesByResource?.get(resourceId) ?? [];
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-06-06T00:00:00.000Z",
    total: files.length,
    items: files,
    page: { limit: 500, nextCursor: null }
};
    },
    readResourceFile: async (_projectId: string, resourceId: string, fileId: string) => {
      options.readFileIds?.push(fileId);
      const file = options.filesByResource?.get(resourceId)?.find((candidate) => candidate.fileId === fileId);
      return {
        file: file ?? undefined as never,
        content: options.fileContents?.get(fileId) ?? Buffer.alloc(0)
      };
    }
  } as unknown as PlatformProjectService;
}

function projectResource(patch: Partial<PlatformProjectResourceRecord>): PlatformProjectResourceRecord {
  return {
    projectId: "project-a",
    resourceId: "resource-one",
    name: "Resource One",
    kind: "file",
    resourceType: "folder",
    status: "active",
    icon: "folder-open",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "project-member",
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: "project-member",
    tags: [],
    ...patch
  };
}

function projectFile(patch: Partial<PlatformProjectResourceFileRecord>): PlatformProjectResourceFileRecord {
  return {
    projectId: "project-a",
    resourceId: "resource-one",
    fileId: "file-one",
    fileName: "file-one.txt",
    mimeType: "text/plain",
    sizeBytes: 10,
    sha256: "sha-one",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "project-member",
    ...patch
  };
}

function minimalZipBuffer(entries: Record<string, Buffer>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const records = Object.entries(entries);
  for (const [name, content] of records) {
    const nameBytes = Buffer.from(name, "utf8");
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(0, 10);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBytes, content);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(0, 12);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + content.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(records.length, 8);
  end.writeUInt16LE(records.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
