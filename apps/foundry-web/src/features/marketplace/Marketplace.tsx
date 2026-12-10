import { MarketplaceView } from "./shell/MarketplaceView";
import { type MarketplaceProps, useMarketplaceController } from "./controllers/useMarketplaceController";

export * from "./controllers/useMarketplaceController";

export function Marketplace(props: MarketplaceProps) {
  const model = useMarketplaceController(props);
  return <MarketplaceView model={model} />;
}
