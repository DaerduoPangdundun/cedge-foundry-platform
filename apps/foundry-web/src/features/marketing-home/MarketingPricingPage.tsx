import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/context";
import type {
  PlatformCurrentSubscription,
  PlatformSubscriptionCheckoutStatus,
  PlatformSubscriptionPlan,
  PlatformSubscriptionPlanId
} from "#shared";
import { createMarketingPricingCopy, type MarketingPricingCopy } from "./marketingCopy";
import type { MarketingHomeAuthStatus } from "./types";
import {
  createMarketingCheckoutIntent,
  loadMarketingCurrentSubscription,
  loadMarketingSubscriptionCatalog
} from "./subscriptionClient";

type MarketingPricingPageProps = {
  authStatus?: MarketingHomeAuthStatus;
  onOpenWorkspace: () => void;
  onSignIn: () => void;
};

type PricingNoticeTone = "info" | "warning" | "error";

type PricingNotice = {
  tone: PricingNoticeTone;
  text: string;
};

const tierPlanIds: PlatformSubscriptionPlanId[] = ["starter", "team", "enterprise"];

export function MarketingPricingPage({
  authStatus,
  onOpenWorkspace,
  onSignIn
}: MarketingPricingPageProps) {
  const i18n = useI18n();
  const pricing = useMemo(() => createMarketingPricingCopy(i18n), [i18n]);
  const signedIn = Boolean(authStatus?.authenticated);
  const [plans, setPlans] = useState<PlatformSubscriptionPlan[]>([]);
  const [currentSubscription, setCurrentSubscription] = useState<PlatformCurrentSubscription | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [checkoutPlanId, setCheckoutPlanId] = useState<PlatformSubscriptionPlanId | null>(null);
  const [notice, setNotice] = useState<PricingNotice | null>(null);

  const planById = useMemo(() => new Map(plans.map((plan) => [plan.planId, plan])), [plans]);

  useEffect(() => {
    setNotice(initialCheckoutNotice(pricing));
  }, [pricing.checkoutCancel, pricing.checkoutSuccess]);

  useEffect(() => {
    let active = true;
    setSubscriptionLoading(true);
    void loadMarketingSubscriptionCatalog()
      .then((catalog) => {
        if (!active) return;
        setPlans(catalog.plans);
      })
      .catch(() => {
        if (!active) return;
        setNotice({ tone: "warning", text: pricing.loadError });
      })
      .finally(() => {
        if (active) setSubscriptionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pricing.loadError]);

  useEffect(() => {
    let active = true;
    if (!signedIn) {
      setCurrentSubscription(null);
      return () => {
        active = false;
      };
    }
    setSubscriptionLoading(true);
    void loadMarketingCurrentSubscription()
      .then((subscription) => {
        if (!active) return;
        setCurrentSubscription(subscription);
      })
      .catch(() => {
        if (!active) return;
        setCurrentSubscription(null);
      })
      .finally(() => {
        if (active) setSubscriptionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [signedIn]);

  function tierCta(index: number, cta: string) {
    const planId = tierPlanIds[index];
    if (checkoutPlanId === planId) return pricing.checkoutBusy;
    if (currentSubscription?.planId === planId && currentSubscription.status !== "canceled") return pricing.primary;
    if (index === 2) return pricing.contactSales;
    if (index === 0) return signedIn ? pricing.subscribe : pricing.signIn;
    return cta;
  }

  async function tierAction(index: number) {
    const planId = tierPlanIds[index];
    if (!planId) return;
    if (!signedIn) {
      onSignIn();
      return;
    }
    if (currentSubscription?.planId === planId && currentSubscription.status !== "canceled") {
      onOpenWorkspace();
      return;
    }
    setCheckoutPlanId(planId);
    setNotice(null);
    try {
      const response = await createMarketingCheckoutIntent(planId);
      handleCheckoutResponse(response.status, response.checkoutUrl, response.nextAction);
    } catch (error) {
      setNotice({
        tone: "error",
        text: error instanceof Error ? `${pricing.checkoutError} ${error.message}` : pricing.checkoutError
      });
    } finally {
      setCheckoutPlanId(null);
    }
  }

  function compareCellClass(cell: string, index: number) {
    if (index === 0) return "marketing-pricing-row-head";
    return cell === "-" ? "marketing-pricing-dash" : undefined;
  }

  function handleCheckoutResponse(
    status: PlatformSubscriptionCheckoutStatus,
    checkoutUrl: string | undefined,
    nextAction: string
  ) {
    if (status === "ready" && checkoutUrl) {
      window.location.assign(checkoutUrl);
      return;
    }
    if (status === "contact_required") {
      setNotice({ tone: "info", text: nextAction || pricing.contactSales });
      return;
    }
    setNotice({ tone: "warning", text: pricing.providerNotConfigured });
  }

  return (
    <div className="marketing-pricing-page">
      <section className="marketing-pricing-hero">
        <div>
          <p className="marketing-eyebrow marketing-blue">{pricing.eyebrow}</p>
          <h1>{pricing.title}</h1>
        </div>
        <p>{pricing.summary}</p>
      </section>

      <section className="marketing-pricing-tiers" aria-label={pricing.eyebrow}>
        {notice && (
          <div className={`marketing-pricing-notice is-${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>
            {notice.text}
          </div>
        )}
        {pricing.tiers.map((tier, index) => {
          const planId = tierPlanIds[index];
          const backendPlan = planById.get(planId);
          const checkoutUnavailable = plans.length > 0 && !backendPlan;
          const isCurrentPlan = currentSubscription?.planId === planId && currentSubscription.status !== "canceled";
          const isCanceledPlan = currentSubscription?.planId === planId && currentSubscription.status === "canceled";
          return (
            <article
              className={`marketing-pricing-card${index === 1 ? " is-featured" : ""}${isCurrentPlan ? " is-current" : ""}`}
              key={tier.name}
            >
              <p className="marketing-card-label">{tier.name}</p>
              {(isCurrentPlan || isCanceledPlan) && (
                <span className={`marketing-pricing-plan-status${isCanceledPlan ? " is-canceled" : ""}`}>
                  {isCanceledPlan ? pricing.canceledPlan : pricing.activePlan}
                </span>
              )}
              <h2>{tier.price}</h2>
              <strong>{tier.cadence}</strong>
              <p>{tier.description}</p>
              <ul>
                {tier.features.map((feature) => <li key={feature}>{feature}</li>)}
              </ul>
              <button
                className={`marketing-button ${index === 1 ? "marketing-primary" : "marketing-secondary-dark"}`}
                disabled={Boolean(checkoutPlanId) || subscriptionLoading || checkoutUnavailable}
                type="button"
                onClick={() => void tierAction(index)}
              >
                {subscriptionLoading && !checkoutPlanId ? pricing.checking : tierCta(index, tier.cta)}
              </button>
            </article>
          );
        })}
      </section>

      <section className="marketing-pricing-compare">
        <h2>{pricing.compareTitle}</h2>
        <div className="marketing-pricing-table" role="table" aria-label={pricing.compareTitle}>
          {pricing.rows.map((row) => (
            <div className="marketing-pricing-row" role="row" key={row[0]}>
              {row.map((cell, index) => (
                <span className={compareCellClass(cell, index)} role="cell" key={`${row[0]}-${cell}`}>
                  {cell}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="marketing-pricing-addons">
        <div>
          <p className="marketing-eyebrow">{pricing.addOnsTitle}</p>
          <h2>{pricing.addOnsSummary}</h2>
          <p className="marketing-pricing-addon-kicker">{pricing.addOnsKicker}</p>
        </div>
        <div className="marketing-pricing-addon-list">
          {pricing.addOns.map((addon, index) => (
            <span key={addon}>
              <small>{String(index + 1).padStart(2, "0")}</small>
              {addon}
            </span>
          ))}
        </div>
      </section>

      <section className="marketing-pricing-note">
        <div>
          <p className="marketing-card-label">{pricing.noteTitle}</p>
          <h2>{pricing.noteHeadline}</h2>
        </div>
        <div className="marketing-pricing-note-body">
          <p>{pricing.note}</p>
          <button className="marketing-button marketing-primary" type="button" onClick={onOpenWorkspace}>
            {pricing.primary}
          </button>
        </div>
      </section>
    </div>
  );
}

function initialCheckoutNotice(pricing: MarketingPricingCopy): PricingNotice | null {
  if (typeof window === "undefined") return null;
  const result = new URL(window.location.href).searchParams.get("checkout");
  if (result === "success") {
    return {
      tone: "info",
      text: pricing.checkoutSuccess
    };
  }
  if (result === "cancel") {
    return {
      tone: "warning",
      text: pricing.checkoutCancel
    };
  }
  return null;
}
