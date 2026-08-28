import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const outboxSchema = readConsolidatedBaselineModule("81_database_hardening.sql");
const authSchema = outboxSchema;

test("governed write outbox has lease ownership and monotonic completion fencing", () => {
  assert.match(outboxSchema, /worker_id text/);
  assert.match(outboxSchema, /lease_token text/);
  assert.match(outboxSchema, /lease_until timestamptz/);
  assert.match(outboxSchema, /fence bigint not null default 0/);
  assert.match(outboxSchema, /platform_governed_write_outbox_claim_idx/);
  assert.match(outboxSchema, /platform_governed_write_outbox_lease_token_uidx/);
});

test("normalized auth memberships replace the duplicated user group array", () => {
  assert.match(authSchema, /insert into platform_auth_user_group_memberships/);
  assert.match(authSchema, /raise exception[\s\S]*assignments without a tenant group/);
  assert.match(authSchema, /drop index if exists platform_auth_users_groups_idx/);
  assert.match(authSchema, /alter table platform_auth_users[\s\S]*drop column groups/);
});
