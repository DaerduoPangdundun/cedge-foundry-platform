import { describe, expect, it } from "vitest";
import type { PipelineBuildSettings } from "#shared/pipeline";
import {
  pipelineBuildSettingsWithCreatedJobGroup,
  pipelineBuildSettingsWithOutputJobGroup,
  pipelineJobGroupForOutput
} from "./pipelineJobGroupModel";

const settings: PipelineBuildSettings = {
  mode: "batch",
  computeProfile: "medium",
  profileManagement: "fixed",
  nativeAcceleration: false,
  jobGroups: [{
    id: "shared",
    name: "Shared outputs",
    outputIds: ["output-a"],
    computeProfile: "large"
  }]
};

describe("pipelineJobGroupModel", () => {
  it("moves an output between persisted groups without duplicate membership", () => {
    const withSecond = pipelineBuildSettingsWithCreatedJobGroup(settings, {
      id: "secondary",
      name: "Secondary",
      outputId: "output-b"
    });
    const moved = pipelineBuildSettingsWithOutputJobGroup(withSecond, "output-a", "secondary");

    expect(moved.jobGroups).toEqual([{
      id: "secondary",
      name: "Secondary",
      outputIds: ["output-b", "output-a"]
    }]);
    expect(pipelineJobGroupForOutput(moved, "output-a")?.id).toBe("secondary");
  });
});
