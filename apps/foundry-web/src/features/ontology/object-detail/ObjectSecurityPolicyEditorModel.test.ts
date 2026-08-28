import { describe, expect, it } from "vitest";
import {
  buildObjectSecurityMetadata,
  createObjectSecurityEditorDraft,
  createObjectSecurityPolicyDraft,
  securityIdList,
  updateSecurityPolicyLabel
} from "./ObjectSecurityPolicyEditorModel";

describe("object security policy editor model", () => {
  it("preserves nested conditions while removing runtime-only metadata", () => {
    const draft = createObjectSecurityEditorDraft({
      inheritance: "override",
      canTestPolicies: true,
      evaluatedAt: "2026-08-11T00:00:00.000Z",
      objectPolicies: [{
        id: "owned",
        label: { default: "Owned", translations: { zh: "本人" } },
        status: "ready",
        condition: {
          kind: "group",
          operator: "all",
          clauses: [{
            kind: "comparison",
            left: { kind: "object_property", propertyId: "ownerId" },
            operator: "equals",
            right: { kind: "principal", attribute: "employeeId" }
          }]
        }
      }],
      propertyPolicies: []
    });
    expect(buildObjectSecurityMetadata(draft)).toEqual({
      metadata: expect.objectContaining({
        inheritance: "override",
        objectPolicies: [expect.objectContaining({
          id: "owned",
          label: { default: "Owned", translations: { zh: "本人" } },
          condition: expect.objectContaining({ kind: "group" })
        })]
      })
    });
  });

  it("fails closed for duplicate policies, primary keys, and malformed conditions", () => {
    const draft = createObjectSecurityEditorDraft(undefined);
    draft.inheritance = "override";
    draft.objectPolicies = [createObjectSecurityPolicyDraft("object", 0)];
    draft.propertyPolicies = [createObjectSecurityPolicyDraft("property", 0)];
    draft.propertyPolicies[0]!.policy.propertyIds = ["id"];
    expect(buildObjectSecurityMetadata(draft, "id").error).toContain("Primary key");
    draft.propertyPolicies[0]!.policy.propertyIds = ["secret"];
    draft.propertyPolicies[0]!.policy.id = draft.objectPolicies[0]!.policy.id;
    expect(buildObjectSecurityMetadata(draft).error).toContain("duplicated");
    draft.propertyPolicies[0]!.policy.id = "secret-policy";
    draft.objectPolicies[0]!.conditionText = "{";
    expect(buildObjectSecurityMetadata(draft).error).toContain("valid JSON");
  });

  it("normalizes comma and newline separated account grant identifiers", () => {
    expect(securityIdList("group-a, group-b\ngroup-a")).toEqual(["group-a", "group-b"]);
  });

  it("updates the visible localized label without discarding other translations", () => {
    expect(updateSecurityPolicyLabel({
      default: "Owned",
      translations: { "zh-CN": "Owned CN", "ja-JP": "Owned JP" }
    }, "zh-CN", "Owned CN revised")).toEqual({
      default: "Owned",
      translations: { "zh-CN": "Owned CN revised", "ja-JP": "Owned JP" }
    });
    expect(updateSecurityPolicyLabel({
      default: "Owned",
      translations: { zh: "Owned CN" }
    }, "zh-CN", "Owned CN revised")).toEqual({
      default: "Owned",
      translations: { zh: "Owned CN revised" }
    });
  });
});
