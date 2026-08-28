import { Button, Callout, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceInstallation,
  MarketplaceProduct
} from "../../../shared/types";

export function MarketplaceLinkedProductsPanel({
  downstream,
  installations,
  onInstallTogether,
  onOpenProduct,
  products,
  projectId
}: {
  downstream: MarketplaceProduct;
  installations: MarketplaceInstallation[];
  onInstallTogether(upstream: MarketplaceProduct): void;
  onOpenProduct(upstream: MarketplaceProduct): void;
  products: MarketplaceProduct[];
  projectId: string | null;
}) {
  const i18n = useI18n();
  const links = downstream.linkedProducts ?? [];
  if (!links.length) {
    return <Callout icon="diagram-tree">{i18n.t("marketplace.noLinkedProducts")}</Callout>;
  }
  return (
    <div className="marketplace-linked-products">
      {links.map((link) => {
        const upstream = products.find((product) =>
          product.productId === link.upstreamProductId
          && product.storeId === link.upstreamStoreId
        );
        const installed = Boolean(projectId && installations.some((installation) =>
          installation.projectId === projectId
          && installation.productId === link.upstreamProductId
          && installation.status === "installed"
          && (!link.sourceInstallationId
            || installation.installationId === link.sourceInstallationId)
        ));
        return (
          <article key={`${link.upstreamStoreId}:${link.upstreamProductId}`}>
            <header>
              <Icon icon="diagram-tree" />
              <div>
                <h3>{link.upstreamProductName}</h3>
                <p>{link.upstreamProductId}</p>
              </div>
              <Tag intent={installed ? "success" : "warning"} minimal>
                {i18n.t(installed
                  ? "marketplace.linkedInstalled"
                  : "marketplace.linkedRequired")}
              </Tag>
              <Tag minimal>
                {i18n.t(link.source === "same_store"
                  ? "marketplace.dependencySameStore"
                  : link.source === "cross_store"
                    ? "marketplace.dependencyCrossStore"
                    : "marketplace.dependencyInstallation")}
              </Tag>
            </header>
            <dl>
              <div>
                <dt>{i18n.t("marketplace.compatibleVersions")}</dt>
                <dd>{link.versionRange}</dd>
              </div>
              <div>
                <dt>{i18n.t("marketplace.automaticMappings")}</dt>
                <dd>{link.mappings.length}</dd>
              </div>
              {link.resourceMappings?.length ? (
                <div>
                  <dt>{i18n.t("marketplace.resourceMappings")}</dt>
                  <dd>{link.resourceMappings.length}</dd>
                </div>
              ) : null}
            </dl>
            <div className="marketplace-linked-products__mappings">
              {link.mappings.map((mapping) => (
                <div key={mapping.inputId}>
                  <span>{mapping.inputId}</span>
                  <small>{mapping.upstreamObjectTypeId}</small>
                </div>
              ))}
            </div>
            {upstream ? (
              <footer>
                <Button
                  minimal
                  onClick={() => onOpenProduct(upstream)}
                  text={i18n.t("marketplace.openLinkedProduct")}
                />
                {!installed && link.source === "same_store" ? (
                  <Button
                    intent="primary"
                    onClick={() => onInstallTogether(upstream)}
                    text={i18n.t("marketplace.installTogether")}
                  />
                ) : null}
              </footer>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
