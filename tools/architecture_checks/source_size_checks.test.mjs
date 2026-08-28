import assert from "node:assert/strict";
import test from "node:test";
import { checkProductionSourceFileSize } from "./source_size_checks.mjs";

test("new production sources cannot grow beyond the global line budget", () => {
  const errors = [];
  checkProductionSourceFileSize(
    "apps/api/src/platform/new_domain/new_god_service.ts",
    Array.from({ length: 2_001 }, () => "export const value = 1;").join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /split responsibilities/);
});

test("the core composition root has a stricter post-extraction budget", () => {
  const errors = [];
  checkProductionSourceFileSize(
    "apps/api/src/presets/core/platform_core_runtime_services.ts",
    Array.from({ length: 1_301 }, () => "const service = true;").join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /1300-line budget/);
});

test("tests and generated dependency trees are outside the production budget", () => {
  for (const file of [
    "apps/api/src/large.test.ts",
    "apps/api/src/platform_openapi.generated.ts",
    "packages/notepad-runtime/node_modules/vendor/index.d.ts",
    "packages/shared/dist/index.d.ts"
  ]) {
    const errors = [];
    checkProductionSourceFileSize(file, "line\n".repeat(10_000), errors);
    assert.deepEqual(errors, []);
  }
});
