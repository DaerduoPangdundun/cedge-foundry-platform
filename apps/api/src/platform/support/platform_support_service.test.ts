import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlatformSupportService,
  type PlatformSupportAdminContactRecord
} from "./platform_support_service.js";

test("support service normalizes and persists a tenant-bound administrator contact request", async () => {
  let stored: PlatformSupportAdminContactRecord | undefined;
  const service = createPlatformSupportService({
    insertAdminContactRequest: async (record) => {
      stored = record;
    }
  });

  const response = await service.createAdminContactRequest({
    message: "  Need tenant access  ",
    reason: "access",
    source: " auth:login ",
    subject: " Access request "
  }, {
    tenant: { organizationId: "org-support", spaceId: "space-support" },
    actor: {
      userId: "user-1",
      username: "support-user",
      email: "support@example.com",
      displayName: "Support User",
      principalId: "principal-1",
      principalSource: "local"
    },
    userAgent: "test-agent",
    ipAddress: "127.0.0.1"
  });

  assert.equal(response.status, "open");
  assert.match(response.requestId, /^admin_contact_/);
  assert.equal(stored?.message, "Need tenant access");
  assert.equal(stored?.contact, "support@example.com");
  assert.equal(stored?.name, "Support User");
  assert.deepEqual(stored?.tenant, { organizationId: "org-support", spaceId: "space-support" });
  assert.equal(stored?.expiresAt.getTime() - stored!.createdAt.getTime(), 180 * 24 * 60 * 60 * 1_000);
  assert.deepEqual(stored?.metadata, {
    authenticated: true,
    principalId: "principal-1",
    principalSource: "local"
  });
});

test("support service fails before persistence when no contact identity is available", async () => {
  let writes = 0;
  const service = createPlatformSupportService({
    insertAdminContactRequest: async () => {
      writes += 1;
    }
  });

  await assert.rejects(() => service.createAdminContactRequest({ message: "Help" }, {
    tenant: { organizationId: "org-support", spaceId: "space-support" }
  }), /contact is required/);
  assert.equal(writes, 0);
});
