import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, it } from "node:test";
import {
  attachPostgresPoolErrorBoundary,
  postgresPoolErrorMessage
} from "../platform_postgres_pool_error_boundary.js";

describe("PostgreSQL idle-pool error boundary", () => {
  it("consumes idle client errors and reports a bounded diagnostic", () => {
    const pool = new EventEmitter();
    const states: string[] = [];
    const warnings: string[] = [];
    attachPostgresPoolErrorBoundary({
      pool,
      label: "platform-persistence-postgres",
      onError: (message) => states.push(message),
      logger: { warn: (message) => warnings.push(String(message)) }
    });
    const error = Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });

    assert.doesNotThrow(() => pool.emit("error", error));
    assert.deepEqual(states, ["terminating connection due to administrator command (57P01)"]);
    assert.match(warnings[0] ?? "", /idle PostgreSQL connection error/);
    assert.doesNotMatch(warnings[0] ?? "", /BoundPool|_writableState/);
  });

  it("redacts credentials and flattens multiline driver errors", () => {
    assert.equal(
      postgresPoolErrorMessage(new Error("failed postgresql://user:secret@db.internal:5432/app\nretry later")),
      "failed postgresql://****@db.internal:5432/app retry later"
    );
  });
});
