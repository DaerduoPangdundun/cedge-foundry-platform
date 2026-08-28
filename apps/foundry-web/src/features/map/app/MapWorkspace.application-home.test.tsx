// @vitest-environment happy-dom

import { act } from "react";
import type { Dispatch, SetStateAction } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProductContextActionsProvider,
  type ProductApplicationHomeHandler
} from "../../../components/layout/ProductContextActions";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { MapWorkspace } from "./MapWorkspace";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./MapApp", () => ({
  MapApp: ({
    resourceBinding
  }: {
    resourceBinding?: { resourceId?: string };
  }) => (
    <div data-testid="map-binding">
      {resourceBinding?.resourceId ?? "application-home"}
    </div>
  )
}));

vi.mock("../runtime/services/mapObjectRecordService", () => ({
  mapProjectScope: () => ({ projectId: "project-one" })
}));

vi.mock("../runtime/services/mapResourceService", () => ({
  loadMapResources: vi.fn(async () => [])
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  window.history.replaceState(null, "", "/");
});

describe("Map application home", () => {
  it("drops the active resource instead of restoring the recent map", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=map&projectId=project-one&resourceId=map-one&resourceType=runtime-map"
    );
    let registeredHandler: ProductApplicationHomeHandler | null = null;
    const setApplicationHome: Dispatch<SetStateAction<ProductApplicationHomeHandler | null>> = (value) => {
      registeredHandler = typeof value === "function"
        ? (value as (current: ProductApplicationHomeHandler | null) => ProductApplicationHomeHandler | null)(
            registeredHandler
          )
        : value;
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("zh-CN")}>
          <ProductContextActionsProvider
            setActions={() => undefined}
            setApplicationHome={setApplicationHome}
            setCrumb={() => undefined}
            setMenu={() => undefined}
          >
            <MapWorkspace
              preferredProjectId="project-one"
              selection={null}
            />
          </ProductContextActionsProvider>
        </I18nProvider>
      );
    });

    expect(container.querySelector('[data-testid="map-binding"]')?.textContent).toBe("map-one");
    expect(registeredHandler).not.toBeNull();

    act(() => (registeredHandler as ProductApplicationHomeHandler | null)?.());

    expect(container.querySelector('[data-testid="map-binding"]')?.textContent).toBe("application-home");
  });

  it("restores an explicit Map link when the legacy URL omits resourceType", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=map&projectId=project-one&resourceId=map-one"
    );
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("zh-CN")}>
          <ProductContextActionsProvider
            setActions={() => undefined}
            setApplicationHome={() => undefined}
            setCrumb={() => undefined}
            setMenu={() => undefined}
          >
            <MapWorkspace
              preferredProjectId="project-one"
              selection={null}
            />
          </ProductContextActionsProvider>
        </I18nProvider>
      );
    });

    expect(container.querySelector('[data-testid="map-binding"]')?.textContent).toBe("map-one");
  });
});
