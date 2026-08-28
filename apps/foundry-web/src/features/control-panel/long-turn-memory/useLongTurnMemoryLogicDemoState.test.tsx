// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useLongTurnMemoryLogicDemoState } from "./useLongTurnMemoryLogicDemoState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("useLongTurnMemoryLogicDemoState", () => {
  it("initializes the Logic demo state as a single cohesive state boundary", () => {
    type LogicDemoState = ReturnType<typeof useLongTurnMemoryLogicDemoState>;
    let state: LogicDemoState | undefined;

    function Harness() {
      state = useLongTurnMemoryLogicDemoState();
      return null;
    }

    renderHarness(<Harness />);

    expect(state?.functionCodeTab).toBe("typescript-v1");
    expect(state?.logicInputOrder).toEqual(["memoryText", "memoryTitle"]);
    expect(state?.logicActionBindings).toEqual({
      memoryText: "memoryText",
      embedding: "",
      memoryTitle: "memoryTitle"
    });
    expect(state?.logicSideTool).toBe("preview");
    expect(state?.enterpriseSearchFilter).toBe("apps");
  });

  it("supports functional updates for Logic demo fields", async () => {
    type LogicDemoState = ReturnType<typeof useLongTurnMemoryLogicDemoState>;
    let state: LogicDemoState | undefined;

    function Harness() {
      state = useLongTurnMemoryLogicDemoState();
      return null;
    }

    renderHarness(<Harness />);

    await act(async () => {
      state?.setLogicInputOrder((order) => [...order].reverse());
      state?.setLogicActionBindings((bindings) => ({
        ...bindings,
        embedding: "text-embedding-ada-002.embeddings"
      }));
    });

    expect(state?.logicInputOrder).toEqual(["memoryTitle", "memoryText"]);
    expect(state?.logicActionBindings.embedding).toBe("text-embedding-ada-002.embeddings");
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
