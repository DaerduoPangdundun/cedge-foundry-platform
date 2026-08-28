// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryNotice } from "./MachineryNotice";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      icon: _icon,
      minimal: _minimal,
      small: _small,
      ...props
    }: Record<string, unknown>) => React.createElement("button", {
      ...props,
      type: "button",
    }),
    Callout: ({
      children,
      intent,
      ...props
    }: { children?: ReactNode; intent?: string }) => React.createElement(
      "div",
      { ...props, "data-intent": intent },
      children,
    ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | undefined;
let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = undefined;
  root = undefined;
  vi.useRealTimers();
});

describe("MachineryNotice", () => {
  it("offers a close action and auto-dismisses transient save feedback", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryNotice
        autoDismissMs={4_000}
        closeLabel="Close"
        intent="success"
        message="Saved"
        onDismiss={onDismiss}
      />,
    ));

    expect(container.querySelector('[role="status"]')?.textContent).toContain("Saved");
    act(() => container?.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(4_000));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});
