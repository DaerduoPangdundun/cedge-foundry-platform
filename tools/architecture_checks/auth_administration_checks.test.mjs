import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  checkAuthAdministrationPermissionBoundary,
  checkAuthServiceAccountRouteBoundary
} from "./auth_administration_checks.mjs";

test("guards service-account ownership in the backing user's space before user mutations", () => {
  const file = "apps/api/src/platform/identity/administration/platform_auth_service_principals.ts";
  const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const inspect = text => {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, text, errors);
    return errors;
  };
  assert.deepEqual(inspect(source), []);
  for (const call of ["getServiceAccountByUserId(user.userId, home)", "listServiceAccounts(home)"]) {
    const broken = source.replace(call, call.replace("home", "actorScope"));
    assert.ok(inspect(broken).some(error => error.includes("backing user's home space")));
  }
  for (const operation of ["updated", "deleted"]) {
    const broken = source.replace(`await requireManagedUser(repository, existing, "${operation}")`, "");
    assert.ok(inspect(broken).some(error => error.includes("must not bypass the service-account lifecycle")));
  }
});

test("rejects reuse of auth.users.manage for identity source administration", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
      "identity source management permission is required");`,
    errors
  );
  assert.equal(errors.some((error) => error.includes("must not reuse auth.users.manage")), true);
});

test("keeps service-account and API-key routes in their dedicated boundary", () => {
  const errors = [];
  checkAuthServiceAccountRouteBoundary(
    "apps/api/src/routes/auth_service_account_routes.ts",
    `export async function handleAuthServiceAccountRoutes() {
       return auth.listServiceAccounts();
     }
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     /api/auth/service-accounts/:serviceAccountId/api-keys/:apiKeyId`,
    errors
  );
  assert.equal(
    errors.some((error) => error.includes("auth.listServiceAccountApiKeys")),
    true
  );

  const delegationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/auth_administration.ts",
    "PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE",
    delegationErrors
  );
  assert.equal(
    delegationErrors.some((error) => error.includes("dedicated module")),
    true
  );
});

test("rejects repeated authentication-session reads within one request", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/http/route_session_auth.ts",
    "const session = await auth.currentSession(request);",
    errors
  );
  assert.match(errors.join("\n"), /one immutable session snapshot per request/);
});

test("keeps tenant sessions out of the identity-provider panel", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx",
    `const canManage = sessionHasPlatformPermission(session, AUTH_USERS_MANAGE_PERMISSION);
     apiGet("/api/auth/admin/sessions");`,
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx: identity sources and tenant sessions must not share auth.users.manage",
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx: authentication panel must enforce AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION",
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx: identity-provider administration must not own tenant session operations",
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx: identity-source paging and CSV export must delegate to the shared bounded directory client"
  ]);
});

test("accepts centralized bounded authentication directory clients", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/shared/authDirectories.ts",
    `collectCursorPages
     loadCompleteAdminSessionDirectory
     loadCompleteIdentitySourceDirectory
     loadCompleteAuditEventDirectory
     loadCompleteServiceAccountDirectory
     loadCompleteServiceAccountApiKeyDirectory
     loadCompleteUserDirectory
     loadCompleteGroupDirectory
     mapWithConcurrency
     maxItems
     signal: options.signal
     throw new Error("directory ended early")`,
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects authentication directory clients without cancellation and item budgets", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/shared/authDirectories.ts",
    `collectCursorPages
     loadCompleteAdminSessionDirectory
     loadCompleteIdentitySourceDirectory
     loadCompleteAuditEventDirectory
     throw new Error("directory ended early")`,
    errors
  );
  assert.match(errors.join("\n"), /bounded, cancellable cursor traversal \(maxItems\)/);
  assert.match(errors.join("\n"), /bounded, cancellable cursor traversal \(signal: options.signal\)/);
});

test("accepts shared Control Panel user and group directory consumers", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/ContactInformationPanel.tsx",
    `AUTH_USERS_MANAGE_PERMISSION userDirectoryPath loadCompleteUserDirectory mergeKeyedItems
     new AbortController()
     controller.abort()`,
    errors
  );
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/marketplace/RemoteMarketplaceStoresPanel.tsx",
    `loadCompleteGroupDirectory
     new AbortController()
     controller.abort()`,
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects inline Control Panel user and group directory traversal", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/ContactInformationPanel.tsx",
    "contact directory pagination returned a repeated cursor",
    errors
  );
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/marketplace/RemoteMarketplaceStoresPanel.tsx",
    'apiGet("/api/auth/groups?limit=100")',
    errors
  );
  assert.equal(errors.some((error) => error.includes("shared user directory client")), true);
  assert.equal(errors.some((error) => error.includes("shared group directory client")), true);
});

test("rejects unbounded or tenant-wide personal session reads", () => {
  const serviceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_sessions.ts",
    `listOwnSessions(actor) { return repository.listSessions(actor.userId, actorScope, { limit: 100 }); }
     listSessions: async () => repository.countSessions(actorScope)
     revokeOwnSession: async () => {}
     revokeSession: async () => {}
     logout: async () => {}
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     PlatformAuthSessionCompensationError
     await repository.updateUser(previousUser)
     await repository.deleteSession(session.sessionId)
     const previous = { ...session }
     await repository.restoreSession(previous)
     limit: limit + 1
     nextCursor
     truncated`,
    serviceErrors
  );
  assert.equal(serviceErrors.some((error) => error.includes("personal session reads must expose exact user-scoped totals")), true);

  const frontendErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/auth/useAccountSettingsController.ts",
    `apiGet("/api/auth/admin/sessions")`,
    frontendErrors
  );
  assert.equal(frontendErrors.some((error) => error.includes("must traverse the bounded self-session cursor and provide one self-scoped bulk sign-out action")), true);
  assert.equal(frontendErrors.some((error) => error.includes("must not load the tenant session directory")), true);
});

test("rejects authentication summaries that still load tenant sessions", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/control_panel/control_panel.ts",
    `if (module.moduleId === "authentication") {
       await identityAccess.sessions(actor);
     }
     if (module.moduleId === "session-management") {}
     const descriptor = { moduleId: "session-management", managePermission: AUTH_SESSIONS_MANAGE_PERMISSION };`,
    errors
  );
  assert.equal(errors.some((error) => error.includes("authentication summaries must not read tenant sessions")), true);
});

test("rejects Control Panel settings reads that bypass module read permissions", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/control_panel.ts",
    "const actor = await requireControlPanelReader(request, context);",
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/routes/control_panel.ts: Control Panel settings reads must enforce each module readPermission",
    "apps/api/src/routes/control_panel.ts: Control Panel module reads must fall back to platform.admin",
    "apps/api/src/routes/control_panel.ts: approval routes must validate bounded filters and paired cursor fields"
  ]);
});

test("rejects incomplete platform administrators and the removed admin role", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_model.ts",
    `admin: [PLATFORM_PERMISSION_PLATFORM_ADMIN],
     "platform-admin": [PLATFORM_PERMISSION_PLATFORM_ADMIN],
     operator: [PLATFORM_PERMISSION_AGENT_RUN]`,
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/platform/identity/platform_auth_model.ts: object-security administration must remain an independently assignable authorization grant",
    "apps/api/src/platform/identity/platform_auth_model.ts: platform-admin must retain every built-in platform permission",
    "apps/api/src/platform/identity/platform_auth_model.ts: the removed admin role must not remain in the authorization model",
    "apps/api/src/platform/identity/platform_auth_model.ts: default new-user roles must come from authorization-model metadata",
    "apps/api/src/platform/identity/platform_auth_model.ts: the grants-all permission must not reuse the platform administrator role label"
  ]);
});

test("rejects PostgreSQL authorization reads that erase role assignment metadata", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_postgres_repository.ts",
    "roles: roleRows.rows.map(mapStoredRole)",
    errors
  );
  assert.equal(errors.some((error) => error.includes("must restore built-in role assignment metadata")), true);
  assert.equal(errors.some((error) => error.includes("must delete built-in roles removed from the model")), true);
});

test("rejects backend grant checks that trust frontend role assignability", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts",
    "if (hasPlatformPermission(actor, platformAdmin)) return;",
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts: grant checks must validate role and permission descriptors before permission expansion",
    "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts: the removed admin role must be rejected even when it already exists on a record",
    "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts: update grant checks must compare permission deltas instead of revalidating preserved grants"
  ]);
});

test("rejects principal update paths that do not pass existing grants into authorization checks", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/administration/platform_auth_service_principals.ts",
    `PLATFORM_PERMISSION_AUTH_USERS_MANAGE
     updateUser: async () => assertGrantableAuthGrants(actor, groups, authorizationModel, request);
     updateGroup: async () => assertGrantableAuthGrants(actor, groups, authorizationModel, request);`,
    errors
  );
  assert.equal(errors.some((error) => error.includes("user and group updates must validate only newly added grants")), true);
});

test("rejects a stacked organization-permissions page that drops role assignability", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx",
    "return <section>all administration surfaces</section>;",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx: user and group creation must use collapsed Blueprint progressive flows",
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx: users, groups, and the authorization model must remain separated by Blueprint tabs",
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx: role choices must preserve backend assignability metadata",
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx: new-user defaults must be derived from authorization-model metadata",
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx: group choices must use stable group ids rather than mutable names"
  ]);
});

test("rejects free-text service-account grant editors", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx",
    `AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION
     updateNewServiceAccountForm({ roles: event.currentTarget.value })`,
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx: service-account creation must use the Control Panel namespace and collapsed Blueprint flow",
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx: service-account paging and CSV export must delegate to bounded shared account and API-key clients",
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx: service-account grant editors must use the shared Blueprint grant catalog",
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx: service-account roles must not fall back to comma-separated free text"
  ]);
});

test("rejects physical deletion disguised as service-account API key revocation", () => {
  const serviceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_service_accounts.ts",
    `deleteServiceAccountApiKey: async () => {
       await repository.deleteApiKey(apiKeyId);
       return { apiKey: { status: "revoked" } };
     }
     PlatformAuthServiceAccountApiKey`,
    serviceErrors
  );
  assert.equal(serviceErrors.some((error) => error.includes("atomically preserve their audit records")), true);
  assert.equal(serviceErrors.some((error) => error.includes("must not physically delete")), true);

  const repositoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_postgres_repository.ts",
    "delete from platform_auth_api_keys where api_key_id = $1",
    repositoryErrors
  );
  assert.equal(repositoryErrors.some((error) => error.includes("atomic active-to-revoked transition")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("remain available for audit")), true);

  const filteredListErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_postgres_repository.ts",
    `update platform_auth_api_keys set status = 'revoked' where status <> 'revoked';
     return Boolean(result.rowCount);
     select * from platform_auth_api_keys where service_account_id = $3 and status <> 'revoked'`,
    filteredListErrors
  );
  assert.equal(filteredListErrors.some((error) => error.includes("listings must retain revoked")), true);

  const routeErrors = [];
  checkAuthServiceAccountRouteBoundary(
    "apps/api/src/routes/auth_service_account_routes.ts",
    `const route = "/api/auth/service-accounts/:serviceAccountId/api-keys/:apiKeyId";
     await auth.deleteServiceAccountApiKey();`,
    routeErrors
  );
  assert.equal(routeErrors.some((error) => error.includes("must invoke revocation semantics")), true);

  const frontendErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx",
    `AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION
     apiGet("/api/auth/grant-catalog")
     <AuthorizationChoiceField />
     async function deleteApiKey() {
       return apiDelete("/api/auth/service-accounts/id/api-keys/key");
     }`,
    frontendErrors
  );
  assert.equal(frontendErrors.some((error) => error.includes("Blueprint confirmation alert")), true);
  assert.equal(frontendErrors.some((error) => error.includes("must use revocation terminology")), true);
  assert.equal(frontendErrors.some((error) => error.includes("localized status and audit time")), true);
  assert.equal(frontendErrors.some((error) => error.includes("clear its one-time token")), true);
});

test("rejects service-account logic in the auth factory and uncompensated persistence", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `listServiceAccounts: async () => [];
     createServiceAccountApiKey: async () => ({});
     assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing);
     assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing);
     grantCatalog: async () => {};
     hasAnyPlatformPermission(actor);
     PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("dedicated identity-domain module")), true);
  assert.equal(factoryErrors.some((error) => error.includes("must not be reintroduced")), true);

  const operationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_service_accounts.ts",
    `createServiceAccount: async () => repository.createServiceAccount(account),
     updateServiceAccount: async () => repository.updateServiceAccount(account),
     deleteServiceAccount: async () => repository.appendEvent({}),
     createServiceAccountApiKey: async () => ({}),
     revokeServiceAccountApiKey: async () => repository.deleteApiKey(apiKeyId)`,
    operationErrors
  );
  assert.equal(operationErrors.some((error) => error.includes("backing user's existing grants")), true);
  assert.equal(operationErrors.some((error) => error.includes("repository atomic lifecycle aggregate")), true);
  assert.equal(operationErrors.some((error) => error.includes("atomically preserve their audit records")), true);
  assert.equal(operationErrors.some((error) => error.includes("repository atomic deletion aggregate")), true);
  assert.equal(operationErrors.some((error) => error.includes("must not physically delete")), true);
});

