import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel
} from "../components/ResourceManagementShared";

export function ResourceManagementUsageAccounts({ summary }: { summary: ResourceManagementSummaryResponse | null }) {
  const i18n = useI18n();
  const accounts = summary?.usageAccounts ?? [];
  const projectCount = accounts.reduce((sum, account) => sum + account.projectCount, 0);
  const resourceCount = accounts.reduce((sum, account) => sum + account.resourceCount, 0);
  return (
    <div className="resource-management-view">
      <ResourcePageHeader title={i18n.t("resourceManagement.usageAccounts")} description={i18n.t("resourceManagement.view.usageAccounts.description")} />
      <ResourceMetricGrid>
        <ResourceMetric icon="people" label={i18n.t("resourceManagement.usageAccounts")} value={i18n.number(accounts.length)} />
        <ResourceMetric icon="projects" label={i18n.t("resourceManagement.realProjects")} value={i18n.number(projectCount)} />
        <ResourceMetric icon="cube" label={i18n.t("resourceManagement.realResources")} value={i18n.number(resourceCount)} />
      </ResourceMetricGrid>
      <ResourcePanel title={i18n.t("resourceManagement.accounts.listTitle")} description={i18n.t("resourceManagement.accounts.listDescription")}>
        {accounts.length ? (
          <div className="resource-management-account-grid">
            {accounts.map((account) => (
              <article key={account.accountId}>
                <span className="resource-management-account-monogram">{account.name.slice(0, 2).toUpperCase()}</span>
                <div><strong>{account.name}</strong><small>{account.accountId}</small></div>
                <dl>
                  <div><dt>{i18n.t("resourceManagement.realProjects")}</dt><dd>{i18n.number(account.projectCount)}</dd></div>
                  <div><dt>{i18n.t("resourceManagement.realResources")}</dt><dd>{i18n.number(account.resourceCount)}</dd></div>
                  <div><dt>{i18n.t("resourceManagement.files")}</dt><dd>{i18n.number(account.fileCount)}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <ResourceEmptyState icon="people" title={i18n.t("resourceManagement.accounts.emptyTitle")} description={i18n.t("resourceManagement.accounts.emptyDescription")} />
        )}
      </ResourcePanel>
    </div>
  );
}
