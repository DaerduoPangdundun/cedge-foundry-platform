import assert from "node:assert/strict";
import test from "node:test";

import {
  hasObjectSetRouteTenantBinding,
  hasPersistedObjectSetTenantPropagation,
  hasSavedObjectSetTenantIsolation,
  hasSavedObjectSetWriteAccessGuard
} from "./object_service_checks.mjs";
import { validPostgresBaselineManifest } from "./persistence_baseline_checks.mjs";
import {
  hasMaterializationTerminalWriteLeaseGuard,
  hasMaterializationTerminalWriteTestCoverage
} from "./persistence_fallback_runtime_checks.mjs";

test("baseline manifest validation allows ordered additive modules", () => {
  const required = ["01_core.sql", "02_objects.sql"];
  assert.equal(validPostgresBaselineManifest({
    kind: "postgres_schema_baseline_manifest",
    version: 1,
    modules: ["01_core.sql", "02_objects.sql", "56_constraint.sql"],
    moduleChecksums: checksums("01_core.sql", "02_objects.sql", "56_constraint.sql")
  }, required), true);
  assert.equal(validPostgresBaselineManifest({
    kind: "postgres_schema_baseline_manifest",
    version: 1,
    modules: ["02_objects.sql", "01_core.sql"],
    moduleChecksums: checksums("02_objects.sql", "01_core.sql")
  }, required), false);
  assert.equal(validPostgresBaselineManifest({
    kind: "postgres_schema_baseline_manifest",
    version: 1,
    modules: ["01_core.sql", "01_core.sql", "02_objects.sql"],
    moduleChecksums: checksums("01_core.sql", "02_objects.sql")
  }, required), false);
  assert.equal(validPostgresBaselineManifest({
    kind: "postgres_schema_baseline_manifest",
    version: 1,
    modules: ["01_core.sql"],
    moduleChecksums: checksums("01_core.sql")
  }, required), false);
});

function checksums(...modules) {
  return Object.fromEntries(modules.map((module, index) => [module, String(index).padStart(64, "a")]));
}

test("saved ObjectSet writes are tied to the resolved principal", () => {
  const safeSource = `
    const principal = await routeObjectSetPrincipal(request, url, context);
    await routeObjectSetAccessRequest(request, url, "write", context, principal);
    await saveObjectSetPolicy({ owner: principal.id });
  `;
  assert.equal(hasSavedObjectSetWriteAccessGuard(safeSource), true);
  assert.equal(hasSavedObjectSetWriteAccessGuard(safeSource.replace("principal.id", "body.owner")), false);
});

test("saved ObjectSet tenant guards reject unscoped memory, route, and persistence paths", () => {
  const memorySource = `
    platformTenantScope(access);
    this.objectSetKey(objectSetId, access);
    this.objectSets.entries().filter(([key]) => key.startsWith(prefix));
    this.policyRecords.entries().filter(([key]) => key.startsWith(prefix));
    tenantPrefix(access) + objectSetPolicyKey(request.policyId);
  `;
  assert.equal(hasSavedObjectSetTenantIsolation(memorySource), true);
  assert.equal(
    hasSavedObjectSetTenantIsolation(memorySource.replace("this.objectSetKey(objectSetId, access)", "objectSetId")),
    false
  );

  const routeSource = `
    session.session?.organizationId ?? session.user.organizationId;
    session.session?.spaceId ?? session.user.defaultSpaceId;
  `;
  assert.equal(hasObjectSetRouteTenantBinding(routeSource), true);
  assert.equal(
    hasObjectSetRouteTenantBinding(routeSource.replace("session.user.defaultSpaceId", "defaultSpaceId")),
    false
  );

  const persistedSource = `
    async upsertObjectSet(request, response, options, access?: PlatformObjectSetAccessRequest) { this.tenantScope(access); }
    async upsertSavedObjectSet(record, decision, options, access?: PlatformObjectSetAccessRequest) { this.tenantScope(access); }
    async upsertObjectSetPolicy(request, access?: PlatformObjectSetAccessRequest) { this.tenantScope(access); }
    async listSavedObjectSets() {}
    async listObjectSetPolicies(access?: PlatformObjectSetAccessRequest) {
      this.listAllSavedObjectSetRecords(access);
      this.listObjectSetPolicyRecords(access);
    }
    async listObjectSetPolicyRecords() {}
  `;
  assert.equal(hasPersistedObjectSetTenantPropagation(persistedSource), true);
  assert.equal(hasPersistedObjectSetTenantPropagation(persistedSource.replace(
    "this.tenantScope(access); }\n    async listSavedObjectSets",
    "this.tenantScope(); }\n    async listSavedObjectSets"
  )), false);
});

test("materialization completion keeps worker and lease fences independent of parameter numbers", () => {
  const safeSource = `
    set status = $5
    where status = 'running'
      and worker_id = $20
      and lease_token = $21
    materializationJobCompleteParams(row)
    row.worker_id, row.lease_token
    return result.rowCount === 1;
  `;
  assert.equal(hasMaterializationTerminalWriteLeaseGuard(safeSource), true);
  assert.equal(hasMaterializationTerminalWriteLeaseGuard(safeSource.replace("and lease_token = $21", "")), false);
});

test("materialization tests prove both SQL fences and stale-worker rejection", () => {
  const coveredSource = `
    test("completes materialization jobs only when the running lease still matches", () => {});
    assert.match(update.sql, /and worker_id = \\$20/);
    assert.match(update.sql, /and lease_token = \\$21/);
    assert.equal(stale, false);
  `;
  assert.equal(hasMaterializationTerminalWriteTestCoverage(coveredSource), true);
  assert.equal(hasMaterializationTerminalWriteTestCoverage(coveredSource.replace("assert.equal(stale, false);", "")), false);
});
