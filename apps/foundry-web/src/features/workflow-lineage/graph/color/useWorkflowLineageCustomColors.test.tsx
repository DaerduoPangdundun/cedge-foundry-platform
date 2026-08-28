// @vitest-environment happy-dom

import { act, useState } from "react";
import type { WorkflowLineageTextNode } from "#shared/workflow-lineage";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import {
  useWorkflowLineageCustomColors,
  workflowLineageSanitizeCustomColorGroups
} from "./useWorkflowLineageCustomColors";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

describe("useWorkflowLineageCustomColors", () => {
  it("preserves empty groups while removing references to unavailable nodes", () => {
    const emptyGroup = {
      id: "empty",
      name: "Empty group",
      color: "#2d72d2",
      nodeIds: [] as string[]
    };
    const assignedGroup = {
      id: "assigned",
      name: "Assigned group",
      color: "#238551",
      nodeIds: ["valid", "missing"]
    };

    expect(workflowLineageSanitizeCustomColorGroups(
      [emptyGroup, assignedGroup],
      new Set(["valid"])
    )).toEqual([
      emptyGroup,
      { ...assignedGroup, nodeIds: ["valid"] }
    ]);
  });

  it("creates exclusive color groups and supports reassignment and clearing", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const recordGraphChange = vi.fn();
    const setGraphColorMode = vi.fn();
    let latest: ReturnType<typeof useWorkflowLineageCustomColors> | undefined;
    let latestTextNodes: WorkflowLineageTextNode[] = [];

    function Harness() {
      const [textNodes, setTextNodes] = useState<WorkflowLineageTextNode[]>([{
        id: "two",
        markdown: "Note",
        x: 0,
        y: 0,
        width: 240,
        height: 120,
        color: "#ffffff"
      }]);
      latestTextNodes = textNodes;
      latest = useWorkflowLineageCustomColors({
        i18n: createI18n("en-US"),
        recordGraphChange,
        selectedNodeIds: ["one", "two"],
        setGraphColorMode,
        setNotice: vi.fn(),
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setTextNodes
      });
      return null;
    }

    act(() => root.render(<Harness />));
    act(() => latest?.createColorGroup(["one", "two"], "#2d72d2"));
    const firstGroupId = latest?.customColorGroups[0]?.id;

    expect(latest?.customColorGroups).toMatchObject([{
      color: "#2d72d2",
      name: "Color group 1",
      nodeIds: ["one", "two"]
    }]);
    expect(setGraphColorMode).toHaveBeenCalledWith("custom");
    expect(latestTextNodes[0]?.color).toBe("#2d72d2");

    act(() => latest?.createColorGroup(["two"], "#c23030"));
    expect(latest?.customColorGroups[0]?.nodeIds).toEqual(["one"]);
    expect(latest?.customColorGroups[1]?.nodeIds).toEqual(["two"]);
    expect(latestTextNodes[0]?.color).toBe("#c23030");

    act(() => latest?.assignNodesToGroup(["two"], firstGroupId!));
    expect(latest?.customColorGroups[0]?.nodeIds).toEqual(["one", "two"]);
    expect(latest?.customColorGroups[1]?.nodeIds).toEqual([]);
    expect(latestTextNodes[0]?.color).toBe("#2d72d2");

    act(() => latest?.clearNodeColors(["one", "two"]));
    expect(latest?.customColorGroups.map((group) => group.nodeIds)).toEqual([[], []]);
    expect(latestTextNodes[0]?.color).toBe("#ffffff");

    act(() => latest?.createColorGroup([], "#d9822b"));
    expect(latest?.customColorGroups.at(-1)).toMatchObject({
      color: "#d9822b",
      name: "Color group 3",
      nodeIds: []
    });
    expect(setGraphColorMode).toHaveBeenLastCalledWith("custom");
    expect(recordGraphChange).toHaveBeenCalledTimes(5);

    mounted.push(() => act(() => root.unmount()));
  });
});
