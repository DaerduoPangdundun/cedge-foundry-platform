// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopDocumentSearchWidget } from "./WorkshopDocumentSearchWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      active: _active,
      children,
      icon: _icon,
      intent: _intent,
      minimal: _minimal,
      small: _small,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) => React.createElement(
      "button",
      { ...props, type: "button" },
      children
    ),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    InputGroup: ({
      leftIcon: _leftIcon,
      small: _small,
      ...props
    }: InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>) => React.createElement("input", props),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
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

describe("WorkshopDocumentSearchWidget", () => {
  it("provides real source zoom and find controls", () => {
    const i18n = createI18n("en-US");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <I18nProvider value={i18n}>
          <WorkshopDocumentSearchWidget objectType={null} resourceBinding={null} variable={null} />
        </I18nProvider>
      );
    });

    const pane = container.querySelector(".workshop-document-source-pane");
    const zoomOut = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("workshop.documentSearch.zoomOut")}"]`
    );
    const zoomIn = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("workshop.documentSearch.zoomIn")}"]`
    );
    expect(pane?.getAttribute("data-zoom")).toBe("125");

    act(() => zoomOut?.click());
    expect(pane?.getAttribute("data-zoom")).toBe("100");
    act(() => zoomIn?.click());
    expect(pane?.getAttribute("data-zoom")).toBe("125");

    const find = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("workshop.documentSearch.findInSource")}"]`
    );
    act(() => find?.click());
    expect(container.querySelector(
      `input[aria-label="${i18n.t("workshop.documentSearch.findInSource")}"]`
    )).not.toBeNull();
  });
});
