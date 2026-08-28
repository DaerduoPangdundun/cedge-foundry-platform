// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../i18n";
import { I18nProvider } from "../i18n/context";
import { LocalizedDialog } from "./LocalizedDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  return {
    Button: ({ "aria-label": ariaLabel, onClick }: {
      "aria-label"?: string;
      onClick?: () => void;
    }) => React.createElement("button", { "aria-label": ariaLabel, onClick }),
    Classes: {
      DIALOG_CLOSE_BUTTON: "dialog-close-button"
    },
    Dialog: ({
      children,
      isOpen,
      title,
      titleTagName: TitleTag = "h2"
    }: {
      children?: React.ReactNode;
      isOpen?: boolean;
      title?: React.ReactNode;
      titleTagName?: React.ElementType;
    }) => isOpen
      ? React.createElement(
          "div",
          { role: "dialog" },
          title == null
            ? null
            : React.createElement(
                "div",
                null,
                React.createElement(TitleTag, { id: "dialog-title" }, title)
              ),
          children
        )
      : null,
    H2: (props: React.HTMLAttributes<HTMLHeadingElement>) => React.createElement("h2", props)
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

describe("LocalizedDialog", () => {
  it("uses the active locale for Blueprint's header close control", () => {
    const onClose = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("zh-CN")}>
          <LocalizedDialog isOpen title="设置" onClose={onClose}>
            <div>内容</div>
          </LocalizedDialog>
        </I18nProvider>
      );
    });

    const closeButton = document.querySelector<HTMLButtonElement>('button[aria-label="关闭"]');
    expect(closeButton).not.toBeNull();
    expect(document.querySelector('button[aria-label="Close"]')).toBeNull();

    act(() => closeButton?.click());
    expect(onClose).toHaveBeenCalledOnce();
  });
});
