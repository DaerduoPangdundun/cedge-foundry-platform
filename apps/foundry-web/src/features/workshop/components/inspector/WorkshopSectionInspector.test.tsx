// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import { WorkshopSectionInspector } from "./WorkshopSectionInspector";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      active,
      children,
      disabled,
      onClick,
      text,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; text?: ReactNode }) => React.createElement(
      "button",
      { ...props, "data-active": active ? "true" : "false", disabled, onClick, type: "button" },
      children ?? text
    ),
    NumericInput: ({ disabled, value }: InputHTMLAttributes<HTMLInputElement>) => React.createElement(
      "input",
      { disabled, type: "number", value }
    ),
    Switch: ({
      checked,
      disabled,
      label,
      onChange
    }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => React.createElement(
      "label",
      null,
      React.createElement("input", { checked, disabled, onChange, type: "checkbox" }),
      label
    )
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("WorkshopSectionInspector", () => {
  it("persists supported title formatting and disables unsupported draft-only controls", () => {
    const i18n = createI18n("en-US");
    const onSectionFormatChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <I18nProvider value={i18n}>
          <WorkshopSectionInspector
            hideDividers={false}
            layoutDirection="columns"
            sectionHeader
            sectionFormat={{
              titleAlignment: "left",
              titleBold: false
            }}
            selectedSectionTitle="Operational picture"
            onLayoutDirectionChange={vi.fn()}
            onSectionFormatChange={onSectionFormatChange}
            onSectionHeaderChange={vi.fn()}
            onSectionTitleChange={vi.fn()}
            onToggleHideDividers={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const alignCenter = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("workshop.inspector.alignCenter")}"]`
    );
    const bold = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("workshop.inspector.boldTitle")}"]`
    );
    act(() => alignCenter?.click());
    act(() => bold?.click());

    expect(onSectionFormatChange).toHaveBeenNthCalledWith(1, { titleAlignment: "center" });
    expect(onSectionFormatChange).toHaveBeenNthCalledWith(2, { titleBold: true });

    const useVariable = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === i18n.t("workshop.inspector.useVariable"));
    expect(useVariable?.disabled).toBe(true);
    expect(container.querySelector<HTMLSelectElement>("select")?.disabled).toBe(true);
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
      .filter((input) => input.disabled).length).toBeGreaterThan(0);
  });
});
