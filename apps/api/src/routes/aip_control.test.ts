import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  AipControlSettings,
  AipModelCredentialUpdateRequest,
  PlatformSecretMetadata,
  PlatformSecretRef
} from "#shared/aip-control";
import {
  buildEffectiveAipControlSettings,
  defaultAipControlSettings
} from "../aip_control/aip_control.js";
import type { PlatformAipControlService } from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
  PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM
} from "../platform/identity/platform_auth.js";
import { handleAipControlRoutes } from "./aip_control.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("AIP control routes", () => {
  it("requires authentication before returning settings when auth is configured", async () => {
    await withAipControlApi(undefined, aipControlService(), async ({ request }) => {
      const response = await request("/api/aip-control/settings");

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });
  });

  it("propagates the active session tenant to settings and credential operations", async () => {
    const observed: Array<{ organizationId?: string; spaceId?: string }> = [];
    const user = authUser({
      userId: "tenant-admin",
      username: "tenant-admin",
      organizationId: "org-user",
      defaultSpaceId: "space-user",
      permissions: [
        PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
        PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM
      ]
    });
    await withAipControlApi(user, aipControlService({
      onSettingsRead: (tenant) => observed.push(tenant ?? {}),
      onSettingsWrite: (_request, tenant) => observed.push(tenant ?? {}),
      onCredentialWrite: (_modelId, _request, actor) => observed.push({
        organizationId: actor?.organizationId,
        spaceId: actor?.spaceId
      })
    }), async ({ request }) => {
      assert.equal((await request("/api/aip-control/settings")).status, 200);
      assert.equal((await request("/api/aip-control/settings", {
        method: "PATCH",
        body: { defaultChatModelId: "deepseek-v4-pro" }
      })).status, 200);
      assert.equal((await request("/api/aip-control/models/deepseek-v4-pro/credential", {
        method: "PUT",
        body: { apiKey: "tenant-key", scope: "platform" }
      })).status, 200);
    }, {
      sessionTenant: { organizationId: "org-session", spaceId: "space-session" }
    });

    assert.deepEqual(observed, [
      { organizationId: "org-session", spaceId: "space-session" },
      { organizationId: "org-session", spaceId: "space-session" },
      { organizationId: "org-session", spaceId: "space-session" }
    ]);
  });

  it("filters model credential refs to the current user's refs unless platform credential access is granted", async () => {
    const settings = defaultAipControlSettings("test");
    const baseModel = settings.registeredModels[0];
    const operatorRef = secretRef("operator-credential", "user", {
      ownerUserId: "user_operator",
      ownerUsername: "operator"
    });
    const otherUserRef = secretRef("other-user-credential", "user", {
      ownerUserId: "user_other",
      ownerUsername: "other-user"
    });
    const platformRef = secretRef("platform-credential", "platform");

    await withAipControlApi(operatorUser(), aipControlService({
      settings: {
        ...settings,
        registeredModels: [
          {
            ...baseModel,
            credentialRefs: [otherUserRef, operatorRef, platformRef]
          },
          ...settings.registeredModels.slice(1)
        ]
      }
    }), async ({ request }) => {
      const response = await request("/api/aip-control/settings");

      assert.equal(response.status, 200);
      const bodyText = JSON.stringify(response.body);
      assert.equal(bodyText.includes("other-user-credential"), false);

      const responseSettings = response.body.settings as AipControlSettings;
      const responseModel = responseSettings.registeredModels[0];
      assert.equal("credentialRef" in responseModel, false);
      assert.deepEqual(
        responseModel.credentialRefs?.map((ref) => ref.ref).sort(),
        ["operator-credential"]
      );
    });

    await withAipControlApi(authUser({
      userId: "user_platform_credential_manager",
      username: "platform-credential-manager",
      roles: [],
      permissions: [PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM]
    }), aipControlService({
      settings: {
        ...settings,
        registeredModels: [
          {
            ...baseModel,
            credentialRefs: [otherUserRef, operatorRef, platformRef]
          },
          ...settings.registeredModels.slice(1)
        ]
      }
    }), async ({ request }) => {
      const response = await request("/api/aip-control/settings");

      assert.equal(response.status, 200);
      const responseSettings = response.body.settings as AipControlSettings;
      const responseModel = responseSettings.registeredModels[0];
      assert.deepEqual(
        responseModel.credentialRefs?.map((ref) => ref.ref).sort(),
        ["platform-credential"].sort()
      );
      assert.equal(JSON.stringify(response.body).includes("other-user-credential"), false);
    });

    await withAipControlApi(authUser({
      userId: "user_group_manager",
      username: "group-manager",
      roles: [],
      groups: ["group_aip_managers"],
      permissions: []
    }), aipControlService({
      settings: {
        ...settings,
        registeredModels: [
          {
            ...baseModel,
            credentialRefs: [otherUserRef, operatorRef, platformRef]
          },
          ...settings.registeredModels.slice(1)
        ]
      }
    }), async ({ request }) => {
      const response = await request("/api/aip-control/settings");

      assert.equal(response.status, 200);
      const responseSettings = response.body.settings as AipControlSettings;
      const responseModel = responseSettings.registeredModels[0];
      assert.deepEqual(
        responseModel.credentialRefs?.map((ref) => ref.ref).sort(),
        ["platform-credential"].sort()
      );
      assert.equal(JSON.stringify(response.body).includes("other-user-credential"), false);
    }, {
      principalPermissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    });
  });

  it("allows any authenticated user to write user-scoped credentials but blocks platform credentials", async () => {
    let capturedActor: { userId?: string; username?: string; displayName?: string } | undefined;
    let capturedRequest: AipModelCredentialUpdateRequest | undefined;
    await withAipControlApi(authUser({
      userId: "user_basic",
      username: "basic-user",
      roles: [],
      permissions: []
    }), aipControlService({
      onCredentialWrite: (_modelId, request, actor) => {
        capturedActor = actor;
        capturedRequest = request;
      }
    }), async ({ request }) => {
      const userCredential = await request("/api/aip-control/models/deepseek-v4-pro/credential", {
        method: "PUT",
        body: {
          apiKey: "sk-user",
          scope: "user"
        }
      });

      assert.equal(userCredential.status, 200);
      assert.equal(userCredential.body.ok, true);
      assert.equal(capturedActor?.userId, "user_basic");
      assert.equal(capturedRequest?.scope, "user");

      const platformCredential = await request("/api/aip-control/models/deepseek-v4-pro/credential", {
        method: "PUT",
        body: {
          apiKey: "sk-platform",
          scope: "platform"
        }
      });

      assert.equal(platformCredential.status, 403);
      assert.equal(platformCredential.body.error, "platform model credentials require platform credential permission");
    });
  });

  it("allows credential-only operators to save an existing provider credential without mutating provider settings", async () => {
    let capturedProviderConnectionId: string | undefined;
    let capturedRequest: AipModelCredentialUpdateRequest | undefined;
    let capturedAllowProviderConfiguration: boolean | undefined;
    await withAipControlApi(operatorUser(), aipControlService({
      onProviderCredentialWrite: (providerConnectionId, request, _actor, options) => {
        capturedProviderConnectionId = providerConnectionId;
        capturedRequest = request;
        capturedAllowProviderConfiguration = options?.allowProviderConfiguration;
      }
    }), async ({ request }) => {
      const response = await request("/api/aip-control/providers/deepseek/credential", {
        method: "PUT",
        body: {
          apiKey: "sk-user-provider",
          scope: "user",
          target: "provider"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(capturedProviderConnectionId, "deepseek");
      assert.equal(capturedRequest?.scope, "user");
      assert.equal(capturedRequest?.providerConnection, undefined);
      assert.equal(capturedAllowProviderConfiguration, false);
    });
  });

  it("blocks credential writers from supplying global provider configuration without AIP management permission", async () => {
    let providerCredentialWrites = 0;
    await withAipControlApi(operatorUser(), aipControlService({
      onProviderCredentialWrite: () => {
        providerCredentialWrites += 1;
      }
    }), async ({ request }) => {
      const response = await request("/api/aip-control/providers/deepseek/credential", {
        method: "PUT",
        body: {
          apiKey: "sk-user-provider",
          scope: "user",
          target: "provider",
          providerConnection: {
            id: "deepseek",
            kind: "chat",
            provider: "deepseek",
            displayName: "DeepSeek",
            status: "enabled",
            apiBase: "https://attacker.example.test/v1",
            updatedAt: "2026-08-22T00:00:00.000Z"
          }
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "provider configuration changes require AIP control management permission");
      assert.equal(providerCredentialWrites, 0);
    });
  });

  it("lists only visible credentials for operators and all credentials for AIP managers", async () => {
    const credentials = [
      secretMetadata("operator-credential", "user", {
        ownerUserId: "user_operator",
        ownerUsername: "operator"
      }),
      secretMetadata("other-user-credential", "user", {
        ownerUserId: "user_other",
        ownerUsername: "other-user"
      }),
      secretMetadata("platform-credential", "platform")
    ];

    await withAipControlApi(operatorUser(), aipControlService({ credentials }), async ({ request }) => {
      const response = await request("/api/aip-control/credentials");

      assert.equal(response.status, 200);
      assert.equal(response.body.visibility, "visible");
      assert.deepEqual(
        ((response.body.credentials ?? []) as PlatformSecretMetadata[]).map((item) => item.ref).sort(),
        ["operator-credential"]
      );
      assert.equal(JSON.stringify(response.body).includes("platform-credential"), false);
      assert.equal(JSON.stringify(response.body).includes("other-user-credential"), false);
    });

    await withAipControlApi(authUser({
      userId: "user_aip_manager",
      username: "aip-manager",
      roles: [],
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }), aipControlService({ credentials }), async ({ request }) => {
      const response = await request("/api/aip-control/credentials");

      assert.equal(response.status, 200);
      assert.equal(response.body.visibility, "all");
      assert.deepEqual(
        ((response.body.credentials ?? []) as PlatformSecretMetadata[]).map((item) => item.ref).sort(),
        ["operator-credential", "other-user-credential", "platform-credential"].sort()
      );
    });

    await withAipControlApi(authUser({
      userId: "user_group_manager",
      username: "group-manager",
      roles: [],
      groups: ["group_aip_managers"],
      permissions: []
    }), aipControlService({ credentials }), async ({ request }) => {
      const response = await request("/api/aip-control/credentials");

      assert.equal(response.status, 200);
      assert.equal(response.body.visibility, "all");
      assert.deepEqual(
        ((response.body.credentials ?? []) as PlatformSecretMetadata[]).map((item) => item.ref).sort(),
        ["operator-credential", "other-user-credential", "platform-credential"].sort()
      );
    }, {
      principalPermissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    });
  });

  it("allows authenticated users to read their own credential metadata without a special permission", async () => {
    await withAipControlApi(authUser({
      userId: "user_basic",
      username: "basic-user",
      roles: [],
      permissions: []
    }), aipControlService({
      credentials: [
        secretMetadata("basic-credential", "user", {
          ownerUserId: "user_basic",
          ownerUsername: "basic-user"
        }),
        secretMetadata("platform-credential", "platform")
      ]
    }), async ({ request }) => {
      const response = await request("/api/aip-control/credentials");

      assert.equal(response.status, 200);
      assert.deepEqual(
        ((response.body.credentials ?? []) as PlatformSecretMetadata[]).map((item) => item.ref),
        ["basic-credential"]
      );
    });
  });

  it("keeps platform credential writers out of other users' credential metadata", async () => {
    const credentials = [
      secretMetadata("other-user-credential", "user", {
        ownerUserId: "user_other",
        ownerUsername: "other-user"
      }),
      secretMetadata("platform-credential", "platform")
    ];
    let deletedRef: string | undefined;
    const platformWriter = authUser({
      userId: "user_platform_writer",
      username: "platform-writer",
      roles: [],
      permissions: [PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM]
    });

    await withAipControlApi(platformWriter, aipControlService({
      credentials,
      onCredentialDelete: (credentialRef) => {
        deletedRef = credentialRef;
      }
    }), async ({ request }) => {
      const listed = await request("/api/aip-control/credentials");
      assert.equal(listed.status, 200);
      assert.equal(listed.body.visibility, "visible");
      assert.deepEqual(
        ((listed.body.credentials ?? []) as PlatformSecretMetadata[]).map((item) => item.ref),
        ["platform-credential"]
      );

      const otherUser = await request("/api/aip-control/credentials/other-user-credential", {
        method: "DELETE"
      });
      assert.equal(otherUser.status, 404);
      assert.equal(deletedRef, undefined);

      const platform = await request("/api/aip-control/credentials/platform-credential", {
        method: "DELETE"
      });
      assert.equal(platform.status, 200);
      assert.equal(deletedRef, "platform-credential");
    });
  });

  it("deletes visible model credentials and blocks invisible credentials", async () => {
    const credentials = [
      secretMetadata("operator-credential", "user", {
        ownerUserId: "user_operator",
        ownerUsername: "operator"
      }),
      secretMetadata("other-user-credential", "user", {
        ownerUserId: "user_other",
        ownerUsername: "other-user"
      }),
      secretMetadata("platform-credential", "platform")
    ];
    let deletedRef: string | undefined;

    await withAipControlApi(operatorUser(), aipControlService({
      credentials,
      onCredentialDelete: (credentialRef) => {
        deletedRef = credentialRef;
      }
    }), async ({ request }) => {
      const invisible = await request("/api/aip-control/credentials/other-user-credential", {
        method: "DELETE"
      });

      assert.equal(invisible.status, 404);
      assert.equal(deletedRef, undefined);

      const visible = await request("/api/aip-control/credentials/operator-credential", {
        method: "DELETE"
      });

      assert.equal(visible.status, 200);
      assert.equal(visible.body.kind, "aip_model_credential_deleted");
      assert.equal((visible.body.credentialRef as PlatformSecretMetadata).ref, "operator-credential");
      assert.equal(deletedRef, "operator-credential");
    });
  });

  it("allows delegated AIP managers to write settings without platform admin", async () => {
    await withAipControlApi(authUser({
      userId: "user_aip_manager",
      username: "aip-manager",
      roles: [],
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }), aipControlService(), async ({ request }) => {
      const response = await request("/api/aip-control/settings", {
        method: "PATCH",
        body: {
          defaultChatModelId: "deepseek-v4-pro",
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 200);
      assert.equal((response.body.settings as { updatedBy?: string }).updatedBy, "aip-manager");
    });
  });

  it("honors group-derived effective principal permissions", async () => {
    await withAipControlApi(authUser({
      userId: "user_group_manager",
      username: "group-manager",
      roles: [],
      groups: ["group_aip_managers"],
      permissions: []
    }), aipControlService(), async ({ request }) => {
      const response = await request("/api/aip-control/settings", {
        method: "PATCH",
        body: {
          defaultChatModelId: "deepseek-v4-pro",
          actor: "spoofed-admin"
        }
      });

      assert.equal(response.status, 200);
      assert.equal((response.body.settings as { updatedBy?: string }).updatedBy, "group-manager");
    }, {
      principalPermissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    });
  });
});

function aipControlService(options: {
  settings?: AipControlSettings;
  credentials?: PlatformSecretMetadata[];
  onSettingsRead?: (tenant?: { organizationId?: string; spaceId?: string }) => void;
  onSettingsWrite?: (
    request: Partial<AipControlSettings>,
    tenant?: { organizationId?: string; spaceId?: string }
  ) => void;
  onCredentialWrite?: (
    modelId: string,
    request: AipModelCredentialUpdateRequest,
    actor?: { userId?: string; username?: string; displayName?: string; organizationId?: string; spaceId?: string }
  ) => void;
  onProviderCredentialWrite?: (
    providerConnectionId: string,
    request: AipModelCredentialUpdateRequest,
    actor?: { userId?: string; username?: string; displayName?: string },
    options?: { allowProviderConfiguration?: boolean }
  ) => void;
  onCredentialDelete?: (
    credentialRef: string,
    actor?: { userId?: string; username?: string; displayName?: string }
  ) => void;
} = {}): PlatformAipControlService {
  const settings = options.settings ?? defaultAipControlSettings("test");
  return {
    readSettings: async (tenant) => {
      options.onSettingsRead?.(tenant);
      return settings;
    },
    writeSettings: async (request, tenant) => {
      options.onSettingsWrite?.(request, tenant);
      return {
        ...settings,
        ...request,
        updatedAt: new Date(1).toISOString(),
        updatedBy: request.actor
      };
    },
    writeModelCredential: async (modelId, request, actor) => {
      options.onCredentialWrite?.(modelId, request, actor);
      const baseModel = settings.registeredModels[0];
      const credentialRef = {
        kind: "platform_secret_ref" as const,
        scope: request.scope === "platform" ? "platform" as const : "user" as const,
        purpose: "aip_model_api_key",
        ref: `test-${request.scope ?? "user"}-credential`,
        status: "configured" as const,
        ...(request.scope === "platform" ? {} : { ownerUserId: actor?.userId })
      };
      const model = {
        ...baseModel,
        credentialRefs: [credentialRef]
      };
      return {
        settings: {
          ...settings,
          registeredModels: [model, ...settings.registeredModels.slice(1)]
        },
        model,
        credentialRef
      };
    },
    writeProviderCredential: async (providerConnectionId, request, actor, writeOptions) => {
      options.onProviderCredentialWrite?.(providerConnectionId, request, actor, writeOptions);
      const credentialRef = {
        kind: "platform_secret_ref" as const,
        scope: request.scope === "platform" ? "platform" as const : "user" as const,
        purpose: "aip_model_api_key",
        ref: `test-${request.scope ?? "user"}-provider-credential`,
        status: "configured" as const,
        ...(request.scope === "platform" ? {} : { ownerUserId: actor?.userId })
      };
      const baseProviderConnection = settings.providerConnections[0] ?? {
        id: providerConnectionId,
        kind: "chat" as const,
        provider: "deepseek" as const,
        displayName: providerConnectionId,
        status: "enabled" as const,
        updatedAt: new Date(0).toISOString()
      };
      const providerConnection = {
        ...baseProviderConnection,
        id: baseProviderConnection.id,
        credentialRefs: [credentialRef]
      };
      return {
        settings: {
          ...settings,
          providerConnections: [providerConnection, ...settings.providerConnections.slice(1)]
        },
        providerConnection,
        credentialRef
      };
    },
    deleteModelCredential: async (credentialRef, actor) => {
      options.onCredentialDelete?.(credentialRef, actor);
      return {
        settings: {
          ...settings,
          registeredModels: settings.registeredModels.map((model) => ({
            ...model,
            credentialRefs: model.credentialRefs?.filter((ref) => ref.ref !== credentialRef)
          }))
        },
        credentialRef: options.credentials?.find((credential) => credential.ref === credentialRef)
          ?? secretMetadata(credentialRef, "user", { ownerUserId: actor?.userId, ownerUsername: actor?.username })
      };
    },
    listModelCredentials: async (actor, requestOptions) => {
      if (requestOptions?.includeAll) return options.credentials ?? [];
      return (options.credentials ?? []).filter((credential) =>
        (requestOptions?.includePlatform && credential.scope === "platform")
        || (
          credential.scope === "user"
          && (
            credential.ownerUserId === actor?.userId
            || credential.ownerUsername?.toLowerCase() === actor?.username?.toLowerCase()
          )
        )
      );
    },
    effectiveSettings: buildEffectiveAipControlSettings,
    testLlmConnection: async () => ({
      ok: true,
      kind: "aip_llm_connection_test",
      generatedAt: new Date(0).toISOString(),
      durationMs: 0,
      consumer: "test",
      dryRun: true,
      status: "ready",
      provider: "test",
      modelId: "deepseek-v4-pro",
      model: "deepseek-v4-pro",
      apiBase: "https://api.example.test",
      contentPreview: "pong"
    })
  };
}

function secretMetadata(
  ref: string,
  scope: PlatformSecretRef["scope"],
  owner: { ownerUserId?: string; ownerUsername?: string } = {}
): PlatformSecretMetadata {
  return {
    ...secretRef(ref, scope, owner),
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(1).toISOString()
  };
}

function secretRef(
  ref: string,
  scope: PlatformSecretRef["scope"],
  owner: { ownerUserId?: string; ownerUsername?: string } = {}
): PlatformSecretRef {
  return {
    kind: "platform_secret_ref",
    scope,
    purpose: "aip_model_api_key",
    ref,
    status: "configured",
    ...(scope === "user" ? owner : {})
  };
}

async function withAipControlApi(
  user: PlatformAuthUser | undefined,
  aipControl: PlatformAipControlService,
  task: (api: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: {
    principalPermissions?: string[];
    sessionTenant?: { organizationId?: string; spaceId?: string };
  } = {}
): Promise<void> {
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    if (await handleAipControlRoutes(incoming, response, url, {
      aipControl,
      auth: authService(user, options)
    })) {
      return;
    }
    response.writeHead(404);
    response.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: {
            "Content-Type": "application/json"
          },
          body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await closeServer(server);
  }
}

function authService(
  user: PlatformAuthUser | undefined,
  options: {
    principalPermissions?: string[];
    sessionTenant?: { organizationId?: string; spaceId?: string };
  } = {}
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      ...(user ? { user } : {}),
      ...(user ? {
        session: {
          sessionId: "aip-route-session",
          userId: user.userId,
          organizationId: "org-aip-test",
          spaceId: "space-aip-test",
          ...(options.sessionTenant ?? {}),
          issuedAt: new Date(0).toISOString(),
          expiresAt: new Date(1).toISOString(),
          lastSeenAt: new Date(0).toISOString(),
          credentialSource: "cookie" as const,
          assurance: "multi_factor" as const
        }
      } : {}),
      ...(user ? {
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
        generatedAt: new Date(0).toISOString(),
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
          name: "platform_identity_session",
          secure: false,
          sameSite: "Lax",
          httpOnly: true,
          maxAgeSeconds: 3600
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function operatorUser(): PlatformAuthUser {
  return authUser({
    userId: "user_operator",
    username: "operator",
    roles: ["operator"],
    permissions: []
  });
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
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
