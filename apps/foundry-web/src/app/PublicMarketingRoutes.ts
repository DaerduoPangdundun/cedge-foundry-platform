import {
  marketingAipNowDetailPage,
  marketingProductPageFromSlug,
  type MarketingPublicPage
} from "../shared/marketing-routes";

function marketingProductPageFromUrl(url: URL): MarketingPublicPage | null {
  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  const productPathMatch = normalizedPath.match(/^\/products\/([^/]+)$/);
  return marketingProductPageFromSlug(productPathMatch?.[1] ?? url.searchParams.get("product"));
}

function marketingAipNowPageFromUrl(url: URL): MarketingPublicPage | null {
  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  const scenarioMatch = normalizedPath.match(/^\/aip-now\/([^/]+)$/);
  return marketingAipNowDetailPage(scenarioMatch?.[1] ?? url.searchParams.get("scenario"));
}

export function marketingPublicPage(href = typeof window === "undefined" ? "" : window.location.href): MarketingPublicPage {
  if (!href) return "home";
  const url = new URL(href, "http://localhost");
  const productPage = marketingProductPageFromUrl(url);
  if (productPage) return productPage;
  const aipNowPage = marketingAipNowPageFromUrl(url);
  if (aipNowPage) return aipNowPage;
  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  const requestedPage = url.searchParams.get("page") ?? url.searchParams.get("view");
  const requestedSection = url.searchParams.get("section");
  if (normalizedPath === "/pricing" || requestedPage === "pricing" || requestedSection === "pricing") {
    return "pricing";
  }
  if (normalizedPath === "/aip-now" || requestedPage === "aip-now" || requestedSection === "aip-now") {
    return "aip-now";
  }
  return "home";
}

export function isMarketingHomeRoute(href = typeof window === "undefined" ? "" : window.location.href): boolean {
  if (!href) return false;
  const url = new URL(href, "http://localhost");
  if (marketingProductPageFromUrl(url)) return true;
  if (marketingAipNowPageFromUrl(url)) return true;
  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  const requestedPage = url.searchParams.get("page") ?? url.searchParams.get("view");
  const requestedSection = url.searchParams.get("section");
  return (
    normalizedPath === "/" ||
    normalizedPath === "/homepage" ||
    normalizedPath === "/home" ||
    normalizedPath === "/pricing" ||
    normalizedPath === "/aip-now" ||
    requestedPage === "homepage" ||
    requestedPage === "home" ||
    requestedPage === "pricing" ||
    requestedPage === "aip-now" ||
    requestedSection === "homepage" ||
    requestedSection === "pricing" ||
    requestedSection === "aip-now"
  );
}
