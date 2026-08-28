import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { MarketplaceUninstallDraftResponse } from "#shared/marketplace";
import type {
  PlatformMarketplaceService,
  PlatformOntologyAuthorization
} from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleMarketplaceInstallationRoutes } from "./marketplace_installation_routes.js";

describe("marketplace uninstall ontology route authorization", () => {
  it("passes only server-resolved ontology capabilities to the service", async () => {
    let captured: PlatformOntologyAuthorization | undefined;
    const marketplace = {
      createUninstallDraft: async (_installationId, _body, _filters, authorization) => {
        captured = authorization;
        return {} as MarketplaceUninstallDraftResponse;
      }
    } as PlatformMarketplaceService;

    await withRoute(marketplace, authService("member", ["ontology.edit"]), async (request) => {
      const spoofed = await request({
        reason: "remove",
        confirmation: "delete installation",
        ontologyAuthorization: {
          principalId: "attacker",
          capabilities: { edit: true, review: true, publish: true }
        }
      });
      assert.equal(spoofed.status, 400);
      assert.equal(captured, undefined);

      const response = await request({
        reason: "remove",
        confirmation: "delete installation"
      });
      assert.equal(response.status, 201);
    });

    assert.deepEqual(captured, {
      principalId: "member",
      source: "verified_session",
      capabilities: { edit: true, review: false, publish: false }
    });
  });

  it("passes a verified but unprivileged member as edit=false for service-side rejection", async () => {
    let captured: PlatformOntologyAuthorization | undefined;
    const marketplace = {
      createUninstallDraft: async (_installationId, _body, _filters, authorization) => {
        captured = authorization;
        return {} as MarketplaceUninstallDraftResponse;
      }
    } as PlatformMarketplaceService;

    await withRoute(marketplace, authService("member"), async (request) => {
      assert.equal((await request({ reason: "remove", confirmation: "delete installation" })).status, 201);
    });
    assert.equal(captured?.principalId, "member");
    assert.equal(captured?.capabilities.edit, false);
  });
});

async function withRoute(
  marketplace: PlatformMarketplaceService,
  auth: PlatformAuthService,
  run: (request: (body: unknown) => Promise<{ status: number }>) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void handleMarketplaceInstallationRoutes(
      request,
      response,
      new URL(request.url ?? "/", "http://127.0.0.1"),
      {
        marketplace,
        auth,
        projects: projectService(),
        filters: { projectId: "project-one" },
        userTenant: { organizationId: "org-one", spaceId: "space-one" }
      }
    ).catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run(async (body) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/marketplace/installations/installation-one/uninstall-drafts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      return { status: response.status };
    });
  } finally {
    await close(server);
  }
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
        organizationId: "org-one",
        defaultSpaceId: "space-one",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-08-11T00:00:00.000Z",
        updatedAt: "2026-08-11T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: { ok: true }
    })
  } as unknown as PlatformAuthService;
}

function projectService(): PlatformProjectService {
  return {
    getProject: async (projectId: string, _options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-08-11T00:00:00.000Z",
      project: {
        projectId,
        name: "Project One",
        portfolio: "Tests",
        role: "owner",
        status: "active",
        icon: "folder-close",
        createdAt: "2026-08-11T00:00:00.000Z",
        createdBy: "owner",
        updatedAt: "2026-08-11T00:00:00.000Z",
        updatedBy: "owner",
        tags: [],
        members: [{
          principalId: "member",
          role: "member",
          capabilities: ["ontology.edit"],
          addedAt: "2026-08-11T00:00:00.000Z",
          addedBy: "owner"
        }]
      }
    })
  } as unknown as PlatformProjectService;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
