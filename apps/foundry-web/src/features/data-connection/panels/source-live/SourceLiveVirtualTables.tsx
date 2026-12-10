import { Button, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import { formatConnectionDate } from "../../domain/dataConnectionModel";
import { logicalActiveMirroredRows } from "../../domain/logicalMirrorRows";
import { sourceMirrorModesText } from "./sourceMirrorModeModel";

export function SourceLiveVirtualTables({
  checkpointFailed = false,
  checkpoints = [],
  currentMirrorModes = [],
  failed,
  i18n,
  loading,
  onRefresh,
  outputProjectLabel,
  outputProjectTitle,
  rows,
  schemaReviews = [],
  schemaReviewsFailed = false,
  schemaReviewsLoading = false,
  schemaReviewDecisionPendingIds = new Set(),
  scopeLabels = [],
  targetObjectTypeIds = [],
  totalActiveRows,
  onOpenSqlTable,
  onDecideSchemaReview
}: {
  checkpointFailed?: boolean;
  checkpoints?: DataConnectionSourceMirrorCheckpointRecord[];
  currentMirrorModes?: DataConnectionSourceMirrorCheckpointRecord["mode"][];
  failed: boolean;
  i18n: I18nApi;
  loading: boolean;
  onRefresh: () => void;
  outputProjectLabel?: string | null;
  outputProjectTitle?: string | null;
  rows: DataConnectionMirroredDatasetRowRecord[];
  schemaReviews?: DataConnectionMirrorSchemaReviewRecord[];
  schemaReviewsFailed?: boolean;
  schemaReviewsLoading?: boolean;
  schemaReviewDecisionPendingIds?: Set<string>;
  scopeLabels?: string[];
  targetObjectTypeIds?: string[];
  totalActiveRows?: number;
  onOpenSqlTable?: (tableId: string) => void;
  onDecideSchemaReview?: (review: DataConnectionMirrorSchemaReviewRecord, decision: "approved" | "rejected") => void;
}) {
  const targetObjectTypeSet = new Set(targetObjectTypeIds);
  const scopedRows = rows.filter((row) => (
    row.active
    && (!targetObjectTypeSet.size || (row.targetObjectTypeId ? targetObjectTypeSet.has(row.targetObjectTypeId) : false))
  ));
  const activeRows = logicalActiveMirroredRows(scopedRows);
  const scopedCheckpoints = checkpoints.filter((checkpoint) => (
    !targetObjectTypeSet.size || (checkpoint.targetObjectTypeId ? targetObjectTypeSet.has(checkpoint.targetObjectTypeId) : false)
  ));
  const latestCheckpoint = latestCheckpointRecord(scopedCheckpoints);
  const objectTypeGroups = mirroredRowGroups(activeRows);
  const targetDatasets = unique(activeRows.map((row) => row.targetDatasetId ?? row.mirrorId));
  const sqlTableIds = unique(objectTypeGroups.map((group) => group.sqlTableId));
  const mirrorModes = unique(scopedCheckpoints.map((checkpoint) => checkpoint.mode));
  const hasRecordedAppend = mirrorModes.some((mode) => mode !== "snapshot");
  const checkpointStatuses = unique(scopedCheckpoints.map((checkpoint) => checkpoint.status));
  const checkpointCursor = latestCheckpoint?.checkpoint ?? latestCheckpoint?.replayFromCheckpoint;
  const latestIncrementRowsText = sourceMirrorLatestIncrementRowsText(
    i18n,
    latestCheckpoint,
    totalActiveRows ?? activeRows.length
  );
  const scopedSchemaReviews = schemaReviews.filter((review) =>
    schemaReviewInScope(review, targetObjectTypeSet)
  );
  const pendingSchemaReviews = scopedSchemaReviews.filter((review) => review.status === "pending");
  const unassignedPendingSchemaReviews = pendingSchemaReviews.filter((review) =>
    !objectTypeGroups.some((group) => schemaReviewMatchesGroup(review, group))
  );
  const schemaPublicationText = schemaReviewsLoading
    ? i18n.t("common.loading")
    : schemaReviewsFailed
      ? i18n.t("dataConnection.schemaReviewsUnavailable")
      : pendingSchemaReviews.length
        ? i18n.t("dataConnection.pendingSchemaReviewsCount", { count: pendingSchemaReviews.length })
        : i18n.t("dataConnection.schemaPublished");
  return (
    <div className="dc-source-page-content padded dc-virtual-tables-view">
      <section className="dc-virtual-tables-header">
        <span>
          <Icon icon="th" />
          <strong>{i18n.t("dataConnection.virtualTablesActiveRows")}</strong>
        </span>
        <div>
          <Tag minimal intent="success">{i18n.t("dataConnection.loadedRowsCount", { count: activeRows.length })}</Tag>
          {totalActiveRows !== undefined ? (
            <Tag minimal>{i18n.t("dataConnection.totalActiveRowsCount", { count: totalActiveRows })}</Tag>
          ) : null}
          <Tag minimal>{i18n.t("dataConnection.objectTypesCount", { count: objectTypeGroups.length })}</Tag>
          <Tag minimal>{i18n.t("dataConnection.checkpointsCount", { count: scopedCheckpoints.length })}</Tag>
          {schemaReviewsLoading ? (
            <Tag minimal>{i18n.t("common.loading")}</Tag>
          ) : schemaReviewsFailed ? (
            <Tag minimal intent="warning">{i18n.t("dataConnection.schemaReviewsUnavailable")}</Tag>
          ) : pendingSchemaReviews.length ? (
            <Tag minimal intent="warning">{i18n.t("dataConnection.pendingSchemaReviewsCount", { count: pendingSchemaReviews.length })}</Tag>
          ) : (
            <Tag minimal intent="success">{i18n.t("dataConnection.schemaPublished")}</Tag>
          )}
          <Button icon="refresh" loading={loading} onClick={onRefresh} small text={i18n.t("common.refresh")} />
        </div>
      </section>
      <section className="dc-virtual-tables-summary">
        <div>
          <span>{i18n.t("dataConnection.outputProject")}</span>
          <strong title={outputProjectTitle ?? undefined}>{outputProjectLabel ?? i18n.t("common.notAvailable")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.syncScope")}</span>
          <strong>{scopeLabels.length ? scopeLabels.join(", ") : i18n.t("dataConnection.fullSourceScope")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.selectedObjectTypes")}</span>
          <strong>{targetObjectTypeIds.length ? targetObjectTypeIds.join(", ") : i18n.t("dataConnection.allObjectTypes")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.targetDatasets")}</span>
          <strong>{targetDatasets.length ? targetDatasets.join(", ") : i18n.t("common.notAvailable")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.sqlTable")}</span>
          <strong>{sqlTableIds.length ? listSummary(sqlTableIds) : i18n.t("common.notAvailable")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.latestMirrorUpdate")}</span>
          <strong>{formatConnectionDate(latestUpdatedAt(activeRows), i18n.locale) || i18n.t("common.notReported")}</strong>
        </div>
        {currentMirrorModes.length ? (
          <div>
            <span>{i18n.t("dataConnection.currentMirrorCapability")}</span>
            <strong>{sourceMirrorModesText(i18n, currentMirrorModes)}</strong>
          </div>
        ) : null}
        {currentMirrorModes.includes("incremental") ? (
          <div>
            <span>{i18n.t("dataConnection.incrementalSemantics")}</span>
            <strong>{i18n.t("dataConnection.windchillIncrementalUpsertOnly")}</strong>
          </div>
        ) : null}
        <div>
          <span>{i18n.t("dataConnection.recordedMirrorModes")}</span>
          <strong>{mirrorModes.length ? sourceMirrorModesText(i18n, mirrorModes) : i18n.t("common.notReported")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.checkpointCursor")}</span>
          <strong>{checkpointCursor ?? i18n.t("common.notAvailable")}</strong>
        </div>
        {hasRecordedAppend ? (
          <div>
            <span>{i18n.t("dataConnection.latestRecordedAppendRows")}</span>
            <strong>{latestIncrementRowsText}</strong>
          </div>
        ) : null}
        <div>
          <span>{i18n.t("dataConnection.checkpointStatus")}</span>
          <strong>{checkpointFailed ? i18n.t("dataConnection.checkpointsUnavailable") : checkpointStatuses.length ? checkpointStatuses.map((status) => i18n.status(status)).join(", ") : i18n.t("common.notReported")}</strong>
        </div>
        <div>
          <span>{i18n.t("dataConnection.schemaPublication")}</span>
          <strong>{schemaPublicationText}</strong>
        </div>
      </section>
      {!loading && !failed && unassignedPendingSchemaReviews.length ? (
        <div className="dc-virtual-table-content">
          <section className="dc-virtual-table-schema-review dc-virtual-table-schema-review-unassigned">
            <header>
              <span>
                <Icon icon="warning-sign" />
                <strong>{i18n.t("dataConnection.schemaReviewUnassignedTitle")}</strong>
              </span>
              <small>{i18n.t("dataConnection.schemaReviewUnassignedDescription")}</small>
            </header>
            <SchemaReviewRows
              i18n={i18n}
              onDecideSchemaReview={onDecideSchemaReview}
              reviews={unassignedPendingSchemaReviews}
              schemaReviewDecisionPendingIds={schemaReviewDecisionPendingIds}
            />
          </section>
        </div>
      ) : null}
      {loading ? (
        <div className="dc-virtual-tables-state">
          <span className="dc-sync-loading-spinner" aria-hidden="true" />
          <strong>{i18n.t("dataConnection.loadingMirroredRows")}</strong>
        </div>
      ) : failed ? (
        <div className="dc-virtual-tables-state error">
          <Icon icon="warning-sign" />
          <strong>{i18n.t("dataConnection.mirroredRowsUnavailable")}</strong>
        </div>
      ) : objectTypeGroups.length ? (
        <div className="dc-virtual-table-content">
          <div className="dc-virtual-table-groups">
          {objectTypeGroups.map((group) => {
            const groupPendingReviews = pendingSchemaReviews.filter((review) => schemaReviewMatchesGroup(review, group));
            return (
              <section className="dc-virtual-table-group" key={group.objectTypeId}>
                <header>
                  <span>
                    <Icon icon="database" />
                    <strong>{group.objectTypeId}</strong>
                  </span>
                  <div className="dc-virtual-table-group-tags">
                    <Tag minimal>{i18n.t("dataConnection.sqlTable")}: {group.sqlTableId}</Tag>
                    {groupPendingReviews.length ? (
                      <Tag minimal intent="warning">{i18n.t("dataConnection.schemaReviewPending")}</Tag>
                    ) : (
                      <Tag minimal intent="success">{i18n.t("dataConnection.schemaReviewReady")}</Tag>
                    )}
                    <Tag minimal>{i18n.t("dataConnection.loadedRowsCount", { count: group.rows.length })}</Tag>
                    <Button
                      disabled={!onOpenSqlTable}
                      icon="database"
                      minimal
                      onClick={() => onOpenSqlTable?.(group.sqlTableId)}
                      small
                      text={i18n.t("sqlStudio.openInStudio")}
                      title={group.sqlTableId}
                    />
                  </div>
                </header>
                {groupPendingReviews.length ? (
                  <div className="dc-virtual-table-schema-review">
                    <SchemaReviewRows
                      i18n={i18n}
                      onDecideSchemaReview={onDecideSchemaReview}
                      reviews={groupPendingReviews}
                      schemaReviewDecisionPendingIds={schemaReviewDecisionPendingIds}
                    />
                  </div>
                ) : null}
                <div className="dc-virtual-table-scroll">
                  <HTMLTable compact>
                    <thead>
                      <tr>
                        <th>{i18n.t("dataConnection.sourcePrimaryKey")}</th>
                        {group.columns.map((column) => <th key={column}>{column}</th>)}
                        <th>{i18n.t("dataConnection.updatedAt")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.slice(0, 8).map((row) => (
                        <tr key={JSON.stringify([row.mirrorId, row.rowId])}>
                          <td>{row.sourcePrimaryKey}</td>
                          {group.columns.map((column) => <td key={column}>{formatPayloadValue(row.payload[column])}</td>)}
                          <td>{formatConnectionDate(row.updatedAt, i18n.locale)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </HTMLTable>
                </div>
              </section>
            );
          })}
          </div>
        </div>
      ) : (
        <div className="dc-virtual-tables-state">
          <Icon icon="th" />
          <strong>{i18n.t(targetObjectTypeIds.length ? "dataConnection.noMirroredRowsInScope" : "dataConnection.noMirroredRows")}</strong>
        </div>
      )}
    </div>
  );
}

function SchemaReviewRows({
  i18n,
  onDecideSchemaReview,
  reviews,
  schemaReviewDecisionPendingIds
}: {
  i18n: I18nApi;
  onDecideSchemaReview?: (review: DataConnectionMirrorSchemaReviewRecord, decision: "approved" | "rejected") => void;
  reviews: DataConnectionMirrorSchemaReviewRecord[];
  schemaReviewDecisionPendingIds: Set<string>;
}) {
  return reviews.map((review) => {
    const pendingDecision = schemaReviewDecisionPendingIds.has(review.reviewId);
    return (
      <div className="dc-virtual-table-schema-review-row" key={review.reviewId}>
        <div className="dc-virtual-table-schema-review-main">
          <span>
            <strong>{i18n.t("dataConnection.schemaReviewPending")}</strong>
            <small>{schemaReviewChangeSummary(review)}</small>
          </span>
          <div>
            <Button
              disabled={!onDecideSchemaReview || pendingDecision}
              icon="tick"
              loading={pendingDecision}
              minimal
              onClick={() => onDecideSchemaReview?.(review, "approved")}
              small
              text={i18n.t("dataConnection.schemaReviewApprove")}
            />
            <Button
              disabled={!onDecideSchemaReview || pendingDecision}
              icon="cross"
              minimal
              onClick={() => onDecideSchemaReview?.(review, "rejected")}
              small
              text={i18n.t("dataConnection.schemaReviewReject")}
            />
          </div>
        </div>
        <div className="dc-virtual-table-schema-review-fields">
          {schemaReviewFieldGroups(review).map((group) => (
            <Tag key={group.labelKey} minimal>
              {i18n.t(group.labelKey)}: {group.fields}
            </Tag>
          ))}
        </div>
      </div>
    );
  });
}

function mirroredRowGroups(rows: DataConnectionMirroredDatasetRowRecord[]): Array<{
  columns: string[];
  objectTypeId: string;
  rows: DataConnectionMirroredDatasetRowRecord[];
  sqlTableId: string;
  targetDatasetId?: string;
}> {
  const groups = new Map<string, DataConnectionMirroredDatasetRowRecord[]>();
  for (const row of rows) {
    const key = row.targetObjectTypeId ?? row.targetDatasetId ?? row.mirrorId;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return Array.from(groups.entries())
    .map(([objectTypeId, groupRows]) => ({
      objectTypeId,
      rows: groupRows,
      columns: payloadColumns(groupRows).slice(0, 8),
      sqlTableId: mirroredSqlTableId(groupRows[0]!),
      targetDatasetId: groupRows[0]?.targetDatasetId
    }))
    .sort((left, right) => left.objectTypeId.localeCompare(right.objectTypeId));
}

function schemaReviewInScope(
  review: DataConnectionMirrorSchemaReviewRecord,
  targetObjectTypeSet: Set<string>
): boolean {
  if (!targetObjectTypeSet.size) return true;
  const changedObjectTypeIds = schemaReviewChangedObjectTypeIds(review);
  if (changedObjectTypeIds.size) {
    return Array.from(changedObjectTypeIds).some((objectTypeId) => targetObjectTypeSet.has(objectTypeId));
  }
  return review.targetObjectTypeId ? targetObjectTypeSet.has(review.targetObjectTypeId) : true;
}

function schemaReviewMatchesGroup(
  review: DataConnectionMirrorSchemaReviewRecord,
  group: { objectTypeId: string; rows: DataConnectionMirroredDatasetRowRecord[]; targetDatasetId?: string }
): boolean {
  const changedObjectTypeIds = schemaReviewChangedObjectTypeIds(review);
  if (changedObjectTypeIds.size) return changedObjectTypeIds.has(group.objectTypeId);
  if (review.targetObjectTypeId) return review.targetObjectTypeId === group.objectTypeId;
  return false;
}

function schemaReviewChangedObjectTypeIds(review: DataConnectionMirrorSchemaReviewRecord): Set<string> {
  const objectTypeIds = new Set<string>();
  for (const field of [
    ...review.change.addedFields,
    ...review.change.removedFields,
    ...review.change.changedFields
  ]) {
    const separatorIndex = field.lastIndexOf(".");
    if (separatorIndex <= 0) continue;
    const objectTypeId = field.slice(0, separatorIndex);
    if (/^(?:entityset|navigation|domain):/u.test(objectTypeId)) objectTypeIds.add(objectTypeId);
  }
  return objectTypeIds;
}

function schemaReviewChangeSummary(review: DataConnectionMirrorSchemaReviewRecord): string {
  const changes = [
    review.change.addedFields.length ? `+${review.change.addedFields.length}` : "",
    review.change.removedFields.length ? `-${review.change.removedFields.length}` : "",
    review.change.changedFields.length ? `~${review.change.changedFields.length}` : ""
  ].filter(Boolean);
  return [review.reviewId, changes.join(" ")].filter(Boolean).join(" - ");
}

function schemaReviewFieldGroups(
  review: DataConnectionMirrorSchemaReviewRecord
): Array<{ fields: string; labelKey: "dataConnection.schemaReviewAddedFields" | "dataConnection.schemaReviewRemovedFields" | "dataConnection.schemaReviewChangedFields" }> {
  return [
    {
      labelKey: "dataConnection.schemaReviewAddedFields" as const,
      fields: compactFieldList(review.change.addedFields)
    },
    {
      labelKey: "dataConnection.schemaReviewRemovedFields" as const,
      fields: compactFieldList(review.change.removedFields)
    },
    {
      labelKey: "dataConnection.schemaReviewChangedFields" as const,
      fields: compactFieldList(review.change.changedFields)
    }
  ].filter((group) => group.fields);
}

function compactFieldList(fields: string[]): string {
  const values = unique(fields);
  if (values.length <= 3) return values.join(", ");
  return `${values.slice(0, 3).join(", ")} +${values.length - 3}`;
}

function mirroredSqlTableId(row: DataConnectionMirroredDatasetRowRecord): string {
  const source = row.sourceId.replace(/^source-/u, "");
  const target = row.targetObjectTypeId ?? row.targetDatasetId ?? row.mirrorId;
  return sqlIdentifier(`${source}-${target}`);
}

function sqlIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "worksheet";
}

function listSummary(values: string[]): string {
  if (values.length <= 3) return values.join(", ");
  return `${values.slice(0, 3).join(", ")} +${values.length - 3}`;
}

function payloadColumns(rows: DataConnectionMirroredDatasetRowRecord[]): string[] {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const column of Object.keys(row.payload)) {
      if (seen.has(column)) continue;
      seen.add(column);
      columns.push(column);
    }
  }
  return columns;
}

function formatPayloadValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function latestUpdatedAt(rows: DataConnectionMirroredDatasetRowRecord[]): string | undefined {
  return rows.map((row) => row.updatedAt).sort().at(-1);
}

function latestCheckpointRecord(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionSourceMirrorCheckpointRecord | undefined {
  return [...checkpoints].sort((left, right) =>
    (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
    || (right.lastSuccessfulRunAt ?? "").localeCompare(left.lastSuccessfulRunAt ?? "")
  )[0];
}

function sourceMirrorLatestIncrementRowsText(
  i18n: I18nApi,
  latestCheckpoint: DataConnectionSourceMirrorCheckpointRecord | undefined,
  activeRowsCount: number
): string {
  if (latestCheckpoint?.rowsMirrored === undefined) return i18n.t("common.notReported");
  if (latestCheckpoint.rowsMirrored === 0 && activeRowsCount > 0 && sourceMirrorModeIsAppend(latestCheckpoint.mode)) {
    return i18n.t("dataConnection.checkpointOnlyIncrementRows", { count: activeRowsCount });
  }
  return i18n.t("dataConnection.rowsCount", { count: latestCheckpoint.rowsMirrored });
}

function sourceMirrorModeIsAppend(mode: string): boolean {
  return mode === "append" || mode === "incremental";
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
