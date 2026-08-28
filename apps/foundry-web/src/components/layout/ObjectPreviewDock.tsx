import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PlatformObjectQueryResponse, PlatformObjectRecord } from "#shared/objects";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/context";
import { apiGet } from "../../shared/api";
import type { ObjectType, SectionId, Selection } from "../../shared/types";
import { objectTypeDisplayName, objectTypeName, objectTypeProperties, propertyDisplayName } from "../../shared/foundry-model";
import "../common.css";
import "../../styles/layout/ObjectPreviewDock.css";

const DEFAULT_PREVIEW_HEIGHT = 236;
const MIN_PREVIEW_HEIGHT = 126;
const MAX_PREVIEW_HEIGHT = 460;

export function ObjectPreviewDock({
  objectType,
  projectId,
  section,
  onSelect
}: {
  objectType: ObjectType;
  projectId?: string | null;
  section: SectionId;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [height, setHeight] = useState(DEFAULT_PREVIEW_HEIGHT);
  const [collapsed, setCollapsed] = useState(true);
  const [records, setRecords] = useState<PlatformObjectRecord[]>([]);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [totalIsLowerBound, setTotalIsLowerBound] = useState(false);
  const activeName = objectTypeDisplayName(objectType, i18n);
  const previewColumns = previewColumnsForObject(objectType, i18n);
  const previewRows = previewRowsForObject(records, previewColumns);

  useEffect(() => {
    const scopedProjectId = projectId?.trim();
    if (!objectType.id || !scopedProjectId) {
      setRecords([]);
      setTotal(null);
      setTotalIsLowerBound(false);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      objectTypeId: objectType.id,
      projectId: scopedProjectId,
      limit: "8"
    });
    const normalizedQuery = query.trim();
    if (normalizedQuery) params.set("q", normalizedQuery);
    const loadPreview = () => {
      apiGet<PlatformObjectQueryResponse>(`/api/objects?${params.toString()}`, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return;
          setRecords(response.items);
          setTotal(response.total ?? response.items.length);
          setTotalIsLowerBound(response.totalMode === "lower_bound" && response.page.nextCursor !== null);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setRecords([]);
          setTotal(null);
          setTotalIsLowerBound(false);
        });
    };
    const handle = normalizedQuery ? window.setTimeout(loadPreview, 150) : undefined;
    if (!normalizedQuery) loadPreview();
    return () => {
      controller.abort();
      if (handle !== undefined) window.clearTimeout(handle);
    };
  }, [objectType.id, projectId, query]);

  function beginResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    setCollapsed(false);
    const startY = event.clientY;
    const startHeight = height;
    const handlePointerMove = (moveEvent: PointerEvent) => {
      const nextHeight = startHeight + startY - moveEvent.clientY;
      setHeight(Math.min(MAX_PREVIEW_HEIGHT, Math.max(MIN_PREVIEW_HEIGHT, nextHeight)));
    };
    const handlePointerUp = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  }

  return (
    <section
      className={collapsed ? "object-preview-dock is-collapsed" : "object-preview-dock is-expanded"}
      data-section={section}
      style={{ "--preview-dock-height": `${height}px` } as React.CSSProperties}
    >
      {!collapsed ? <div className="preview-resize-handle" onPointerDown={beginResize} title={i18n.t("preview.resize")} /> : null}
      <div className="preview-toolbar">
        <div className="preview-title">
          <Icon icon="cube" />
          <strong>{activeName}</strong>
          {total !== null ? <Tag minimal>{`${totalIsLowerBound ? "≥" : ""}${i18n.number(total)}`}</Tag> : null}
        </div>
        <div className="preview-actions">
          {searchOpen ? (
            <InputGroup
              autoFocus
              small
              leftIcon="search"
              value={query}
              aria-label={i18n.t("preview.searchRows")}
              placeholder={i18n.t("preview.searchRows")}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          ) : null}
          <Button
            active={searchOpen}
            icon="search"
            minimal
            aria-label={i18n.t("preview.searchRows")}
            onClick={() => {
              setSearchOpen((current) => !current);
              if (searchOpen) setQuery("");
            }}
          />
          <span className="preview-mode-label">
            <Icon icon="cube" />
            {i18n.t("preview.objects")}
          </span>
          <span className="preview-mode-label">
            <Icon icon="th" />
            {i18n.t("preview.table")}
          </span>
          <Button
            icon={collapsed ? "chevron-up" : "chevron-down"}
            minimal
            aria-label={collapsed ? i18n.t("preview.expand") : i18n.t("preview.collapse")}
            onClick={() => setCollapsed((current) => !current)}
          />
        </div>
      </div>
      {!collapsed ? (
        <>
          <div className="preview-callout">
            <Icon icon="info-sign" />
            <span>{i18n.t("preview.callout")}</span>
          </div>
          <div className="preview-table-wrap">
            {previewRows.length ? (
              <HTMLTable compact striped className="data-table preview-table">
                <thead>
                  <tr>
                    <th className="preview-row-number">#</th>
                    {previewColumns.map((column) => (
                      <th key={column.id}>
                        <span>{column.label}</span>
                        <small>{column.type}</small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, rowIndex) => (
                    <tr
                      className={rowIndex === 0 ? "active-row" : undefined}
                      key={row.id}
                      onClick={() => onSelect({ type: "objectType", id: objectType.id, payload: objectType })}
                    >
                      <td className="preview-row-number">{rowIndex + 1}</td>
                      {previewColumns.map((column) => (
                        <td key={column.id}>
                          {row.values[column.id] || "\u00a0"}
                          {column.primary && rowIndex === 0 ? (
                            <Tag minimal intent="primary">
                              {i18n.t("detail.primaryKey")}
                            </Tag>
                          ) : null}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            ) : (
              <div className="preview-empty">
                <Icon icon="search" size={30} />
                <strong>{i18n.t("preview.noObjects")}</strong>
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

type PreviewColumn = {
  id: string;
  label: string;
  type: string;
  primary?: boolean;
};

type PreviewRow = {
  id: string;
  values: Record<string, string>;
};

function previewColumnsForObject(objectType: ObjectType, i18n: ReturnType<typeof useI18n>): PreviewColumn[] {
  const configured = objectType.properties?.length ? objectType.properties.map((property) => ({
    id: property.id,
    label: propertyDisplayName(property, i18n),
    type: formatColumnType(property.type),
    primary: property.required === true
  })) : [];

  if (configured.length) return configured;

  const primaryKey = objectType.primaryKey ?? objectTypeName(objectType);
  const fallbackProperties = objectTypeProperties(objectType);
  const previewProperties = fallbackProperties.length ? fallbackProperties : [primaryKey];
  return previewProperties.map((property, index) => ({
    id: property,
    label: property,
    type: formatColumnType("string"),
    primary: property === primaryKey || index === 0
  }));
}

function previewRowsForObject(records: PlatformObjectRecord[], columns: PreviewColumn[]): PreviewRow[] {
  return records.map((record) => {
    const values: Record<string, string> = {};
    columns.forEach((column) => {
      values[column.id] = stringPreviewValue(record.properties[column.id]);
      if (!values[column.id] && column.primary) {
        values[column.id] = record.objectId;
      }
    });
    return {
      id: `${record.objectTypeId}:${record.objectId}`,
      values
    };
  });
}

function formatColumnType(value: string | undefined): string {
  if (!value) return "String";
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}

function stringPreviewValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(stringPreviewValue).filter(Boolean).join(", ");
  return "";
}
