import assert from "node:assert/strict";
import test from "node:test";

import { checkDataConnectionCoreBoundaries } from "./platform_feature_data_connection_core_checks.mjs";

test("Data Connection project write classification follows the extracted route mode registry", () => {
  const routeErrors = [];
  checkDataConnectionCoreBoundaries(
    "apps/api/src/routes/data_connection.ts",
    "requireRouteProjectAccess projectContextFiltersFromUrl requires projectId access.accessOptions dataConnectionProjectAccessMode",
    routeErrors
  );
  assert.equal(
    routeErrors.some((error) => error.includes("write operations must require project write access")),
    false
  );

  const modeErrors = [];
  checkDataConnectionCoreBoundaries(
    "apps/api/src/routes/data_connection_route_modes.ts",
    [
      "DATA_CONNECTION_ROUTE_MODE_RULES",
      'projectMode: "write"',
      'path: "/api/data-connection/sources"',
      'path: "/api/data-connection/syncs/run"',
      'path: "/api/data-connection/writeback"',
      'path: "/api/data-connection/agents/register"'
    ].join("\n"),
    modeErrors
  );
  assert.deepEqual(modeErrors, []);

  const incompleteModeErrors = [];
  checkDataConnectionCoreBoundaries(
    "apps/api/src/routes/data_connection_route_modes.ts",
    'DATA_CONNECTION_ROUTE_MODE_RULES projectMode: "write"',
    incompleteModeErrors
  );
  assert.match(incompleteModeErrors.join("\n"), /must classify mutating routes as project writes/);
});

test("checkDataConnectionCoreBoundaries rejects display-limited sync schedule list summaries", () => {
  const errors = [];

  checkDataConnectionCoreBoundaries(
    "apps/api/src/data_connection/sync/schedules.ts",
    [
      "export async function listDataConnectionSyncSchedules(store, limit = 30, filters = {}) {",
      "  const boundedLimit = boundedScheduleLimit(limit);",
      "  const schedules = scopeDataConnectionSyncSchedules(await store.list(boundedLimit * 2, filters), filters)",
      "    .sort(compareSchedules)",
      "    .slice(0, boundedLimit);",
      "  return {",
      "    schedules,",
      "    summary: summarizeSchedules(schedules, new Date())",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync schedule list must pair a bounded page with a persistence aggregate/);
  assert.match(errors.join("\n"), /must not compute summary state from a bounded display window/);
  assert.match(errors.join("\n"), /summary must be computed from all schedules/);
});

test("checkDataConnectionCoreBoundaries rejects fixed-window sync schedule lookup", () => {
  const errors = [];

  checkDataConnectionCoreBoundaries(
    "apps/api/src/data_connection/sync/schedules.ts",
    [
      "async function findExistingSchedule(store, requestedScheduleId, fallbackScheduleId, scope) {",
      "  const scheduleId = cleanString(requestedScheduleId) ?? fallbackScheduleId;",
      "  return (await store.list(500, scope)).find((schedule) => schedule.scheduleId === scheduleId);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync schedule upsert must use exact schedule lookup/);
  assert.match(errors.join("\n"), /must not scan a fixed 500 schedule window/);
});

test("checkDataConnectionCoreBoundaries rejects fixed-window sync schedule drains", () => {
  const errors = [];

  checkDataConnectionCoreBoundaries(
    "apps/api/src/data_connection/sync/schedules.ts",
    [
      "async function drainDataConnectionSyncSchedules(store, registry, request, filters) {",
      "  const schedules = scopeDataConnectionSyncSchedules(await store.list(500, filters), filters).sort(compareSchedules);",
      "  return schedules;",
      "}"
    ].join("\n"),
    errors
  );

  checkDataConnectionCoreBoundaries(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "const service = {",
      "  drainSyncSchedules: async (request, filters = {}) => {",
      "    const schedules = await syncScheduleStore.list(500, filters);",
      "    return drainDataConnectionSyncSchedules(syncScheduleStore, await registryForSyncIds(schedules.map((schedule) => schedule.syncId), filters));",
      "  }",
      "};"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync schedule maintenance must use bounded candidate pages/);
  assert.match(errors.join("\n"), /connector service drains must preload only bounded due schedule candidates/);
  assert.match(errors.join("\n"), /must not preload full or fixed-window schedule history/);
});
