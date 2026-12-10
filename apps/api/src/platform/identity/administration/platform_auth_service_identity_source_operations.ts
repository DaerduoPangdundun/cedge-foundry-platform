import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import {
  assertPlatformPermission,
  nextUpdatedAt,
  PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
  PlatformAuthError,
  publicIdentitySource,
  requiredExpectedUpdatedAt,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthIdentitySourceDirectoryQuery,
  type PlatformAuthService,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthUser
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import { assertExternalLoginSource, identitySourceVisibleToScope } from "../login/platform_auth_service_external_login.js";
import {
  createStoredPlatformAuthIdentitySource,
  listPlatformAuthUserGroups,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import {
  deleteIdentitySourceWithClientSecret,
  identitySourceCounts,
  identitySourceCountsByRealm,
  persistIdentitySourceWithClientSecret,
  updateStoredIdentitySource,
  withOidcDiscovery
} from "./platform_auth_service_identity_sources.js";

const IDENTITY_SOURCE_DIRECTORY_DEFAULT_LIMIT = 100;
const IDENTITY_SOURCE_DIRECTORY_MAX_LIMIT = 100;

function identitySourceDirectoryLimit(value: number | undefined): number {
  return Math.max(1, Math.min(IDENTITY_SOURCE_DIRECTORY_MAX_LIMIT, Math.floor(value ?? IDENTITY_SOURCE_DIRECTORY_DEFAULT_LIMIT)));
}

export function createPlatformAuthIdentitySourceOperations({
  repository,
  appRoot,
  storage,
  persistence,
  httpFetch,
  requireAuthorizationModel
}: {
  repository: PlatformAuthRepository;
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  httpFetch: typeof fetch;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
}) {
  async function requireManager(actor: PlatformAuthUser) {
    const scope = userTenantScope(actor);
    const groups = await listPlatformAuthUserGroups(repository, actor);
    assertPlatformPermission(
      actor,
      PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
      "identity source management permission is required",
      groups,
      await requireAuthorizationModel()
    );
    return scope;
  }

  async function prepare(
    source: PlatformAuthStoredIdentitySource,
    options: { forceDiscovery?: boolean } = {}
  ): Promise<PlatformAuthStoredIdentitySource> {
    const discovered = await withOidcDiscovery(source, httpFetch, options);
    if (discovered.status === "active" && discovered.loginEnabled) assertExternalLoginSource(discovered);
    return discovered;
  }

  return {
    listIdentitySources: async (actor: PlatformAuthUser, query: PlatformAuthIdentitySourceDirectoryQuery = {}) => {
      const actorScope = await requireManager(actor);
      const limit = identitySourceDirectoryLimit(query.limit);
      const [storedSources, summary] = await Promise.all([
        repository.listIdentitySourceDirectory(actorScope, {
          cursorName: query.cursorName,
          cursorSourceId: query.cursorSourceId,
          limit: limit + 1
        }),
        repository.countIdentitySources(actorScope)
      ]);
      const truncated = storedSources.length > limit;
      const visibleSources = storedSources.slice(0, limit);
      const last = visibleSources.at(-1);
      const countsByRealm = await identitySourceCountsByRealm(repository, visibleSources, actorScope);
      return {
        ok: true as const,
        items: visibleSources.map((source) =>
          publicIdentitySource(source, countsByRealm.get(source.realmId) ?? { users: 0, groups: 0 })
        ),
        summary,
        page: {
          limit,
          nextCursor: truncated && last ? { name: last.name, sourceId: last.sourceId } : null
        }
      };
    },
    createIdentitySource: async (
      request: Parameters<typeof createStoredPlatformAuthIdentitySource>[0] & { clientSecret?: string },
      actor: PlatformAuthUser
    ) => {
      const actorScope = await requireManager(actor);
      const prepared = await prepare(createStoredPlatformAuthIdentitySource(request, { actor }));
      const source = await persistIdentitySourceWithClientSecret(
        prepared,
        request.clientSecret,
        actor,
        appRoot,
        storage,
        persistence,
        async (candidate) => {
          await repository.commitIdentitySourceLifecycle(candidate, "create", {
              eventType: "auth.identity_source_created",
              actorUserId: actor.userId,
              payload: {
                realmId: candidate.realmId,
                type: candidate.type,
                status: candidate.status,
                clientSecretConfigured: Boolean(candidate.clientSecretRef)
              }
          });
        }
      );
      return { ok: true as const, source: publicIdentitySource(source, { users: 0, groups: 0 }) };
    },
    updateIdentitySource: async (
      sourceId: string,
      request: Parameters<PlatformAuthService["updateIdentitySource"]>[1],
      actor: PlatformAuthUser
    ) => {
      const actorScope = await requireManager(actor);
      const existing = await repository.getIdentitySource(sourceId, actorScope);
      if (!existing || !identitySourceVisibleToScope(existing, actorScope)) throw new PlatformAuthError("identity source not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "identity source");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("identity source changed since it was loaded; refresh before saving", 409);
      }
      if (existing.type === "internal") throw new PlatformAuthError("internal identity source is managed by the platform", 409);
      const counts = await identitySourceCounts(repository, existing.realmId, actorScope);
      const prepared = await prepare({
        ...updateStoredIdentitySource(existing, request),
        updatedAt: nextUpdatedAt(existing.updatedAt)
      }, {
        forceDiscovery: request.issuer !== undefined || request.discoveryUrl !== undefined
      });
      const updated = await persistIdentitySourceWithClientSecret(
        prepared,
        request.clientSecret,
        actor,
        appRoot,
        storage,
        persistence,
        async (candidate) => {
          await repository.commitIdentitySourceLifecycle(candidate, "update", {
              eventType: "auth.identity_source_updated",
              actorUserId: actor.userId,
              payload: {
                realmId: candidate.realmId,
                type: candidate.type,
                status: candidate.status,
                loginEnabled: candidate.loginEnabled,
                clientSecretConfigured: Boolean(candidate.clientSecretRef)
              }
          }, expectedUpdatedAt);
        }
      );
      return { ok: true as const, source: publicIdentitySource(updated, counts) };
    },
    deleteIdentitySource: async (
      sourceId: string,
      request: Parameters<PlatformAuthService["deleteIdentitySource"]>[1],
      actor: PlatformAuthUser
    ) => {
      const actorScope = await requireManager(actor);
      const existing = await repository.getIdentitySource(sourceId, actorScope);
      if (!existing || !identitySourceVisibleToScope(existing, actorScope)) throw new PlatformAuthError("identity source not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "identity source");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("identity source changed since it was loaded; refresh before saving", 409);
      }
      if (existing.type === "internal") throw new PlatformAuthError("internal identity source is managed by the platform", 409);
      const { users: userCount, groups: groupCount } = await identitySourceCounts(repository, existing.realmId, actorScope);
      if (userCount || groupCount) throw new PlatformAuthError("identity source still has users or groups", 409);
      const clientSecretDeleted = await deleteIdentitySourceWithClientSecret(
        existing,
        actor,
        appRoot,
        storage,
        persistence,
        async () => {
          await repository.commitIdentitySourceLifecycle(existing, "delete", {
              eventType: "auth.identity_source_deleted",
              actorUserId: actor.userId,
              payload: {
                realmId: existing.realmId,
                type: existing.type,
                status: existing.status,
                clientSecretDeleted: Boolean(existing.clientSecretRef)
              }
          }, expectedUpdatedAt);
        }
      );
      return { ok: true as const, sourceId: existing.sourceId, realmId: existing.realmId, userCount, groupCount, clientSecretDeleted };
    }
  };
}
