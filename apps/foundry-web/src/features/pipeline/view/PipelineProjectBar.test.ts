import { describe, expect, it } from "vitest";
import {
  pipelineBuildStatusPresentation,
  pipelineCompactBranchName,
  pipelineDraftCanPersist
} from "./PipelineProjectBar";

describe("PipelineProjectBar", () => {
  it.each([
    ["idle", "pulse", "none", "pipeline.buildStatus.idle"],
    ["running", "refresh", "primary", "pipeline.buildStatus.running"],
    ["succeeded", "tick-circle", "success", "pipeline.buildStatus.succeeded"],
    ["dirty", "warning-sign", "warning", "pipeline.buildStatus.dirty"]
  ] as const)(
    "maps the real %s deployment state to the official builds and checks control",
    (status, icon, intent, labelKey) => {
      expect(pipelineBuildStatusPresentation(status)).toEqual({
        icon,
        intent,
        labelKey
      });
    }
  );

  it("keeps save and deploy available for a project-scoped handoff draft", () => {
    expect(pipelineDraftCanPersist("project-one", null)).toBe(true);
    expect(pipelineDraftCanPersist("project-one", "pipeline-one")).toBe(false);
    expect(pipelineDraftCanPersist(null, null)).toBe(false);
  });

  it("shows a meaningful branch abbreviation of at most eight characters", () => {
    expect(pipelineCompactBranchName("main")).toBe("main");
    expect(pipelineCompactBranchName("feature/orders")).toBe("orders");
    expect(pipelineCompactBranchName("feature/lim-shrimp-nea-forecast-context")).toBe("lim-snfc");
    expect(pipelineCompactBranchName("feature/supercalifragilistic")).toBe("superca…");
  });
});