test("rejects principal logic in the auth factory and unsafe user or group deletion", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     listUsers: async () => []
     listGroups: async () => []
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("user and group operations must be composed")), true);
  assert.equal(factoryErrors.some((error) => error.includes("must not be reintroduced")), true);

  const principalErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/administration/platform_auth_service_principals.ts",
    `PLATFORM_PERMISSION_AUTH_USERS_MANAGE
     assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing)
     assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing)
     deleteUser: async () => {
       await repository.revokeUserSessions(userId);
       await repository.appendEvent({});
       await repository.deleteUser(userId);
     },
     listGroups: async () => [],
     deleteGroup: async () => {
       await repository.appendEvent({});
       await repository.deleteGroup(groupId);
     }`,
    principalErrors
  );
  assert.equal(principalErrors.some((error) => error.includes("atomically persist user state, session revocation, and audit")), true);
  assert.equal(principalErrors.some((error) => error.includes("repository atomic deletion aggregate")), true);
  assert.equal(principalErrors.some((error) => error.includes("atomic lifecycle aggregate")), true);
  assert.equal(principalErrors.some((error) => error.includes("atomic creation aggregate")), true);
  assert.equal(principalErrors.some((error) => error.includes("must not bypass the service-account lifecycle")), true);
  assert.equal(principalErrors.some((error) => error.includes("must not partially revoke sessions")), true);

  const memoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_memory_repository.test_support.ts",
    "this.users = this.users.filter((user) => user.userId !== userId);",
    memoryErrors
  );
  assert.deepEqual(memoryErrors, [
    "apps/api/src/platform/identity/platform_auth_memory_repository.test_support.ts: memory user deletion must cascade sessions like PostgreSQL"
  ]);
});

