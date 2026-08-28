import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  addForeignKeyAccessPathAudit,
  foreignKeyAccessPathAuditSql,
  foreignKeyAccessPathIndexes
} from "./foundry_platform_db_foreign_key_access_paths.mjs";

const baselinePath = new URL(
  "../../apps/api/schema/baseline/88_foreign_key_access_path_convergence.sql",
  import.meta.url
);

test("foreign-key access-path baseline removes redundant global Auth constraints", async () => {
  const sql = await readFile(baselinePath, "utf8");
  for (const constraint of [
    "platform_auth_user_group_memberships_user_id_fkey",
    "platform_auth_sessions_user_id_fkey",
    "platform_auth_service_accounts_user_id_fkey",
    "platform_auth_api_keys_service_account_id_fkey",
    "platform_auth_api_keys_user_id_fkey"
  ]) {
    assert.match(sql, new RegExp(`drop constraint if exists ${constraint}`));
  }
});

test("foreign-key access-path definitions are unique and owned by the baseline", async () => {
  const sql = await readFile(baselinePath, "utf8");
  assert.equal(foreignKeyAccessPathIndexes.length, 13);
  assert.equal(
    new Set(foreignKeyAccessPathIndexes.map((index) => index.indexName)).size,
    foreignKeyAccessPathIndexes.length
  );
  for (const index of foreignKeyAccessPathIndexes) {
    assert.match(sql, new RegExp(`create index if not exists ${index.indexName}`));
  }
});

test("foreign-key access-path audit ignores partition children and accepts partial indexes", () => {
  assert.match(foreignKeyAccessPathAuditSql, /not referencing_table\.relispartition/);
  assert.doesNotMatch(foreignKeyAccessPathAuditSql, /indpred is null/);
  assert.match(foreignKeyAccessPathAuditSql, /indisvalid/);
  assert.match(foreignKeyAccessPathAuditSql, /indisready/);
});

test("foreign-key access-path gaps fail the combined index status", () => {
  const comparison = {
    status: "ok",
    summary: { expected: 1, present: 1, missing: 0, definitionDrift: 0, invalid: 0 }
  };
  assert.equal(addForeignKeyAccessPathAudit(comparison, []).status, "ok");
  const result = addForeignKeyAccessPathAudit(comparison, [{ constraint_name: "sample_fk" }]);
  assert.equal(result.status, "missing_foreign_key_access_paths");
  assert.equal(result.summary.foreignKeyAccessPathGaps, 1);
});
