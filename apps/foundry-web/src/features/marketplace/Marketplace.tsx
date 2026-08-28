import { MarketplaceView } from "./MarketplaceView";
import { type MarketplaceProps, useMarketplaceController } from "./useMarketplaceController";

export * from "./useMarketplaceController";

export function Marketplace(props: MarketplaceProps) {
  const model = useMarketplaceController(props);
  return <MarketplaceView model={model} />;
}
