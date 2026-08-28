import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { OsdkRegistryPackageRecord, OsdkVersionRecord } from "#shared/developer-applications";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { handleOsdkRegistryRoutes } from "./osdk_registry.js";

test("OSDK registry exposes governed package discovery and authenticated immutable artifacts", async () => {
  const artifact = Buffer.from([0x1f, 0x8b, 0x08, 0x00]);
  const digest = createHash("sha256").update(artifact).digest("hex");
  const packageRecord: OsdkRegistryPackageRecord = {
    packageId: "osdk-package:developer-app-coffee",
    registry: "foundry-internal",
    packageName: "@foundry-platform/osdk-coffee",
    applicationId: "developer-app-coffee",
    applicationSlug: "coffee",
    applicationDisplayName: "Coffee",
    projectId: "project-coffee",
    latestVersion: "0.1.0",
    versions: [{
      versionId: "osdk-version-coffee",
      semver: "0.1.0",
      status: "ready",
      generatorVersion: "0.2.0",
      manifestSha256: "0".repeat(64),
      artifactSha256: digest,
      artifactBytes: artifact.length,
      integrity: `sha256-${Buffer.from(digest, "hex").toString("base64")}`,
      compatibility: { level: "initial", requiredBump: "initial", changes: [] },
      publishedAt: "2026-07-17T00:00:00.000Z",
      publishedBy: "developer-1",
      artifactPath: "/api/osdk-registry/packages/developer-app-coffee/versions/0.1.0/artifact?projectId=project-coffee"
    }]
  };
  const version = {
    versionId: "osdk-version-coffee",
    applicationId: packageRecord.applicationId,
    projectId: packageRecord.projectId,
    packageName: packageRecord.packageName,
    semver: "0.1.0",
    status: "ready",
    generatorVersion: "0.2.0",
    resourceManifest: {} as OsdkVersionRecord["resourceManifest"],
    sourceVersions: { ontologyRegistryVersion: "o1", actionRegistryVersion: "a1", logicRegistryVersion: "l1" },
    snapshotSha256: "0".repeat(64),
    artifact: {
      backend: "local-fs",
      blobRef: "local://osdk/coffee",
      fileName: "foundry-platform-osdk-coffee-0.1.0.tgz",
      mimeType: "application/gzip",
      sha256: digest,
      bytes: artifact.length
    },
    compatibility: { level: "initial", requiredBump: "initial", changes: [] },
    createdAt: "2026-07-17T00:00:00.000Z",
    createdBy: "developer-1"
  } satisfies OsdkVersionRecord;
  const service = {
    listRegistryPackages: async () => [packageRecord],
    getRegistryPackage: async (applicationId: string) => applicationId === packageRecord.applicationId ? packageRecord : null,
    readArtifact: async () => ({ version, artifact: version.artifact, content: artifact })
  } as unknown as DeveloperApplicationService;

  await withRegistryApi(service, async (request) => {
    const list = await request("/api/osdk-registry/packages?projectId=project-coffee");
    assert.equal(list.status, 200);
    assert.equal((list.body as { total?: number }).total, 1);

    const metadata = await request("/api/osdk-registry/packages/developer-app-coffee?projectId=project-coffee");
    assert.equal(metadata.status, 200);
    assert.equal((metadata.body as { package?: { latestVersion?: string } }).package?.latestVersion, "0.1.0");

    const tarball = await request("/api/osdk-registry/packages/developer-app-coffee/versions/0.1.0/artifact?projectId=project-coffee");
    assert.equal(tarball.status, 200);
    assert.deepEqual(tarball.body, artifact);
    assert.equal(tarball.headers.get("x-foundry-registry"), "foundry-internal");
    assert.equal(tarball.headers.get("x-foundry-artifact-sha256"), digest);

    const missingProject = await request("/api/osdk-registry/packages");
    assert.equal(missingProject.status, 400);
  });
});

async function withRegistryApi(
  developerApplications: DeveloperApplicationService,
  run: (request: (path: string) => Promise<{ status: number; headers: Headers; body: unknown }>) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void handleOsdkRegistryRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
      developerApplications,
      auth: authService(),
      projects: projectService()
    });
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await run(async (path) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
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
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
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
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-07-17T00:00:00.000Z",
        updatedAt: "2026-07-17T00:00:00.000Z"
      },
      session: {
        organizationId: "platform",
        spaceId: "platform-default",
        assurance: "multi_factor"
      },
      principal: { id: "developer-1", source: "verified_session", roles: [], groups: [], permissions: [] },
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
