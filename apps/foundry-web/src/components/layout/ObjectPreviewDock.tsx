import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PlatformObjectRecord } from "#shared/objects";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/context";
import { loadObjectRecordPreview, objectRecordPreviewRequest, ontologyRecordPreviewScope } from "../../shared/object-record-preview";
import type { ObjectType, SectionId, Selection } from "../../shared/types";
import { objectTypeDisplayName, objectTypeName, objectTypeProperties, propertyDisplayName } from "../../shared/foundry-model";
import "../common.css";
import "../../styles/layout/ObjectPreviewDock.css";

const DEFAULT_PREVIEW_HEIGHT = 236;
const MIN_PREVIEW_HEIGHT = 126;
const MAX_PREVIEW_HEIGHT = 460;

export function ObjectPreviewDock({
  branchId = "main",
  objectType,
  projectId,
  section,
  onSelect
}: {
  branchId?: string;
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
  const [previewStatus, setPreviewStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const searchVisible = searchOpen && !collapsed;
  const activeName = objectTypeDisplayName(objectType, i18n);
  const previewColumns = previewColumnsForObject(objectType, i18n);
  const previewRows = previewRowsForObject(records, previewColumns);
  const { projectId: scopedProjectId, objectTypeId, includeDrafts, resourceId, resourceType } =
    ontologyRecordPreviewScope(objectType, projectId, branchId);

  useEffect(() => {
    const request = objectRecordPreviewRequest({ projectId: scopedProjectId, objectTypeId, includeDrafts,
      resourceId, resourceType, branchId }, query);
    if (!request) {
      setRecords([]);
      setTotal(null);
      setTotalIsLowerBound(false);
      setPreviewStatus("idle");
      return;
    }
    const controller = new AbortController();
    const normalizedQuery = query.trim();
    setPreviewStatus("loading");
    const loadPreview = () => {
      loadObjectRecordPreview(request, controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return;
          setRecords(response.items);
          setTotal(response.total ?? response.items.length);
          setTotalIsLowerBound(response.totalMode === "lower_bound" && response.page.nextCursor !== null);
          setPreviewStatus("ready");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setRecords([]);
          setTotal(null);
          setTotalIsLowerBound(false);
          setPreviewStatus("error");
        });
    };
    const handle = normalizedQuery ? window.setTimeout(loadPreview, 150) : undefined;
    if (!normalizedQuery) loadPreview();
    return () => {
      controller.abort();
      if (handle !== undefined) window.clearTimeout(handle);
    };
  }, [branchId, includeDrafts, objectTypeId, query, resourceId, resourceType, scopedProjectId]);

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
          {searchVisible ? (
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
            active={searchVisible}
            icon="search"
            minimal
            aria-expanded={searchVisible}
            aria-label={i18n.t("preview.searchRows")}
            onClick={() => {
              setSearchOpen(!searchVisible);
              if (searchVisible) {
                setQuery("");
              } else {
                setCollapsed(false);
              }
            }}
          />
          <Button
            icon={collapsed ? "chevron-up" : "chevron-down"}
            minimal={!collapsed}
            small
            text={collapsed ? i18n.t("preview.expand") : undefined}
            aria-expanded={!collapsed}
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
            {previewStatus === "ready" && previewRows.length ? (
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
                <strong>{i18n.t(previewStatus === "loading" ? "common.loading"
                  : previewStatus === "error" ? "common.notAvailable" : "preview.noObjects")}</strong>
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
