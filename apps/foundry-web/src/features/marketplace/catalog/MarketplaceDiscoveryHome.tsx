import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { IconNames } from "@blueprintjs/icons";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceInstallation,
  MarketplaceInstallationDraft,
  MarketplaceProduct,
  MarketplaceStore
} from "../../../shared/types";
import {
  featuredMarketplaceProducts,
  marketplaceProductOutputCount,
  productInstallState,
  productStatusIntent,
  productStatusLabelKey
} from "../model/MarketplaceModel";
import {
  marketplaceCategoryLabel,
  marketplaceProductDisplay,
  marketplaceProductVisualVariant,
  marketplaceStoreDisplay,
} from "../model/MarketplaceDisplayModel";

type MarketplaceDiscoveryHomeProps = {
  activeStore: MarketplaceStore | null;
  categories: string[];
  installations: MarketplaceInstallation[];
  installationDrafts?: MarketplaceInstallationDraft[];
  products: MarketplaceProduct[];
  productCategory: string;
  productQuery: string;
  selectedProductIds: Set<string>;
  selectionStoreId?: string;
  selectionMode: boolean;
  stores: MarketplaceStore[];
  draftGroupsPanel?: ReactNode;
  storeStudio?: ReactNode;
  onCategoryChange(category: string): void;
  onClearStore(): void;
  onProductQueryChange(query: string): void;
  onCreateInstallations(): void;
  onExportSelected?(): void;
  exportSelectedBusy?: boolean;
  onSelectionModeChange(enabled: boolean): void;
  onSelectProduct(product: MarketplaceProduct): void;
  onSelectStore(store: MarketplaceStore): void;
  onToggleProduct(product: MarketplaceProduct): void;
  onShowInstallations(): void;
  onResumeInstallationDraft?(draft: MarketplaceInstallationDraft): void;
  onArchiveInstallationDraft?(draft: MarketplaceInstallationDraft): void;
};