test("rejects inlined or uncompensated password mutations", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     changePassword: async () => repository.updateUser(user)
     resetUserPassword: async () => repository.updateUser(user)
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("password operations must be composed")), true);
  assert.equal(factoryErrors.some((error) => error.includes("password implementation must not be reintroduced")), true);
  assert.equal(factoryErrors.some((error) => error.includes("local login must be composed")), true);

  const localLoginErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_local_login.ts",
    `login: async () => repository.appendEvent({ eventType: "auth.login_failed" });
     resetPasswordWithRecovery: async () => repository.updateUser(updated);`,
    localLoginErrors
  );
  assert.equal(localLoginErrors.some((error) => error.includes("must not depend on audit storage")), true);
  assert.equal(localLoginErrors.some((error) => error.includes("current public-account recovery must preserve hashed answer verification and shared throttling")), true);
  assert.equal(localLoginErrors.some((error) => error.includes("local password risk, dev-admin changes")), true);

  const passwordErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_passwords.ts",
    "changePassword: async () => repository.updateUser(user); resetUserPassword: async () => repository.updateUser(user);",
    passwordErrors
  );
  assert.equal(passwordErrors.some((error) => error.includes("atomically persist credentials, session revocation, and audit")), true);
  assert.equal(passwordErrors.some((error) => error.includes("must enforce auth.users.manage")), true);

  const mutationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_user_mutations.ts",
    "await repository.updateUser(updated); await repository.revokeUserSessions(userId);",
    mutationErrors
  );
  assert.deepEqual(mutationErrors, [
    "apps/api/src/platform/identity/platform_auth_service_user_mutations.ts: session compensation snapshots must use an immutable full cursor traversal"
  ]);
});

test("rejects inlined MFA operations and unrevoked passkey sessions", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     createPlatformAuthPasswordOperations
     ...passwordOperations
     updateUserWithCompensatedSessionRevocation
     reason: "password_recovered"
     mfaStatus: async () => ({})
     startWebAuthnRegistration: async () => ({})
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("MFA and passkey operations must be composed")), true);
  assert.equal(factoryErrors.some((error) => error.includes("MFA implementation must not be reintroduced")), true);

  const mfaErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_mfa.ts",
    "completeWebAuthnAuthentication: async () => createPlatformAuthSessionForUser()",
    mfaErrors
  );
  assert.equal(mfaErrors.some((error) => error.includes("MFA module must own setupTotp")), true);
  assert.equal(mfaErrors.some((error) => error.includes("must use one repository transaction")), true);
});

test("rejects inlined or uncompensated session lifecycle operations", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     createPlatformAuthPasswordOperations
     ...passwordOperations
     createPlatformAuthMfaOperations
     ...mfaOperations
     logout: async () => repository.revokeSession(sessionId)
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     updateUserWithCompensatedSessionRevocation
     reason: "password_recovered"
     PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("session lifecycle operations must be composed")), true);
  assert.equal(factoryErrors.some((error) => error.includes("must not be reintroduced")), true);
  assert.equal(factoryErrors.some((error) => error.includes("external-login operations must be composed")), true);

  const sessionErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_sessions.ts",
    `logout: async
     listOwnSessions
     revokeOwnSession
     listSessions: async
     revokeSession:
     PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
     await repository.createSession(session)
     await repository.recordLogin(user.userId)
     await repository.appendEvent(event)`,
    sessionErrors
  );
  assert.equal(sessionErrors.some((error) => error.includes("repository atomic login aggregate")), true);
  assert.equal(sessionErrors.some((error) => error.includes("repository atomic revocation aggregate")), true);
  assert.equal(sessionErrors.some((error) => error.includes("repository atomic other-session revocation aggregate")), true);

  const repositoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_repository.ts",
    "createSession(session: PlatformAuthStoredSession): Promise<void>;",
    repositoryErrors
  );
  assert.equal(repositoryErrors.some((error) => error.includes("atomic login aggregate contract")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("atomic session revocation contract")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("atomic other-session revocation contract")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("atomic user security mutation contract")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("atomic user deletion contract")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("explicit session compensation operations")), true);
  assert.equal(repositoryErrors.some((error) => error.includes("bounded cursor session reads and exact counts")), true);
});

