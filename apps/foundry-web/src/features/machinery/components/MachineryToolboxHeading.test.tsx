// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryToolboxHeading } from "./MachineryToolboxHeading";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      icon,
      minimal: _minimal,
      small: _small,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      { ...props, "data-icon": icon, type: "button" },
    ),
    Icon: ({ icon, size, ...props }: Record<string, unknown>) => React.createElement(
      "span",
      { ...props, "data-icon": icon, "data-size": size },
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

describe("MachineryToolboxHeading", () => {
  it("uses the workflow navigation icon and a dedicated close action", () => {
    const onClose = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryToolboxHeading
        closeLabel="Close navigation"
        label="Navigation"
        onClose={onClose}
      />,
    ));

    expect(container.querySelector("header.machinery-toolbox-heading")).not.toBeNull();
    expect(container.querySelector(
      '.machinery-toolbox-heading-icon [data-icon="diagram-tree"][data-size="16"]',
    )).not.toBeNull();
    expect(container.querySelector(".machinery-toolbox-heading-main strong")?.textContent).toBe("Navigation");

    const closeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close navigation"][data-icon="cross"]',
    );
    act(() => closeButton?.click());
    expect(onClose).toHaveBeenCalledOnce();
  });
});
