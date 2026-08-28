import assert from "node:assert/strict";
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse,
  ControlPanelDataConnectionRetentionRequestsResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  ControlPanelSettingsResponse,
  ControlPanelSettingsUpdateRequest
} from "#shared/control-panel";
import type {
  PlatformControlPanelReadContext,
  PlatformControlPanelService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type {
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import { handleControlPanelRoutes } from "./control_panel.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface ControlPanelCaptures {
  tenants: PlatformTenantScope[];
  approvalReads: ControlPanelApprovalListQuery[];
  approvalCreates: ControlPanelApprovalCreateRequest[];
  approvalDecisions: Array<{
    approvalId: string;
    decision: "approved" | "rejected";
    request: ControlPanelApprovalDecisionRequest;
  }>;
  reads: Array<{ moduleId: string; context?: PlatformControlPanelReadContext }>;
  writes: Array<{ moduleId: string; request: ControlPanelSettingsUpdateRequest }>;
}

describe("control panel routes", () => {
  it("requires platform admin before listing Control Panel modules", async () => {
    const captures = controlPanelCaptures();
    const service = controlPanelService(captures, [moduleDescriptor({
      moduleId: "identity-access",
      managePermission: "control-panel.manage"
    })]);

    await withControlPanelApi(service, authService(undefined), async ({ request }) => {
      const response = await request("/api/control-panel/modules");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });

    await withControlPanelApi(service, authService(authUser({
      userId: "user_operator",
      username: "operator",
      roles: [],
      permissions: []
    })), async ({ request }) => {
      const response = await request("/api/control-panel/modules");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "Control panel reads require platform admin permission");
    });

    await withControlPanelApi(service, authService(authUser({
      userId: "user_admin",
      username: "admin",
      organizationId: "org_control_route",
      defaultSpaceId: "space_control_route",
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const modules = await request("/api/control-panel/modules");
      assert.equal(modules.status, 200);
      assert.equal((modules.body.modules as unknown[]).length, 1);

      const settings = await request("/api/control-panel/modules/identity-access/settings");
      assert.equal(settings.status, 200);
      assert.equal((settings.body.module as { moduleId?: string }).moduleId, "identity-access");
      assert.equal(captures.reads.length, 1);
      assert.deepEqual(captures.tenants, [
        { organizationId: "org_control_route", spaceId: "space_control_route" },
        { organizationId: "org_control_route", spaceId: "space_control_route" }
      ]);
      assert.equal(captures.reads[0]?.context?.actor?.username, "admin");
      assert.equal(typeof captures.reads[0]?.context?.identityAccess?.status, "function");
    });
  });

  it("uses module read permissions for settings summaries", async () => {
    const captures = controlPanelCaptures();
    const service = controlPanelService(captures, [moduleDescriptor({
      moduleId: "session-management",
      readPermission: "auth.sessions.manage",
      managePermission: "auth.sessions.manage"
    })]);

    await withControlPanelApi(service, authService(authUser({
      userId: "user_session_manager",
      username: "session-manager",
      roles: [],
      permissions: []
    }), {
      principalPermissions: ["auth.sessions.manage"]
    }), async ({ request }) => {
      const response = await request("/api/control-panel/modules/session-management/settings");

      assert.equal(response.status, 200);
      assert.equal(captures.reads.length, 1);
      assert.equal(captures.reads[0]?.context?.actor?.username, "session-manager");
    });
  });

  it("allows authenticated Map users to read tenant-bound effective settings without admin permission", async () => {
    const captures = controlPanelCaptures();
    const service = controlPanelService(captures, [moduleDescriptor({
      moduleId: "map",
      readPermission: PLATFORM_PERMISSION_PLATFORM_ADMIN,
      managePermission: PLATFORM_PERMISSION_PLATFORM_ADMIN
    })]);
    await withControlPanelApi(service, authService(authUser({
      userId: "user_map_viewer",
      username: "map-viewer",
      organizationId: "org_map",
      defaultSpaceId: "space_map",
      roles: [],
      permissions: []
    })), async ({ request }) => {
      const response = await request("/api/control-panel/modules/map/effective");

      assert.equal(response.status, 200);
      assert.equal((response.body.module as { moduleId?: string }).moduleId, "map");
      assert.equal(captures.reads[0]?.moduleId, "map");
      assert.equal(captures.reads[0]?.context, undefined);
      assert.deepEqual(captures.tenants, [{ organizationId: "org_map", spaceId: "space_map" }]);
    });
  });

  it("uses module manage permissions and the session actor for settings writes", async () => {
    const captures = controlPanelCaptures();
    await withControlPanelApi(controlPanelService(captures, [moduleDescriptor({
      moduleId: "identity-access",
      managePermission: "control-panel.manage"
    })]), authService(authUser({
      userId: "user_control_manager",
      username: "control-manager",
      roles: [],
      permissions: []
    }), {
      principalPermissions: ["control-panel.manage"]
    }), async ({ request }) => {
      const response = await request("/api/control-panel/modules/identity-access/settings", {
        method: "PATCH",
        body: {
          settings: { enabled: true },
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(captures.writes.length, 1);
      assert.equal(captures.writes[0]?.moduleId, "identity-access");
      assert.equal(captures.writes[0]?.request.actor, "control-manager");
      assert.deepEqual(captures.writes[0]?.request.settings, { enabled: true });
      assert.equal((response.body.settings as { updatedBy?: string }).updatedBy, "control-manager");
    });
  });

  it("blocks settings writes before the service when the session lacks module permission", async () => {
    const captures = controlPanelCaptures();
    await withControlPanelApi(controlPanelService(captures, [moduleDescriptor({
      moduleId: "identity-access",
      managePermission: "control-panel.manage"
    })]), authService(authUser({
      userId: "user_operator",
      username: "operator",
      roles: [],
      permissions: []
    })), async ({ request }) => {
      const response = await request("/api/control-panel/modules/identity-access/settings", {
        method: "PATCH",
        body: {
          settings: { enabled: true },
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "Control panel settings require control-panel.manage permission");
      assert.equal(captures.writes.length, 0);
    });
  });

  it("uses platform admin as the default module management permission", async () => {
    const captures = controlPanelCaptures();
    await withControlPanelApi(controlPanelService(captures, [moduleDescriptor({
      moduleId: "runtime-capabilities",
      managePermission: undefined
    })]), authService(authUser({
      userId: "user_admin",
      username: "admin",
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const response = await request("/api/control-panel/modules/runtime-capabilities/settings", {
        method: "PATCH",
        body: {
          settings: { enabled: true },
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(captures.writes[0]?.request.actor, "admin");
    });
  });

  it("uses the verified session actor for approval creation and decisions", async () => {
    const captures = controlPanelCaptures();
    await withControlPanelApi(controlPanelService(captures, [moduleDescriptor({
      moduleId: "aip-settings",
      managePermission: PLATFORM_PERMISSION_PLATFORM_ADMIN
    })]), authService(authUser({
      userId: "user_admin",
      username: "admin",
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const created = await request("/api/control-panel/approvals", {
        method: "POST",
        body: {
          moduleId: "aip-settings",
          title: "Review LLM and embedding model settings",
          requestedBy: "spoofed-requester"
        }
      });

      assert.equal(created.status, 200);
      assert.equal(captures.approvalCreates.length, 1);
      assert.equal(captures.approvalCreates[0]?.requestedBy, "user_admin");
      assert.equal(captures.approvalCreates[0]?.requestedByPrincipalId, "user_admin");

      const approved = await request("/api/control-panel/approvals/approval_test/approve", {
        method: "POST",
        body: {
          actor: "spoofed-reviewer",
          actorIsPlatformAdmin: false,
          allowSelfApproval: false,
          selfApprovalReason: "spoofed reason",
          expectedStatus: "pending"
        }
      });

      assert.equal(approved.status, 200);
      assert.equal(captures.approvalDecisions.length, 1);
      assert.equal(captures.approvalDecisions[0]?.approvalId, "approval_test");
      assert.equal(captures.approvalDecisions[0]?.decision, "approved");
      assert.equal(captures.approvalDecisions[0]?.request.actor, "user_admin");
      assert.equal(captures.approvalDecisions[0]?.request.actorPrincipalId, "user_admin");
      assert.deepEqual(captures.approvalDecisions[0]?.request.actorAliases, ["user_admin", "admin", "User 1"]);
      assert.equal(captures.approvalDecisions[0]?.request.actorIsPlatformAdmin, true);
      assert.equal(captures.approvalDecisions[0]?.request.allowSelfApproval, false);
      assert.equal(captures.approvalDecisions[0]?.request.selfApprovalReason, undefined);
    });
  });

  it("fails closed when training-label approvals use generic creation or decision routes", async () => {
    const captures = controlPanelCaptures();
    const payload = {
      kind: "action_training_label",
      projectId: "project-one",
      actionResourceId: "sg-maritime-actions",
      actionResourceType: "action-type",
      actionTypeId: "sg.maritime.request_port_call_readiness_assessment"
    };
    const base = controlPanelService(captures, []);
    let service: PlatformControlPanelService;
    service = {
      ...base,
      forTenant: (tenant) => {
        captures.tenants.push(tenant);
        return service;
      },
      getApproval: async () => ({
        approvalId: "approval-training-label",
        kind: "control_panel_approval",
        moduleId: "actions",
        title: "Review PortCall readiness label",
        status: "pending",
        createdAt: "2026-07-22T10:00:00.000Z",
        updatedAt: "2026-07-22T10:00:00.000Z",
        requestedAt: "2026-07-22T10:00:00.000Z",
        requestedBy: "operator-one",
        payload
      })
    };
    await withControlPanelApi(service, authService(authUser({
      userId: "user_admin",
      username: "admin",
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const create = await request("/api/control-panel/approvals", {
        method: "POST",
        body: { moduleId: "actions", title: "forged label", payload }
      });
      assert.equal(create.status, 409);
      assert.equal(captures.approvalCreates.length, 0);

      const decide = await request("/api/control-panel/approvals/approval-training-label/approve", {
        method: "POST",
        body: {}
      });
      assert.equal(decide.status, 409);
      assert.equal(captures.approvalDecisions.length, 0);
    });
  });

  it("validates and forwards bounded approval directory queries", async () => {
    const captures = controlPanelCaptures();
    await withControlPanelApi(controlPanelService(captures, []), authService(authUser({
      userId: "user_admin",
      username: "admin",
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const response = await request("/api/control-panel/approvals?limit=25&status=pending&moduleId=authentication&cursorCreatedAt=2026-07-11T00%3A00%3A00.000Z&cursorApprovalId=approval_42");
      assert.equal(response.status, 200);
      assert.deepEqual(captures.approvalReads, [{
        limit: 25,
        status: "pending",
        moduleId: "authentication",
        cursor: { createdAt: "2026-07-11T00:00:00.000Z", approvalId: "approval_42" }
      }]);

      assert.equal((await request("/api/control-panel/approvals?limit=0")).status, 400);
      assert.equal((await request("/api/control-panel/approvals?status=all")).status, 400);
      assert.equal((await request("/api/control-panel/approvals?cursorCreatedAt=2026-07-11T00%3A00%3A00.000Z")).status, 400);
    });
  });

  it("uses the tenant-bound retention candidate route and verified requester", async () => {
    const captures = controlPanelCaptures();
    const retentionReads: Array<{ projectId?: string; limit?: number }> = [];
    const retentionCreates: Array<{ requestId: string; requestedBy?: string; requestedByPrincipalId?: string; expectedPolicyDigest?: string }> = [];
    const base = controlPanelService(captures, [moduleDescriptor({ moduleId: "data-connection-retention" })]);
    const retentionResponse: ControlPanelDataConnectionRetentionRequestsResponse = {
      ok: true,
      kind: "control_panel_data_connection_retention_requests",
      generatedAt: "2026-06-05T00:00:00.000Z",
      source: { diagnostic: "db:storage:status", readOnly: true, archiveOrDeletePerformed: false },
      summary: { inputCandidates: 0, ignoredCandidates: 0, proposedRequests: 0, blockedCandidates: 0, spaces: 0 },
      requests: [],
      blockedCandidates: []
    };
    let service: PlatformControlPanelService;
    service = {
      ...base,
      forTenant: (tenant) => {
        captures.tenants.push(tenant);
        return service;
      },
      retentionRequests: async (options = {}) => {
        retentionReads.push(options);
        return retentionResponse;
      },
      createRetentionApproval: async (request) => {
        retentionCreates.push(request);
        return {
          ok: true,
          kind: "control_panel_approval",
          generatedAt: "2026-06-05T00:00:00.000Z",
          approval: {
            approvalId: "approval_retention",
            kind: "control_panel_approval",
            moduleId: "data-connection-retention",
            title: "Retention",
            status: "pending",
            createdAt: "2026-06-05T00:00:00.000Z",
            updatedAt: "2026-06-05T00:00:00.000Z",
            requestedAt: "2026-06-05T00:00:00.000Z",
            requestedBy: request.requestedBy
          }
        };
      }
    };
    await withControlPanelApi(service, authService(authUser({
      userId: "user_retention_admin",
      username: "retention-admin",
      organizationId: "org_retention_route",
      defaultSpaceId: "space_retention_route",
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    })), async ({ request }) => {
      const listed = await request("/api/control-panel/data-connection-retention/requests?projectId=project_one&limit=25");
      assert.equal(listed.status, 200);
      assert.deepEqual(retentionReads, [{ projectId: "project_one", limit: 25 }]);

      const created = await request("/api/control-panel/data-connection-retention/requests/request-digest-1", {
        method: "POST",
        body: { expectedPolicyDigest: "b".repeat(64) }
      });
      assert.equal(created.status, 200);
      assert.deepEqual(retentionCreates, [{
        requestId: "request-digest-1",
        expectedPolicyDigest: "b".repeat(64),
        requestedBy: "user_retention_admin",
        requestedByPrincipalId: "user_retention_admin"
      }]);
    });
  });
});

async function withControlPanelApi(
  controlPanel: PlatformControlPanelService,
  auth: PlatformAuthService,
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleControlPanelRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { controlPanel, auth }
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
      request: (path, options = {}) => requestJson(port, path, options)
    });
  } finally {
    await close(server);
  }
}

function requestJson(port: number, path: string, options: ApiRequestOptions = {}): Promise<ApiResponse> {
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: "127.0.0.1",
      port,
      path,
      method: options.method ?? "GET",
      agent: false,
      headers: {
        Connection: "close",
        ...(body ? {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body)
        } : {})
      }
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({
          status: response.statusCode ?? 0,
          body: raw ? JSON.parse(raw) as JsonObject : {}
        });
      });
    });
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

function controlPanelCaptures(): ControlPanelCaptures {
  return {
    tenants: [],
    approvalReads: [],
    approvalCreates: [],
    approvalDecisions: [],
    reads: [],
    writes: []
  };
}

function controlPanelService(
  captures: ControlPanelCaptures,
  modules: ControlPanelModuleDescriptor[]
): PlatformControlPanelService {
  const service: PlatformControlPanelService = {
    forTenant: (tenant) => {
      captures.tenants.push(tenant);
      return service;
    },
    modules: async (): Promise<ControlPanelModulesResponse> => ({
      ok: true,
      kind: "control_panel_modules",
      generatedAt: "2026-06-05T00:00:00.000Z",
      modules
    }),
    readSettings: async (moduleId, context): Promise<ControlPanelSettingsResponse> => {
      captures.reads.push({ moduleId, context });
      return {
        ok: true,
        kind: "control_panel_settings",
        generatedAt: "2026-06-05T00:00:00.000Z",
        module: modules.find((module) => module.moduleId === moduleId) ?? moduleDescriptor({ moduleId }),
        settings: {}
      };
    },
    writeSettings: async (moduleId, request): Promise<ControlPanelSettingsResponse> => {
      captures.writes.push({ moduleId, request });
      return {
        ok: true,
        kind: "control_panel_settings",
        generatedAt: "2026-06-05T00:00:00.000Z",
        module: modules.find((module) => module.moduleId === moduleId) ?? moduleDescriptor({ moduleId }),
        settings: {
          ...(request.settings as Record<string, unknown>),
          updatedBy: request.actor
        }
      };
    },
    approvals: async (query = {}): Promise<ControlPanelApprovalsResponse> => {
      captures.approvalReads.push(query);
      return {
        ok: true,
        kind: "control_panel_approvals",
        generatedAt: "2026-06-05T00:00:00.000Z",
        items: [],
        summary: { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } },
        page: { limit: query.limit ?? 100, nextCursor: null }
      };
    },
    createApproval: async (request): Promise<ControlPanelApprovalResponse> => {
      captures.approvalCreates.push(request);
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: "2026-06-05T00:00:00.000Z",
        approval: {
          approvalId: "approval_test",
          kind: "control_panel_approval",
          moduleId: request.moduleId,
          title: request.title,
          status: "pending",
          createdAt: "2026-06-05T00:00:00.000Z",
          updatedAt: "2026-06-05T00:00:00.000Z",
          requestedAt: "2026-06-05T00:00:00.000Z",
          requestedBy: request.requestedBy
        }
      };
    },
    decideApproval: async (approvalId, decision, request): Promise<ControlPanelApprovalResponse> => {
      captures.approvalDecisions.push({ approvalId, decision, request });
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: "2026-06-05T00:00:00.000Z",
        approval: {
          approvalId,
          kind: "control_panel_approval",
          moduleId: "aip-settings",
          title: "Review LLM and embedding model settings",
          status: decision,
          createdAt: "2026-06-05T00:00:00.000Z",
          updatedAt: "2026-06-05T00:01:00.000Z",
          requestedAt: "2026-06-05T00:00:00.000Z",
          reviewedAt: "2026-06-05T00:01:00.000Z",
          reviewedBy: request.actor
        }
      };
    }
  };
  return service;
}

function moduleDescriptor(input: {
  moduleId: string;
  readPermission?: string;
  managePermission?: string;
}): ControlPanelModuleDescriptor {
  return {
    moduleId: input.moduleId,
    title: input.moduleId,
    description: "Test module",
    category: "identity",
    icon: "people",
    route: `/api/control-panel/modules/${encodeURIComponent(input.moduleId)}/settings`,
    capabilityIds: ["core.identity"],
    tags: [],
    status: "ready",
    order: 1,
    ...(input.readPermission ? { readPermission: input.readPermission } : {}),
    ...(input.managePermission ? { managePermission: input.managePermission } : {})
  };
}

function authService(
  user: PlatformAuthUser | undefined,
  options: { principalPermissions?: string[] } = {}
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      ...(user ? { user } : {}),
      ...(user ? {
        session: {
          sessionId: "control-panel-route-session",
          userId: user.userId,
          organizationId: user.organizationId ?? "org-control-test",
          spaceId: user.defaultSpaceId ?? "space-control-test",
          issuedAt: "2026-06-05T00:00:00.000Z",
          expiresAt: "2026-06-05T01:00:00.000Z",
          lastSeenAt: "2026-06-05T00:00:00.000Z",
          credentialSource: "cookie",
          authenticationMethods: ["password", "totp"],
          assurance: "multi_factor"
        },
        principal: {
          id: user.userId,
          displayName: user.displayName,
          roles: user.roles,
          groups: user.groups,
          permissions: options.principalPermissions ?? user.permissions,
          source: "verified_session"
        }
      } : {}),
      auth: {
        ok: true,
        kind: "platform_auth_status",
        generatedAt: "2026-06-05T00:00:00.000Z",
        enabled: true,
        requireLogin: true,
        bootstrapRequired: false,
        users: {
          total: user ? 1 : 0,
          active: user ? 1 : 0,
          disabled: 0
        },
        sessions: {
          active: user ? 1 : 0
        },
        persistence: {
          backend: "postgres"
        },
        cookie: {
          name: "platform_session",
          secure: false,
          sameSite: "Lax",
          httpOnly: true,
          maxAgeSeconds: 3600
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function authUser(patch: Partial<PlatformAuthUser>): PlatformAuthUser {
  return {
    userId: "user_1",
    username: "user1",
    displayName: "User 1",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    ...patch
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
