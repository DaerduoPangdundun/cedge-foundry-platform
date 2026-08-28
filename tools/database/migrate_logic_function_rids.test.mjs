import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("./migrate_logic_function_rids.sql", import.meta.url), "utf8");

test("Function RID migration is atomic and collision-safe", () => {
  assert.match(sql, /begin;/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /canonical Function version already exists; migration aborted/i);
  assert.match(sql, /legacy active Function references remain; migration rolled back/i);
  assert.match(sql, /commit;/i);
});

test("Function RID migration covers active identity and resource reference tables", () => {
  for (const table of [
    "platform_logic_drafts",
    "platform_logic_function_versions",
    "platform_logic_eval_comparisons",
    "platform_logic_function_monitors",
    "platform_logic_function_monitoring_alerts",
    "platform_logic_function_monitoring_alert_events",
    "platform_logic_function_alert_subscriptions",
    "platform_logic_function_alert_notifications",
    "platform_resources",
    "platform_agent_drafts"
  ]) {
    assert.match(sql, new RegExp(`update ${table}\\b`, "i"));
  }
  assert.match(sql, /insert into platform_resource_versions/i);
  assert.match(sql, /revision = revision \+ 1/i);
  assert.doesNotMatch(sql, /update platform_project_resource_read_model/i);
});
