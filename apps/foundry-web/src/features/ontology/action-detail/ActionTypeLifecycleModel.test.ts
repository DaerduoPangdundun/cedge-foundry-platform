import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import { actionTypeLifecycle, actionTypeReleaseStatus } from "./ActionTypeLifecycleModel";

function actionType(overrides: Partial<ActionType> = {}): ActionType {
  return {
    id: "ReviewVessel",
    version: "1.0.0",
    title: "Review vessel",
    description: "",
    operation: "update",
    objectTypes: ["Vessel"],
    ontology: {
      primaryObjectType: "Vessel",
      affectedObjectTypes: ["Vessel"],
      effectObjectTypes: ["Vessel"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
    ...overrides
  };
}

describe("ActionTypeLifecycleModel", () => {
  it("does not invent validation or review evidence for a live registry action", () => {
    const lifecycle = actionTypeLifecycle(actionType());
    expect(lifecycle).toEqual([
      { stage: "propose", status: "ready" },
      { stage: "validate", status: "unknown" },
      { stage: "review", status: "unknown" },
      { stage: "dry_run", status: "blocked" },
      { stage: "publish", status: "ready" }
    ]);
    expect(actionTypeReleaseStatus(actionType())).toBe("published");
  });

  it("shows a validated draft as awaiting review and publication", () => {
    const definition = actionType({
      draftId: "draft-1",
      draftStatus: "validated",
      dryRunSupported: true,
      validation: { ok: true, checkedAt: "2026-08-23T12:00:00.000Z", errors: [], warnings: [] }
    });
    expect(actionTypeLifecycle(definition)).toEqual([
      { stage: "propose", status: "ready" },
      { stage: "validate", status: "ready" },
      { stage: "review", status: "not_started" },
      { stage: "dry_run", status: "ready" },
      { stage: "publish", status: "partial" }
    ]);
    expect(actionTypeReleaseStatus(definition)).toBe("validated");
  });

  it("fails closed for rejected validation and unsupported dry-run", () => {
    const definition = actionType({
      draftId: "draft-2",
      draftStatus: "rejected",
      dryRunSupported: false,
      validation: {
        ok: false,
        checkedAt: "2026-08-23T12:00:00.000Z",
        errors: ["Invalid rule"],
        warnings: []
      }
    });
    expect(actionTypeLifecycle(definition).map((node) => node.status)).toEqual([
      "ready", "failed", "failed", "blocked", "failed"
    ]);
  });
});
