// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryToolboxCreateButton } from "./MachineryToolboxCreateButton";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      alignText: _alignText,
      children,
      icon,
      minimal: _minimal,
      rightIcon,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      { ...props, "data-icon": icon, "data-right-icon": rightIcon, type: "button" },
      children as ReactNode,
    ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("MachineryToolboxCreateButton", () => {
  it("keeps toolbox creation icons aligned with graph element semantics", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <>
        <MachineryToolboxCreateButton kind="rootProcess" onClick={() => undefined}>Root</MachineryToolboxCreateButton>
        <MachineryToolboxCreateButton kind="subprocess" onClick={() => undefined}>Subprocess</MachineryToolboxCreateButton>
        <MachineryToolboxCreateButton kind="state" onClick={() => undefined}>State</MachineryToolboxCreateButton>
        <MachineryToolboxCreateButton kind="action" onClick={() => undefined}>Action</MachineryToolboxCreateButton>
        <MachineryToolboxCreateButton disabled kind="automation" onClick={() => undefined}>Automation</MachineryToolboxCreateButton>
      </>,
    ));

    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((button) => button.dataset.machineryCreateKind)).toEqual([
      "root-process",
      "subprocess",
      "state",
      "action",
      "automation",
    ]);
    expect(buttons.map((button) => button.dataset.icon)).toEqual([
      "cube",
      "inheritance",
      "new-object",
      "play",
      "lightning",
    ]);
    expect(buttons.every((button) => button.dataset.rightIcon === "plus")).toBe(true);
    expect(buttons.at(-1)?.disabled).toBe(true);
  });
});
