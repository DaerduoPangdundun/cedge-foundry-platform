import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type {
  FoundryConfigDraftRecord,
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceReleaseReadinessResponse,
  MarketplaceStore,
} from "../../../shared/types";
import { formatMarketplaceDate } from "../model/MarketplaceModel";
import {
  marketplacePublishingDraftKindLabelKey,
  marketplacePublishingDrafts,
  marketplacePublishingStatusIntent,
  marketplacePublishingSummary,
  marketplaceReleaseCheckDescriptionKey,
  marketplaceReleaseCheckLabelKey,
} from "./MarketplacePublishingModel";
import "./MarketplacePublishingCenter.css";

export function MarketplacePublishingCenter({
  busy,
  canCheckRelease,
  canFinalize,
  drafts,
  onBuildProduct,
  onClose,
  onCreateStore,
  onOpenDraft,
  onRecheck,
  products,
  readiness,
  stores,
  versions,
}: {
  busy: boolean;
  canCheckRelease: boolean;
  canFinalize: boolean;
  drafts: FoundryConfigDraftRecord[];
  onBuildProduct(): void;
  onClose(): void;
  onCreateStore(): void;
  onOpenDraft(draft: FoundryConfigDraftRecord): void;
  onRecheck(): void;
  products: MarketplaceProduct[];
  readiness: MarketplaceReleaseReadinessResponse | null;
  stores: MarketplaceStore[];
  versions: MarketplaceProductVersion[];
}) {
  const i18n = useI18n();
  const publishingDrafts = marketplacePublishingDrafts(drafts);
  const summary = marketplacePublishingSummary(publishingDrafts, readiness);
  const publishedVersions = versions.filter((version) => version.status === "available").length;
  const gateIntent = readiness?.ready ? "success" : readiness ? "danger" : "none";

  return (
    <section className="marketplace-publishing" aria-label={i18n.t("marketplace.publishing.title")}>
      <header className="marketplace-publishing__header">
        <div>
          <span><Icon icon="git-push" /> {i18n.t("marketplace.publishing.eyebrow")}</span>
          <h2>{i18n.t("marketplace.publishing.title")}</h2>
          <p>{i18n.t("marketplace.publishing.description")}</p>
        </div>
        <div>
          <Button disabled={!canCheckRelease} icon="refresh" loading={busy} onClick={onRecheck} text={i18n.t("marketplace.publishing.recheck")} title={!canCheckRelease ? i18n.t("marketplace.publishing.readOnly") : undefined} />
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} />
        </div>
      </header>

      <div className="marketplace-publishing__metrics">
        <article><Icon icon="shop" /><span><strong>{stores.length}</strong><small>{i18n.t("marketplace.publishing.publishedStores")}</small></span></article>
        <article><Icon icon="application" /><span><strong>{products.length}</strong><small>{i18n.t("marketplace.publishing.listedProducts")}</small></span></article>
        <article><Icon icon="git-branch" /><span><strong>{summary.pendingDrafts}</strong><small>{i18n.t("marketplace.publishing.pendingDrafts")}</small></span></article>
        <article><Icon icon="endorsed" /><span><strong>{publishedVersions}</strong><small>{i18n.t("marketplace.publishing.availableVersions")}</small></span></article>
        <article><Icon icon={readiness?.ready ? "tick-circle" : "shield"} /><span><strong>{summary.readyChecks}/{readiness?.checks.length ?? 12}</strong><small>{i18n.t("marketplace.publishing.releaseGates")}</small></span></article>
      </div>

      <div className="marketplace-publishing__flow" aria-label={i18n.t("marketplace.publishing.flow")}>
        <article className={stores.length ? "is-complete" : "is-current"}><span>1</span><div><strong>{i18n.t("marketplace.publishing.step.store")}</strong><small>{i18n.t("marketplace.publishing.step.storeDescription")}</small></div></article>
        <article className={products.length ? "is-complete" : stores.length ? "is-current" : ""}><span>2</span><div><strong>{i18n.t("marketplace.publishing.step.product")}</strong><small>{i18n.t("marketplace.publishing.step.productDescription")}</small></div></article>
        <article className={summary.pendingDrafts ? "is-current" : publishingDrafts.length ? "is-complete" : ""}><span>3</span><div><strong>{i18n.t("marketplace.publishing.step.governance")}</strong><small>{i18n.t("marketplace.publishing.step.governanceDescription")}</small></div></article>
        <article className={readiness?.ready ? "is-complete" : readiness ? "is-current" : ""}><span>4</span><div><strong>{i18n.t("marketplace.publishing.step.gates")}</strong><small>{i18n.t("marketplace.publishing.step.gatesDescription")}</small></div></article>
        <article className={publishedVersions ? "is-complete" : ""}><span>5</span><div><strong>{i18n.t("marketplace.publishing.step.listing")}</strong><small>{i18n.t("marketplace.publishing.step.listingDescription")}</small></div></article>
      </div>

      <div className="marketplace-publishing__columns">
        <section className="marketplace-publishing__drafts">
          <div className="marketplace-publishing__section-heading">
            <div><h3>{i18n.t("marketplace.publishing.governanceQueue")}</h3><p>{i18n.t("marketplace.publishing.governanceQueueDescription")}</p></div>
            <div><Button icon="shop" minimal onClick={onCreateStore} text={i18n.t("marketplace.createStore")} /><Button icon="build" intent="primary" onClick={onBuildProduct} text={i18n.t("marketplace.createProduct")} /></div>
          </div>
          {publishingDrafts.length ? (
            <ul>
              {publishingDrafts.map(({ draft, kind, name }) => (
                <li key={draft.draftId}>
                  <Icon icon={kind === "store" ? "shop" : kind === "product_group" ? "layers" : "application"} />
                  <span><strong>{name}</strong><small>{i18n.t(marketplacePublishingDraftKindLabelKey(kind))} · {formatMarketplaceDate(draft.updatedAt, i18n.locale)}</small></span>
                  <Tag intent={marketplacePublishingStatusIntent(draft.status)} minimal>{i18n.status(draft.status)}</Tag>
                  <Button icon="arrow-right" minimal onClick={() => onOpenDraft(draft)} text={draft.status === "published" ? i18n.t("marketplace.publishing.viewEvidence") : i18n.t("marketplace.publishing.reviewAndPublish")} title={!canFinalize ? i18n.t("marketplace.publishing.finalizePermissionRequired") : undefined} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="marketplace-publishing__empty"><Icon icon="clean" /><strong>{i18n.t("marketplace.publishing.noDrafts")}</strong><small>{i18n.t("marketplace.publishing.noDraftsDescription")}</small></div>
          )}
        </section>

        <section className="marketplace-publishing__checks">
          <div className="marketplace-publishing__section-heading">
            <div><h3>{i18n.t("marketplace.publishing.releaseReadiness")}</h3><p>{i18n.t("marketplace.publishing.releaseReadinessDescription")}</p></div>
            <Tag intent={gateIntent} minimal>{busy ? <Spinner size={12} /> : readiness ? i18n.t(readiness.ready ? "marketplace.releaseReady" : "marketplace.releaseBlocked") : i18n.t("marketplace.publishing.notChecked")}</Tag>
          </div>
          {readiness ? (
            <ul>
              {readiness.checks.map((check) => (
                <li key={check.id} title={check.message}>
                  <Icon icon={check.status === "ready" ? "tick" : check.status === "warning" ? "warning-sign" : "error"} />
                  <span><strong>{i18n.t(marketplaceReleaseCheckLabelKey(check.id))}</strong><small>{i18n.t(marketplaceReleaseCheckDescriptionKey(check.id))}</small></span>
                  <Tag intent={marketplacePublishingStatusIntent(check.status)} minimal>{i18n.status(check.status)}</Tag>
                </li>
              ))}
            </ul>
          ) : (
            <div className="marketplace-publishing__empty"><Icon icon="shield" /><strong>{i18n.t("marketplace.publishing.notChecked")}</strong><small>{i18n.t("marketplace.publishing.notCheckedDescription")}</small></div>
          )}
          {readiness ? <footer>{i18n.t("marketplace.releaseCheckedAt")}: {formatMarketplaceDate(readiness.checkedAt, i18n.locale)} · {i18n.t("marketplace.publishing.blockedWarnings", { blocked: summary.blockedChecks, warnings: summary.warningChecks })}</footer> : null}
        </section>
      </div>
    </section>
  );
}
