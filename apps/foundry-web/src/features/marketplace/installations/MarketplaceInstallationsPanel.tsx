import { Button, Icon, Tag } from "@blueprintjs/core";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceInstallation,
  MarketplaceProduct
} from "../../../shared/types";
import {
  formatMarketplaceDate,
  marketplaceInstallationStatusIntent,
  marketplaceInstallationStatusLabelKey,
  marketplaceInstallationJobLabelKey,
  marketplaceUninstallStatusLabelKey
} from "../model/MarketplaceModel";
import { marketplaceProductDisplay } from "../model/MarketplaceDisplayModel";

export function MarketplaceInstallationsPanel({
  activeInstallationId,
  installationCount,
  installations,
  products,
  onClose,
  onSelect
}: {
  activeInstallationId: string | null;
  installationCount: number;
  installations: MarketplaceInstallation[];
  products: MarketplaceProduct[];
  onClose: () => void;
  onSelect: (installation: MarketplaceInstallation, product?: MarketplaceProduct) => void;
}) {
  const i18n = useI18n();
  const productsById = new Map(products.map((product) => [product.productId, product]));

  return (
    <section className="marketplace-panel marketplace-installations" aria-label={i18n.t("marketplace.installations")}>
      <div className="marketplace-panel__heading">
        <div>
          <h2>{i18n.t("marketplace.installations")}</h2>
          <span>{i18n.t("marketplace.installationCount", { count: installationCount })}</span>
        </div>
        <Button
          aria-label={i18n.t("common.close")}
          icon="cross"
          minimal
          onClick={onClose}
        />
      </div>
      {installations.length ? (
        <div className="marketplace-installation-list">
          {installations.map((installation) => {
            const product = productsById.get(installation.productId);
            const productDisplay = product ? marketplaceProductDisplay(product, i18n) : null;
            return (
              <button
                aria-current={installation.installationId === activeInstallationId ? "true" : undefined}
                className={installation.installationId === activeInstallationId
                  ? "marketplace-installation-row active"
                  : "marketplace-installation-row"}
                key={installation.installationId}
                onClick={() => onSelect(installation, product)}
                title={installation.failureReason}
                type="button"
              >
                <Icon icon={(product?.icon ?? "download") as never} />
                <span>
                  <strong>{productDisplay?.name ?? installation.productName}</strong>
                  <small>
                    {installation.projectName} · v{installation.version}
                    {" · "}
                    {i18n.t(`marketplace.builder.mode.${installation.installationMode ?? product?.installationMode ?? "production"}`)}
                    {installation.job
                      ? ` · ${i18n.t(marketplaceInstallationJobLabelKey(installation.job.phase))}`
                      : ""}
                    {installation.job?.totalOutputs
                      ? ` · ${i18n.t("marketplace.installationOutputProgress", {
                          completed: installation.job.completedOutputs ?? 0,
                          total: installation.job.totalOutputs
                        })}`
                      : ""}
                    {installation.batch
                      ? ` · ${i18n.t("marketplace.installationBatchPosition", {
                          position: installation.batch.position,
                          total: installation.batch.total
                        })}`
                      : ""}
                    {installation.uninstall
                      ? ` · ${i18n.t(marketplaceUninstallStatusLabelKey(installation.uninstall.status))}`
                      : ""}
                  </small>
                </span>
                <Tag minimal intent={marketplaceInstallationStatusIntent(installation.status)}>
                  {i18n.t(marketplaceInstallationStatusLabelKey(installation.status))}
                </Tag>
                <small>{formatMarketplaceDate(installation.installedAt, i18n.locale)}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={i18n.t("marketplace.noInstallations")}
          description={i18n.t("marketplace.noInstallationsDescription")}
        />
      )}
    </section>
  );
}
