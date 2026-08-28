import { Tag } from "@blueprintjs/core";
import type {
  SqlStudioTable,
  SqlStudioTableFormat,
  SqlStudioTableReference
} from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import type { I18nApi } from "../../../i18n/core";

export function sqlStudioEffectiveTableFormat(
  table: Pick<SqlStudioTable, "folder" | "tableFormat">
): SqlStudioTableFormat | null {
  if (table.tableFormat) return table.tableFormat;
  return table.folder === "analytics_tables" ? "iceberg" : null;
}

export function SqlStudioTableMetadataFields({
  table
}: {
  table: SqlStudioTable;
}) {
  const i18n = useI18n();
  const format = sqlStudioEffectiveTableFormat(table);
  const supportsDml = table.folder === "analytics_tables" && format === "iceberg";
  const partitionLabels = table.partitionFields?.map((field) =>
    `${field.expression}${field.alias ? ` AS ${field.alias}` : ""}`
  ) ?? table.partitionExpressions ?? [];
  const partitions = partitionLabels.length
    ? partitionLabels.join(", ")
    : i18n.t("sqlStudio.dataset.none");
  const properties = Object.entries(table.tableProperties ?? {});
  const writeOrder = table.writeOrder
    ? sqlStudioWriteOrderLabel(table.writeOrder)
    : i18n.t("sqlStudio.dataset.none");
  const identifiers = table.identifierFields?.length
    ? table.identifierFields.join(", ")
    : i18n.t("sqlStudio.dataset.none");
  const snapshot = table.snapshotSummary;

  return (
    <>
      <dt>{i18n.t("sqlStudio.dataset.tableFormat")}</dt>
      <dd><Tag minimal>{format?.toUpperCase() ?? i18n.t("sqlStudio.dataset.notReported")}</Tag></dd>
      <dt>{i18n.t("sqlStudio.dataset.writeSupport")}</dt>
      <dd>{i18n.t(supportsDml ? "sqlStudio.dataset.icebergDml" : "sqlStudio.dataset.readOnly")}</dd>
      <dt>{i18n.t("sqlStudio.dataset.partitions")}</dt>
      <dd>{partitions}</dd>
      <dt>{i18n.t("sqlStudio.dataset.writeOrder")}</dt>
      <dd>{writeOrder}</dd>
      <dt>{i18n.t("sqlStudio.dataset.identifierFields")}</dt>
      <dd>{identifiers}</dd>
      {snapshot ? (
        <>
          <dt>{i18n.t("sqlStudio.dataset.currentSnapshot")}</dt>
          <dd>
            <Tag minimal intent="primary">v{snapshot.currentVersion}</Tag>
            {" · "}
            {i18n.t("sqlStudio.dataset.snapshotCount", {
              count: i18n.number(snapshot.snapshotCount)
            })}
          </dd>
          <dt>{i18n.t("sqlStudio.dataset.snapshotCommittedAt")}</dt>
          <dd>{new Date(snapshot.committedAt).toLocaleString(i18n.locale)}</dd>
          <dt>{i18n.t("sqlStudio.dataset.versionReferences")}</dt>
          <dd>
            {snapshot.references.length
              ? snapshot.references.map((reference) => (
                  <Tag key={`${reference.type}:${reference.name}`} minimal>
                    {sqlStudioReferenceLabel(reference, i18n)}
                  </Tag>
                ))
              : i18n.t("sqlStudio.dataset.none")}
          </dd>
        </>
      ) : null}
      {properties.length ? (
        <>
          <dt>{i18n.t("sqlStudio.dataset.tableProperties")}</dt>
          <dd>{properties.map(([key, value]) => `${key}=${value}`).join(", ")}</dd>
        </>
      ) : null}
    </>
  );
}

function sqlStudioReferenceLabel(reference: SqlStudioTableReference, i18n: I18nApi): string {
  const policies = [
    reference.maxReferenceAgeDays
      ? i18n.t("sqlStudio.dataset.referenceRetention", {
          count: i18n.number(reference.maxReferenceAgeDays)
        })
      : null,
    reference.minSnapshotsToKeep
      ? i18n.t("sqlStudio.dataset.snapshotRetentionCount", {
          count: i18n.number(reference.minSnapshotsToKeep)
        })
      : null,
    reference.maxSnapshotAgeDays
      ? i18n.t("sqlStudio.dataset.snapshotRetentionAge", {
          count: i18n.number(reference.maxSnapshotAgeDays)
        })
      : null
  ].filter((value): value is string => Boolean(value));
  return [
    `${reference.type.toUpperCase()} ${reference.name} → v${reference.snapshotVersion}`,
    ...policies
  ].join(" · ");
}

function sqlStudioWriteOrderLabel(order: NonNullable<SqlStudioTable["writeOrder"]>): string {
  const fields = order.fields
    .map((field) => `${field.columnId} ${field.direction.toUpperCase()}`)
    .join(", ");
  if (order.mode === "unordered") return "UNORDERED";
  if (order.mode === "ordered") return `ORDERED BY ${fields}`;
  if (order.mode === "locallyOrdered") return `LOCALLY ORDERED BY ${fields}`;
  return fields
    ? `DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY ${fields}`
    : "DISTRIBUTED BY PARTITION";
}
