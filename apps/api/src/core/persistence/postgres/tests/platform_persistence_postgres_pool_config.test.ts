import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformPersistencePostgresPoolConfig
} from "../platform_persistence_postgres_pool_config.js";

describe("PostgreSQL persistence pool configuration", () => {
  it("uses safe defaults with two connections reserved for non-lock work", () => {
    assert.deepEqual(platformPersistencePostgresPoolConfig({}), {
      max: 8,
      lockReservedConnections: 2,
      lockConnectionSlotCapacity: 6,
      connectionTimeoutMs: 5_000,
      statementTimeoutMs: 30_000,
      source: "default"
    });
  });

  it("accepts a complete deployment configuration and derives lock slots", () => {
    assert.deepEqual(platformPersistencePostgresPoolConfig({
      poolMax: "16",
      lockReservedConnections: "4",
      connectionTimeoutMs: "2500",
      statementTimeoutMs: "45000"
    }), {
      max: 16,
      lockReservedConnections: 4,
      lockConnectionSlotCapacity: 12,
      connectionTimeoutMs: 2_500,
      statementTimeoutMs: 45_000,
      source: "environment"
    });
  });

  it("marks partial overrides and rejects invalid or unsafe values", () => {
    assert.equal(platformPersistencePostgresPoolConfig({ poolMax: "12" }).source, "mixed");
    assert.throws(
      () => platformPersistencePostgresPoolConfig({ poolMax: "1" }),
      /FOUNDRY_DATABASE_POOL_MAX must be an integer between 2 and 64/
    );
    assert.throws(
      () => platformPersistencePostgresPoolConfig({ poolMax: "8", lockReservedConnections: "8" }),
      /FOUNDRY_DATABASE_LOCK_RESERVED_CONNECTIONS must be an integer between 1 and 7/
    );
    assert.throws(
      () => platformPersistencePostgresPoolConfig({ connectionTimeoutMs: "99" }),
      /FOUNDRY_DATABASE_CONNECTION_TIMEOUT_MS must be an integer between 100 and 60000/
    );
    assert.throws(
      () => platformPersistencePostgresPoolConfig({ statementTimeoutMs: "500" }),
      /FOUNDRY_DATABASE_STATEMENT_TIMEOUT_MS must be an integer between 1000 and 300000/
    );
    assert.throws(
      () => platformPersistencePostgresPoolConfig({ poolMax: "eight" }),
      /FOUNDRY_DATABASE_POOL_MAX must be an integer/
    );
  });
});
