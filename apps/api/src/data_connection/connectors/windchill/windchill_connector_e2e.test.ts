import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DataConnectionSyncArtifact
} from "#shared/data-connection";
import type { PlatformAuthService } from "../../../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../../../platform/projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticObjectService } from "../../../platform/objects/platform_object_service.js";
import type { DataConnectionConnectorAdapter, DataConnectionConnectorCatalog } from "../adapter.js";
import { createDataConnectionServiceFromConnectors } from "../service.js";
import { materializeWindchillObjectsFromSyncSnapshots, windchillArtifactObjectProviderRegistry } from "./artifact_projection/windchill_connector_artifact_objects.js";
import { handleDataConnectionRoutes } from "../../../routes/data_connection.js";
import { handleObjectRoutes } from "../../../routes/objects.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

describe("Windchill connector route integration", () => {
  it("runs a connector-backed sync and serves persisted Windchill artifacts through /api/objects", async () => {
    const dataConnection = createDataConnectionServiceFromConnectors({
      appRoot: "unused",
      persistence: createMemoryPlatformPersistence(),
      adapters: [windchillRouteAdapter()],
      loadedConfig: {
        root: "test",
        path: "test",
        configured: true,
        config: {
          mode: "configured_overlay",
          governance: {
            credentialStorage: "test",
            writebackPolicy: "read-only",
            audit: []
          }
        },
        errors: [],
        warnings: []
      }
    });
    const objects = createStaticObjectService(
      async (access) => materializeWindchillObjectsFromSyncSnapshots(
        (await dataConnection.listSyncSnapshots!(50, {
          ...(access?.projectId ? { projectId: access.projectId } : {}),
          ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
          ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
          ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access?.spaceId ? { spaceId: access.spaceId } : {}),
          ...(access?.principal?.id ? { actor: access.principal.id } : {}),
          ...(access?.principal?.groups ? { actorGroups: access.principal.groups } : {}),
          sourceAccessMode: "read"
        })).items
      ),
      windchillArtifactObjectProviderRegistry()
    );

    await withApi(async (request) => {
      const run = await request("/api/data-connection/syncs/run?projectId=project-one", {
        method: "POST",
        body: {
          syncIds: ["sync-windchill-documents-content"],
          dryRun: true
        }
      });
      assert.equal(run.status, 200, JSON.stringify(run.body));
      assert.equal(run.body.kind, "data_connection_sync_run");
      assert.equal((run.body.summary as JsonObject).completed, 1, JSON.stringify(run.body));

      const objectQuery = await request("/api/objects?projectId=project-one&objectTypeId=WindchillDocument&q=CREO&limit=5");
      assert.equal(objectQuery.status, 200);
      assert.equal(objectQuery.body.kind, "object_query");
      assert.deepEqual(objectIds(objectQuery.body), ["0000000085"]);
      assert.equal(((objectQuery.body.items as JsonObject[])[0]?.properties as JsonObject).documentType, "General");

      const cadRecord = await request("/api/objects/WindchillCadDocument/ECAD-CONTENT-DEFINITION_TEMPLATE?projectId=project-one");
      assert.equal(cadRecord.status, 200);
      assert.equal(((cadRecord.body.record as JsonObject).properties as JsonObject).cadType, "ECAD Definition");

      const changeQuery = await request("/api/objects?projectId=project-one&objectTypeId=WindchillChangeItem&q=WCAI&limit=5");
      assert.equal(changeQuery.status, 200);
      assert.equal(changeQuery.body.kind, "object_query");
      assert.deepEqual(objectIds(changeQuery.body), ["CR-WCAI-001"]);
      assert.equal(((changeQuery.body.items as JsonObject[])[0]?.properties as JsonObject).priority, "High");

      const changeRecord = await request("/api/objects/WindchillChangeItem/CR-WCAI-001?projectId=project-one");
      assert.equal(changeRecord.status, 200);
      assert.equal(((changeRecord.body.record as JsonObject).properties as JsonObject).affectedCount, 2);

      const providers = await request("/api/objects/providers?projectId=project-one");
      assert.equal(providers.status, 200);
      assert.equal(providerIds(providers.body).includes("data-connection.windchill.artifact.WindchillDocument"), true);
      assert.equal(providerIds(providers.body).includes("data-connection.windchill.artifact.WindchillChangeItem"), true);
    }, {
      dataConnection,
      objects,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

function windchillRouteAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: {
      id: "platform.windchill",
      sourceTypeId: "windchill-wrs",
      name: "PTC Windchill WRS/OData",
      vendor: "PTC",
      family: "PLM and manufacturing",
      protocol: "REST/OData",
      version: "test",
      status: "beta",
      capabilities: ["run_sync"],
      operations: ["runSync"],
      auth: { mode: "platform_secret", secretRefRequired: true, fields: [] },
      runtime: {
        placement: "api_adapter",
        adapterId: "platform.windchill",
        serviceName: "windchill-connector-service"
      },
      tags: ["windchill"],
      governance: {
        dataClassification: ["engineering"],
        networkPolicy: "test",
        writebackPolicy: "read-only",
        auditEvents: ["connector.runSync"]
      }
    },
    catalog: (): DataConnectionConnectorCatalog => ({
      sourceTypes: [{
        id: "windchill-wrs",
        name: "PTC Windchill WRS/OData",
        family: "PLM and manufacturing",
        protocol: "REST/OData",
        status: "beta",
        description: "Windchill",
        icon: "windchill",
        capabilities: [],
        workerSupport: ["local_runtime"],
        setupRequirements: []
      }],
      sources: [{
        id: "source-windchill-wrs-core",
        name: "Windchill WRS/OData",
        kind: "windchill-wrs",
        status: "ready",
        runtime: "external_http",
        system: "windchill",
        description: "Windchill",
        owner: "engineering",
        authMode: "basic",
        ontologyDataSources: ["ontology/windchill"],
        capabilities: [],
        syncIds: ["sync-windchill-documents-content"],
        agentIds: [],
        webhookIds: [],
        projectBindings: [{ projectId: "project-one", origin: "configured_source" }],
        security: {
          policyId: "policy:windchill-route-e2e-reviewed",
          markings: ["engineering", "windchill:source-acl-parity-reviewed"],
          read: { actors: ["member_user"], groups: [] }
        },
        health: { configured: true, diagnostics: [] }
      }],
      syncs: [{
        id: "sync-windchill-documents-content",
        sourceId: "source-windchill-wrs-core",
        name: "Windchill documents and content readiness",
        mode: "manual",
        status: "ready",
        target: "Windchill documents",
        description: "Documents",
        schedule: "manual",
        tools: ["windchill.documents"],
        blockers: []
      }],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: []
      }
    }),
    sync: {
      run: (request) => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "runSync",
      diagnostics: [{
        severity: "warning",
        code: "windchill.wrs_endpoint_not_found",
        message: "Windchill WRS returned HTTP 404 for DocMgmt/DocumentContents/$count.",
        target: "DocMgmt/DocumentContents"
      }],
      runs: [{
        runId: "windchill-route-run",
        projectId: request.projectId,
        syncId: "sync-windchill-documents-content",
        syncName: "Windchill documents and content readiness",
        sourceId: "source-windchill-wrs-core",
        sourceName: "Windchill WRS/OData",
        status: "completed",
        mode: "manual",
        target: "Windchill documents",
        dryRun: request.dryRun ?? true,
        rows: 1878,
        startedAt: "2026-06-13T00:00:00.000Z",
        finishedAt: "2026-06-13T00:00:01.000Z",
        detail: "Completed with DocumentContents unavailable.",
        blockers: [],
        toolNames: ["windchill.documents"],
        artifacts: [documentArtifact(), cadArtifact(), changeArtifact()]
      }]
      })
    }
  };
}

