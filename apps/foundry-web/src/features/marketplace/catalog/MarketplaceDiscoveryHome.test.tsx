// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { MarketplaceProduct } from "../../../shared/types";
import { MarketplaceDiscoveryHome } from "./MarketplaceDiscoveryHome";

describe("MarketplaceDiscoveryHome", () => {
  it("does not repeat a fully featured catalog and localizes built-in product copy", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onCategoryChange = vi.fn();
    const products = [
      product("platform-starter", "Foundry Platform Starter Kit", "Platform foundation"),
      product("aip-now-hk-school-operations", "Hong Kong School Operations", "Education & Schools"),
      product("sg-maritime-readiness-official", "Singapore Maritime Operations", "Maritime & Logistics")
    ];

    act(() => root.render(
      <I18nProvider value={createI18n("zh-CN")}>
        <MarketplaceDiscoveryHome
          activeStore={null}
          categories={["all", "Education & Schools", "Maritime & Logistics", "Platform foundation"]}
          installations={[]}
          products={products}
          productCategory="all"
          productQuery=""
          selectedProductIds={new Set()}
          selectionMode={false}
          stores={[]}
          onCategoryChange={onCategoryChange}
          onClearStore={() => undefined}
          onProductQueryChange={() => undefined}
          onCreateInstallations={() => undefined}
          onSelectionModeChange={() => undefined}
          onSelectProduct={() => undefined}
          onSelectStore={() => undefined}
          onToggleProduct={() => undefined}
          onShowInstallations={() => undefined}
        />
      </I18nProvider>
    ));

    expect(container.querySelectorAll(".marketplace-discovery__featured .marketplace-discovery-card")).toHaveLength(3);
    expect(container.querySelector(".marketplace-discovery__catalog")).toBeNull();
    expect(container.textContent).toContain("Foundry 平台入门套件");
    expect(container.textContent).toContain("国际学校运营");
    expect(container.textContent).toContain("新加坡航运运营");

    const schoolTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((button) => button.textContent === "教育与学校");
    act(() => schoolTab?.click());
    expect(onCategoryChange).toHaveBeenCalledWith("Education & Schools");

    act(() => root.unmount());
  });
});

function product(productId: string, name: string, category: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name,
    summary: `${name} summary`,
    description: `${name} description`,
    category,
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z",
    builder: "CedgeCo. Foundry",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
