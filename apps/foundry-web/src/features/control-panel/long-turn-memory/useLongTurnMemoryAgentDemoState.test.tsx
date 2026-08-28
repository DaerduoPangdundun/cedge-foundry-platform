// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { TUTORIAL_AGENT_TEST_PROMPT, TUTORIAL_SAMPLE_DATASET_ID } from "./longTurnMemoryRuntime";
import { useLongTurnMemoryAgentDemoState } from "./useLongTurnMemoryAgentDemoState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("useLongTurnMemoryAgentDemoState", () => {
  it("initializes the agent demo state as a single cohesive state boundary", async () => {
    type AgentDemoState = ReturnType<typeof useLongTurnMemoryAgentDemoState>;
    let state: AgentDemoState | undefined;

    function Harness() {
      state = useLongTurnMemoryAgentDemoState();
      return null;
    }

    renderHarness(<Harness />);

    expect(state?.agentStudioMode).toBe("memory");
    expect(state?.agentKnowledgePickerDatasetId).toBe(TUTORIAL_SAMPLE_DATASET_ID);
    expect(state?.agentSelectedTools).toEqual(["createMemoryAction"]);
    expect(state?.agentTestPrompt).toBe(TUTORIAL_AGENT_TEST_PROMPT);
    expect(state?.agentInputVariables.map((variable) => variable.id)).toEqual([
      "workflowTopic",
      "evidenceWindow",
      "reuseLongTermMemory"
    ]);
  });

  it("supports functional updates for nested agent demo fields", async () => {
    type AgentDemoState = ReturnType<typeof useLongTurnMemoryAgentDemoState>;
    let state: AgentDemoState | undefined;

    function Harness() {
      state = useLongTurnMemoryAgentDemoState();
      return null;
    }

    renderHarness(<Harness />);

    await act(async () => {
      state?.setAgentSelectedTools((tools) => [...tools, "queryObjects"]);
      state?.setAgentKnowledgeSources((sources) => sources.map((source) => ({
        ...source,
        topK: 7
      })));
    });

    expect(state?.agentSelectedTools).toEqual(["createMemoryAction", "queryObjects"]);
    expect(state?.agentKnowledgeSources[0]?.topK).toBe(7);
  });
});

function renderHarness(element: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(element);
  });
}