function documentArtifact(): DataConnectionSyncArtifact {
  return sampleArtifact("documents", "entityset:DocMgmt/Documents", [
    "Object ID",
    "Number",
    "Name",
    "State",
    "Version",
    "Document Type",
    "Folder",
    "Life Cycle",
    "Modified At",
    "Raw Type"
  ], [[
    "OR:wt.doc.WTDocument:100956",
    "0000000085",
    "WCAI-CREO-SW-MICRO - sw_micro_",
    "In Work",
    "A.1",
    "General",
    "/WCAI Creo Native Engineering",
    "Basic",
    "2026-05-02T22:21:10+08:00",
    "#PTC.DocMgmt.General"
  ]]);
}

function cadArtifact(): DataConnectionSyncArtifact {
  return sampleArtifact("cad", "entityset:CADDocumentMgmt/CADDocuments", [
    "Object ID",
    "Number",
    "Name",
    "State",
    "Version",
    "CAD Type",
    "Authoring Application",
    "File Name",
    "Related Part",
    "Modified At",
    "Raw Type"
  ], [[
    "OR:wt.epm.EPMDocument:56811",
    "ECAD-CONTENT-DEFINITION_TEMPLATE",
    "ECAD - Content Definition",
    "In Work",
    "A.1",
    "ECAD Definition",
    "ECAD Neutral",
    "ECAD - Content Definition",
    "",
    "2018-12-15T12:41:04+08:00",
    "#PTC.CADDocumentMgmt.ECADDefinition"
  ]]);
}