test("rejects inlined or uncompensated bootstrap and registration", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     createPlatformAuthPasswordOperations
     ...passwordOperations
     createPlatformAuthMfaOperations
     ...mfaOperations
     createPlatformAuthSessionOperations
     ...sessionOperations
     createPlatformAuthIdentitySourceOperations
     ...identitySourceOperations
     bootstrap: async () => repository.createUser(user)
     register: async () => repository.createUser(user)
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     updateUserWithCompensatedSessionRevocation
     reason: "password_recovered"
     eventType: "auth.external_login_completed"
     "audit_failed"
     PlatformAuthSessionCompensationError
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("one-time bootstrap must be composed")), true);
  assert.equal(factoryErrors.some((error) => error.includes("must not be reintroduced")), true);

  const operationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_registration.ts",
    "createPlatformAuthSessionForUser(repository, secret, user, context)",
    operationErrors
  );
  assert.deepEqual(operationErrors, [
    "apps/api/src/platform/identity/platform_auth_service_registration.ts: bootstrap and rate-limited public registration must remain transactional, tenant-isolated, and least-privileged"
  ]);
});

test("rejects uncompensated external JIT user and group provisioning", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     createPlatformAuthPasswordOperations
     ...passwordOperations
     createPlatformAuthMfaOperations
     ...mfaOperations
     createPlatformAuthSessionOperations
     ...sessionOperations
     createPlatformAuthIdentitySourceOperations
     ...identitySourceOperations
     createPlatformAuthRegistrationOperations
     ...registrationOperations
     const user = await findOrProvisionExternalUser()
     eventType: "auth.external_login_completed"
     "audit_failed"
     PlatformAuthSessionCompensationError
     grantCatalog: async
     hasAnyPlatformPermission(actor)
     updateUserWithCompensatedSessionRevocation
     reason: "password_recovered"
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("external-login operations must be composed")), true);

  const operationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_external_login_operations.ts",
    `completeExternalLogin: async () => {
       const provisioning = await findOrProvisionExternalUser();
       await repository.appendEvent({ eventType: "auth.external_login_completed" });
     }`,
    operationErrors
  );
  assert.equal(operationErrors.some((error) => error.includes("must use one repository transaction")), true);

  const provisioningErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_external_login.ts",
    `async function findOrProvisionExternalUser() {
       await repository.createUser(user);
       return user;
     }`,
    provisioningErrors
  );
  assert.equal(provisioningErrors.some((error) => error.includes("without partially persisting")), true);
});

test("rejects inlined access operations and uncompensated initialization", () => {
  const factoryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `authorizationModel: async () => ({}),
     grantCatalog: async () => ({}),
     currentSession: async () => ({}),
     listEvents: async () => ([]),
     ready: async () => removeLegacyPlatformAdminAssignments(),
     createPlatformAuthServiceAccountOperations
     ...serviceAccountOperations
     createPlatformAuthPrincipalOperations
     ...principalOperations
     createPlatformAuthPasswordOperations
     ...passwordOperations
     createPlatformAuthMfaOperations
     ...mfaOperations
     createPlatformAuthSessionOperations
     ...sessionOperations
     createPlatformAuthIdentitySourceOperations
     ...identitySourceOperations
     createPlatformAuthRegistrationOperations
     ...registrationOperations
     createPlatformAuthExternalLoginOperations
     ...externalLoginOperations
     createPlatformAuthLocalLoginOperations
     ...localLoginOperations
     PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
     PLATFORM_PERMISSION_AUTH_AUDIT_READ`,
    factoryErrors
  );
  assert.equal(factoryErrors.some((error) => error.includes("dedicated access module")), true);
  assert.equal(factoryErrors.some((error) => error.includes("access-layer implementation")), true);
  assert.equal(factoryErrors.some((error) => error.includes("dedicated initialization module")), true);
  assert.equal(factoryErrors.some((error) => error.includes("initialization implementation")), true);

  const accessErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_access.ts",
    "grantCatalog: async () => ({})",
    accessErrors
  );
  assert.equal(accessErrors.some((error) => error.includes("permission-checked grant catalog")), true);
  assert.equal(accessErrors.some((error) => error.includes("explicit public-route authorization")), true);

  const initializationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_initialization.ts",
    "await repository.updateUser(migrated); await repository.updateGroup(migrated);",
    initializationErrors
  );
  assert.deepEqual(initializationErrors, [
    "apps/api/src/platform/identity/platform_auth_service_initialization.ts: legacy administrator user and group migrations must use repository atomic aggregates"
  ]);
});

test("rejects duplicated or orphaned identity-source secret lifecycles", () => {
  const serviceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    `createIdentitySource: async () => persistLocalSecret();
     deleteIdentitySource: async () => {
       await repository.appendEvent({ eventType: "auth.identity_source_deleted" });
       await repository.deleteIdentitySource(sourceId);
     },
     ...serviceAccountOperations`,
    serviceErrors
  );
  assert.equal(serviceErrors.some((error) => error.includes("shared compensated lifecycle helpers")), true);
  assert.equal(serviceErrors.some((error) => error.includes("deletion must complete before")), true);
  assert.equal(serviceErrors.some((error) => error.includes("identity-source operations must be composed")), true);
  assert.equal(serviceErrors.some((error) => error.includes("must not be reintroduced")), true);

  const operationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_identity_source_operations.ts",
    `PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
     persistIdentitySourceWithClientSecret
     deleteIdentitySourceWithClientSecret
     await repository.createIdentitySource(candidate)
     await repository.updateIdentitySource(candidate)
     await repository.deleteIdentitySource(existing.sourceId)`,
    operationErrors
  );
  assert.deepEqual(operationErrors, [
    "apps/api/src/platform/identity/platform_auth_service_identity_source_operations.ts: identity-source record mutations and audit must use the repository atomic lifecycle aggregate",
    "apps/api/src/platform/identity/platform_auth_service_identity_source_operations.ts: identity-source administration must expose an exact summary and stable bounded cursor pages"
  ]);

  const helperErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_identity_sources.ts",
    "async function persistGoogleIdentitySourceWithSecret() {}",
    helperErrors
  );
  assert.equal(helperErrors.some((error) => error.includes("share one lifecycle module")), true);
  assert.equal(helperErrors.some((error) => error.includes("must not maintain a second")), true);

  const storeErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/secrets/platform_secret_store.ts",
    "async function deleteSecret() {}",
    storeErrors
  );
  assert.equal(storeErrors.some((error) => error.includes("must restore secret material")), true);
  assert.equal(storeErrors.some((error) => error.includes("must share an explicit tenant scope")), true);
});

