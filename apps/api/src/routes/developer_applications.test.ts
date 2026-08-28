import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DeveloperApplicationRecord,
  OsdkGenerationRecord,
  OsdkVersionRecord
} from "#shared/developer-applications";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleDeveloperApplicationRoutes } from "./developer_applications.js";

interface ApiResult {
  status: number;
  headers: Headers;
  body: unknown;
}

describe("developer application routes", () => {
  it("exposes the authenticated create, generation, version, and artifact lifecycle", async () => {
    const fixture = routeFixture();
    await withDeveloperApplicationApi(fixture.service, async (request) => {
      const created = await request("/api/developer-applications", {
        method: "POST",
        body: { projectId: "project-coffee", displayName: "Coffee" }
      });
      assert.equal(created.status, 201);
      assert.equal((created.body as { application?: { applicationId?: string } }).application?.applicationId, fixture.application.applicationId);

      const selected = await request(`/api/developer-applications/${fixture.application.applicationId}/resources?projectId=project-coffee`, {
        method: "PUT",
        body: {
          expectedRevision: 1,
          resources: { objectTypeIds: ["delivery-log"], platformOperations: ["objects.query", "objects.read"] }
        }
      });
      assert.equal(selected.status, 200);

      const generated = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-generations?projectId=project-coffee`, {
        method: "POST",
        body: { semver: "0.1.0", expectedApplicationRevision: 2, idempotencyKey: "coffee-sdk-0001" }
      });
      assert.equal(generated.status, 202);
      assert.equal((generated.body as { generation?: { generationId?: string } }).generation?.generationId, fixture.generation.generationId);

      const generation = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-generations/${fixture.generation.generationId}?projectId=project-coffee`);
      assert.equal(generation.status, 200);

      const version = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-versions/0.1.0?projectId=project-coffee`);
      assert.equal(version.status, 200);

      const token = await request(`/api/developer-applications/${fixture.application.applicationId}/tokens?projectId=project-coffee`, {
        method: "POST",
        body: { semver: "0.1.0", ttlSeconds: 300 }
      });
      assert.equal(token.status, 201);
      assert.equal((token.body as { token?: { requiresPlatformIdentity?: boolean } }).token?.requiresPlatformIdentity, true);

      const longLivedToken = await request(`/api/developer-applications/${fixture.application.applicationId}/long-lived-tokens?projectId=project-coffee`, {
        method: "POST",
        body: { displayName: "CLI", expiresInDays: 90 }
      });
      assert.equal(longLivedToken.status, 201);
      assert.equal((longLivedToken.body as { credential?: { applicationToken?: string } }).credential?.applicationToken, "falt1.credential");
      const longLivedTokens = await request(`/api/developer-applications/${fixture.application.applicationId}/long-lived-tokens?projectId=project-coffee`);
      assert.equal((longLivedTokens.body as { total?: number }).total, 1);
      const revokedLongLivedToken = await request(`/api/developer-applications/${fixture.application.applicationId}/long-lived-tokens/token-cli?projectId=project-coffee`, { method: "DELETE" });
      assert.equal((revokedLongLivedToken.body as { token?: { status?: string } }).token?.status, "revoked");

      const authorizationClient = await request(
        `/api/developer-applications/${fixture.application.applicationId}/authorization-clients?projectId=project-coffee`,
        { method: "POST", body: { displayName: "Coffee browser" } }
      );
      assert.equal(authorizationClient.status, 201);
      assert.equal(
        (authorizationClient.body as { credential?: { client?: { clientType?: string }; clientSecret?: string } }).credential?.client?.clientType,
        "public"
      );
      assert.equal(
        (authorizationClient.body as { credential?: { clientSecret?: string } }).credential?.clientSecret,
        undefined
      );

      const marketplacePackage = await request(
        `/api/developer-applications/${fixture.application.applicationId}/marketplace-package?projectId=project-coffee`
      );
      assert.equal(marketplacePackage.status, 200);
      assert.equal((marketplacePackage.body as { schemaVersion?: number }).schemaVersion, 1);

      const marketplaceInstall = await request("/api/developer-applications/marketplace/install", {
        method: "POST",
        body: {
          projectId: "project-coffee",
          installationId: "installation-coffee",
          package: marketplacePackage.body
        }
      });
      assert.equal(marketplaceInstall.status, 201);
      assert.equal((marketplaceInstall.body as { kind?: string }).kind, "developer_application_marketplace_installation");

      const artifact = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-versions/0.1.0/artifact?projectId=project-coffee`);
      assert.equal(artifact.status, 200);
      assert.deepEqual(artifact.body, fixture.artifact);
      assert.equal(artifact.headers.get("content-type"), "application/gzip");
      assert.equal(artifact.headers.get("x-content-type-options"), "nosniff");
      assert.equal(artifact.headers.get("x-foundry-artifact-sha256"), fixture.version.artifact.sha256);
      assert.match(artifact.headers.get("content-disposition") ?? "", /^attachment;/);

      const javaArtifact = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-versions/0.1.0/artifacts/java?projectId=project-coffee`);
      assert.equal(javaArtifact.status, 200);

      const missing = await request(`/api/developer-applications/${fixture.application.applicationId}/sdk-generations/missing?projectId=project-coffee`);
      assert.equal(missing.status, 404);
      assert.equal((missing.body as { error?: string }).error, "OSDK generation not found");

      assert.equal(fixture.contextProjectIds.every((projectId) => projectId === "project-coffee"), true);
    });
  });

  it("requires both a verified identity and explicit project scope", async () => {
    const fixture = routeFixture();
    await withDeveloperApplicationApi(fixture.service, async (request) => {
      const missingProject = await request(`/api/developer-applications/${fixture.application.applicationId}`);
      assert.equal(missingProject.status, 400);
      assert.equal((missingProject.body as { error?: string }).error, "projectId is required");
    });

    await withDeveloperApplicationApi(fixture.service, async (request) => {
      const unauthenticated = await request("/api/developer-applications?projectId=project-coffee");
      assert.equal(unauthenticated.status, 401);
      assert.equal((unauthenticated.body as { error?: string }).error, "authentication required");
    }, { auth: undefined });
  });
});

function routeFixture(): {
  application: DeveloperApplicationRecord;
  artifact: Buffer;
  contextProjectIds: Array<string | undefined>;
  generation: OsdkGenerationRecord;
  service: DeveloperApplicationService;
  version: OsdkVersionRecord;
} {
  const artifact = Buffer.from([0x1f, 0x8b, 0x08, 0x00]);
  const sha256 = createHash("sha256").update(artifact).digest("hex");
  const application = {
    applicationId: "developer-app-coffee",
    projectId: "project-coffee",
    slug: "coffee",
    displayName: "Coffee",
    description: "",
    applicationType: "client",
    status: "active",
    revision: 2,
    resourceSelection: {
      scope: "project",
      objectTypeIds: ["delivery-log"],
      interfaceTypeIds: [],
      linkTypeIds: [],
      actionTypeIds: [],
      logicFunctionIds: [],
      platformOperations: ["objects.query", "objects.read"]
    },
    authorizationProfile: { mode: "user_delegated", restrictionMode: "restricted", redirectUris: [], corsOrigins: [] },
    latestReadySdkVersion: "0.1.0",
    createdAt: "2026-07-17T00:00:00.000Z",
    createdBy: "developer-1",
    updatedAt: "2026-07-17T00:00:01.000Z",
    updatedBy: "developer-1"
  } satisfies DeveloperApplicationRecord;
  const version = {
    versionId: "osdk-version-coffee-001",
    applicationId: application.applicationId,
    projectId: application.projectId,
    packageName: "@foundry-platform/osdk-coffee",
    semver: "0.1.0",
    status: "ready",
    generatorVersion: "0.1.0",
    resourceManifest: {} as OsdkVersionRecord["resourceManifest"],
    sourceVersions: {
      ontologyRegistryVersion: "ontology-v1",
      actionRegistryVersion: "actions-v1",
      logicRegistryVersion: "logic-v1"
    },
    snapshotSha256: "0".repeat(64),
    artifact: {
      backend: "local-fs",
      blobRef: "local://platform-blobs/test/osdk-artifacts/coffee",
      fileName: "foundry-platform-osdk-coffee-0.1.0.tgz",
      mimeType: "application/gzip",
      sha256,
      bytes: artifact.length
    },
    compatibility: { level: "initial", requiredBump: "patch", changes: [] },
    createdAt: "2026-07-17T00:00:02.000Z",
    createdBy: "developer-1"
  } satisfies OsdkVersionRecord;
  const generation = {
    generationId: "osdk-generation-coffee-001",
    applicationId: application.applicationId,
    projectId: application.projectId,
    idempotencyKey: "coffee-sdk-0001",
    requestedSemver: "0.1.0",
    status: "succeeded",
    attempt: 1,
    queuedAt: "2026-07-17T00:00:01.000Z",
    startedAt: "2026-07-17T00:00:01.000Z",
    finishedAt: "2026-07-17T00:00:02.000Z",
    requestedBy: "developer-1",
    diagnostics: [],
    version
  } satisfies OsdkGenerationRecord;
  const contextProjectIds: Array<string | undefined> = [];
  const longLivedToken = {
    tokenId: "token-cli",
    displayName: "CLI",
    applicationId: application.applicationId,
    projectId: application.projectId,
    versionId: version.versionId,
    semver: version.semver,
    manifestSha256: version.snapshotSha256,
    actor: "developer-1",
    status: "active" as const,
    issuedAt: "2026-07-17T00:00:02.000Z",
    expiresAt: "2026-10-15T00:00:02.000Z",
    createdBy: "developer-1"
  };
  const capture = <T extends { projectId?: string }>(context: T): void => {
    contextProjectIds.push(context.projectId);
  };
  const service: DeveloperApplicationService = {
    list: async (_projectId, _limit, context) => { capture(context); return [application]; },
    get: async (_applicationId, context) => { capture(context); return application; },
    create: async (_request, context) => { capture(context); return application; },
    update: async (_applicationId, _request, context) => { capture(context); return application; },
    replaceResources: async (_applicationId, _request, context) => { capture(context); return application; },
    archive: async (_applicationId, _request, context) => { capture(context); return { ...application, status: "archived" }; },
    listAuthorizationClients: async (_applicationId, _limit, context) => { capture(context); return []; },
    createAuthorizationClient: async (_applicationId, request, context) => {
      capture(context);
      return {
        client: {
          clientId: "foundry-client-coffee",
          applicationId: application.applicationId,
          projectId: application.projectId,
          displayName: request.displayName,
          clientType: "public",
          authorizationMode: "user_delegated",
          redirectUris: [],
          corsOrigins: [],
          status: "active",
          credentialVersion: 1,
          secretConfigured: false,
          createdAt: application.createdAt,
          createdBy: context.actor,
          updatedAt: application.updatedAt,
          updatedBy: context.actor
        }
      };
    },
    rotateAuthorizationClient: async () => { throw new Error("not used"); },
    revokeAuthorizationClient: async () => { throw new Error("not used"); },
    exchangeAuthorizationClientToken: async () => { throw new Error("not used"); },
    validate: async (_applicationId, context) => {
      capture(context);
      return {
        ok: true,
        generatedAt: "2026-07-17T00:00:02.000Z",
        applicationId: application.applicationId,
        projectId: application.projectId,
        normalizedSelection: application.resourceSelection,
        sourceVersions: version.sourceVersions,
        issues: []
      };
    },
    generate: async (_applicationId, _request, context) => { capture(context); return generation; },
    getGeneration: async (generationId, context) => { capture(context); return generationId === generation.generationId ? generation : null; },
    listVersions: async (_applicationId, _limit, context) => { capture(context); return [version]; },
    getVersion: async (_applicationId, semver, context) => { capture(context); return semver === version.semver ? version : null; },
    auditCompatibility: async () => { throw new Error("not used"); },
    listCompatibilityAudits: async () => [],
    updateVersionStatus: async (_applicationId, _semver, status, context) => { capture(context); return { ...version, status }; },
    readArtifact: async (_applicationId, _semver, context) => { capture(context); return { version, artifact: version.artifact, content: artifact }; },
    issueToken: async (_applicationId, _request, context) => {
      capture(context);
      return {
        applicationToken: "fat1.payload.signature",
        tokenType: "FoundryApplicationContext",
        applicationId: application.applicationId,
        projectId: application.projectId,
        versionId: version.versionId,
        semver: version.semver,
        manifestSha256: version.snapshotSha256,
        issuedAt: "2026-07-17T00:00:02.000Z",
        expiresAt: "2026-07-17T00:05:02.000Z",
        requiresPlatformIdentity: true
      };
    },
    listLongLivedTokens: async (_applicationId, _limit, context) => { capture(context); return [longLivedToken]; },
    createLongLivedToken: async (_applicationId, _request, context) => { capture(context); return { token: longLivedToken, applicationToken: "falt1.credential" }; },
    revokeLongLivedToken: async (_applicationId, _tokenId, context) => { capture(context); return { ...longLivedToken, status: "revoked", revokedAt: application.updatedAt, revokedBy: context.actor }; },
    listHostingAssets: async () => [],
    exportMarketplacePackage: async (_applicationId, context) => {
      capture(context);
      return {
      schemaVersion: 1,
      exportedAt: application.updatedAt,
      sourceApplicationId: application.applicationId,
      application: {
        slug: application.slug,
        displayName: application.displayName,
        description: application.description,
        applicationType: application.applicationType,
        authorizationProfile: application.authorizationProfile,
        resourceSelection: application.resourceSelection
      },
      authorizationClients: []
      };
    },
    installMarketplacePackage: async (_request, context) => {
      capture(context);
      return { ok: true, kind: "developer_application_marketplace_installation", generatedAt: application.updatedAt, application, authorizationClients: [], domainApprovalRequired: false };
    },
    uploadHostingAsset: async () => { throw new Error("not used"); },
    deployHostingAsset: async () => { throw new Error("not used"); },
    approveHostingDomain: async () => { throw new Error("not used"); },
    readHostingAssetFile: async () => { throw new Error("not used"); },
    authorizeToken: async () => { throw new Error("not used"); },
    usage: async () => ({
      applicationId: application.applicationId,
      projectId: application.projectId,
      generatedAt: application.updatedAt,
      authorized: 0,
      denied: 0,
      total: 0,
      byOperation: [],
      byReason: [],
      records: []
    }),
    listBindings: async () => [],
    createBinding: async () => { throw new Error("not used"); },
    removeBinding: async () => { throw new Error("not used"); },
    listRegistryPackages: async () => [],
    getRegistryPackage: async () => null
  };
  return { application, artifact, contextProjectIds, generation, service, version };
}

async function withDeveloperApplicationApi(
  service: DeveloperApplicationService,
  run: (request: (path: string, options?: { method?: string; body?: unknown }) => Promise<ApiResult>) => Promise<void>,
  options: { auth?: PlatformAuthService; projects?: PlatformProjectService } = {}
): Promise<void> {
  const auth = Object.prototype.hasOwnProperty.call(options, "auth") ? options.auth : authService();
  const projects = options.projects ?? projectService();
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleDeveloperApplicationRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { developerApplications: service, auth, projects }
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
    await run(async (path, requestOptions = {}) => {
      const hasBody = requestOptions.body !== undefined;
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: requestOptions.method ?? "GET",
        headers: hasBody ? { "Content-Type": "application/json" } : undefined,
        body: hasBody ? JSON.stringify(requestOptions.body) : undefined
      });
      const contentType = response.headers.get("content-type") ?? "";
      return {
        status: response.status,
        headers: response.headers,
        body: contentType.includes("application/json")
          ? await response.json()
          : Buffer.from(await response.arrayBuffer())
      };
    });
  } finally {
    await close(server);
  }
}

function authService(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId: "developer-1",
        username: "developer-1",
        displayName: "Developer",
        status: "active",
        organizationId: "org-foundry",
        defaultSpaceId: "space-foundry",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-07-17T00:00:00.000Z",
        updatedAt: "2026-07-17T00:00:00.000Z"
      },
      principal: { id: "developer-1", displayName: "Developer", roles: [], groups: [], permissions: [], source: "verified_session" },
      auth: { ok: true }
    })
  } as unknown as PlatformAuthService;
}

function projectService(): PlatformProjectService {
  return {
    getProject: async (projectId: string) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-07-17T00:00:00.000Z",
      project: {
        projectId,
        name: "Coffee",
        portfolio: "Tests",
        role: "owner",
        status: "active",
        icon: "folder-close",
        createdAt: "2026-07-17T00:00:00.000Z",
        createdBy: "developer-1",
        updatedAt: "2026-07-17T00:00:00.000Z",
        updatedBy: "developer-1",
        tags: [],
        members: [{ principalId: "developer-1", role: "owner", addedAt: "2026-07-17T00:00:00.000Z", addedBy: "developer-1" }]
      }
    })
  } as unknown as PlatformProjectService;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
