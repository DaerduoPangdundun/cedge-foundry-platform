import assert from "node:assert/strict";
import test from "node:test";

import {
  assertSafeDatabaseRoleIdentifier,
  runtimeRoleBootstrapSql,
  schemaGrantRoleBootstrapSql
} from "./foundry_platform_db_roles.mjs";

test("runtime role bootstrap is least-privilege and preserves append-only ledgers", () => {
  const sql = runtimeRoleBootstrapSql({
    runtimeRole: "foundry_platform_app",
    runtimePassword: "a-secure-example-password-123"
  });

  assert.match(sql, /nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls/);
  assert.match(sql, /revoke create on schema public from public/);
  assert.match(sql, /platform_events/);
  assert.match(sql, /revoke update, delete/);
  assert.match(sql, /platform_admin_contact_requests/);
  assert.match(sql, /grant insert/);
  assert.doesNotMatch(sql, /a-secure-example-password-123[^']/);
});

test("schema grant role bootstrap creates only a non-login non-privileged compatibility grantee", () => {
  const sql = schemaGrantRoleBootstrapSql();
  assert.match(sql, /create role foundry_platform_app/);
  assert.match(sql, /nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls/);
  assert.doesNotMatch(sql, /password/u);
});

test("runtime role bootstrap rejects unsafe identifiers and weak passwords", () => {
  assert.equal(assertSafeDatabaseRoleIdentifier("foundry_platform_app"), "foundry_platform_app");
  assert.throws(() => assertSafeDatabaseRoleIdentifier("foundry;drop role"), /must match/);
  assert.throws(
    () => runtimeRoleBootstrapSql({ runtimeRole: "foundry_platform_app", runtimePassword: "short" }),
    /at least 24/
  );
});
