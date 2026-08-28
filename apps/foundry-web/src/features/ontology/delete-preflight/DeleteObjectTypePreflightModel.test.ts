import { describe, expect, it } from "vitest";
import type { ObjectTypeDeletePreflightResponse } from "../../../shared/types";
import {
  buildDeleteObjectTypePreflightSummary,
  iconForPolicyItem,
  policyItemLabel,
  recordArray,
  stringArray,
  stringValue
} from "./DeleteObjectTypePreflightModel";

describe("DeleteObjectTypePreflightModel", () => {
  it("summarizes blockers, transitions, and ontology impact counts", () => {
    const summary = buildDeleteObjectTypePreflightSummary(preflight({
      canCreateDraft: true,
      deletionImpact: {
        objectCount: 12,
        dataSources: [" source.parts ", "", "source.orders"],
        links: [{ id: "part-line" }, null, "bad", { id: "part-supplier" }],
        queryPatterns: [{ id: "part-readiness" }],
        deletionPolicy: {
          canPublish: true,
          blockingDependencies: [
            { kind: "action_type", id: "delete-part", label: "Delete Part", reason: "Action uses this object type." }
          ],
          transitionTasks: [
            { kind: "links", id: "part-line", label: "Part to line", action: "Remove link type." },
            { kind: "query_patterns", id: "part-readiness", label: "Readiness", action: "Remove query pattern." }
          ]
        }
      }
    }));

    expect(summary).toEqual({
      blockers: [
        { kind: "action_type", id: "delete-part", label: "Delete Part", reason: "Action uses this object type." }
      ],
      transitionTasks: [
        { kind: "links", id: "part-line", label: "Part to line", action: "Remove link type." },
        { kind: "query_patterns", id: "part-readiness", label: "Readiness", action: "Remove query pattern." }
      ],
      canCreateDraft: true,
      counts: {
        blockers: 1,
        transitions: 2,
        objects: 12,
        links: 2,
        queryPatterns: 1,
        dataSources: 2,
        autoRemove: 3
      }
    });
  });

  it("blocks draft creation when policy cannot publish or preflight is missing", () => {
    expect(buildDeleteObjectTypePreflightSummary(null)).toEqual({
      blockers: [],
      transitionTasks: [],
      canCreateDraft: false,
      counts: {
        blockers: 0,
        transitions: 0,
        objects: 0,
        links: 0,
        queryPatterns: 0,
        dataSources: 0,
        autoRemove: 0
      }
    });

    expect(buildDeleteObjectTypePreflightSummary(preflight({
      canCreateDraft: true,
      deletionImpact: {
        deletionPolicy: {
          canPublish: false,
          blockingDependencies: [],
          transitionTasks: []
        }
      }
    })).canCreateDraft).toBe(false);
  });

  it("maps policy item kinds to stable icons and labels", () => {
    expect(iconForPolicyItem({ kind: "action_type" })).toBe("endorsed");
    expect(iconForPolicyItem({ kind: "application" })).toBe("applications");
    expect(iconForPolicyItem({ kind: "business_capability" })).toBe("projects");
    expect(iconForPolicyItem({ kind: "links" })).toBe("git-merge");
    expect(iconForPolicyItem({ kind: "query_patterns" })).toBe("diagram-tree");
    expect(iconForPolicyItem({ kind: "unknown" })).toBe("database");

    expect(policyItemLabel({ label: { default: "", translations: { "zh-CN": "零件" } }, id: "Part" })).toBe("零件");
    expect(policyItemLabel({ id: "Part" })).toBe("Part");
    expect(policyItemLabel({})).toBe("Dependency");
  });

  it("normalizes untrusted array and localized values", () => {
    expect(recordArray([{ id: "a" }, undefined, ["bad"], "bad", { id: "b" }])).toEqual([{ id: "a" }, { id: "b" }]);
    expect(stringArray([" source.parts ", "", 2, "source.orders"])).toEqual(["source.parts", "source.orders"]);
    expect(stringValue({ default: "", translations: { "en-US": "Part", "zh-CN": "零件" } })).toBe("Part");
  });
});

function preflight(overrides: Partial<ObjectTypeDeletePreflightResponse>): ObjectTypeDeletePreflightResponse {
  return {
    ok: true,
    kind: "foundry_config_object_type_delete_preflight",
    generatedAt: "2026-05-24T00:00:00.000Z",
    objectTypeId: "Part",
    objectTypeLabel: "Part",
    canCreateDraft: false,
    deletionImpact: {},
    validation: {
      ok: true,
      checkedAt: "2026-05-24T00:00:00.000Z",
      errors: [],
      warnings: []
    },
    ...overrides
  };
}
