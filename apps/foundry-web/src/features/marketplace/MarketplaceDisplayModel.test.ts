import { describe, expect, it } from "vitest";
import { createI18n } from "../../i18n";
import type { MarketplaceProduct, MarketplaceStore } from "../../shared/types";
import {
  marketplaceCategoryLabel,
  marketplaceProductDisplay,
  marketplaceProductInputDisplay,
  marketplaceReleaseChannelLabel,
  marketplaceResourceKindLabel,
  marketplaceStoreDisplay,
} from "./MarketplaceDisplayModel";

describe("MarketplaceDisplayModel", () => {
  const i18n = createI18n("zh-CN");

  it("localizes built-in products consistently beyond discovery cards", () => {
    const display = marketplaceProductDisplay(product(), i18n);
    expect(display.name).toBe("Foundry 平台入门套件");
    expect(display.category).toBe("平台基础");
    expect(display.description).not.toContain("Install source-neutral");
  });

  it("localizes built-in store and category names", () => {
    expect(marketplaceStoreDisplay({
      storeId: "foundry-platform-store",
      name: "Foundry Platform Store",
      description: "Source-neutral assets",
      kind: "local",
      owner: "runtime",
      tags: [],
      updatedAt: "2026-08-23T00:00:00.000Z",
      productCount: 1,
    } satisfies MarketplaceStore, i18n).name).toBe("Foundry 平台商店");
    expect(marketplaceCategoryLabel("Education & Schools", i18n)).toBe("教育与学校");
  });

  it("localizes built-in input labels, descriptions, and types", () => {
    const platformProduct = product();
    const input = {
      id: "data-source:local-platform",
      label: "Platform metadata datasource",
      description: "Raw backend description",
      type: "data_source" as const,
      required: true,
    };

    expect(marketplaceProductInputDisplay(platformProduct, input, i18n)).toEqual({
      description: "将产品包中的本地平台元数据映射到目标项目中已就绪的数据源。",
      label: "平台元数据源",
      type: "数据源",
    });
  });

  it("localizes release channels and installed resource kinds", () => {
    expect(marketplaceReleaseChannelLabel("preview", i18n)).toBe("预览");
    expect(marketplaceResourceKindLabel("ontology_object_type", i18n)).toBe("本体");
    expect(marketplaceResourceKindLabel("code_template", i18n)).toBe("代码");
  });
});

function product(): MarketplaceProduct {
  return {
    productId: "foundry-platform-starter-kit",
    storeId: "foundry-platform-store",
    capabilityIds: [],
    name: "Foundry Platform Starter Kit",
    summary: "Install source-neutral assets",
    description: "Install source-neutral assets",
    category: "Platform foundation",
    version: "0.1.0",
    releaseChannel: "preview",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z",
    builder: "Foundry Platform Runtime",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [],
      codeTemplates: [], dataSources: [], media: [], documents: [],
    },
    inputs: [],
    changelog: [],
  };
}
