import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const schema = readFileSync(
  new URL("../../../../../schema/baseline/70_governed_write_outbox_and_notepad_retry_convergence.sql", import.meta.url),
  "utf8"
);

test("governed write dead letters own durable tenant-scoped alert state", () => {
  assert.match(schema, /create table platform_governed_write_outbox_alerts/);
  assert.match(schema, /foreign key \(organization_id, space_id, namespace, outbox_id\)/);
  assert.match(schema, /references platform_governed_write_execution_outbox/);
  assert.match(schema, /platform_governed_write_outbox_alerts_active_idx/);
  assert.match(schema, /where active/);
});
