import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformOperationalApplicationSituationScope,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import type { PlatformApplicationRegistryService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformProjectAccessOptions } from "../platform/projects/platform_project_contract.js";
import { previewOperationalApplicationSituationScope } from "../platform/applications/platform_operational_application_situation_scope.js";
import { handleApplicationRoutes } from "./applications.js";

type PreviewArguments = Parameters<typeof previewOperationalApplicationSituationScope>;

describe("application SituationScope preview route", () => {
  it("passes verified project tenant and read principal into the read-only preview", async () => {
    const fixture = routeFixture();
    let captured: PreviewArguments | undefined;
    await withApi({
      auth: authService(fixture.userId, fixture.organizationId, fixture.spaceId),
      projects: projectService(fixture.projectId, fixture.userId),
      preview: async (...args) => {
        captured = args;
        return blockedPreview(args[1], args[3]);
      }
    }, async (request) => {
      const response = await request(
        `/api/operational-apps/${encodeURIComponent(fixture.applicationId)}/situation-scope-preview?projectId=${encodeURIComponent(fixture.projectId)}`,
        { method: "POST", body: { scope: fixture.scope } }
      );
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.applicableActionTypeIds, []);
    });

    const observed = captured;
    assert.ok(observed);
    assert.equal(observed[1], fixture.applicationId);
    assert.deepEqual(observed[2], {
      projectId: fixture.projectId,
      actor: fixture.userId,
      organizationId: fixture.organizationId,
      spaceId: fixture.spaceId
    });
    assert.deepEqual(observed[3], fixture.scope);
    const previewOptions = observed[4];
    assert.ok(previewOptions);
    assert.deepEqual(previewOptions.objectSetAccess, {
      organizationId: fixture.organizationId,
      spaceId: fixture.spaceId,
      mode: "read",
      principal: {
        id: fixture.userId,
        displayName: fixture.userId,
        organizationIds: [fixture.organizationId],
        attributes: {
          userId: fixture.userId,
          organizationId: fixture.organizationId,
          spaceId: fixture.spaceId
        },
        source: "verified_session"
      },
      projectId: fixture.projectId
    });
  });

  it("requires authentication and current project membership before previewing", async () => {
    const fixture = routeFixture();
    let calls = 0;
    const preview = async (...args: PreviewArguments) => {
      calls += 1;
      return blockedPreview(args[1], args[3]);
    };
    await withApi({ projects: projectService(fixture.projectId, fixture.userId), preview }, async (request) => {
      const response = await request(previewPath(fixture), { method: "POST", body: { scope: fixture.scope } });
      assert.equal(response.status, 401);
    });
    await withApi({
      auth: authService(`outsider-${randomUUID()}`, fixture.organizationId, fixture.spaceId),
      projects: projectService(fixture.projectId, fixture.userId),
      preview
    }, async (request) => {
      const response = await request(previewPath(fixture), { method: "POST", body: { scope: fixture.scope } });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "application project access is forbidden");
    });
    assert.equal(calls, 0);
  });

  it("rejects unsafe query and body shapes before invoking the resolver", async () => {
    const fixture = routeFixture();
    let calls = 0;
    const preview = async (...args: PreviewArguments) => {
      calls += 1;
      return blockedPreview(args[1], args[3]);
    };
    await withApi({
      auth: authService(fixture.userId, fixture.organizationId, fixture.spaceId),
      projects: projectService(fixture.projectId, fixture.userId),
      preview
    }, async (request) => {
      for (const unsafeQuery of ["sql", "oql", "prompt", "linkPath", "sourceAllowlist", "at", "focusObjectId"]) {
        const response = await request(`${previewPath(fixture)}&${unsafeQuery}=unsafe`, {
          method: "POST",
          body: { scope: fixture.scope }
        });
        assert.equal(response.status, 400, unsafeQuery);
        assert.match(String(response.body.error), /does not accept query parameter/);
      }
      for (const unsafeBody of [
        { scope: fixture.scope, sql: "unsafe" },
        { scope: fixture.scope, oql: "unsafe" },
        { scope: fixture.scope, prompt: "unsafe" },
        { scope: fixture.scope, sourceAllowlist: [randomUUID()] },
        { scope: { ...fixture.scope, expansion: { ...fixture.scope.expansion, linkTypeIds: [randomUUID()] } } },
        { scope: fixture.scope, focus: { objectTypeId: randomUUID(), objectId: randomUUID() } }
      ]) {
        const response = await request(previewPath(fixture), { method: "POST", body: unsafeBody });
        assert.equal(response.status, 400);
      }
      const duplicateProject = await request(`${previewPath(fixture)}&projectId=${randomUUID()}`, {
        method: "POST",
        body: { scope: fixture.scope }
      });
      assert.equal(duplicateProject.status, 400);
      assert.match(String(duplicateProject.body.error), /must not be repeated/);
    });
    assert.equal(calls, 0);
  });
});

