import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { nowIso, platformAuthAuthorizationModel, type PlatformAuthPermissionContribution, type PlatformAuthService } from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  canonicalizeLegacyPlatformAdminGroup,
  canonicalizeLegacyPlatformAdminUser
} from "../service/platform_auth_service_helpers.js";
import { ensureGoogleIdentitySource } from "./platform_auth_service_identity_sources.js";
import { platformSystemTenantScope } from "../../tenancy/platform_tenant_scope.js";

type PlatformAuthInitializationOperations = Pick<PlatformAuthService, "ready">;

export function createPlatformAuthInitializationOperations({
  repository,
  appRoot,
  storage,
  persistence,
  httpFetch,
  permissionContributions
}: {
  repository: PlatformAuthRepository;
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  httpFetch: typeof fetch;
  permissionContributions?: readonly PlatformAuthPermissionContribution[];
}): PlatformAuthInitializationOperations {
  async function removeLegacyPlatformAdminAssignments(): Promise<void> {
    const migratedAt = nowIso();
    const bootstrapTenant = platformSystemTenantScope();
    for (const user of await repository.listUsers(bootstrapTenant)) {
      const migrated = canonicalizeLegacyPlatformAdminUser(user, migratedAt);
      if (!migrated) continue;
      await repository.commitUserSecurityMutation(migrated, undefined, {
          eventType: "auth.legacy_admin_role_removed",
          payload: {
            fromRole: "admin",
            toRole: "platform-admin",
            removedRedundantRole: user.roles.some((role) => role.toLowerCase() === "operator"),
            removedRedundantPermission: user.permissions.some((permission) => permission.toLowerCase() === "platform.admin")
          }
      });
    }
    for (const group of await repository.listGroups(bootstrapTenant)) {
      const migrated = canonicalizeLegacyPlatformAdminGroup(group, migratedAt);
      if (!migrated) continue;
      await repository.commitGroupLifecycle(migrated, "update", {
          eventType: "auth.legacy_admin_role_removed",
          payload: {
            groupId: migrated.groupId,
            fromRole: "admin",
            toRole: "platform-admin",
            removedRedundantRole: group.roles.some((role) => role.toLowerCase() === "operator"),
            removedRedundantPermission: group.permissions.some((permission) => permission.toLowerCase() === "platform.admin")
          }
      });
    }
  }

  return {
    ready: async () => {
      await repository.ready();
      await repository.upsertAuthorizationModel(platformAuthAuthorizationModel(permissionContributions));
      await removeLegacyPlatformAdminAssignments();
      await ensureGoogleIdentitySource(repository, appRoot, storage, persistence, httpFetch);
    }
  };
}
