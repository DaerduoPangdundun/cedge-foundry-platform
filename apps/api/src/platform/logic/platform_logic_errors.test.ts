import assert from "node:assert/strict";
import test from "node:test";
import { routeErrorBody, routeErrorStatus } from "../../http/route_helpers.js";
import { LogicServiceError, LogicUserFacingError } from "./platform_logic_errors.js";

test("propagates an explicitly safe Function user-facing error across product routes", () => {
  const error = new LogicUserFacingError("Pass in exactly five employees.");

  assert.equal(routeErrorStatus(error), 422);
  assert.deepEqual(routeErrorBody(error), {
    error: "Pass in exactly five employees.",
    code: "FUNCTION_USER_FACING_ERROR",
    userFacing: true
  });
});

test("rejects an empty Function user-facing error", () => {
  assert.throws(
    () => new LogicUserFacingError("  "),
    (error) => error instanceof LogicServiceError && error.status === 500
  );
});