function routeFixture() {
  const projectId = `project-${randomUUID()}`;
  const applicationId = `app-${randomUUID()}`;
  const objectTypeId = `type-${randomUUID()}`;
  const objectId = `object-${randomUUID()}`;
  const objectSetId = `set-${randomUUID()}`;
  const membershipVersion = `membership-${randomUUID()}`;
  const scope: PlatformOperationalApplicationSituationScope = {
    schemaVersion: "platform.situation-scope/v2",
    anchors: [{
      objectTypeId,
      objectId,
      provenance: { kind: "saved_object_set_member", objectSetId, membershipVersion }
    }],
    expansion: { mode: "application_declared_relationships", maxDepth: 2, maxObjects: 20 }
  };
  return {
    projectId,
    applicationId,
    userId: `user-${randomUUID()}`,
    organizationId: `org-${randomUUID()}`,
    spaceId: `space-${randomUUID()}`,
    scope
  };
}

function previewPath(fixture: ReturnType<typeof routeFixture>): string {
  return `/api/operational-apps/${encodeURIComponent(fixture.applicationId)}/situation-scope-preview?projectId=${encodeURIComponent(fixture.projectId)}`;
}

function blockedPreview(
  applicationId: string,
  scope: PlatformOperationalApplicationSituationScope
): PlatformOperationalApplicationSituationScopePreviewResponse {
  const anchor = scope.anchors[0]!;
  return {
    ok: true,
    kind: "platform_operational_application_situation_scope_preview",
    generatedAt: new Date().toISOString(),
    applicationId,
    applicationVersion: 1,
    ontologyVersion: `ontology-${randomUUID()}`,
    scope,
    resolvedScope: {
      acceptedAnchors: [],
      rejectedAnchors: [{ anchor, reason: "membership_unproven", diagnostic: "Membership was not proven." }],
      objects: [],
      edges: [],
      membershipVersions: [],
      coverage: {
        state: "blocked",
        requestedAnchors: 1,
        acceptedAnchors: 0,
        rejectedAnchors: 1,
        objects: 0,
        edges: 0,
        ignoredRelationships: 0,
        unsupportedIncomingLinkTypes: 0,
        truncated: false,
        objectBudget: { limit: 20, distinctObjects: 0, exhausted: false },
        traversal: {
          complete: true,
          calls: 0,
          perCallLimit: 100,
          saturatedCalls: 0,
          missingRecords: 0,
          membershipUnproven: 0
        }
      },
      diagnostics: ["Membership was not proven."],
      scopeHash: "0".repeat(64),
      executionEvidenceDigest: "1".repeat(64)
    },
    applicableActionTypeIds: []
  };
}

async function withApi(
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    preview: typeof previewOperationalApplicationSituationScope;
  },
  run: (request: (path: string, options: { method: string; body: unknown }) => Promise<{ status: number; body: Record<string, unknown> }>) => Promise<void>
): Promise<void> {
  const applications = {} as PlatformApplicationRegistryService;
  const server = createServer((request, response) => {
    void handleApplicationRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
      applications,
      auth: options.auth,
      projects: options.projects,
      situationScopePreview: options.preview
    }).catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run(async (path, requestOptions) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: requestOptions.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestOptions.body)
      });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    });
  } finally {
    await close(server);
  }
}

function authService(userId: string, organizationId: string, spaceId: string): PlatformAuthService {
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
        organizationId,
        defaultSpaceId: spaceId,
        createdAt: "2026-08-02T00:00:00.000Z",
        updatedAt: "2026-08-02T00:00:00.000Z"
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
      session: { organizationId, spaceId, assurance: "multi_factor" }
    })
  } as unknown as PlatformAuthService;
}

function projectService(projectId: string, memberUserId: string): PlatformProjectService {
  return {
    getProject: async (requestedProjectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-08-02T00:00:00.000Z",
      project: requestedProjectId === projectId && options.actor === memberUserId
        ? {
            projectId,
            name: projectId,
            portfolio: "Tests",
            role: "owner",
            status: "active",
            icon: "folder-close",
            createdAt: "2026-08-02T00:00:00.000Z",
            createdBy: memberUserId,
            updatedAt: "2026-08-02T00:00:00.000Z",
            updatedBy: memberUserId,
            tags: [],
            members: [{
              principalId: memberUserId,
              role: "viewer",
              addedAt: "2026-08-02T00:00:00.000Z",
              addedBy: memberUserId
            }]
          }
        : null
    })
  } as unknown as PlatformProjectService;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
