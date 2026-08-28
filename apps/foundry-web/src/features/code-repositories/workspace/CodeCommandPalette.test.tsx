// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeCommandPalette } from "./CodeCommandPalette";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon })
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeCommandPalette", () => {
  it("opens with F1, filters commands, and runs the selected action", () => {
    const runBuild = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <CodeCommandPalette
          commands={[
            { id: "files", icon: "document", label: "Files", run: () => undefined },
            { id: "build", icon: "build", label: "Build", run: runBuild }
          ]}
          placeholder="Type a command"
          title="Command palette"
        />
      );
    });
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      valueSetter?.call(input, "Build");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const buildButton = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      .find((button) => button.textContent === "Build");
    act(() => buildButton?.click());

    expect(runBuild).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
