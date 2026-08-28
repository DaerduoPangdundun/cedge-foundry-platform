// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import { MapSavedStylesControl } from "./MapSavedStylesControl";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    icon: _icon,
    intent: _intent,
    minimal: _minimal,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    intent?: string;
    minimal?: boolean;
    small?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text}</button>,
  HTMLSelect: ({
    fill: _fill,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => <select {...props} />,
  InputGroup: ({
    inputRef: _inputRef,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { inputRef?: unknown }) => <input {...props} />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapSavedStylesControl", () => {
  it("starts from default styling and creates a named map style", () => {
    const onCreate = vi.fn();
    const container = renderControl(
      <MapSavedStylesControl
        onCreate={onCreate}
        onSelect={vi.fn()}
        savedStyles={[]}
      />
    );

    expect(container.querySelector("select")?.value).toBe("");
    expect(container.textContent).toContain("Default styling");
    clickButton(container, "New style");
    const input = container.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "Traffic analysis");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    clickButton(container, "Save");
    expect(onCreate).toHaveBeenCalledWith("Traffic analysis");
    expect(container.querySelector("input")).toBeNull();
  });

  it("switches the complete saved style by stable identifier", () => {
    const onSelect = vi.fn();
    const container = renderControl(
      <MapSavedStylesControl
        activeSavedStyleId="style-default"
        onCreate={vi.fn()}
        onSelect={onSelect}
        savedStyles={[
          { id: "style-default", name: "Default styling", layers: [] },
          { id: "style-risk", name: "Risk", layers: [] }
        ]}
      />
    );
    const select = container.querySelector("select")!;
    act(() => {
      select.value = "style-risk";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledWith("style-risk");
  });
});

function renderControl(content: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>{content}</I18nProvider>
  ));
  return container;
}

function clickButton(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll("button")]
    .find((candidate) => candidate.textContent === text);
  act(() => button!.click());
}
