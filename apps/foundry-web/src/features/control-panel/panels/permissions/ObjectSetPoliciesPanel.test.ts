import { describe, expect, it } from "vitest";
import type { PlatformObjectSetPolicyDescriptor } from "#shared/objects";
import {
  objectSetPolicyEditorDraft,
  objectSetPolicySaveRequest,
  uniqueObjectSetPolicyPermissions
} from "./ObjectSetPoliciesPanel";

describe("ObjectSetPoliciesPanel model", () => {
  it("starts new policies as least-privilege drafts", () => {
    expect(objectSetPolicyEditorDraft()).toEqual({
      policyId: "",
      label: "",
      description: "",
      status: "draft",
      public: false,
      modes: ["read"],
      groupIds: ""
    });
  });

  it("uses group identifiers and preserves existing explicit permission gates", () => {
    const existing: PlatformObjectSetPolicyDescriptor = {
      policyId: "project-reviewers",
      label: "Project reviewers",
      status: "active",
      modes: ["read", "use"],
      groupIds: ["group-reviewers"],
      permissions: ["object-sets:read:project-reviewers"],
      source: "custom"
    };
    const draft = objectSetPolicyEditorDraft(existing);
    draft.groupIds = "group-reviewers, group-auditors";

    expect(objectSetPolicySaveRequest(draft, existing)).toMatchObject({
      policyId: "project-reviewers",
      status: "active",
      public: false,
      modes: ["read", "use"],
      groupIds: ["group-reviewers", "group-auditors"],
      permissions: ["object-sets:read:project-reviewers"]
    });
  });

  it("clears discretionary groups when a policy is made public", () => {
    const draft = objectSetPolicyEditorDraft();
    draft.policyId = "tenant-public";
    draft.public = true;
    draft.groupIds = "group-one";

    expect(objectSetPolicySaveRequest(draft).groupIds).toEqual([]);
  });

  it("renders repeated explicit permission gates once", () => {
    expect(uniqueObjectSetPolicyPermissions([
      "object-sets:*",
      "object-sets:read",
      "object-sets:*",
      "object-sets:policy:reviewers",
      "object-sets:policy:reviewers"
    ])).toEqual([
      "object-sets:*",
      "object-sets:read",
      "object-sets:policy:reviewers"
    ]);
  });
});
