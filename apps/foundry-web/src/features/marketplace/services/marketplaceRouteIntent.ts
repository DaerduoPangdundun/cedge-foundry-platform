export type MarketplaceRouteIntent = {
  action: "install" | "view";
  productId: string;
};

export function marketplaceRouteIntent(search: string): MarketplaceRouteIntent | null {
  const params = new URLSearchParams(search);
  const productId = params.get("marketplaceProductId")?.trim();
  if (!productId) return null;
  return {
    action: params.get("marketplaceAction") === "install" ? "install" : "view",
    productId
  };
}
