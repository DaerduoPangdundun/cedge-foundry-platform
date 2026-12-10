import { Button, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import type { PlatformObjectQueryResponse } from "#shared/objects";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { I18nApi } from "../../../i18n";
import {
  loadObjectRecordPreview, objectRecordPreviewRequest, type ObjectRecordPreviewRequest, type ObjectRecordPreviewScope
} from "../../../shared/object-record-preview";
import { objectDataPreviewRows, type ObjectDataPreviewColumn } from "./ObjectTypeDetailModel";

type PreviewRequest = ObjectRecordPreviewRequest & { attempt: number };
type PreviewResult =
  | { request: PreviewRequest; status: "ready"; response: PlatformObjectQueryResponse }
  | { request: PreviewRequest; status: "error"; error: unknown };

export function ObjectRecordPreview({
  columns,
  hasRealBackingDatasource,
  i18n,
  scope
}: {
  columns: ObjectDataPreviewColumn[];
  hasRealBackingDatasource: boolean;
  i18n: I18nApi;
  scope: ObjectRecordPreviewScope;
}) {
  const [schemaOnly, setSchemaOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const { branchId, includeDrafts, objectTypeId, projectId, resourceId, resourceType } = scope;
  const request = useMemo<PreviewRequest | null>(() => {
    const request = objectRecordPreviewRequest({ branchId, includeDrafts, objectTypeId, projectId, resourceId, resourceType }, query);
    return request && { ...request, attempt };
  }, [attempt, branchId, includeDrafts, query, objectTypeId, projectId, resourceId, resourceType]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void loadObjectRecordPreview(request, controller.signal).then(
      (response) => {
        if (!controller.signal.aborted) setResult({ request, status: "ready", response });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ request, status: "error", error });
      }
    );
    return () => controller.abort();
  }, [request]);

  const current = result?.request === request ? result : null;
  const response = !schemaOnly && current?.status === "ready" ? current.response : null;
  const rows = response ? objectDataPreviewRows(response.items, columns) : [];
  const loading = !schemaOnly && request !== null && current === null;
  const failed = !schemaOnly && current?.status === "error";
  const totalIsLowerBound = response?.totalMode === "lower_bound" && response.page.nextCursor !== null;
  const emptyMessage = !schemaOnly && !request
    ? "common.notAvailable"
    : columns.length === 0 ? "detail.noPreviewColumns" : "ontology.noObjects";

  return (
    <section className="object-preview-tray" aria-label={i18n.t("detail.objectPreview")}>
      <header className="object-preview-toolbar">
        <span className="object-preview-object">
          <Icon icon="cube" />
          <span>
            <strong>{i18n.t(schemaOnly ? "detail.schemaSamplePreview" : "detail.objectPreview")}</strong>
            <small>{schemaOnly
              ? i18n.t(hasRealBackingDatasource
                ? "detail.schemaSamplePreviewWithDatasource"
                : "detail.schemaSamplePreviewNoDatasource")
              : i18n.t("preview.callout")}</small>
          </span>
        </span>
        <span className="object-preview-actions">
          {searchOpen && !schemaOnly ? (
            <InputGroup
              aria-label={i18n.t("common.search")}
              autoFocus
              leftIcon="search"
              placeholder={i18n.t("common.search")}
              small
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          ) : null}
          <Button
            active={searchOpen && !schemaOnly}
            aria-label={i18n.t("common.search")}
            aria-expanded={searchOpen && !schemaOnly}
            disabled={!request || schemaOnly}
            icon="search"
            minimal
            small
            onClick={() => {
              setSearchOpen(!searchOpen);
              if (searchOpen) setQuery("");
            }}
            title={!request ? i18n.t("common.notAvailable") : undefined}
          />
          <Button
            active={!schemaOnly}
            aria-pressed={!schemaOnly}
            small
            icon="cube"
            onClick={() => setSchemaOnly(false)}
            text={i18n.t("detail.previewObjects")}
          />
          <Button
            active={schemaOnly}
            aria-pressed={schemaOnly}
            small
            icon="properties"
            onClick={() => setSchemaOnly(true)}
            text={i18n.t("detail.schemaOnly")}
          />
        </span>
      </header>
      <div className="object-preview-table-wrap">
        {loading ? (
          <div className="object-preview-empty" role="status">
            <Spinner size={28} />
            <strong>{i18n.t("common.loading")}</strong>
          </div>
        ) : failed ? (
          <div className="object-preview-empty">
            <Icon icon="warning-sign" size={34} />
            <strong role="alert">{current.error instanceof Error
              ? current.error.message
              : i18n.t("common.notAvailable")}</strong>
            <Button small text={i18n.t("app.errorBoundary.tryAgain")} onClick={() => setAttempt((previous) => previous + 1)} />
          </div>
        ) : columns.length > 0 && (schemaOnly || rows.length > 0) ? (
          <table className="object-preview-table" style={{ "--object-preview-column-count": columns.length } as CSSProperties}>
            <thead>
              <tr>
                <th>{i18n.t("detail.rowNumber")}</th>
                {columns.map((column) => (
                  <th key={column.id}>
                    <span>{column.label}</span>
                    <small>{column.type}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={row.id}>
                  <td>{rowIndex + 1}</td>
                  {columns.map((column) => (
                    <td key={column.id}>{row.values[column.id]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="object-preview-empty">
            <Icon icon="search" size={34} />
            <strong>{i18n.t(emptyMessage)}</strong>
          </div>
        )}
      </div>
      <footer>
        {schemaOnly ? <span>{i18n.t("detail.previewSchemaNoRows")}</span> : null}
        {response ? (
          <span>{i18n.t(totalIsLowerBound
            ? "detail.previewRowsSummaryLowerBound"
            : "detail.previewRowsSummary", {
            shown: i18n.number(rows.length),
            total: i18n.number(response.total ?? rows.length)
          })}</span>
        ) : null}
        <span>{i18n.t("datasetPreview.columnsShown", { columns: i18n.number(columns.length) })}</span>
        <span>{i18n.t(schemaOnly ? "detail.schemaSampleOnly" : "detail.previewObjects")}</span>
      </footer>
    </section>
  );
}
