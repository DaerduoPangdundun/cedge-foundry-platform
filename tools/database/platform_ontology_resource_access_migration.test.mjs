import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  assertOntologyResourceAccessMigrationAudit,
  assertOntologyResourceAccessMigrationProtection,
  ontologyResourceAccessMigrationApplySql,
  ontologyResourceAccessMigrationAudit,
  ontologyResourceAccessMigrationAuditSql,
  parseOntologyResourceAccessMigrationArgs
} from "./platform_ontology_resource_access_migration.mjs";

test("Ontology resource ACL migration is read-only by default and strongly gates apply", () => {
  assert.equal(parseOntologyResourceAccessMigrationArgs([]).apply, false);
  assert.throws(() => parseOntologyResourceAccessMigrationArgs(["--apply"]), /expect-backup-sha256/);
  assert.throws(() => parseOntologyResourceAccessMigrationArgs([
    "--apply", "--expect-backup-sha256", "A".repeat(64)
  ]), /acknowledge-maintenance-window/);
  assert.equal(parseOntologyResourceAccessMigrationArgs([
    "--apply",
    "--expect-backup-sha256", "a".repeat(64),
    "--acknowledge-maintenance-window"
  ]).expectedBackupSha256, "A".repeat(64));
});

test("Ontology resource ACL migration requires encrypted restore and continuity evidence", () => {
  assert.throws(() => assertOntologyResourceAccessMigrationProtection({}, "A".repeat(64)), /protectionReady/);
  const inventory = {
    summary: { protectionReady: true },
    backups: [{
      filename: "backup.enc",
      sha256: "A".repeat(64),
      encrypted: true,
      verified: true,
      verification: {
        allMatched: true,
        continuityStatus: "verified",
        continuityMatched: true,
        verifiedAt: "2026-08-12T00:00:00.000Z"
      }
    }]
  };
  assert.equal(assertOntologyResourceAccessMigrationProtection(inventory, "A".repeat(64)).filename, "backup.enc");
  assert.throws(() => assertOntologyResourceAccessMigrationProtection(inventory, "B".repeat(64)), /does not match/);
});

test("Ontology resource ACL migration copies only and reconciles exact capability rows", () => {
  assert.match(ontologyResourceAccessMigrationAuditSql, /duplicate_policy_keys/);
  assert.match(ontologyResourceAccessMigrationAuditSql, /invalid_capabilities/);
  assert.match(ontologyResourceAccessMigrationAuditSql, /invalid_policy_containers/);
  assert.match(ontologyResourceAccessMigrationAuditSql, /duplicate_grant_keys/);
  assert.match(ontologyResourceAccessMigrationApplySql, /insert into platform_project_ontology_resource_access_policies/);
  assert.match(ontologyResourceAccessMigrationApplySql, /insert into platform_project_ontology_resource_access_grants/);
  assert.match(ontologyResourceAccessMigrationApplySql, /join inserted_policies/);
  assert.doesNotMatch(ontologyResourceAccessMigrationApplySql, /delete\s+from|update\s+platform_projects/i);
  const audit = ontologyResourceAccessMigrationAudit({
    embedded_policies: "3",
    invalid_policies: "0",
    duplicate_policy_keys: "0",
    embedded_grants: "4",
    invalid_grants: "0",
    invalid_capabilities: "0",
    policies_not_materialized: "3"
  });
  assert.equal(audit.policiesNotMaterialized, 3);
  assert.doesNotThrow(() => assertOntologyResourceAccessMigrationAudit(audit));
  assert.throws(() => assertOntologyResourceAccessMigrationAudit({ ...audit, duplicatePolicyKeys: 1 }), /invalid or duplicate/);
  assert.throws(() => assertOntologyResourceAccessMigrationAudit({ ...audit, duplicateGrantKeys: 1 }), /invalid or duplicate/);
});

test("Ontology resource ACL migration CLI is copy-only and guarded at execution time", async () => {
  const source = await readFile(new URL("./migrate_foundry_platform_ontology_resource_access.ts", import.meta.url), "utf8");
  assert.match(source, /FOUNDRY_MIGRATION_DATABASE_URL/);
  assert.match(source, /BYPASSRLS or superuser/);
  assert.match(source, /pg_try_advisory_lock/);
  assert.match(source, /lock table platform_projects in share mode/);
  assert.match(source, /assertOntologyResourceAccessMigrationAudit\(lockedBefore\)/);
  assert.match(source, /policiesNotMaterialized !== 0/);
  assert.match(source, /embeddedProjectJsonRetained: true/);
  assert.doesNotMatch(source, /delete\s+from\s+platform_projects|update\s+platform_projects/i);
});
