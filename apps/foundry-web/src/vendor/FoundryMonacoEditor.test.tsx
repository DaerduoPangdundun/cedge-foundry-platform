// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FoundryMonacoEditor } from "./FoundryMonacoEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const monacoMocks = vi.hoisted(() => ({
  configure: vi.fn<() => Promise<void>>()
}));

vi.mock("./monaco-local-runtime", () => ({
  configureMonacoLocalRuntime: monacoMocks.configure
}));

vi.mock("@monaco-editor/react", async () => {
  const React = await import("react");
  return {
    default: ({ value }: { value?: string }) => React.createElement("div", { "data-monaco-ready": "true" }, value)
  };
});

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.clearAllMocks();
});

describe("FoundryMonacoEditor", () => {
  it("keeps the loading surface mounted until local Monaco registration completes", async () => {
    let finishConfiguration: (() => void) | undefined;
    monacoMocks.configure.mockReturnValue(new Promise<void>((resolve) => {
      finishConfiguration = resolve;
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <FoundryMonacoEditor
          height="100%"
          loading={<span>Loading editor</span>}
          value="select 1"
        />
      );
    });

    expect(container.textContent).toContain("Loading editor");
    expect(container.querySelector("[data-monaco-ready]")).toBeNull();

    await act(async () => {
      finishConfiguration?.();
      await Promise.resolve();
    });

    expect(container.querySelector("[data-monaco-ready]")?.textContent).toBe("select 1");
  });
});