test("rejects tenantless identity and developer-application secret access", () => {
  const identityErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_external_login.ts",
    "await secrets.getSecret(source.clientSecretRef)",
    identityErrors
  );
  assert.match(identityErrors.join("\n"), /identity source tenant/);

  const applicationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/developer-applications/developer_application_service.ts",
    "await requiredSecretStore().getSecret(client.secretRef)",
    applicationErrors
  );
  assert.match(applicationErrors.join("\n"), /access-context tenant/);
});

test("rejects tenantless AIP control and model resource access", () => {
  const aipErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/aip_control/aip_control.ts",
    "getSettings(namespace)\nmodelResources.registry()\nsecrets.getSecret(ref)",
    aipErrors
  );
  assert.match(aipErrors.join("\n"), /must share one request tenant/);

  const routeErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/aip_control.ts",
    "aipControl.readSettings()",
    routeErrors
  );
  assert.match(routeErrors.join("\n"), /active session tenant/);

  const registryErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/model-resources/platform_model_resource_registry.ts",
    "registry: () => readModelResourceRegistry(options)",
    registryErrors
  );
  assert.match(registryErrors.join("\n"), /call-level tenant scope/);
});

test("rejects Logic semantic execution that falls back to the platform tenant", () => {
  const routeErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/logic.ts",
    "const actor = await requireRouteUser(request, auth); return { ...body, credentialActor };",
    routeErrors
  );
  assert.match(routeErrors.join("\n"), /active session tenant/);

  const serviceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/logic/platform_logic.ts",
    "executeLogicRun(definition, request, mode, executionRuntime)",
    serviceErrors
  );
  assert.match(serviceErrors.join("\n"), /preserve the request tenant/);

  const executionErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/logic/platform_logic_execution.ts",
    "const tenant = platformTenantScope(); vectorStore.search({ organizationId: tenant.organizationId });",
    executionErrors
  );
  assert.match(executionErrors.join("\n"), /share the execution tenant/);
});

test("rejects Logic history reads that discard the authenticated tenant", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/logic_run_history_routes.ts",
    `const access = await dependencies.requireProjectAccess(request, context, filters, "read");
     logicHistoryScope(filters, access);
     await logic.getRun(runId, filters);`,
    errors
  );
  assert.match(errors.join("\n"), /Logic history reads and post-write active views must preserve the authenticated request tenant/);
});

test("rejects tenantless model-resource consumers", () => {
  for (const [file, source, message] of [
    ["apps/api/src/platform/vector-store/platform_vector_store.ts", "status(): Promise<Status>; modelResources.registry()", /request tenant/],
    ["apps/api/src/routes/vector_store.ts", "requireRoutePermission(); vectorStore.status()", /active session tenant/],
    ["apps/api/src/presets/core/platform_core_runtime_objects.ts", "modelResources.objectRecords()", /object access tenant/],
    ["apps/api/src/platform/agents/platform_agent_awareness_provider.ts", "options.modelResources.registry()", /run tenant/],
    ["apps/api/src/platform/agents/platform_agent_awareness_common.ts", "return { mode: 'read', projectId }", /preserve the run tenant/],
    ["apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts", "modelResources.registry()", /verified agent input tenant/]
  ]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.match(errors.join("\n"), message);
  }
});

test("rejects tenantless AIP consumers in Agent creation and resource summaries", () => {
  for (const [file, source, message] of [
    ["apps/api/src/platform/agents/platform_agents.ts", "options.resolveDefaultModel?.()", /create request tenant/],
    ["apps/api/src/platform/resource-management/resource_management_summary.ts", "aipControl.readSettings()", /summary access tenant/]
  ]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.match(errors.join("\n"), message);
  }
});

test("rejects tenantless legacy long-turn ingest queue reads", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts",
    "listLongTurnIngestJobQueuePointers(namespace, limit) { const tenant = platformTenantScope(); }",
    errors
  );
  assert.match(errors.join("\n"), /explicit tenant scope/);
});

test("rejects cross-project Agent Lite rate-limit buckets", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/agent_lite_public.ts",
    "const publicationKey = `${access.app.agentId}:${access.app.publishedAt}`;",
    errors
  );
  assert.match(errors.join("\n"), /publication project and resource scope/);
});

test("rejects tenantless tool-result persistence and consumers", () => {
  for (const [file, source, message] of [
    ["apps/api/src/core/persistence/tool_results.ts", "writeBatch([{ kind: 'tool-result.upsert', result: payload }]); getToolResult(namespace, resultId)", "explicit tenant scope"],
    ["apps/api/src/routes/tools.ts", "requireRouteUser(request, auth); tools.getResult(resultId, filters); scope: filters", "authenticated request tenant"],
    ["apps/api/src/presets/core/platform_core_runtime_tools.ts", "writeToolResult(appRoot, tool, call, input, result, undefined, storage, persistence, runOptions.scope)", "verified execution tenant"]
  ]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects tenantless Agent runtime queue diagnostics", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/agent_job_scheduler.ts",
    "requireRoutePermission(request, auth, PLATFORM_PERMISSION_PLATFORM_ADMIN); agents.listRuntimeDynamicNodeQueueItems(limit, projectContextFiltersFromUrl(url))",
    errors
  );
  assert.match(errors.join("\n"), /active administrator tenant/);
});

test("rejects tenantless MCP surface and Logic execution", () => {
  for (const [file, source, message] of [
    ["apps/api/src/routes/mcp.ts", "requireRouteUser(request, auth); handlePlatformMcpJsonRpc(payload, { actor: { userId: actor.userId } })", "active session tenant"],
    ["apps/api/src/platform/mcp/platform_mcp_protocol.ts", "logic.runFunction({ functionId, input, actor: context.actor?.userId })", "authenticated tenant"]
  ]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects legacy ontology resource role authorization", () => {
  for (const source of ["ontologyResourceRoleGrants", "resource-role-grants", '"action_executor"']) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary("apps/api/src/example.ts", source, errors);
    assert.match(errors.join("\n"), /legacy Ontology resource roles are forbidden/);
  }
});

test("rejects ontology access reasons that imply administrator or owner bypass", () => {
  for (const source of ['"platform_admin_override"', '"project_owner"']) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary("packages/shared/src/projects.ts", source, errors);
    assert.match(errors.join("\n"), /account and project authority must both be evaluated/);
  }
});

