import assert from "node:assert/strict";
import { it } from "node:test";
import type { PlatformAuthUser } from "./platform_auth_model.js";
import {
  issuePlatformFunctionRuntimeToken,
  verifyPlatformFunctionRuntimeToken
} from "./platform_function_runtime_token.js";

it("issues a tenant-bound short-lived Function runtime credential and rejects tampering", () => {
  const user = {
    userId: "user-one",
    username: "operator",
    displayName: "Operator",
    organizationId: "org-one",
    defaultSpaceId: "space-one",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    externalIdentities: [],
    realmId: "internal",
    mfa: { totpEnabled: false },
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z"
  } satisfies PlatformAuthUser;
  const issued = issuePlatformFunctionRuntimeToken(
    user,
    { functionId: "function.platform-sdk", runId: "invocation-one", ttlSeconds: 60 },
    "test-secret-at-least-thirty-two-characters"
  );
  const verified = verifyPlatformFunctionRuntimeToken(
    issued.token,
    "test-secret-at-least-thirty-two-characters"
  );
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.claims.sub, "user-one");
    assert.equal(verified.claims.org, "org-one");
    assert.equal(verified.claims.space, "space-one");
    assert.equal(verified.claims.functionId, "function.platform-sdk");
  }
  assert.equal(
    verifyPlatformFunctionRuntimeToken(
      `${issued.token.slice(0, -1)}x`,
      "test-secret-at-least-thirty-two-characters"
    ).ok,
    false
  );
});

it("binds a project-scoped Function runtime credential to the project principal", () => {
  const user = {
    userId: "user-one",
    username: "operator",
    displayName: "Operator",
    organizationId: "org-one",
    defaultSpaceId: "space-one",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    externalIdentities: [],
    realmId: "internal",
    mfa: { totpEnabled: false },
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z"
  } satisfies PlatformAuthUser;
  const issued = issuePlatformFunctionRuntimeToken(user, {
    functionId: "function.project-scoped",
    runId: "invocation-project-one",
    tenant: { organizationId: "org-active", spaceId: "space-active" },
    projectScope: {
      kind: "project_scope",
      projectId: "project-one",
      principalId: "project_runtime:org-one:space-one:project-one"
    }
  }, "test-secret-at-least-thirty-two-characters");

  const verified = verifyPlatformFunctionRuntimeToken(
    issued.token,
    "test-secret-at-least-thirty-two-characters"
  );
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.claims.org, "org-active");
    assert.equal(verified.claims.space, "space-active");
    assert.deepEqual(verified.claims.projectScope, {
      kind: "project_scope",
      projectId: "project-one",
      principalId: "project_runtime:org-one:space-one:project-one"
    });
    assert.deepEqual(verified.claims.scopes, []);
    assert.deepEqual(verified.claims.permissions, []);
  }
});
