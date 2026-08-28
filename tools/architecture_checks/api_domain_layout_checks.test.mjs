import assert from "node:assert/strict";
import test from "node:test";
import { checkFoundryControlPlaneBoundary } from "./foundry_control_plane_checks.mjs";

test("API domain modules cannot return to governed flat roots", () => {
  for (const file of [
    "apps/api/src/actions/orphan.ts",
    "apps/api/src/marketplace/orphan.ts",
    "apps/api/src/pipeline/orphan.ts",
    "apps/api/src/code/orphan.ts"
  ]) {
    const errors = [];
    checkFoundryControlPlaneBoundary(file, "export const orphan = true;", errors);
    assert.match(errors.join("\n"), /responsibility-specific subdirectory/);
  }
});

test("Marketplace core cannot regrow extracted domain logic", () => {
  const errors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/marketplace/core/marketplace.ts",
    "function validateMarketplaceProductPackage() {}",
    errors
  );
  assert.match(errors.join("\n"), /must not absorb extracted domain logic/);
});