test("rejects expanded identity-provider forms and AIP-owned authentication copy", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx",
    `AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION
     i18n.t("aipControl.authentication.title")
     return <form>all identity provider fields</form>;`,
    errors
  );
  assert.equal(errors.some((error) => error.includes("must not remain under the AIP")), true);
  assert.equal(errors.some((error) => error.includes("collapsed Blueprint progressive flow")), true);
  assert.equal(errors.some((error) => error.includes("must explain how identity-provider secrets differ")), true);
});

test("rejects AIP-owned or always-expanded account administration flows", () => {
  const serviceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx",
    `AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION
     apiGet("/api/auth/grant-catalog")
     <AuthorizationChoiceField />
     i18n.t("aipControl.serviceAccounts.title")`,
    serviceErrors
  );
  assert.equal(serviceErrors.some((error) => error.includes("must not remain under the AIP")), true);
  assert.equal(serviceErrors.some((error) => error.includes("collapsed Blueprint flow")), true);

  const permissionErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx",
    `i18n.t("aipControl.permissions.title")
     <Tabs />
     activeSection === "authorization"
     assignable: role.assignable !== false
     defaultSelected: role.defaultForNewUsers === true
     id: group.groupId`,
    permissionErrors
  );
  assert.equal(permissionErrors.some((error) => error.includes("must not remain under the AIP")), true);
  assert.equal(permissionErrors.some((error) => error.includes("collapsed Blueprint progressive flows")), true);

  const localeErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/i18n/locales/en-US/control-panel.ts",
    '"aipControl.permissions.title": "Organization permissions"',
    localeErrors
  );
  assert.deepEqual(localeErrors, [
    "apps/foundry-web/src/i18n/locales/en-US/control-panel.ts: legacy AIP account-administration translation keys must be removed"
  ]);

  const sessionErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx",
    `AUTH_SESSIONS_MANAGE_PERMISSION
     const path = "/api/auth/admin/sessions";
     loadCompleteAdminSessionDirectory
     new AbortController()
     controller.abort()
     i18n.t("aipControl.sessions.title")`,
    sessionErrors
  );
  assert.deepEqual(sessionErrors, [
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx: tenant-session copy must use the Control Panel translation namespace"
  ]);

  const navigationErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx",
    `i18n.t("aipControl.home.authentication")
     i18n.t("controlPanel.sessions.title")`,
    navigationErrors
  );
  assert.equal(navigationErrors.some((error) => error.includes("must not remain under the AIP")), true);
  assert.equal(navigationErrors.some((error) => error.includes("Control Panel-owned translation keys")), true);
});

test("rejects bounded audit pages used as exact cross-panel totals", () => {
  const activityErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx",
    "<strong>{auditEvents.length}</strong>",
    activityErrors
  );
  assert.equal(activityErrors.some((error) => error.includes("exact audit summary")), true);

  const emailErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/EmailSettingsPanel.tsx",
    "value={notificationEvents.length}",
    emailErrors
  );
  assert.equal(emailErrors.some((error) => error.includes("exact event-type summary")), true);

  const governanceErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx",
    "const approvalEvents = snapshot.auditEvents.filter(Boolean).length",
    governanceErrors
  );
  assert.equal(governanceErrors.some((error) => error.includes("without projecting approval events")), true);
});

test("rejects unbounded or AIP-owned Control Panel approval directories", () => {
  const contractErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "packages/shared/src/control_panel.ts",
    "interface ControlPanelApprovalsResponse { approvals: unknown[] }",
    contractErrors
  );
  assert.equal(contractErrors.some((error) => error.includes("exact status summaries")), true);

  const routeErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/control_panel.ts",
    "controlPanel.approvals()",
    routeErrors
  );
  assert.equal(routeErrors.some((error) => error.includes("paired cursor fields")), true);

  const panelErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/ApprovalsPanel.tsx",
    'i18n.t("aipControl.approvals.title"); className="aip-control-approval-row"',
    panelErrors
  );
  assert.equal(panelErrors.some((error) => error.includes("Control Panel-owned")), true);
  assert.equal(panelErrors.some((error) => error.includes("shared bounded directory client")), true);
});

test("rejects partial or cross-module pending approval lookups", () => {
  const helperErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/shared/approvals.ts",
    "return firstPage.approvals",
    helperErrors
  );
  assert.equal(helperErrors.some((error) => error.includes("bounded, cancellable cursor pagination")), true);

  const moduleErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/PluginRegistryPanel.tsx",
    'apiGet<ControlPanelApprovalsResponse>("/api/control-panel/approvals?limit=500&status=pending")',
    moduleErrors
  );
  assert.equal(moduleErrors.some((error) => error.includes("module-scoped pending directory")), true);

  const globalErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx",
    "setApprovals(response.approvals)",
    globalErrors
  );
  assert.equal(globalErrors.some((error) => error.includes("complete pending directory")), true);
});

test("rejects legacy AIP CSS classes on account-administration surfaces", () => {
  const panelErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx",
    `AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION
     controlPanel.serviceAccounts
     <Collapse />
     createServiceAccountOpen
     apiGet("/api/auth/grant-catalog")
     <AuthorizationChoiceField className="aip-control-service-form" />`,
    panelErrors
  );
  assert.equal(panelErrors.some((error) => error.includes("must not depend on legacy AIP CSS classes")), true);
  assert.equal(panelErrors.some((error) => error.includes("must use the control-panel prefix")), true);

  const styleErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/control-panel/styles/control-panel-home/authentication-services.css",
    ".aip-control-auth-session-row { display: grid; }",
    styleErrors
  );
  assert.deepEqual(styleErrors, [
    "apps/foundry-web/src/features/control-panel/styles/control-panel-home/authentication-services.css: migrated account-administration CSS classes must use the control-panel prefix"
  ]);
});

test("rejects legacy bootstrap administrator grant bundles", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/identity/platform_auth_service_helpers.ts",
    'const roles = options.admin ? ["admin", "operator"] : ["operator"];',
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/platform/identity/platform_auth_service_helpers.ts: bootstrap administrators must use only the canonical platform-admin role",
    "apps/api/src/platform/identity/platform_auth_service_helpers.ts: removed admin assignments must have explicit user and group migration paths",
    "apps/api/src/platform/identity/platform_auth_service_helpers.ts: authenticated sessions must carry backend-described effective access"
  ]);
});

