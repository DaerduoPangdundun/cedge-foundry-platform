import { describe, expect, it } from "vitest";
import {
  topNavQuicksearchMatches,
  workflowLineageQuicksearchKeywords
} from "./TopNavQuicksearch";

describe("TopNav Workflow Lineage quick search", () => {
  const command = {
    context: "Explore objects, actions, functions, and applications backing your workflows",
    keywords: workflowLineageQuicksearchKeywords,
    title: "Workflow Lineage"
  };

  it("keeps Data Lineage out of the Workflow Lineage command", () => {
    expect(topNavQuicksearchMatches(command, "Workflow Lineage")).toBe(true);
    expect(topNavQuicksearchMatches(command, "工作流血缘")).toBe(true);
    expect(topNavQuicksearchMatches(command, "Data Lineage")).toBe(false);
    expect(topNavQuicksearchMatches(command, "数据血缘")).toBe(false);
  });
});
