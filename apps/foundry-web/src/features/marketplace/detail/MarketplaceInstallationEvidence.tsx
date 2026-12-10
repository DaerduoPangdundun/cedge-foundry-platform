import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { MarketplaceInstallation } from "../../../shared/types";
import { marketplaceResourceKindLabel } from "../model/MarketplaceDisplayModel";
import {
  marketplaceInstallationEvidenceSummary,
  marketplaceInstallationResourceIntent,
} from "./MarketplaceInstallationEvidenceModel";

export function MarketplaceInstallationEvidence({
  installation,
}: {
  installation: MarketplaceInstallation;
}) {
  const i18n = useI18n();
  const summary = marketplaceInstallationEvidenceSummary(installation);
  const activationStatus = installation.activation?.status ?? installation.status;

  return (
    <section className="marketplace-installation-evidence">
      <header>
        <div>
          <span className="marketplace-installation-evidence__mark"><Icon icon="endorsed" /></span>
          <div>
            <h3>{i18n.t("marketplace.installationEvidence")}</h3>
            <p>{i18n.t("marketplace.installationEvidenceDescription")}</p>
          </div>
        </div>
        <Tag intent={summary.attention ? "warning" : "success"} minimal>
          {summary.attention
            ? i18n.t("marketplace.installationEvidenceAttention", { count: summary.attention })
            : i18n.t("marketplace.installationEvidenceHealthy")}
        </Tag>
      </header>

      <dl className="marketplace-installation-evidence__metrics">
        <div><dt>{i18n.t("marketplace.evidenceMaterialized")}</dt><dd>{summary.materialized}</dd></div>
        <div><dt>{i18n.t("marketplace.evidenceReferences")}</dt><dd>{summary.references}</dd></div>
        <div><dt>{i18n.t("marketplace.evidenceGoverned")}</dt><dd>{summary.activeDrafts}/{summary.governedDrafts}</dd></div>
        <div><dt>{i18n.t("marketplace.evidenceTransaction")}</dt><dd>{i18n.status(summary.transactionStatus)}</dd></div>
      </dl>

      <ol className="marketplace-installation-evidence__lifecycle">
        <li className="is-complete">
          <span><Icon icon="tick" /></span>
          <div><strong>{i18n.t("marketplace.lifecycleInputs")}</strong><small>{i18n.t("marketplace.lifecycleInputsDescription", { count: summary.inputCount })}</small></div>
        </li>
        <li className={summary.attention ? "is-attention" : "is-complete"}>
          <span><Icon icon={summary.attention ? "warning-sign" : "tick"} /></span>
          <div><strong>{i18n.t("marketplace.lifecycleResources")}</strong><small>{i18n.t("marketplace.lifecycleResourcesDescription", { materialized: summary.materialized, references: summary.references })}</small></div>
        </li>
        <li className={summary.pendingDrafts ? "is-attention" : "is-complete"}>
          <span><Icon icon={summary.pendingDrafts ? "time" : "tick"} /></span>
          <div><strong>{i18n.t("marketplace.lifecycleGovernance")}</strong><small>{i18n.t("marketplace.lifecycleGovernanceDescription", { active: summary.activeDrafts, pending: summary.pendingDrafts })}</small></div>
        </li>
        <li className={activationStatus === "active" ? "is-complete" : "is-attention"}>
          <span><Icon icon={activationStatus === "active" ? "tick" : "time"} /></span>
          <div><strong>{i18n.t("marketplace.lifecycleActivation")}</strong><small>{i18n.t("marketplace.lifecycleActivationDescription", { status: i18n.status(activationStatus) })}</small></div>
        </li>
      </ol>

      {installation.resourceStates?.length ? (
        <div className="marketplace-installation-evidence__ledger">
          <div><strong>{i18n.t("marketplace.resourceLedger")}</strong><small>{i18n.t("marketplace.resourceLedgerDescription", { count: summary.resources })}</small></div>
          <ul>
            {installation.resourceStates.map((resource) => (
              <li key={resource.resourceKey}>
                <Icon icon={resource.kind === "ontology_object_type" ? "cube" : resource.kind === "code_template" ? "code" : "box"} />
                <span>
                  <strong>{resource.resourceId}</strong>
                  <small>
                    {marketplaceResourceKindLabel(resource.kind, i18n)}
                    {resource.reason
                      ? ` · ${resource.status === "metadata_only"
                        ? i18n.t("marketplace.outputWarningMetadataOnly")
                        : resource.reason}`
                      : ""}
                  </small>
                </span>
                <Tag intent={marketplaceInstallationResourceIntent(resource.status)} minimal>
                  {i18n.t(`marketplace.resourceState.${resource.status}`)}
                </Tag>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