test("rejects raw ungrouped grants in the account profile", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/foundry-web/src/features/auth/AccountSettingsProfileView.tsx",
    "effectivePermissions.map((permission) => <Tag>{permission}</Tag>)",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/auth/AccountSettingsProfileView.tsx: account access summaries must render localized grant labels instead of raw ids",
    "apps/foundry-web/src/features/auth/AccountSettingsProfileView.tsx: account access summaries must separate full access from grouped effective permissions"
  ]);
});

test("rejects Code routes that use the shared unscoped service", () => {
  for (const file of ["apps/api/src/routes/code.ts", "apps/api/src/routes/foundry_code.ts"]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, "await context.code.repositories.getWorkspace()", errors);
    assert.deepEqual(errors, [
      `${file}: Code services must be scoped from the verified request tenant before persistence access`
    ]);
  }
});

test("rejects Agent Code consumers that use the shared unscoped service", () => {
  const cases = [
    ["apps/api/src/presets/core/platform_core_runtime_services.ts", "const foundryCodeOperations = () => codeService?.foundry", "tenant-scoped service"],
    ["apps/api/src/presets/core/platform_core_runtime_code_tools.ts", "const code = dependencies.code?.()", "verified organization and space"],
    ["apps/api/src/platform/agents/platform_agent_awareness_provider.ts", "const codeService = resolveCode(options.code)", "verified tenant access scope"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Application Registry reads that lose tenant scope", () => {
  const cases = [
    ["apps/api/src/routes/applications.ts", "context.applications.get(appId, filters)", "verified request tenant"],
    ["apps/api/src/platform/applications/platform_applications.ts", "const projectFilters = projectContextFilters(filters)", "preserve tenant scope"],
    ["apps/api/src/platform/applications/platform_application_workbench.ts", "getApplication: (id) => getRecord(id, tenant)", "call-scoped tenant overrides"],
    ["apps/api/src/presets/core/platform_core_runtime_tools.ts", "applications.list({ limit, projectId })", "verified organization and space"],
    ["apps/api/src/platform/agents/platform_agent_awareness_provider.ts", "const applicationScopes = visibleApplicationProjectIds.map((projectId) => ({ projectId }))", "verified tenant access scope"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Analysis reads that lose tenant or principal scope", () => {
  const cases = [
    ["apps/api/src/platform/analysis/platform_analysis.ts", "return { mode, projectId: options.projectId }", "preserve tenant and principal"],
    ["apps/api/src/routes/analysis.ts", "context.analysis.workspace({ ...filters })", "authenticated tenant and principal"],
    ["apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts", "return { mode: 'read', projectId }", "tenant and group scope"],
    ["apps/api/src/presets/core/platform_core_runtime_workspace_tools.ts", "analysis.workspace({ projectId })", "verified object access"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Logic object consumers that reconstruct or drop the verified principal", () => {
  const cases = [
    ["apps/api/src/platform/logic/platform_logic_object_access.ts", "return { principal: { id: request.actor } };", "server-verified principal"],
    ["apps/api/src/platform/logic/platform_logic_object_query_execution.ts", "const access = { principal: { id: actor } };", "complete server-verified execution principal"],
    ["apps/api/src/platform/logic/platform_logic_ontology_sql_execution.ts", "objects.query(query, { principal: { id: actor } })", "complete server-verified execution principal"],
    ["apps/api/src/platform/logic/platform_logic_identity_resolution_execution.ts", "const access = { principal: { id: actor } };", "complete server-verified execution principal"],
    ["apps/api/src/platform/logic/platform_logic_semantic_search_execution.ts", "const access = { principal: { id: actor } };", "complete server-verified execution principal"],
    ["apps/api/src/platform/logic/platform_logic.ts", "executeLogicRun(definition, request, mode, { tenant })", "server-owned object access"],
    ["apps/api/src/routes/logic.ts", "logic.previewFunction(routedBody)", "authenticated principal and object access"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects ordinary Function execution that drops repository Viewer access", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/logic.ts",
    `
      async function functionPlatformRunOptions() {
        return { principal, objectAccess };
      }
      delete safeBody.organizationId;
      delete safeBody.spaceId;
      requireRouteSessionUser();
      routeSessionTenantScope(session);
      const tenant = { organizationId: tenant.organizationId, spaceId: tenant.spaceId };
    `,
    errors
  );
  assert.equal(errors.some((error) => error.includes("active repository resource")), true);
});

test("rejects Function lifecycle routes that skip exact repository update authorization", () => {
  for (const file of [
    "apps/api/src/routes/logic_function_branch_routes.ts",
    "apps/api/src/routes/logic_function_release_routes.ts"
  ]) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(
      file,
      `await requireRouteProjectAccess(request, { mode: "write" });
       await context.logic.getFunction(functionId);`,
      errors
    );
    assert.equal(errors.some((error) => error.includes("exact repository update authorization")), true);
  }

  const centralErrors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/logic_function_project_access.ts",
    "return logic.getFunction(functionId);",
    centralErrors
  );
  assert.equal(centralErrors.some((error) => error.includes("exact active repository")), true);
});

test("rejects project Logic draft writes before repository update authorization", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/project_logic_routes.ts",
    `
      const resource = await projects.getResource(projectId, resourceId, access);
      await context.logic.upsertDraft(request);
      await projects.updateResource(projectId, resourceId, request);
    `,
    errors
  );
  assert.equal(errors.some((error) => error.includes("authorize update before any draft write")), true);
});

test("rejects Agent object consumers that reconstruct or drop the verified principal", () => {
  const cases = [
    ["apps/api/src/platform/agents/platform_agent_object_access.ts", "return { principal: { id: request.actor } };", "complete server-verified principal"],
    ["apps/api/src/platform/agents/platform_agent_runtime_context.ts", "const principal = { id: actor, roles: [], groups: [], permissions: [] };", "must not reconstruct"],
    ["apps/api/src/platform/agents/platform_agent_ontology_context.ts", "const access = { principal: { id: actor, roles: [], groups: [], permissions: [] } };", "must not reconstruct"],
    ["apps/api/src/platform/agents/platform_agent_run_execution.ts", "runAgentWithToolRuntime(draft, input, variables, request)", "server-owned object access"],
    ["apps/api/src/routes/agents.ts", "context.agents.testRun(agentId, body, { objects: context.objects })", "current complete object principal"],
    ["apps/api/src/routes/agent_run_routes.ts", "context.agents.run(agentId, body, { objects: context.objects })", "current complete object principal"],
    ["apps/api/src/routes/agent_lite_public.ts", "context.agents.runSession(agentId, sessionId, body, { objects: context.objects })", "token-derived visitor principal"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Agent validation through a synthetic system principal", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/agents/platform_agent_validation.ts",
    "const access = { principal: { id: 'agent-studio', source: 'system' } };",
    errors
  );
  assert.equal(errors.some((error) => error.includes("current verified principal")), true);
});

test("rejects Agent tools that reconstruct partial object access", () => {
  const cases = [
    ["apps/api/src/platform/agents/platform_agent_runtime.ts", "const disabled = disabledRuntimeToolNames(request);", "same server-owned object access"],
    ["apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts", "return { principal: { id: actor, groups: teamIds } };", "hidden server-owned access"],
    ["apps/api/src/routes/tools.ts", "tools.runAndStore(body.name, { ...body.input, actor })", "complete authenticated object principal"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects queued Agent execution that reuses stale principal or project grants", () => {
  const cases = [
    [
      "apps/api/src/platform/agents/platform_agent_background_object_access.ts",
      "return context;",
      "refresh the current principal and project ACL"
    ],
    [
      "apps/api/src/platform/agents/platform_agent_job_execution.ts",
      "executePublishedAgentRunRecord(agentId, request, context)",
      "execution-time access"
    ],
    [
      "apps/api/src/platform/agents/platform_agent_service_scope.ts",
      "projects.getResource(projectId, resourceId, { actor })",
      "current group membership"
    ],
    [
      "apps/api/src/server.ts",
      "startPlatformRuntimeSchedulersIfEnabled(runtime)",
      "authoritative principal refresh"
    ]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Notepad AI jobs that retain actor-only background authorization", () => {
  const cases = [
    [
      "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_access.ts",
      "return { actor, ...tenant };",
      "refresh active account and group membership"
    ],
    [
      "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_runtime.ts",
      "const access = { actor: job.requestedBy };",
      "execution-time principal access"
    ],
    [
      "apps/api/src/server.ts",
      "agents.attachObjectSecurityPrincipalResolver(resolvePrincipal);",
      "Agent and Notepad schedulers"
    ]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects ontology object-security administration that cannot be delegated precisely", () => {
  const cases = [
    [
      "apps/api/src/routes/foundry_config.ts",
      "if (role !== 'owner') throw forbidden;",
      "owner or explicit delegated permission"
    ],
    [
      "apps/api/src/platform/identity/platform_auth_model.ts",
      "export const PLATFORM_PERMISSION_PROJECT_MANAGE = 'project.manage';",
      "independently assignable authorization grant"
    ]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Operational Application object access that drops verified scope", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/platform/applications/platform_operational_application_access.ts",
    "return { principal: access?.principal, projectId, scope: 'project' };",
    errors
  );
  assert.equal(errors.some((error) => error.includes("principal, project, and datasource proof")), true);
});

test("rejects Simulation snapshot access that lets request scope override the verified boundary", () => {
  const cases = [
    ["apps/api/src/platform/simulation/simulation_object_access.ts", "return { ...input.requestAccess };", "one verified principal boundary"],
    ["apps/api/src/platform/simulation/object_set_snapshot_materializer.ts", "return { ...defaultAccess, ...input.objectSetAccess };", "must not merge caller object access"],
    ["apps/api/src/platform/simulation/snapshot-adapters/ontology_resource_network_snapshot_adapter.ts", "return { ...defaultAccess, ...input.objectSetAccess };", "must not merge caller object access"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Foundry Config consumers that use the shared default tenant", () => {
  const cases = [
    ["apps/api/src/core/runtime/control_plane_services.ts", "workspace: (options) => getFoundryConfigWorkspace(appRoot, storage, persistence, options)", "locked call-scoped tenant service"],
    ["apps/api/src/routes/foundry_config.ts", "const { foundryConfig } = context", "authenticated request tenant"],
    ["apps/api/src/routes/ontology.ts", "context.foundryConfig.createDraft(body)", "Ontology working-state routes"],
    ["apps/api/src/platform/foundry-config/foundry_config.ts", "getFoundryConfigWorkspaceLatestPublished(appRoot, storage, persistence)", "preserve tenant scope"],
    ["apps/api/src/presets/core/platform_core_runtime_foundry_config_tools.ts", "foundryConfig.listDrafts({ limit, projectId })", "verified organization and space"],
    ["apps/api/src/platform/agents/platform_agent_awareness_provider.ts", "const configScopes = visibleFoundryConfigProjectIds.map((projectId) => ({ projectId }))", "verified tenant access scope"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects Marketplace consumers that use the shared default tenant", () => {
  const cases = [
    ["apps/api/src/core/runtime/control_plane_services.ts", "catalog: (filters) => getMarketplaceCatalog(appRoot, catalog, storage, persistence, filters)", "Marketplace must expose a locked call-scoped tenant service"],
    ["apps/api/src/routes/marketplace.ts", "const { marketplace } = context", "authenticated request tenant"]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});

test("rejects AI catalog reads that discard the authenticated tenant", () => {
  const errors = [];
  checkAuthAdministrationPermissionBoundary(
    "apps/api/src/routes/ai.ts",
    "await requireRouteProjectAccess(request, options); return ai.scenarios(filters)",
    errors
  );
  assert.equal(errors.some((error) => error.includes("authenticated request tenant")), true);
});

test("rejects Function execution paths that bypass repository or end-user authorization", () => {
  const cases = [
    [
      "apps/api/src/platform/logic/platform_logic.ts",
      "principal: runOptions.principal; objectAccess: runOptions.objectAccess",
      "every direct Function preview and run"
    ],
    [
      "apps/api/src/platform/logic/platform_logic_function_execution_access.ts",
      "return true",
      "inactive or unreadable repositories"
    ],
    [
      "apps/api/src/platform/mcp/platform_mcp_protocol.ts",
      "context.logic.runFunction(request)",
      "ordinary internal Function calls"
    ],
    [
      "apps/api/src/actions/execution/logic_function_action_executor.ts",
      "executionAuthority: { kind: \"action_type\" }",
      "preserve the end-user principal"
    ],
    [
      "apps/api/src/platform/agents/unsafe_function_runner.ts",
      "executionAuthority: { kind: \"action_type\", actionTypeId: \"forged\" }",
      "reserved for governed Action execution modules"
    ]
  ];
  for (const [file, source, message] of cases) {
    const errors = [];
    checkAuthAdministrationPermissionBoundary(file, source, errors);
    assert.equal(errors.some((error) => error.includes(message)), true);
  }
});
