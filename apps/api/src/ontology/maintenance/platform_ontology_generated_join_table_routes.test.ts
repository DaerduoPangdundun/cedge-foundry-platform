import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createControlPanelService } from "../../control_panel/control_panel.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PROJECT_CREATE,
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import { handleProjectRoutes } from "../../routes/projects.js";

type JsonObject = Record<string, unknown>;

describe("generated join table routes", () => {
  it("keeps paged candidate mutations inactive until Control Panel approval and atomic activation", async () => {
    await withGeneratedJoinTableApi(async (request, approve) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Generated Join Maintenance" }
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const project = created.body.project as { projectId: string };
      const resourceResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          resourceId: "asset-work-order-join",
          name: "Asset work order relationships",
          kind: "file",
          resourceType: "upload-files",
          metadata: {
            generatedJoinTable: {
              version: 1,
              linkId: "asset-work-order",
              dataSourceId: `dataset:${project.projectId}:asset-work-order-join`,
              columns: ["asset_id", "work_order_id"]
            }
          }
        }
      });
      assert.equal(resourceResponse.status, 201);
      const resource = resourceResponse.body.resource as PlatformProjectResourceRecord;
      const endpoint = `/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/generated-join-table`;

      const empty = await request(endpoint);
      assert.equal(empty.status, 200);
      assert.equal((empty.body.quality as JsonObject).status, "empty");

      const candidateResponse = await request(`${endpoint}/candidates`, {
        method: "POST",
        body: { baseRevision: 0 }
      });
      assert.equal(candidateResponse.status, 201, JSON.stringify(candidateResponse.body));
      const draftCandidate = candidateResponse.body.candidate as JsonObject;
      const candidateId = String(draftCandidate.candidateId);
      assert.equal(draftCandidate.activationStatus, "draft");

      const invalid = await request(`${endpoint}/candidates/${candidateId}/mutations`, {
        method: "POST",
        body: {
          expectedMutationCount: 0,
          mutations: [
            { operation: "upsert", fromValue: "A-1", toValue: "WO-1" },
            { operation: "delete", fromValue: "A-1", toValue: "WO-1" }
          ]
        }
      });
      assert.equal(invalid.status, 400);
      assert.match(String(invalid.body.error), /duplicate/i);

      const missingReference = await request(`${endpoint}/candidates/${candidateId}/mutations`, {
        method: "POST",
        body: {
          expectedMutationCount: 0,
          mutations: [{ operation: "upsert", fromValue: "A-missing", toValue: "WO-1" }]
        }
      });
      assert.equal(missingReference.status, 400);
      assert.match(String(missingReference.body.error), /A-missing/);

      const appended = await request(`${endpoint}/candidates/${candidateId}/mutations`, {
        method: "POST",
        body: {
          expectedMutationCount: 0,
          mutations: [
            { operation: "upsert", fromValue: "A-1", toValue: "WO-1" },
            { operation: "upsert", fromValue: "A-2", toValue: "WO-2" }
          ]
        }
      });
      assert.equal(appended.status, 200, JSON.stringify(appended.body));
      assert.equal((appended.body.candidate as JsonObject).mutationCount, 2);

      const sealed = await request(`${endpoint}/candidates/${candidateId}/seal`, {
        method: "POST",
        body: { expectedMutationCount: 2 }
      });
      assert.equal(sealed.status, 201, JSON.stringify(sealed.body));
      const candidate = sealed.body.candidate as JsonObject;
      const approvalId = String(candidate.approvalId);
      assert.equal(candidate.activationStatus, "awaiting_review");

      const activeBeforeApproval = await request(endpoint);
      assert.deepEqual(activeBeforeApproval.body.rows, []);

      const pendingActivation = await request(`${endpoint}/candidates/${approvalId}/activate`, {
        method: "POST",
        body: {}
      });
      assert.equal(pendingActivation.status, 409);

      await approve(approvalId);
      const activated = await request(`${endpoint}/candidates/${approvalId}/activate`, {
        method: "POST",
        body: {}
      });
      assert.equal(activated.status, 200, JSON.stringify(activated.body));
      assert.equal((activated.body.candidate as JsonObject).activationStatus, "activated");
      assert.deepEqual((activated.body.maintenance as JsonObject).rows, [
        { asset_id: "A-1", work_order_id: "WO-1" },
        { asset_id: "A-2", work_order_id: "WO-2" }
      ]);

      const evidence = await request(
        `${endpoint}/candidates/${approvalId}/evidence`
      );
      assert.equal(evidence.status, 200, JSON.stringify(evidence.body));
      assert.equal(evidence.body.status, "verified");
      assert.equal(evidence.body.current, true);
      assert.equal(
        (evidence.body.checks as JsonObject[]).every((check) => check.status === "passed"),
        true
      );

      const listed = await request(`${endpoint}/candidates`);
      assert.equal(listed.status, 200);
      assert.equal(((listed.body.candidates as JsonObject[])[0]?.activationStatus), "activated");
    });
  });
});

