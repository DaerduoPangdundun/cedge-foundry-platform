import { useMemo } from "react";
import { useI18n } from "../../i18n/context";
import { MarketingHomePage } from "./MarketingHomePage";
import { MarketingAipNowPage } from "./MarketingAipNowPage";
import { MarketingAipNowDetailPage } from "./MarketingAipNowDetailPage";
import { MarketingPricingPage } from "./MarketingPricingPage";
import { MarketingProductDetailPage } from "./MarketingProductDetailPage";
import { MarketingShell } from "./MarketingShell";
import { createMarketingHomeCopy } from "./marketingCopy";
import { marketingProductIdFromPage } from "./marketingProducts";
import { marketingAipNowScenarioIdFromPage } from "../../shared/marketing-routes";
import type { MarketingHomeProps } from "./types";
import "./MarketingHome.css";

export function MarketingHome({
  authStatus,
  locale,
  onLocaleChange,
  onOpenWorkspace,
  onSignIn,
  onSignOut,
  page = "home"
}: MarketingHomeProps) {
  const i18n = useI18n();
  const t = useMemo(() => createMarketingHomeCopy(i18n), [i18n]);
  const productId = marketingProductIdFromPage(page);
  const aipNowScenarioId = marketingAipNowScenarioIdFromPage(page);

  return (
    <MarketingShell
      authStatus={authStatus}
      footerText={t.footer}
      locale={locale}
      onLocaleChange={onLocaleChange}
      onOpenWorkspace={onOpenWorkspace}
      onSignIn={onSignIn}
      onSignOut={onSignOut}
      page={page}
      signInLabel={t.signIn}
    >
      {page === "pricing" ? (
        <MarketingPricingPage
          authStatus={authStatus}
          onOpenWorkspace={onOpenWorkspace}
          onSignIn={onSignIn}
        />
      ) : page === "aip-now" ? (
        <MarketingAipNowPage copy={t} />
      ) : aipNowScenarioId ? (
        <MarketingAipNowDetailPage copy={t} scenarioId={aipNowScenarioId} />
      ) : productId ? (
        <MarketingProductDetailPage copy={t} productId={productId} />
      ) : (
        <MarketingHomePage copy={t} onOpenWorkspace={onOpenWorkspace} />
      )}
    </MarketingShell>
  );
}