function changeArtifact(): DataConnectionSyncArtifact {
  return sampleArtifact("change", "entityset:ChangeMgmt/ChangeRequests", [
    "Object ID",
    "Number",
    "Name",
    "State",
    "Version",
    "Category",
    "Priority",
    "Need Date",
    "Affected Count",
    "Resulting Count",
    "Modified At",
    "Raw Type"
  ], [[
    "OR:wt.change2.WTChangeRequest2:9001",
    "CR-WCAI-001",
    "WCAI sample change",
    "Open",
    "A.1",
    "Problem",
    "High",
    "2026-06-30T00:00:00+08:00",
    "2",
    "1",
    "2026-06-13T00:00:00+08:00",
    "#PTC.ChangeMgmt.ChangeRequest"
  ]]);
}

function sampleArtifact(
  id: string,
  entityRef: string,
  fieldNames: string[],
  rows: string[][]
): DataConnectionSyncArtifact {
  return {
    artifactId: `artifact-${id}`,
    kind: "sample_table",
    name: id,
    entityRef,
    fields: fieldNames.map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows,
    rowCount: rows.length,
    truncated: false,
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}

async function withApi(
  run: (request: (path: string, options?: { method?: string; body?: unknown }) => Promise<ApiResponse>) => Promise<void>,
  services: {
    dataConnection: ReturnType<typeof createDataConnectionServiceFromConnectors>;
    objects: ReturnType<typeof createStaticObjectService>;
    auth: PlatformAuthService;
    projects: PlatformProjectService;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const dataConnectionHandled = await handleDataConnectionRoutes(request, response, url, {
        dataConnection: services.dataConnection,
        auth: services.auth,
        projects: services.projects
      });
      if (dataConnectionHandled) return;
      const objectHandled = await handleObjectRoutes(request, response, url, {
        objects: services.objects,
        auth: services.auth,
        projects: services.projects
      });
      if (objectHandled) return;
      response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "not found" }));
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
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
    });
  } finally {
    await close(server);
  }
}

function authService(userId: string): PlatformAuthService {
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
        permissions: [],
        createdAt: "2026-06-13T00:00:00.000Z",
        updatedAt: "2026-06-13T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      auth: { ok: true },
      session: {
        sessionId: `session-${userId}`,
        userId,
        organizationId: "platform",
        spaceId: "platform-default",
        issuedAt: "2026-06-13T00:00:00.000Z",
        expiresAt: "2026-06-13T01:00:00.000Z",
        lastSeenAt: "2026-06-13T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor"
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-13T00:00:00.000Z",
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
      generatedAt: "2026-06-13T00:00:00.000Z",
      total: 0,
      items: [],
      page: { limit: 100, nextCursor: null }}),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-13T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-13T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-13T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function objectIds(body: JsonObject): string[] {
  const records = body.items as Array<{ objectId: string }>;
  return records.map((record) => record.objectId);
}

function providerIds(body: JsonObject): string[] {
  const providers = body.providers as Array<{ id: string }>;
  return providers.map((provider) => provider.id);
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
