import assert from "node:assert/strict";
import test from "node:test";
import { evaluateActionSubmissionCriteria } from "../../../../actions/validation/action_submission_criteria.js";
import { validatePlatformActionSubmissionCriteria } from "../../../../actions/validation/platform_action_submission_criteria_validation.js";
import { windchillActionTypes } from "./windchill_connector_actions.js";

test("Windchill Actions use group-based submission and approval governance", () => {
  const actions = windchillActionTypes();
  assert.equal(actions.length >= 3, true);

  for (const action of actions) {
    assert.deepEqual(action.authorization?.allowedRoles, undefined);
    assert.deepEqual(action.authorization?.approvalRoles, undefined);
    assert.deepEqual(action.authorization?.allowedGroups, ["plm_operator", "plm_admin", "change_manager"]);
    assert.deepEqual(action.authorization?.approvalGroups, ["plm_admin", "change_manager"]);
    assert.equal(action.submissionCriteria?.version, "expression-v1");
    assert.deepEqual(validatePlatformActionSubmissionCriteria(action), []);
    assert.equal(evaluateActionSubmissionCriteria({
      criteria: action.submissionCriteria,
      principal: { id: "operator", groups: ["plm_operator"] }
    }).ok, true);
    assert.equal(evaluateActionSubmissionCriteria({
      criteria: action.submissionCriteria,
      principal: { id: "unapproved-user", groups: ["unrelated-group"] }
    }).ok, false);
  }
});
