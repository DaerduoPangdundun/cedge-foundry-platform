import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { MarketplaceProduct, MarketplaceStore } from "../../../shared/types";

export function MarketplaceStoreStudio({
  canBuildProduct,
  canEditStore,
  onBuildProduct,
  onOpenPublishing,
  onOpenSettings,
  products,
  store,
}: {
  canBuildProduct: boolean;
  canEditStore: boolean;
  onBuildProduct(): void;
  onOpenPublishing(): void;
  onOpenSettings(): void;
  products: MarketplaceProduct[];
  store: MarketplaceStore;
}) {
  const i18n = useI18n();
  const storeProducts = products.filter((product) => product.storeId === store.storeId);
  const featuredCount = store.featuredProductIds?.length ?? 0;
  const categoryCount = store.tagCategories?.length ?? 0;
  const linkedStoreCount = store.linkedStoreIds?.length ?? 0;
  const setup = [
    { icon: "id-number", ready: Boolean(store.name.trim() && store.description.trim()), label: "marketplace.storeStudio.identity", detail: "marketplace.storeStudio.identityDescription" },
    { icon: "tag", ready: categoryCount > 0, label: "marketplace.storeStudio.taxonomy", detail: "marketplace.storeStudio.taxonomyDescription" },
    { icon: "star", ready: featuredCount > 0, label: "marketplace.storeStudio.merchandising", detail: "marketplace.storeStudio.merchandisingDescription" },
    { icon: "shield", ready: store.requireApprovalForNewVersions === true, label: "marketplace.storeStudio.approval", detail: "marketplace.storeStudio.approvalDescription" },
    { icon: "code", ready: Boolean(store.mavenGroup), label: "marketplace.storeStudio.distribution", detail: "marketplace.storeStudio.distributionDescription" },
  ] as const;

  return (
    <section className="marketplace-store-studio" aria-label={i18n.t("marketplace.storeStudio.title")}>
      <header>
        <div>
          <span><Icon icon="shop" /> {i18n.t("marketplace.storeStudio.eyebrow")}</span>
          <h2>{i18n.t("marketplace.storeStudio.title")}</h2>
          <p>{i18n.t("marketplace.storeStudio.description")}</p>
        </div>
        <div>
          <Button disabled={!canEditStore} icon="cog" onClick={onOpenSettings} text={i18n.t("marketplace.storeSettings")} />
          <Button disabled={!canBuildProduct} icon="build" intent="primary" onClick={onBuildProduct} text={i18n.t("marketplace.createProduct")} />
          <Button icon="git-push" onClick={onOpenPublishing} text={i18n.t("marketplace.publishing.title")} />
        </div>
      </header>
      <div className="marketplace-store-studio__metrics">
        <article><strong>{storeProducts.length}</strong><span>{i18n.t("marketplace.storeStudio.products")}</span></article>
        <article><strong>{featuredCount}</strong><span>{i18n.t("marketplace.storeStudio.featured")}</span></article>
        <article><strong>{categoryCount}</strong><span>{i18n.t("marketplace.storeStudio.categories")}</span></article>
        <article><strong>{linkedStoreCount}</strong><span>{i18n.t("marketplace.storeStudio.linkedStores")}</span></article>
      </div>
      <div className="marketplace-store-studio__setup">
        {setup.map((item) => (
          <article className={item.ready ? "is-ready" : "is-open"} key={item.label}>
            <Icon icon={item.icon} />
            <span><strong>{i18n.t(item.label)}</strong><small>{i18n.t(item.detail)}</small></span>
            <Tag intent={item.ready ? "success" : "none"} minimal>{i18n.t(item.ready ? "marketplace.storeStudio.configured" : "marketplace.storeStudio.notConfigured")}</Tag>
          </article>
        ))}
      </div>
    </section>
  );
}
