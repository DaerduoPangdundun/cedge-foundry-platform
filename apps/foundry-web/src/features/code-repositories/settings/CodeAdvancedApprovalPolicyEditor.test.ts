import { describe, expect, it } from "vitest";
import { validateApprovalPolicyYaml } from "./CodeAdvancedApprovalPolicyEditor";

describe("validateApprovalPolicyYaml", () => {
  it("accepts a complete file-conditional reviewer policy", () => {
    expect(validateApprovalPolicyYaml({
      operator: "ALL",
      rules: [{
        ruleId: "dataset-code",
        name: " Dataset owners ",
        operator: "ANY",
        filePathRegexes: ["datasets/.*\\.py"],
        requiredReviewers: [{
          principalType: "group",
          principalId: " group-dataset-owners "
        }]
      }]
    })).toEqual({
      operator: "ALL",
      rules: [{
        ruleId: "dataset-code",
        name: "Dataset owners",
        operator: "ANY",
        filePathRegexes: ["datasets/.*\\.py"],
        requiredReviewers: [{
          principalType: "group",
          principalId: "group-dataset-owners"
        }]
      }]
    });
  });

  it("rejects empty rules, invalid principals, and invalid regular expressions", () => {
    expect(() => validateApprovalPolicyYaml({ operator: "ALL", rules: [] })).toThrow(
      "Policy must contain at least one rule."
    );
    expect(() => validateApprovalPolicyYaml({
      operator: "ALL",
      rules: [{
        ruleId: "rule",
        name: "Rule",
        operator: "ALL",
        requiredReviewers: [{ principalType: "service", principalId: "service-one" }]
      }]
    })).toThrow("principalType must be user or group");
    expect(() => validateApprovalPolicyYaml({
      operator: "ALL",
      rules: [{
        ruleId: "rule",
        name: "Rule",
        operator: "ALL",
        filePathRegexes: ["["],
        requiredReviewers: [{ principalType: "user", principalId: "user-one" }]
      }]
    })).toThrow("file regex 1 is invalid");
  });
});
