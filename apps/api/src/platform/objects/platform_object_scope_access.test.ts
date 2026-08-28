import assert from "node:assert/strict";
import test from "node:test";
import {
  accessCanUseFullObjectScope,
  fullObjectScopeServiceAuditEvidence,
  objectFullScopeServiceAccess
} from "./platform_object_scope_access.js";

test("full object scope requires a verified admin or issued service access object", () => {
  assert.equal(accessCanUseFullObjectScope({
    mode: "read",
    scope: "all",
    principal: { id: "ordinary-user", permissions: [] }
  }), false);
  assert.equal(accessCanUseFullObjectScope({
    mode: "read",
    scope: "all",
    principal: { id: "admin-user", permissions: ["platform.admin"] }
  }), true);

  const serviceAccess = objectFullScopeServiceAccess(
    "runtime:materialization-worker",
    "rebuild the tenant Object Index projection",
    { organizationId: "org-one", spaceId: "space-one" }
  );
  assert.equal(accessCanUseFullObjectScope(serviceAccess), true);
  assert.deepEqual(fullObjectScopeServiceAuditEvidence(serviceAccess), {
    serviceId: "runtime:materialization-worker",
    reason: "rebuild the tenant Object Index projection"
  });
  assert.equal(accessCanUseFullObjectScope({ ...serviceAccess }), false);
  assert.equal(fullObjectScopeServiceAuditEvidence({ ...serviceAccess }), undefined);
});