export function MarketplaceDiscoveryHome({
  activeStore,
  categories,
  installations,
  installationDrafts = [],
  products,
  productCategory,
  productQuery,
  selectedProductIds,
  selectionStoreId,
  selectionMode,
  stores,
  draftGroupsPanel,
  storeStudio,
  onCategoryChange,
  onClearStore,
  onProductQueryChange,
  onCreateInstallations,
  onExportSelected,
  exportSelectedBusy,
  onSelectionModeChange,
  onSelectProduct,
  onSelectStore,
  onToggleProduct,
  onShowInstallations,
  onResumeInstallationDraft = () => undefined,
  onArchiveInstallationDraft = () => undefined,
}: MarketplaceDiscoveryHomeProps) {
  const i18n = useI18n();
  const featuredProductIds = activeStore?.featuredProductIds
    ?? stores.flatMap((store) => store.featuredProductIds ?? []);
  const hasCuratedFeaturedProducts = featuredProductIds.length > 0;
  const featuredProducts = featuredMarketplaceProducts(
    products,
    installations,
    3,
    featuredProductIds,
  );
  const isDefaultDiscovery = !productQuery.trim() && productCategory === "all";
  const showFeaturedProducts = isDefaultDiscovery && featuredProducts.length > 0;
  const featuredProductKeys = new Set(featuredProducts.map((product) => `${product.productId}:${product.version}`));
  const catalogProducts = showFeaturedProducts
    ? products.filter((product) => !featuredProductKeys.has(`${product.productId}:${product.version}`))
    : products;
  const totalProductCount = activeStore?.productCount ?? stores.reduce((count, store) => count + store.productCount, 0);
  const activeStoreCopy = activeStore ? marketplaceStoreDisplay(activeStore, i18n) : null;

  return (
    <section className="marketplace-discovery">
      <header className="marketplace-discovery__hero">
        <div className="marketplace-discovery__hero-copy">
          <div className="marketplace-discovery__eyebrow">
            {activeStore ? (
              <button className="marketplace-discovery__store-back" onClick={onClearStore} type="button">
                <Icon icon="arrow-left" />
                <span>{i18n.t("marketplace.allStores")}</span>
              </button>
            ) : (
              <><Icon icon="shop" /><span>{i18n.t("marketplace.title")}</span></>
            )}
          </div>
          <h1>{activeStoreCopy?.name ?? i18n.t("marketplace.title")}</h1>
          <p>{activeStoreCopy?.description ?? i18n.t("marketplace.subtitle")}</p>
        </div>
        <dl className="marketplace-discovery__hero-stats">
          <div><dt><Icon icon="applications" /></dt><dd><strong>{stores.length ? totalProductCount : products.length}</strong><span>{i18n.t("marketplace.products")}</span></dd></div>
          <div><dt><Icon icon="shop" /></dt><dd><strong>{stores.length}</strong><span>{i18n.t("marketplace.stores")}</span></dd></div>
          <div><dt><Icon icon="history" /></dt><dd><strong>{installations.length}</strong><span>{i18n.t("marketplace.installations")}</span></dd></div>
        </dl>
      </header>

      <div className="marketplace-discovery__workspace">
        <aside className="marketplace-discovery__sidebar">
          <h2>{i18n.t("marketplace.categories")}</h2>
          <div className="marketplace-discovery__categories" role="tablist" aria-label={i18n.t("marketplace.categories")}>
            {categories.map((category) => (
              <button aria-selected={productCategory === category} className={productCategory === category ? "active" : ""} key={category} onClick={() => onCategoryChange(category)} role="tab" type="button">
                {marketplaceCategoryLabel(category, i18n)}
              </button>
            ))}
          </div>
          {!activeStore && stores.length ? (
            <section className="marketplace-discovery__stores" aria-label={i18n.t("marketplace.stores")}>
              <div className="marketplace-discovery__section-heading">
                <div><h2>{i18n.t("marketplace.stores")}</h2><span>{i18n.t("marketplace.storeCount", { count: stores.length })}</span></div>
              </div>
              <div className="marketplace-discovery__store-list">
                {stores.map((store) => {
                  const display = marketplaceStoreDisplay(store, i18n);
                  return <button key={store.storeId} onClick={() => onSelectStore(store)} type="button">
                    <span className="marketplace-discovery__store-icon"><Icon icon={store.kind === "remote" ? "cloud" : "shop"} /></span>
                    <span><strong>{display.name}</strong><small>{display.description}</small></span>
                    <Tag icon={store.kind === "remote" ? "cloud" : "folder-close"} intent={store.kind === "remote" ? "primary" : "none"} minimal title={store.remote?.provider}>
                      {store.kind === "remote" ? i18n.t("marketplace.remoteStore") : i18n.t("marketplace.localStore")}
                    </Tag>
                    <Tag minimal>{i18n.t("marketplace.productsCount", { count: store.productCount })}</Tag>
                    <Icon icon="chevron-right" />
                  </button>;
                })}
              </div>
            </section>
          ) : null}

          {activeStore ? <Button fill minimal icon="shop" onClick={onClearStore} text={i18n.t("marketplace.allStores")} /> : null}
        </aside>
        <div className="marketplace-discovery__results">
          <div className="marketplace-discovery__search">
            <InputGroup
              rightElement={productQuery ? <Button minimal icon="cross" aria-label={i18n.t("common.clearSearch")} onClick={() => onProductQueryChange("")} /> : undefined}
              large
              leftIcon="search"
              onChange={(event) => onProductQueryChange(event.currentTarget.value)}
              aria-label={i18n.t("marketplace.searchProducts")}
              placeholder={i18n.t("marketplace.searchProducts")}
              value={productQuery}
            />
            <Button icon="download" onClick={onShowInstallations} text={i18n.t("marketplace.installations")} />
            <Button
              icon={selectionMode ? "cross" : "add"}
              intent={selectionMode ? "none" : "primary"}
              onClick={() => onSelectionModeChange(!selectionMode)}
              text={selectionMode ? i18n.t("common.cancel") : i18n.t("marketplace.createInstallations")}
            />
          </div>

          {!isDefaultDiscovery ? (
            <div className="marketplace-discovery__filter-feedback">
              <span role="status" aria-live="polite">{i18n.t("marketplace.productsCount", { count: products.length })}</span>
              {productCategory !== "all" ? <Tag onRemove={() => onCategoryChange("all")}>{marketplaceCategoryLabel(productCategory, i18n)}</Tag> : null}
              {productQuery.trim() ? <Tag onRemove={() => onProductQueryChange("")}>{productQuery}</Tag> : null}
              <Button minimal small icon="reset" text={i18n.t("common.clearSearch")} onClick={() => { onCategoryChange("all"); onProductQueryChange(""); }} />
            </div>
          ) : null}

          {installationDrafts.length ? (
            <section className="marketplace-discovery__drafts" aria-label={i18n.t("marketplace.installationDrafts")}>
              <div className="marketplace-discovery__section-heading">
                <div>
                  <h2>{i18n.t("marketplace.installationDrafts")}</h2>
                  <span>{i18n.t("marketplace.installationDraftCount", { count: installationDrafts.length })}</span>
                </div>
              </div>
              <div className="marketplace-discovery__draft-list">
                {installationDrafts.map((draft) => (
                  <article key={draft.draftId}>
                    <span className="marketplace-discovery__draft-icon"><Icon icon="document" /></span>
                    <div>
                      <strong>{draft.productSelections.map((item) => item.productId).join(" · ")}</strong>
                      <small>
                        {i18n.t("marketplace.installationDraftUpdated", {
                          date: new Intl.DateTimeFormat(i18n.locale).format(new Date(draft.updatedAt)),
                        })}
                      </small>
                    </div>
                    <Tag minimal>{i18n.t("marketplace.installationDraftProducts", { count: draft.productSelections.length })}</Tag>
                    <Button icon="edit" minimal onClick={() => onResumeInstallationDraft(draft)} text={i18n.t("marketplace.resumeInstallationDraft")} />
                    <Button icon="archive" minimal onClick={() => onArchiveInstallationDraft(draft)} text={i18n.t("marketplace.archiveInstallationDraft")} />
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {showFeaturedProducts ? (
            <section className="marketplace-discovery__featured">
              <div className="marketplace-discovery__section-heading">
                <div>
                  <h2>{i18n.t(hasCuratedFeaturedProducts
                    ? "marketplace.featuredProducts"
                    : "marketplace.recommendedProducts")}</h2>
                  <span>{i18n.t(hasCuratedFeaturedProducts
                    ? "marketplace.featuredProductsHint"
                    : "marketplace.guidedInstallation")}</span>
                </div>
              </div>
              <div className="marketplace-discovery__featured-grid">
                {featuredProducts.map((product, index) => (
                  <MarketplaceDiscoveryCard
                    featuredIndex={index}
                    installations={installations}
                    key={`${product.productId}:${product.version}`}
                    disabled={Boolean(selectionMode && selectionStoreId && selectionStoreId !== product.storeId && !selectedProductIds.has(product.productId))}
                    onSelect={() => selectionMode ? onToggleProduct(product) : onSelectProduct(product)}
                    product={product}
                    selected={selectedProductIds.has(product.productId)}
                    selectionMode={selectionMode}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {catalogProducts.length || !showFeaturedProducts ? <section className="marketplace-discovery__catalog">
            <div className="marketplace-discovery__section-heading marketplace-discovery__section-heading--catalog">
              <div><h2>{i18n.t("marketplace.productCatalog")}</h2><span>{i18n.t("marketplace.productsCount", { count: catalogProducts.length })}</span></div>
            </div>
            {catalogProducts.length ? (
              <div className="marketplace-discovery__grid">
                {catalogProducts.map((product) => (
                  <MarketplaceDiscoveryCard
                    installations={installations}
                    key={`${product.productId}:${product.version}`}
                    disabled={Boolean(selectionMode && selectionStoreId && selectionStoreId !== product.storeId && !selectedProductIds.has(product.productId))}
                    onSelect={() => selectionMode ? onToggleProduct(product) : onSelectProduct(product)}
                    product={product}
                    selected={selectedProductIds.has(product.productId)}
                    selectionMode={selectionMode}
                  />
                ))}
              </div>
            ) : <EmptyState description={i18n.t("marketplace.noProductsDescription")} title={i18n.t("marketplace.noProducts")} />}
          </section> : null}

          {activeStore && storeStudio ? (
            <details className="marketplace-discovery__management">
              <summary><Icon icon="cog" /><span>{i18n.t("marketplace.storeStudio.title")}</span><Icon icon="chevron-down" /></summary>
              {storeStudio}
              {draftGroupsPanel}
            </details>
          ) : activeStore && draftGroupsPanel ? draftGroupsPanel : null}
        </div>
      </div>

      {selectionMode ? (
        <div className="marketplace-discovery__selection-bar" role="status">
          <span><Icon icon="multi-select" />{i18n.t("marketplace.selectedProducts", { count: selectedProductIds.size })}</span>
          {onExportSelected ? (
            <Button
              disabled={!selectedProductIds.size}
              icon="export"
              loading={exportSelectedBusy}
              onClick={onExportSelected}
              text={i18n.t("marketplace.exportSelectedProducts")}
            />
          ) : null}
          <Button disabled={!selectedProductIds.size} icon="add" intent="primary" onClick={onCreateInstallations} text={i18n.t("marketplace.createInstallations")} />
        </div>
      ) : null}
    </section>
  );
}

function MarketplaceDiscoveryCard({ disabled, featuredIndex, installations, onSelect, product, selected, selectionMode }: {
  disabled: boolean;
  featuredIndex?: number;
  installations: MarketplaceInstallation[];
  onSelect(): void;
  product: MarketplaceProduct;
  selected: boolean;
  selectionMode: boolean;
}) {
  const i18n = useI18n();
  const state = productInstallState(product, installations);
  const outputCount = marketplaceProductOutputCount(product);
  const visualVariant = marketplaceProductVisualVariant(product);
  const display = marketplaceProductDisplay(product, i18n);
  const productIcon = Object.values(IconNames).find((icon) => icon === product.icon) ?? "applications";
  return (
    <button
      className={`marketplace-discovery-card marketplace-discovery-card--${featuredIndex ?? "catalog"}`}
      aria-pressed={selectionMode ? selected : undefined}
      disabled={disabled}
      onClick={onSelect}
      title={disabled ? i18n.t("marketplace.installationJobSameStore") : undefined}
      type="button"
    >
      <div className={`marketplace-discovery-card__visual marketplace-discovery-card__visual--${visualVariant}`}>
        {selectionMode ? <span className={selected ? "marketplace-discovery-card__selector selected" : "marketplace-discovery-card__selector"}><Icon icon={selected ? "tick" : "blank"} /></span> : null}
        <span className="marketplace-discovery-card__visual-mark"><Icon icon={productIcon} /></span>
        <span className="marketplace-discovery-card__visual-node node-one" aria-hidden="true" />
        <span className="marketplace-discovery-card__visual-node node-two" aria-hidden="true" />
        <small>{display.category}</small>
      </div>
      <div className="marketplace-discovery-card__content">
        <div className="marketplace-discovery-card__title"><span><Icon icon={productIcon} /></span><div><strong>{display.name}</strong><small>{display.builder}</small></div></div>
        <p>{display.summary}</p>
        <div className="marketplace-discovery-card__metadata">
          <span><Icon icon="layers" /> {i18n.t("marketplace.resourcesCount", { count: outputCount })}</span>
          <span><Icon icon="import" /> {i18n.t("marketplace.inputsWithCount", { count: product.inputs.length })}</span>
        </div>
      </div>
      <footer><Tag minimal intent={productStatusIntent(state)}>{i18n.t(productStatusLabelKey(state))}</Tag><span className="marketplace-discovery-card__version">v{product.version}<Icon icon="arrow-right" aria-hidden="true" /></span></footer>
    </button>
  );
}
