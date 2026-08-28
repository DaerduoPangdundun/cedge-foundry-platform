import { Button, HTMLTable, Intent, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { EmptyState, Metric, StudioHeader } from "../../components/common";
import { useI18n } from "../../i18n/context";
import type { MessageKey } from "../../i18n";
import type { FoundryData, RuntimeBusinessCapability, Selection } from "../../shared/types";
import { matchesQuery, statusIntent } from "../../shared/utils";
import { CapabilityAlignmentPanel } from "./CapabilityAlignmentPanel";
import { buildCapabilityRegistryRows } from "./capability-registry";
import "./CapabilityCatalog.css";

type StatusFilter = "all" | RuntimeBusinessCapability["status"];
type FitFilter = "all" | RuntimeBusinessCapability["demoFit"];

const statusFilters: StatusFilter[] = ["all", "ready", "partial", "blocked", "planned"];
const fitFilters: FitFilter[] = ["all", "current-demo", "planned-demo", "external"];
const demoFitLabels: Record<RuntimeBusinessCapability["demoFit"], MessageKey> = {
  "current-demo": "capabilities.fit.current-demo",
  "planned-demo": "capabilities.fit.planned-demo",
  external: "capabilities.fit.external"
};

export function CapabilityCatalog({
  data,
  query,
  onSelect
}: {
  data: FoundryData;
  query: string;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [fitFilter, setFitFilter] = useState<FitFilter>("all");
  const capabilities = data.runtime?.businessCapabilities ?? [];
  const validation = data.runtime?.businessCapabilityValidation;
  const issues = validation?.issues ?? [];
  const filteredCapabilities = useMemo(
    () => capabilities.filter((capability) =>
      (statusFilter === "all" || capability.status === statusFilter) &&
      (fitFilter === "all" || capability.demoFit === fitFilter) &&
      matchesQuery(query, capability.id, capability.domain, capability.status, capability.demoFit, capability.title, capability.summary)
    ),
    [capabilities, fitFilter, query, statusFilter]
  );
  const registryRows = useMemo(
    () => buildCapabilityRegistryRows(filteredCapabilities, issues, i18n),
    [filteredCapabilities, i18n, issues]
  );
  const issueCountByCapability = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of issues) counts.set(issue.capabilityId, (counts.get(issue.capabilityId) ?? 0) + 1);
    return counts;
  }, [issues]);

  if (!data.runtime) {
    return <EmptyState title={i18n.t("capabilities.unavailable")} description={i18n.t("capabilities.unavailableDescription")} />;
  }

  return (
    <div className="section-stack capability-catalog-page">
      <StudioHeader
        title={i18n.t("capabilities.title")}
        subtitle={i18n.t("capabilities.subtitle")}
        meta={[
          i18n.t("businessCapabilities.validationReady", { count: i18n.number(validation?.summary.capabilities ?? capabilities.length) }),
          validation?.summary.errors || validation?.summary.warnings
            ? i18n.t("businessCapabilities.validationIssues", { count: i18n.number((validation?.summary.errors ?? 0) + (validation?.summary.warnings ?? 0)) })
            : i18n.t("businessCapabilities.aligned")
        ]}
      />

      <div className="capability-catalog-metrics">
        <Metric icon="data-lineage" intent="primary" label={i18n.t("capabilities.metricCapabilities")} value={filteredCapabilities.length} />
        <Metric icon="layout-grid" intent="none" label={i18n.t("capabilities.metricReferences")} value={registryRows.length} />
        <Metric icon="error" intent="danger" label={i18n.t("capabilities.metricErrors")} value={validation?.summary.errors ?? 0} />
        <Metric icon="warning-sign" intent="warning" label={i18n.t("capabilities.metricWarnings")} value={validation?.summary.warnings ?? 0} />
      </div>

      <div className="capability-catalog-filters" aria-label={i18n.t("capabilities.filters")}>
        <div>
          <span>{i18n.t("table.status")}</span>
          {statusFilters.map((filter) => (
            <Button
              active={statusFilter === filter}
              key={filter}
              minimal
              onClick={() => setStatusFilter(filter)}
              small
            >
              {filter === "all" ? i18n.t("common.all") : i18n.status(filter)}
            </Button>
          ))}
        </div>
        <div>
          <span>{i18n.t("capabilities.demoFit")}</span>
          {fitFilters.map((filter) => (
            <Button
              active={fitFilter === filter}
              key={filter}
              minimal
              onClick={() => setFitFilter(filter)}
              small
            >
              {filter === "all" ? i18n.t("common.all") : i18n.t(demoFitLabels[filter])}
            </Button>
          ))}
        </div>
      </div>

      <CapabilityAlignmentPanel
        capabilities={filteredCapabilities}
        onSelect={onSelect}
        query={query}
        validation={validation}
      />

      <section className="capability-catalog-table">
        <header>
          <strong>{i18n.t("capabilities.catalogTitle")}</strong>
          <Tag minimal>{i18n.t("common.covered", { count: i18n.number(filteredCapabilities.length) })}</Tag>
        </header>
        {filteredCapabilities.length ? (
          <HTMLTable compact interactive striped className="data-table">
            <thead>
              <tr>
                <th>{i18n.t("businessCapabilities.title")}</th>
                <th>{i18n.t("capabilities.domain")}</th>
                <th>{i18n.t("table.status")}</th>
                <th>{i18n.t("capabilities.demoFit")}</th>
                <th>{i18n.t("table.validation")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCapabilities.map((capability) => {
                const issueCount = issueCountByCapability.get(capability.id) ?? 0;
                return (
                  <tr
                    key={capability.id}
                    onClick={() => onSelect({ type: "businessCapability", id: capability.id, payload: capability })}
                  >
                    <td>
                      <strong>{localizedCapabilityText(capability.title, i18n.locale) ?? capability.id}</strong>
                      <small>{localizedCapabilityText(capability.summary, i18n.locale) ?? capability.id}</small>
                    </td>
                    <td>{capability.domain}</td>
                    <td>
                      <Tag minimal intent={statusIntent(capability.status)}>
                        {i18n.status(capability.status)}
                      </Tag>
                    </td>
                    <td>
                      <Tag minimal>{i18n.t(demoFitLabels[capability.demoFit])}</Tag>
                    </td>
                    <td>
                      <Tag minimal intent={issueCount ? Intent.WARNING : Intent.SUCCESS}>
                        {issueCount ? i18n.t("businessCapabilities.issueCount", { count: issueCount }) : i18n.t("businessCapabilities.referenceOk")}
                      </Tag>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        ) : (
          <EmptyState title={i18n.t("capabilities.noCapabilities")} description={i18n.t("capabilities.noCapabilitiesDescription")} />
        )}
      </section>
    </div>
  );
}

function localizedCapabilityText(value: RuntimeBusinessCapability["title"], locale: string): string | null {
  if (typeof value === "string") return value;
  return value.translations?.[locale] ?? value.default ?? null;
}
