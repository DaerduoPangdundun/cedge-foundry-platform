import brandingConfig from "../../../../config/branding.json";
import type { Locale } from "../i18n/core";

export type BrandId = keyof typeof brandingConfig.brands;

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

// Keep editable data in config/branding.json; fail early on manual editing errors.
function validateBrandingConfig() {
  const fail = (field: string): never => { throw new Error(`Invalid config/branding.json: ${field}`); };
  const brands = brandingConfig.brands;
  if (!Object.hasOwn(brands, brandingConfig.defaultBrandId)) fail("defaultBrandId");
  for (const [id, value] of Object.entries(brands)) {
    const brand = value as ProductBrand;
    if (brand.id !== id) fail(`${id}.id`);
    for (const field of ["productName", "productShortName", "homepageHref"] as const) {
      if (typeof brand[field] !== "string" || !brand[field].trim()) fail(`${id}.${field}`);
    }
    if (!["zh-CN", "zh-HK", "en-US", "ja-JP", "de-DE", "fr-FR", "es-ES"].includes(brand.defaultLocale)) fail(`${id}.defaultLocale`);
    if (!["mainland", "overseas"].includes(brand.market)) fail(`${id}.market`);
    for (const mark of [brand.shellMark, ...(brand.marketingMark ? [brand.marketingMark] : [])]) {
      if (!mark) fail(`${id}.shellMark`);
      if (mark.kind === "text") {
        if (typeof mark.text !== "string" || !mark.text.trim()) fail(`${id}.mark.text`);
      } else if (mark.kind === "image") {
        if (typeof mark.src !== "string" || !/^\/assets\/branding\/.+\.(png|svg|ico)$/i.test(mark.src)) fail(`${id}.mark.src`);
        if (typeof mark.alt !== "string" || !mark.alt.trim()) fail(`${id}.mark.alt`);
      } else fail(`${id}.mark.kind`);
    }
  }
  for (const [alias, id] of Object.entries(brandingConfig.aliases)) {
    if (alias !== alias.trim().toLowerCase() || !Object.hasOwn(brands, id)) fail(`aliases.${alias}`);
  }
}
validateBrandingConfig();
export const productBrands = brandingConfig.brands as Record<BrandId, ProductBrand>;

const defaultBrandId = brandingConfig.defaultBrandId as BrandId;
const brandAliases = brandingConfig.aliases as Record<string, BrandId>;

function normalizeBrandId(value: string | null | undefined): BrandId | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (Object.hasOwn(productBrands, normalized)) return normalized as BrandId;
  return Object.hasOwn(brandAliases, normalized) ? brandAliases[normalized] : null;
}

function configuredBrandId(): BrandId | null {
  const env = (import.meta as ImportMeta & {
    env?: Record<string, string | undefined>;
  }).env;
  const envBrand = normalizeBrandId(env?.VITE_FOUNDRY_BRAND ?? env?.VITE_FOUNDRY_MARKET);
  if (envBrand) return envBrand;

  if (import.meta.env?.PROD) return defaultBrandId;
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  return normalizeBrandId(url.searchParams.get("brand") ?? url.searchParams.get("market"));
}

export function resolveProductBrand(brandId: string | null | undefined = configuredBrandId()): ProductBrand {
  return productBrands[normalizeBrandId(brandId) ?? defaultBrandId];
}

export function brandFaviconHref(mark: ProductBrandMark): string {
  if (mark.kind === "image") return mark.src;
  const text = escapeSvgText(mark.text.trim().slice(0, 3));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111827"/><text x="32" y="33" fill="#fff" font-family="Arial,sans-serif" font-size="26" font-weight="700" text-anchor="middle" dominant-baseline="middle">${text}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function brandFaviconType(mark: ProductBrandMark): string {
  if (mark.kind === "text") return "image/svg+xml";
  if (mark.src.toLowerCase().endsWith(".png")) return "image/png";
  if (mark.src.toLowerCase().endsWith(".ico")) return "image/x-icon";
  return "image/svg+xml";
}

export const productBrand = resolveProductBrand();

function escapeSvgText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
