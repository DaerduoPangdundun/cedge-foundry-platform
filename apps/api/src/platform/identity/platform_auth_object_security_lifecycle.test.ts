import assert from "node:assert/strict";
import test from "node:test";
import {
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PlatformAuthError,
  platformAuthAuthorizationModel,
  publicUser
} from "./platform_auth_model.js";
import { MemoryPlatformAuthRepository } from "./platform_auth_memory_repository.test_support.js";
import {
  createStoredPlatformAuthGroup,
  createStoredPlatformAuthUser
} from "./platform_auth_service_helpers.js";
import { createPlatformAuthPrincipalOperations } from "./platform_auth_service_principals.js";
import {
  createStoredServiceAccount,
  createStoredServiceAccountUser
} from "./platform_auth_service_session_helpers.js";
import { createPlatformAuthServiceAccountOperations } from "./platform_auth_service_service_accounts.js";

test("principal deletion fails closed while active object policies reference the user or group", async () => {
  const repository = new MemoryPlatformAuthRepository();
  const adminRecord = await createStoredPlatformAuthUser({
    username: "security-admin",
    password: "security-admin-password-2026",
    permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE]
  });
  const targetUser = await createStoredPlatformAuthUser({
    username: "policy-user",
    password: "policy-user-password-2026"
  }, { actor: publicUser(adminRecord), admin: false });
  const targetGroup = createStoredPlatformAuthGroup({ name: "policy-group" }, { actor: publicUser(adminRecord) });
  const serviceAccount = await createStoredServiceAccount({ name: "policy-service" }, adminRecord);
  const serviceAccountUser = await createStoredServiceAccountUser(serviceAccount, {}, []);
  await repository.createUser(adminRecord);
  await repository.createUser(targetUser);
  await repository.createUser(serviceAccountUser);
  await repository.createGroup(targetGroup);
  await repository.createServiceAccount(serviceAccount);
  const referenceUsage = async (request: { userIds: string[]; groupIds: string[] }) => ({
    total: request.userIds.includes(targetUser.userId)
      || request.userIds.includes(serviceAccount.userId)
      || request.groupIds.includes(targetGroup.groupId)
      || request.groupIds.includes(targetGroup.name)
      ? 1
      : 0,
    usages: []
  });
  const operations = createPlatformAuthPrincipalOperations({
    repository,
    requireAuthorizationModel: async () => platformAuthAuthorizationModel(),
    objectSecurityReferenceUsage: referenceUsage
  });
  const serviceAccountOperations = createPlatformAuthServiceAccountOperations({
    repository,
    requireAuthorizationModel: async () => platformAuthAuthorizationModel(),
    objectSecurityReferenceUsage: referenceUsage
  });
  const admin = publicUser(adminRecord);
  const tenant = { organizationId: admin.organizationId, spaceId: admin.defaultSpaceId };

  await assert.rejects(
    operations.deleteUser(targetUser.userId, { expectedUpdatedAt: targetUser.updatedAt }, admin),
    (error: unknown) => error instanceof PlatformAuthError
      && error.status === 409
      && /referenced by 1 active object security policy/i.test(error.message)
  );
  await assert.rejects(
    operations.deleteGroup(targetGroup.groupId, { expectedUpdatedAt: targetGroup.updatedAt }, admin),
    (error: unknown) => error instanceof PlatformAuthError
      && error.status === 409
      && /referenced by 1 active object security policy/i.test(error.message)
  );
  await assert.rejects(
    serviceAccountOperations.deleteServiceAccount(serviceAccount.serviceAccountId, { expectedUpdatedAt: serviceAccount.updatedAt }, admin),
    (error: unknown) => error instanceof PlatformAuthError
      && error.status === 409
      && /service account is referenced by 1 active object security policy/i.test(error.message)
  );
  assert.notEqual(await repository.getUser(targetUser.userId, tenant), null);
  assert.notEqual(await repository.getGroup(targetGroup.groupId, tenant), null);
  assert.notEqual(await repository.getServiceAccount(serviceAccount.serviceAccountId, tenant), null);
});

test("principal deletion fails closed when object-policy usage resolution is unavailable", async () => {
  const repository = new MemoryPlatformAuthRepository();
  const adminRecord = await createStoredPlatformAuthUser({
    username: "security-admin",
    password: "security-admin-password-2026",
    permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
  });
  const targetUser = await createStoredPlatformAuthUser({
    username: "policy-user",
    password: "policy-user-password-2026"
  }, { actor: publicUser(adminRecord), admin: false });
  await repository.createUser(adminRecord);
  await repository.createUser(targetUser);
  const operations = createPlatformAuthPrincipalOperations({
    repository,
    requireAuthorizationModel: async () => platformAuthAuthorizationModel()
  });

  await assert.rejects(
    operations.deleteUser(targetUser.userId, { expectedUpdatedAt: targetUser.updatedAt }, publicUser(adminRecord)),
    (error: unknown) => error instanceof PlatformAuthError
      && error.status === 503
      && /usage validation is unavailable/i.test(error.message)
  );
});