async function withGeneratedJoinTableApi(
  run: (
    request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{
      status: number;
      body: JsonObject;
    }>,
    approve: (approvalId: string) => Promise<void>
  ) => Promise<void>
) {
  const appRoot = await mkdtemp(join(tmpdir(), "generated-join-routes-"));
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "object-index.replace",
    namespace: "generated-join-routes-test",
    organizationId: "default",
    spaceId: "default",
    indexedAt: "2026-07-28T00:00:00.000Z",
    providers: [],
    objects: [],
    links: [],
    snapshot: {
      snapshotId: "generated-join-routes-base",
      indexedAt: "2026-07-28T00:00:00.000Z",
      totalObjects: 0,
      totalLinks: 0,
      objectTypes: {}
    }
  }]);
  const service = createPlatformProjectService(
    appRoot,
    { namespace: "generated-join-routes-test" },
    persistence
  );
  const controlPanel = createControlPanelService({ persistence });
  const server = createServer((request, response) => {
    void handleProjectRoutes(
      request,
      response,
      new URL(request.url ?? "/", "http://127.0.0.1"),
      {
        projects: service,
        controlPanel,
        auth: generatedJoinTableTestAuth(),
        ontology: generatedJoinTableTestOntology(),
        objects: generatedJoinTableTestObjects(),
        persistence,
        objectIndexNamespace: "generated-join-routes-test"
      }
    );
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    const tenantControlPanel = controlPanel.forTenant({
      organizationId: "default",
      spaceId: "default"
    });
    await run(async (path, options = {}) => {
      const hasBody = options.body !== undefined;
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: options.method ?? "GET",
        headers: hasBody ? { "Content-Type": "application/json" } : undefined,
        body: hasBody ? JSON.stringify(options.body) : undefined
      });
      return {
        status: response.status,
        body: await response.json() as JsonObject
      };
    }, async (approvalId) => {
      await tenantControlPanel.decideApproval(approvalId, "approved", {
        actor: "reviewer"
      });
    });
  } finally {
    await close(server);
    await rm(appRoot, { recursive: true, force: true });
  }
}

function generatedJoinTableTestOntology(): PlatformOntologyService {
  return {
    registry: (scope) => {
      const projectId = scope?.projectId ?? "";
      return {
        objectTypes: [
          { id: "Asset", primaryKey: "assetId" },
          { id: "WorkOrder", primaryKey: "workOrderId" }
        ],
        links: [{
          id: "asset-work-order",
          implemented: true,
          joinMethod: "dataset",
          from: "Asset",
          to: "WorkOrder",
          datasetJoin: {
            dataSourceId: `dataset:${projectId}:asset-work-order-join`,
            fromColumn: "asset_id",
            toColumn: "work_order_id",
            fromProperty: "assetId",
            toProperty: "workOrderId",
            generatedResource: {
              projectId,
              resourceId: "asset-work-order-join",
              resourceName: "Asset work order relationships"
            }
          }
        }]
      } as never;
    }
  };
}

function generatedJoinTableTestObjects(): PlatformObjectService {
  const objectIds = new Set(["A-1", "A-2", "A-3", "WO-1", "WO-2", "WO-3"]);
  const query: PlatformObjectService["query"] = async (request) => ({
    storage: { readSurface: { source: "object_index_projection" } },
    items: (
      request.filterExpression?.kind === "object_ids"
        ? request.filterExpression.objectIds
        : []
    )
      .filter((objectId) => objectIds.has(objectId))
      .map((objectId) => ({ objectId })),
    page: { limit: request.limit ?? 100, nextCursor: null }
  }) as never;
  return {
    query
  } as unknown as PlatformObjectService;
}

function generatedJoinTableTestAuth(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      kind: "platform_auth_session",
      authenticated: true,
      session: {
        organizationId: "default",
        spaceId: "default",
        assurance: "phishing_resistant"
      },
      user: {
        userId: "modeler",
        username: "modeler",
        displayName: "Modeler",
        status: "active",
        organizationId: "default",
        defaultSpaceId: "default",
        roles: [],
        groups: [],
        permissions: [PLATFORM_PERMISSION_PROJECT_CREATE, PLATFORM_PERMISSION_PROJECT_MANAGE],
        createdAt: "2026-07-28T00:00:00.000Z",
        updatedAt: "2026-07-28T00:00:00.000Z"
      },
      principal: {
        id: "modeler",
        displayName: "Modeler",
        roles: [],
        groups: [],
        permissions: [PLATFORM_PERMISSION_PROJECT_CREATE, PLATFORM_PERMISSION_PROJECT_MANAGE],
        source: "verified_session"
      }
    })
  } as unknown as PlatformAuthService;
}

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
}

async function close(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
