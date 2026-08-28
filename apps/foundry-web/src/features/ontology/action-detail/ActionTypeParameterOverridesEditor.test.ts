import { describe, expect, it } from "vitest";
import type { ActionParameter } from "../../../shared/types";
import {
  createExpressionParameterOverride,
  moveParameterOverride
} from "./ActionTypeParameterOverridesEditor";

describe("ActionTypeParameterOverridesEditor model", () => {
  it("creates expression-v1 blocks with an earlier parameter condition", () => {
    const created = createExpressionParameterOverride(
      [{ id: "status", label: "Status", type: "string", required: true }],
      "override-1"
    );

    expect(created).toEqual(expect.objectContaining({
      id: "override-1",
      version: "expression-v1",
      condition: expect.objectContaining({
        left: { source: "parameter", parameterId: "status" }
      }),
      when: expect.objectContaining({
        kind: "group",
        operator: "all",
        children: [expect.objectContaining({ kind: "condition" })]
      })
    }));
  });

  it("moves priority explicitly without mutating the stored list", () => {
    const first = override("first", "Open");
    const second = override("second", "Escalated");
    const stored = [first, second];

    expect(moveParameterOverride(stored, 1, "up").map((item) => item.id))
      .toEqual(["second", "first"]);
    expect(stored.map((item) => item.id)).toEqual(["first", "second"]);
    expect(moveParameterOverride(stored, 0, "up")).toBe(stored);
  });
});

function override(id: string, value: string): NonNullable<ActionParameter["overrides"]>[number] {
  const condition = {
    id: `${id}-condition`,
    left: { source: "parameter" as const, parameterId: "status" },
    operator: "is" as const,
    right: { source: "static" as const, value }
  };
  return {
    id,
    version: "expression-v1",
    condition,
    when: {
      id: `${id}-when`,
      kind: "group",
      operator: "all",
      failureMessage: "",
      children: [{ kind: "condition", condition, failureMessage: "" }]
    }
  };
}
