import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { platformSystemTenantScope, platformTenantScope } from "./platform_tenant_scope.js";
import { readConsolidatedBaselineModule } from "../../core/persistence/postgres/tests/schema_test_support.js";

describe("platform tenant scope", () => {
  it("fails closed when either tenant dimension is missing", () => {
    assert.throws(() => platformTenantScope(), /requires both organizationId and spaceId/u);
    assert.throws(() => platformTenantScope({ organizationId: "org-one" }), /requires both organizationId and spaceId/u);
    assert.throws(() => platformTenantScope({ spaceId: "space-one" }), /requires both organizationId and spaceId/u);
  });

  it("resolves only explicit tenant scopes and exposes an explicit system-job constructor", () => {
    assert.deepEqual(platformTenantScope({ organizationId: " org-one ", spaceId: " space-one " }), {
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.deepEqual(platformSystemTenantScope(), {
      organizationId: "platform",
      spaceId: "platform-default"
    });
  });

  it("keeps the effective PostgreSQL tenant functions fail-closed", () => {
    const sql = readConsolidatedBaselineModule("95_tenant_context_fail_closed.sql");
    assert.match(sql, /nullif\(current_setting\('foundry\.organization_id', true\), ''\)/u);
    assert.match(sql, /nullif\(current_setting\('foundry\.space_id', true\), ''\)/u);
    assert.doesNotMatch(sql, /platform-default/u);
  });

  it("allows the platform system tenant only in explicit bootstrap and system-job modules", () => {
    const sourceRoot = join(process.cwd(), "apps/api/src");
    const allowed = new Set([
      "core/persistence/postgres/domains/platform_persistence_postgres_action_attachments.ts",
      "core/persistence/postgres/domains/platform_persistence_postgres_governed_external_tasks.ts",
      "core/persistence/postgres/domains/platform_persistence_postgres_pipeline_event_replay.ts",
      "core/persistence/postgres/domains/platform_persistence_postgres_subscriptions.ts",
      "core/persistence/postgres/platform_persistence_postgres_projection.ts",
      "core/persistence/postgres/platform_persistence_postgres_summary.ts",
      "platform/identity/platform_auth_service_helpers.ts",
      "platform/identity/platform_auth_service_identity_sources.ts",
      "platform/identity/platform_auth_service_initialization.ts",
      "platform/identity/platform_auth_service_registration.ts",
      "presets/platform/foundry_platform_runtime.ts"
    ]);
    const usages = sourceFiles(sourceRoot)
      .filter((file) => !file.endsWith("platform_tenant_scope.ts") && !file.endsWith("platform_tenant_scope.test.ts"))
      .filter((file) => readFileSync(file, "utf8").includes("platformSystemTenantScope"))
      .map((file) => relative(sourceRoot, file).replaceAll("\\", "/"))
      .sort();
    assert.deepEqual(usages, [...allowed].sort());
  });

  it("keeps the test tenant preload outside production modules", () => {
    const sourceRoot = join(process.cwd(), "apps/api/src");
    const preloadUsages = sourceFiles(sourceRoot)
      .filter((file) => !file.endsWith("platform_test_tenant_preload.ts") && !file.endsWith(".test.ts"))
      .filter((file) => readFileSync(file, "utf8").includes("platform_test_tenant_preload"));
    assert.deepEqual(preloadUsages, []);
  });
});

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.isFile() && entry.name.endsWith(".ts") ? [path] : [];
  });
}
