// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { DataConnectionSectionLoadingFallback, RegisteredSectionLoadingFallback } from "./section-renderers";

vi.mock("@blueprintjs/core", () => ({
  Spinner: () => <span>spinner</span>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("DataConnectionSectionLoadingFallback", () => {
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

  it("keeps deep-link identity and the requested tab visible without loading feature CSS", async () => {
    await act(async () => {
      root.render(
        <DataConnectionSectionLoadingFallback
          i18n={createI18n("en-US")}
          projectName="Customs declaration comparison"
          sourceId="source-windchill-wrs-core"
          sourceTab="editSyncs"
        />
      );
    });

    const fallback = container.querySelector<HTMLElement>(".workspace-section-loading");
    expect(fallback?.getAttribute("aria-busy")).toBe("true");
    expect(fallback?.getAttribute("role")).toBe("status");
    expect(fallback?.textContent).toContain("source-windchill-wrs-core");
    expect(container.textContent).toContain("Customs declaration comparison");
    expect(fallback?.textContent).toContain("Edit syncs");
    expect(fallback?.textContent).toContain("Opening data source");
  });
});

describe("RegisteredSectionLoadingFallback", () => {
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

  it("keeps the requested product identity visible while its lazy bundle loads", async () => {
    await act(async () => {
      root.render(<RegisteredSectionLoadingFallback i18n={createI18n("zh-CN")} section="sqlStudio" />);
    });

    const fallback = container.querySelector<HTMLElement>(".workspace-section-loading");
    expect(fallback?.getAttribute("aria-busy")).toBe("true");
    expect(fallback?.getAttribute("aria-label")).toContain("SQL 查询");
    expect(fallback?.textContent).toContain("SQL 查询");
    expect(fallback?.textContent).toContain("正在加载");
  });
});
