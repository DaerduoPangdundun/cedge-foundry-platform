import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSingaporeMaritimeIndependentReviewer,
  singaporeMaritimeIndependentReviewerCredentials,
  singaporeMaritimeSyntheticReviewerAccounts
} from "./singapore_maritime_independent_reviewer_contract.mjs";

test("governed maritime reviewer credentials fail closed without a pre-provisioned identity", () => {
  assert.throws(
    () => singaporeMaritimeIndependentReviewerCredentials({}),
    /real pre-provisioned reviewer/
  );
  assert.deepEqual(singaporeMaritimeIndependentReviewerCredentials({
    PLATFORM_GOVERNANCE_REVIEWER_USERNAME: "reviewer",
    PLATFORM_GOVERNANCE_REVIEWER_PASSWORD: "secret"
  }), {
    username: "reviewer",
    password: "secret"
  });
});

test("legacy synthetic reviewers are audited without mutation instructions", () => {
  assert.deepEqual(singaporeMaritimeSyntheticReviewerAccounts([
    { userId: "real", username: "reviewer" },
    { userId: "gotham", username: "sg_gotham_reviewer_old" },
    { userId: "core", username: "sg_core_ontology_reviewer_old" },
    { userId: "label", username: "sg_readiness_label_reviewer_old" }
  ]), [
    { userId: "gotham", username: "sg_gotham_reviewer_old" },
    { userId: "core", username: "sg_core_ontology_reviewer_old" },
    { userId: "label", username: "sg_readiness_label_reviewer_old" }
  ]);
});

test("governed maritime reviewer must be distinct from the initiating principal", () => {
  assert.throws(
    () => assertSingaporeMaritimeIndependentReviewer({
      initiator: { userId: "same" },
      reviewer: { userId: "same" }
    }),
    /different verified principal/
  );
  assert.deepEqual(assertSingaporeMaritimeIndependentReviewer({
    initiator: { userId: "initiator" },
    reviewer: { userId: "reviewer" }
  }), { userId: "reviewer" });
});
