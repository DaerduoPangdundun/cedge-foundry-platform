import assert from "node:assert/strict";
import test from "node:test";
import { checkFoundryControlPlaneBoundary } from "./foundry_control_plane_checks.mjs";

test("Action authorization posture cannot drop group-based protection", () => {
  const sharedErrors = [];
  checkFoundryControlPlaneBoundary(
    "packages/shared/src/actions.ts",
    "export interface ActionAuthorizationDefinition { allowedRoles?: string[]; }",
    sharedErrors
  );
  assert.match(sharedErrors.join("\n"), /group-based constraints/);

  const registryErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/registry/service.ts",
    "roleProtected: Boolean(action.authorization?.allowedRoles?.length)",
    registryErrors
  );
  assert.match(registryErrors.join("\n"), /shared group-based authorization posture/);
});

test("Action execution cannot synthesize markings or accept retired roles", () => {
  const markingErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/validation/action_preflight_service.ts",
    "export function verifiedActorMarkingsForPrincipal(action) { return action.authorization.actorMarkingGrants; }",
    markingErrors
  );
  assert.match(markingErrors.join("\n"), /authoritative principal markings/);
  assert.match(markingErrors.join("\n"), /must not synthesize verified mandatory markings/);

  const proposalErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/routes/governed_write.ts",
    "function requireGovernedProposalApprovalAuthority() { return true; }",
    proposalErrors
  );
  assert.match(proposalErrors.join("\n"), /fail closed for retired role authorization/);

  const labelErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/routes/action_training_label_routes.ts",
    "export function approveTrainingLabel() { return true; }",
    labelErrors
  );
  assert.match(labelErrors.join("\n"), /fail closed for retired role authorization/);
});

test("Windchill Actions cannot restore generic legacy roles", () => {
  const errors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/data_connection/connectors/windchill/writeback/windchill_connector_actions.ts",
    'const WINDCHILL_ALLOWED_ROLES = ["admin", "operator"];',
    errors
  );
  assert.match(errors.join("\n"), /group-based submission and approval controls/);
  assert.match(errors.join("\n"), /must not restore generic legacy/);
});

test("OpenApply Action bindings cannot accept legacy role fields", () => {
  const errors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/data_connection/connectors/openapply/actions.ts",
    "authorization: { allowedRoles: binding.allowedRoles, approvalRoles: binding.approvalRoles }",
    errors
  );
  assert.match(errors.join("\n"), /group-based submission and approval controls/);
});

test("Action authorization validation stays outside the registry god file", () => {
  const registryErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/validation/platform_action_registry_validation.ts",
    "function validateAuthorization() {}",
    registryErrors
  );
  assert.match(registryErrors.join("\n"), /focused module/);

  const authorizationErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/validation/platform_action_authorization_validation.ts",
    "export function validatePlatformActionAuthorization() {}",
    authorizationErrors
  );
  assert.match(authorizationErrors.join("\n"), /focused Action authorization validation/);
});

test("Action modules cannot return to a flat root or regrow the registry god file", () => {
  const flatErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/action_orphan.ts",
    "export const orphan = true;",
    flatErrors
  );
  assert.match(flatErrors.join("\n"), /responsibility-specific subdirectory/);

  const oversizedErrors = [];
  checkFoundryControlPlaneBoundary(
    "apps/api/src/actions/validation/platform_action_registry_validation.ts",
    Array.from({ length: 1_201 }, () => "// line").join("\n"),
    oversizedErrors
  );
  assert.match(oversizedErrors.join("\n"), /must stay within 1200 lines/);
});
