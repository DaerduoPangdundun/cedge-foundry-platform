import { Callout, Card, HTMLTable, Spinner, Tag } from "@blueprintjs/core";
import type { OntologyObjectUsageResponse, OntologyUsageBreakdown } from "#shared/ontology";
import { EmptyState, MiniStat } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { LinkType, ObjectType, QueryPattern, Selection } from "../../../shared/types";
import type { ObjectActionRow } from "../../../shared/ontology-model";
import { buildObjectUsageModel } from "./ObjectTypeDetailModel";

export function ObjectUsageTab({
  actionRows,
  i18n,
  objectType,
  projectId,
  relatedLinks,
  relatedPatterns,
  telemetry,
  telemetryError,
  telemetryLoading,
  onSelect
}: {
  actionRows: ObjectActionRow[];
  i18n: I18nApi;
  objectType: ObjectType;
  projectId: string | null;
  relatedLinks: LinkType[];
  relatedPatterns: QueryPattern[];
  telemetry: OntologyObjectUsageResponse | null;
  telemetryError: string | null;
  telemetryLoading: boolean;
  onSelect: (selection: Selection) => void;
}) {
  const usage = buildObjectUsageModel({
    actionRows,
    i18n,
    objectType,
    relatedLinks,
    relatedPatterns
  });

  const telemetryStats = telemetry ? [
    { id: "reads", label: i18n.t("ontology.objectUsage.reads30Days"), value: i18n.number(telemetry.reads) },
    { id: "writes", label: i18n.t("ontology.objectUsage.writes30Days"), value: i18n.number(telemetry.writes) },
    { id: "interactions", label: i18n.t("ontology.objectUsage.interactions30Days"), value: i18n.number(telemetry.interactions) },
    { id: "active-users", label: i18n.t("ontology.objectUsage.activeUsers"), value: i18n.number(telemetry.activeUsers) }
  ] : [];

  return (
    <div className="detail-body">
      <h3>{i18n.t("ontology.objectUsage.title")}</h3>
      <p className="muted">{i18n.t("ontology.objectUsage.description")}</p>
      {!projectId ? (
        <Callout intent="warning">{i18n.t("ontology.objectUsage.selectProject")}</Callout>
      ) : null}
      {projectId && telemetryLoading ? <Spinner size={22} /> : null}
      {telemetryError ? <Callout intent="warning">{telemetryError || i18n.t("ontology.objectUsage.unavailable")}</Callout> : null}
      {telemetry ? (
        <>
          {telemetry.attributionComplete === false ? (
            <Callout intent="warning">{i18n.t("ontology.objectUsage.unattributed")}</Callout>
          ) : null}
          {!telemetry.coverage.complete ? (
            <Callout
              intent="warning"
              title={i18n.t(telemetry.coverage.truncated
                ? "ontology.objectUsage.coverageTruncatedTitle"
                : "ontology.objectUsage.coverageIncompleteTitle")}
            >
              {i18n.t(telemetry.coverage.truncated
                ? "ontology.objectUsage.coverageTruncatedDescription"
                : "ontology.objectUsage.coverageIncompleteDescription", {
                days: i18n.number(telemetry.coverage.windowDays),
                events: i18n.number(telemetry.coverage.eventCount)
              })}
            </Callout>
          ) : null}
          <div className="definition-grid">
            {telemetryStats.map((stat) => <MiniStat key={stat.id} label={stat.label} value={stat.value} />)}
          </div>
          <UsageBreakdownTable i18n={i18n} title={i18n.t("ontology.objectUsage.users")} rows={telemetry.users} />
          <UsageBreakdownTable i18n={i18n} title={i18n.t("ontology.objectUsage.applications")} rows={telemetry.applications} />
        </>
      ) : null}

      <h3>{i18n.t("ontology.objectUsage.downstreamDependencies")}</h3>
      <div className="definition-grid">
        {usage.stats.map((stat) => <MiniStat key={stat.id} label={stat.label} value={stat.value} />)}
      </div>
      <div className="query-patterns">
        {usage.patternRows.map((pattern) => (
          <button
            key={pattern.id}
            className="pattern-row"
            onClick={() => onSelect({ type: "queryPattern", id: pattern.id, payload: pattern.payload })}
            type="button"
          >
            <div>
              <strong>{pattern.name}</strong>
              <p>{pattern.description}</p>
            </div>
            <div className="tag-row">
              {pattern.traverses.map((item) => <Tag key={item} minimal>{item}</Tag>)}
            </div>
          </button>
        ))}
      </div>
      {!relatedPatterns.length ? <EmptyState title={i18n.t("detail.noPatterns")} description={i18n.t("detail.noPatternsDescription")} /> : null}
    </div>
  );
}

function UsageBreakdownTable({
  i18n,
  title,
  rows
}: {
  i18n: I18nApi;
  title: string;
  rows: OntologyUsageBreakdown[];
}) {
  return (
    <Card elevation={0}>
      <h4>{title}</h4>
      {rows.length ? (
        <HTMLTable compact striped>
          <thead>
            <tr>
              <th>{i18n.t("table.name")}</th>
              <th>{i18n.t("ontology.objectUsage.reads")}</th>
              <th>{i18n.t("ontology.objectUsage.writes")}</th>
              <th>{i18n.t("ontology.objectUsage.interactions")}</th>
              <th>{i18n.t("ontology.objectUsage.lastUsed")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.label ?? row.id}</td>
                <td>{i18n.number(row.reads)}</td>
                <td>{i18n.number(row.writes)}</td>
                <td>{i18n.number(row.interactions)}</td>
                <td>{row.lastUsedAt ? new Date(row.lastUsedAt).toLocaleString(i18n.locale) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      ) : (
        <p className="muted">{i18n.t("ontology.objectUsage.noAuditedRows", { category: title })}</p>
      )}
    </Card>
  );
}
