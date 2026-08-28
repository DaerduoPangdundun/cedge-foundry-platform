import type { Locale } from "../i18n/core";

export type BrandId = "mainland" | "cedge";

export type ProductBrandMark =
  | {
      kind: "text";
      text: string;
    }
  | {
      alt: string;
      kind: "image";
      src: string;
    };

export type ProductBrand = {
  defaultLocale: Locale;
  homepageHref: string;
  id: BrandId;
  market: "mainland" | "overseas";
  marketingMark?: ProductBrandMark;
  productFamilyName?: string;
  productName: string;
  productShortName: string;
  shellMark: ProductBrandMark;
  shellWordmark?: {
    accent: string;
    primary: string;
  };
  showMarketingProductShortName?: boolean;
};

export const productBrands: Record<BrandId, ProductBrand> = {
  mainland: {
    defaultLocale: "zh-CN",
    homepageHref: "/",
    id: "mainland",
    market: "mainland",
    productName: "RJ Foundry Platform",
    productShortName: "Foundry Platform",
    shellMark: {
      kind: "text",
      text: "RJ"
    }
  },
  cedge: {
    defaultLocale: "en-US",
    homepageHref: "/",
    id: "cedge",
    market: "overseas",
    marketingMark: {
      alt: "CedgeCo. Foundry",
      kind: "image",
      src: "/assets/branding/cedge/wordmark.svg"
    },
    productName: "CedgeCo. Foundry",
    productFamilyName: "Foundry",
    productShortName: "CedgeCo. Foundry",
    shellMark: {
      alt: "Cedge",
      kind: "image",
      src: "/assets/branding/cedge/mark.svg"
    },
    shellWordmark: {
      accent: "Foundry",
      primary: "CedgeCo."
    },
    showMarketingProductShortName: false
  }
};

const defaultBrandId: BrandId = "cedge";
const brandAliases: Record<string, BrandId> = {
  cedge: "cedge",
  cn: "mainland",
  global: "cedge",
  international: "cedge",
  intl: "cedge",
  mainland: "mainland",
  overseas: "cedge"
};

function normalizeBrandId(value: string | null | undefined): BrandId | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return brandAliases[normalized] ?? null;
}

function configuredBrandId(): BrandId | null {
  const env = (import.meta as ImportMeta & {
    env?: Record<string, string | undefined>;
  }).env;
  const envBrand = normalizeBrandId(env?.VITE_FOUNDRY_BRAND ?? env?.VITE_FOUNDRY_MARKET);
  if (envBrand) return envBrand;

  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  return normalizeBrandId(url.searchParams.get("brand") ?? url.searchParams.get("market"));
}

export function resolveProductBrand(brandId: string | null | undefined = configuredBrandId()): ProductBrand {
  return productBrands[normalizeBrandId(brandId) ?? defaultBrandId];
}

export const productBrand = resolveProductBrand();
