import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function MarketplaceHelpPanel({
  onOpenInstallations,
  onRefresh
}: {
  onOpenInstallations(): void;
  onRefresh(): void;
}) {
  const i18n = useI18n();
  return (
    <section className="marketplace-help-panel" aria-label={i18n.t("marketplace.help")}>
      <div className="marketplace-help-panel__intro">
        <h2>{i18n.t("marketplace.helpTitle")}</h2>
        <p>{i18n.t("marketplace.helpDescription")}</p>
      </div>
      <div className="marketplace-help-panel__steps">
        <article>
          <Icon icon="search" />
          <span>
            <strong>{i18n.t("marketplace.helpBrowseTitle")}</strong>
            <small>{i18n.t("marketplace.helpBrowseDescription")}</small>
          </span>
        </article>
        <article>
          <Icon icon="download" />
          <span>
            <strong>{i18n.t("marketplace.helpInstallTitle")}</strong>
            <small>{i18n.t("marketplace.helpInstallDescription")}</small>
          </span>
        </article>
        <article>
          <Icon icon="git-branch" />
          <span>
            <strong>{i18n.t("marketplace.helpReviewTitle")}</strong>
            <small>{i18n.t("marketplace.helpReviewDescription")}</small>
          </span>
        </article>
      </div>
      <div className="marketplace-help-panel__actions">
        <Button
          icon="download"
          onClick={onOpenInstallations}
          text={i18n.t("marketplace.helpOpenInstallations")}
        />
        <Button
          icon="refresh"
          minimal
          onClick={onRefresh}
          text={i18n.t("marketplace.helpRefresh")}
        />
      </div>
    </section>
  );
}
