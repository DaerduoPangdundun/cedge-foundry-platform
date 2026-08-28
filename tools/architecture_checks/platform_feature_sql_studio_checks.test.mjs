import assert from "node:assert/strict";
import test from "node:test";
import { checkSqlStudioBoundary } from "./platform_feature_checks.mjs";

test("SQL Studio Object mode cannot reconstruct a partial object principal", () => {
  const errors = [];
  checkSqlStudioBoundary(
    "apps/api/src/platform/sql-studio/platform_sql_studio_object_sql.ts",
    `
      principal: {
        id: filters.actor,
        groups: filters.actorGroups,
        source: "verified_session"
      }
    `,
    errors
  );

  assert(errors.some((error) => error.includes("complete authoritative principal")));
  assert(errors.some((error) => error.includes("must not reconstruct a partial principal")));
});

