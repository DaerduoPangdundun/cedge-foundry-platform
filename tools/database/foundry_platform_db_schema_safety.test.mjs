import assert from "node:assert/strict";
import test from "node:test";

import { assertSafeSchemaBootstrapState } from "./foundry_platform_db_schema_safety.mjs";

test("schema apply refuses an untracked non-empty platform database", () => {
  assert.throws(
    () => assertSafeSchemaBootstrapState({ rebuild: false, baselineExists: false, platformRelationCount: 3 }),
    /Refusing to apply the destructive Foundry baseline/
  );
});

test("schema apply permits empty bootstrap and tracked upgrades", () => {
  assert.doesNotThrow(() => assertSafeSchemaBootstrapState({ rebuild: false, baselineExists: false, platformRelationCount: 0 }));
  assert.doesNotThrow(() => assertSafeSchemaBootstrapState({
    rebuild: false,
    baselineExists: true,
    platformRelationCount: 3,
    pendingSchemaCount: 0
  }));
});

test("schema migration of a non-empty database requires maintenance and verified protection", () => {
  const state = {
    rebuild: false,
    baselineExists: true,
    platformRelationCount: 3,
    pendingSchemaCount: 1
  };
  assert.throws(() => assertSafeSchemaBootstrapState(state), /acknowledge-maintenance-window/);
  assert.throws(() => assertSafeSchemaBootstrapState({
    ...state,
    acknowledgeMaintenanceWindow: true
  }), /fresh encrypted backup and isolated full-table restore reconciliation/);
  assert.doesNotThrow(() => assertSafeSchemaBootstrapState({
    ...state,
    acknowledgeMaintenanceWindow: true,
    migrationProtection: { verified: true }
  }));
});

test("schema rebuild always requires explicit data-reset acknowledgement", () => {
  assert.throws(
    () => assertSafeSchemaBootstrapState({ rebuild: true, baselineExists: false, platformRelationCount: 0 }),
    /acknowledge-data-reset/
  );
  assert.doesNotThrow(() => assertSafeSchemaBootstrapState({
    rebuild: true,
    baselineExists: false,
    platformRelationCount: 0,
    acknowledgeDataReset: true
  }));
});

test("schema rebuild of a non-empty database requires verified rebuild protection", () => {
  assert.throws(
    () => assertSafeSchemaBootstrapState({
      rebuild: true,
      baselineExists: true,
      platformRelationCount: 3,
      acknowledgeDataReset: true
    }),
    /fresh encrypted backup and isolated full-table restore reconciliation/
  );
  assert.doesNotThrow(() => assertSafeSchemaBootstrapState({
    rebuild: true,
    baselineExists: true,
    platformRelationCount: 3,
    acknowledgeDataReset: true,
    rebuildProtection: { verified: true }
  }));
});
