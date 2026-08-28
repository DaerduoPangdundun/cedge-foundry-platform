import assert from "node:assert/strict";
import test from "node:test";

import {
  foundryPlatformMaintenanceDatabaseUrlKeys,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

test("maintenance database connections prefer the migration authority", () => {
  assert.deepEqual(foundryPlatformMaintenanceDatabaseUrlKeys, [
    "FOUNDRY_MIGRATION_DATABASE_URL",
    "FOUNDRY_DATABASE_URL",
    "DATABASE_URL"
  ]);
  assert.deepEqual(
    resolveFoundryPlatformMaintenanceDatabaseUrl({
      FOUNDRY_MIGRATION_DATABASE_URL: " postgres://migration ",
      FOUNDRY_DATABASE_URL: "postgres://runtime",
      DATABASE_URL: "postgres://legacy"
    }),
    {
      connectionString: "postgres://migration",
      source: "FOUNDRY_MIGRATION_DATABASE_URL"
    }
  );
});

test("maintenance database connections keep development fallbacks", () => {
  assert.deepEqual(
    resolveFoundryPlatformMaintenanceDatabaseUrl({
      FOUNDRY_MIGRATION_DATABASE_URL: " ",
      FOUNDRY_DATABASE_URL: "postgres://runtime",
      DATABASE_URL: "postgres://legacy"
    }),
    {
      connectionString: "postgres://runtime",
      source: "FOUNDRY_DATABASE_URL"
    }
  );
  assert.equal(resolveFoundryPlatformMaintenanceDatabaseUrl({}), null);
});
