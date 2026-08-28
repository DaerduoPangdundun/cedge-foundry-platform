// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { DataConnectionRouteSourceLoading } from "./DataConnectionApp";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ onClick, text }: { onClick?: () => void; text?: string }) => <button onClick={onClick} type="button">{text}</button>,
  Icon: ({ icon }: { icon: string }) => <span aria-hidden="true">{icon}</span>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("DataConnectionRouteSourceLoading", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("keeps source identity, route tab, and project context visible while the registry loads", async () => {
    const onBack = vi.fn();
    await act(async () => {
      root.render(
        <DataConnectionRouteSourceLoading
          i18n={createI18n("zh-CN")}
          onBack={onBack}
          projectName="微创报关单对比 demo"
          sourceId="source-windchill-wrs-core"
          sourceTab="editSyncs"
        />
      );
    });

    expect(container.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector("h1")?.textContent).toBe("source-windchill-wrs-core");
    expect(container.textContent).toContain("微创报关单对比 demo");
    expect(container.querySelector('button[aria-current="page"]')?.textContent).toContain("编辑同步");
    expect(container.querySelectorAll(".dc-source-page-tabs button")).toHaveLength(6);

    const backButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("返回"));
    expect(backButton).toBeTruthy();
    backButton?.click();
    expect(onBack).toHaveBeenCalledOnce();
  });
});
