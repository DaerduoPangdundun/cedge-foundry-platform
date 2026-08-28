import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";
import { PostgresPlatformOntologyDefinitionPersistence } from "../domains/platform_persistence_postgres_ontology.js";

await loadDotEnv(new URL("../../../../../../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_OBJECT_SECURITY_POSTGRES_SMOKE === "1";

test("tenant-scoped active ontology reference usage SQL executes on PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_SECURITY_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({
    connectionString,
    application_name: "foundry-object-security-reference-usage-smoke",
    max: 1
  });
  try {
    const persistence = new PostgresPlatformOntologyDefinitionPersistence(pool, async () => undefined);
    const projections = await persistence.listPublished("foundry-platform", 1, {
      organizationId: "platform",
      spaceId: "platform-default"
    });
    const usage = await persistence.objectSecurityReferenceUsage("foundry-platform", {
      userIds: ["nonexistent-object-security-smoke-user"],
      groupIds: [],
      roleIds: [],
      permissionIds: []
    }, { organizationId: "platform", spaceId: "platform-default" });

    assert.equal(projections.length <= 1, true);
    assert.equal(Number.isInteger(usage.total), true);
    assert.equal(usage.total >= 0, true);
    assert.equal(usage.usages.length <= 20, true);
  } finally {
    await pool.end();
  }
});

async function loadDotEnv(url: URL): Promise<void> {
  const contents = await readFile(url, "utf8").catch(() => "");
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key]) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\""))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
