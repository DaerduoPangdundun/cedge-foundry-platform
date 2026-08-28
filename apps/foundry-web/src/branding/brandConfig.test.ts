import { describe, expect, it } from "vitest";
import { productBrands, resolveProductBrand } from "./brandConfig";

describe("product brand config", () => {
  it("uses the overseas Cedge brand by default", () => {
    expect(resolveProductBrand()).toBe(productBrands.cedge);
  });

  it("keeps the current mainland brand names configurable", () => {
    const brand = resolveProductBrand("mainland");

    expect(brand).toMatchObject({
      defaultLocale: "zh-CN",
      homepageHref: "/",
      productName: "RJ Foundry Platform",
      productShortName: "Foundry Platform",
      shellMark: {
        kind: "text",
        text: "RJ"
      }
    });
  });

  it("falls back to Cedge for unknown brand ids", () => {
    expect(resolveProductBrand("unknown")).toBe(productBrands.cedge);
  });

  it("resolves the overseas Cedge brand and aliases", () => {
    const brand = resolveProductBrand("cedge");

    expect(brand).toMatchObject({
      defaultLocale: "en-US",
      market: "overseas",
      productName: "CedgeCo. Foundry",
      productShortName: "CedgeCo. Foundry",
      shellMark: {
        alt: "Cedge",
        kind: "image",
        src: "/assets/branding/cedge/mark.svg"
      },
      marketingMark: {
        alt: "CedgeCo. Foundry",
        kind: "image",
        src: "/assets/branding/cedge/wordmark.svg"
      },
      showMarketingProductShortName: false
    });
    expect(resolveProductBrand("overseas")).toBe(brand);
    expect(resolveProductBrand("global")).toBe(brand);
  });
});
