import { describe, expect, it } from "vitest";
import { gothamActionDisplayLabel } from "./gothamActionPresentation";

describe("Gotham Action presentation", () => {
  const actions = [
    { actionTypeId: "reroute-vessel", label: "Reroute vessel" },
    { actionTypeId: "empty-label", label: "  " }
  ];

  it("uses the governed Action label when the definition is visible", () => {
    expect(gothamActionDisplayLabel(actions, "reroute-vessel")).toBe("Reroute vessel");
  });

  it("keeps the Action type ID as an honest fallback", () => {
    expect(gothamActionDisplayLabel(actions, "unknown-action")).toBe("unknown-action");
    expect(gothamActionDisplayLabel(actions, "empty-label")).toBe("empty-label");
  });
});
