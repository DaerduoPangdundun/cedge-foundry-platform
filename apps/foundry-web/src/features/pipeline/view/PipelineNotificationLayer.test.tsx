// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { PipelineNotificationLayer } from "./PipelineNotificationLayer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    onClick
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    onClick?: () => void;
  }) => createElement("button", { "aria-label": ariaLabel, onClick, type: "button" }, children),
  Callout: ({
    "aria-live": ariaLive,
    children,
    className,
    role
  }: {
    "aria-live"?: string;
    children?: ReactNode;
    className?: string;
    role?: string;
  }) => createElement("section", { "aria-live": ariaLive, className, role }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon })
}));

describe("PipelineNotificationLayer", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
    }
    container?.remove();
    root = null;
    container = null;
  });

  it("announces pipeline notices as a polite status", () => {
    renderLayer({ notice: "Recorded 1 pipeline run." });

    const notice = container?.querySelector(".pipeline-notice");

    expect(notice?.getAttribute("role")).toBe("status");
    expect(notice?.getAttribute("aria-live")).toBe("polite");
    expect(notice?.textContent).toContain("Recorded 1 pipeline run.");
  });

  it("keeps build completion toast as a status", () => {
    renderLayer({ buildNotice: "Build completed" });

    const buildToast = container?.querySelector(".pipeline-build-toast");

    expect(buildToast?.getAttribute("role")).toBe("status");
    expect(buildToast?.textContent).toContain("Build completed");
  });

  function renderLayer({
    buildNotice = null,
    notice = null
  }: {
    buildNotice?: string | null;
    notice?: string | null;
  }) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <PipelineNotificationLayer
          buildNotice={buildNotice}
          i18n={testI18n()}
          notice={notice}
          onCloseBuildNotice={vi.fn()}
          onCloseNotice={vi.fn()}
        />
      );
    });
  }
});

function testI18n(): I18nApi {
  return {
    number: (value: number) => String(value),
    t: (key: string) => {
      if (key === "common.close") return "Close";
      if (key === "pipeline.deployPanel.buildCompleteAgo") return "Just now";
      if (key === "pipeline.deployPanel.successNotice") return "Deployment succeeded";
      if (key === "pipeline.notice.noRunnable") return "No runnable syncs";
      return key;
    }
  } as I18nApi;
}
