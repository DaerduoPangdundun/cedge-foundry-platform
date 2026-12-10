import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { SqlStudioTable } from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import { formatSqlStudioRowCount } from "../model/sqlStudioFormatters";
import {
  SQL_STUDIO_ICEBERG_METADATA_RELATIONS,
  type SqlStudioIcebergMetadataKind
} from "../model/sqlStudioMetadataRelations";
import type { SqlStudioSourceMode } from "../model/sqlStudioTypes";

export interface SqlStudioResourceDetailsProps {
  i18n: I18nApi;
  sourceMode: SqlStudioSourceMode;
  table: SqlStudioTable;
  onClose: () => void;
  onCopyMetadata: (kind: "path" | "rid") => void;
  onInsertMetadataRelation: (kind: SqlStudioIcebergMetadataKind) => void;
  onInsertTable: () => void;
  onOpenDataset: () => void;
}

export function SqlStudioResourceDetails({
  i18n,
  onClose,
  onCopyMetadata,
  onInsertMetadataRelation,
  onInsertTable,
  onOpenDataset,
  sourceMode,
  table
}: SqlStudioResourceDetailsProps) {
  const [columnSearch, setColumnSearch] = useState("");
  const objectMode = sourceMode === "objectTypes";
  const normalizedSearch = columnSearch.trim().toLocaleLowerCase();
  const visibleColumns = useMemo(
    () => normalizedSearch
      ? table.columns.filter((column) => (
          column.label.toLocaleLowerCase().includes(normalizedSearch)
          || column.type.toLocaleLowerCase().includes(normalizedSearch)
          || column.comment?.toLocaleLowerCase().includes(normalizedSearch)
        ))
      : table.columns,
    [normalizedSearch, table.columns]
  );

  return (
    <section className="sql-studio-selected-resource" aria-label={`${table.name} ${i18n.t("sqlStudio.resource.details")}`}>
      <header className="sql-studio-selected-resource-header">
        <Icon icon={objectMode ? "cube" : "panel-table"} />
        <span>
          <strong>{table.name}</strong>
          <small title={table.path}>{table.path}</small>
        </span>
        <Button
          aria-label={i18n.t("common.close")}
          className="sql-studio-selected-resource-close"
          icon="cross"
          minimal
          small
          title={i18n.t("common.close")}
          onClick={onClose}
        />
      </header>

      <dl>
        <div>
          <dt>{objectMode ? i18n.t("sqlStudio.objectMode.instances") : i18n.t("sqlStudio.dataset.rows")}</dt>
          <dd>{formatSqlStudioRowCount(table, i18n)}</dd>
        </div>
        <div>
          <dt>{objectMode ? i18n.t("sqlStudio.objectMode.properties") : i18n.t("sqlStudio.dataset.columns")}</dt>
          <dd>{i18n.number(table.columns.length)}</dd>
        </div>
      </dl>

      <div className="sql-studio-selected-resource-schema">
        <div className="sql-studio-selected-resource-schema-heading">
          <strong>{objectMode ? i18n.t("sqlStudio.objectMode.properties") : i18n.t("sqlStudio.dataset.schema")}</strong>
          <small>{i18n.number(visibleColumns.length)} / {i18n.number(table.columns.length)}</small>
        </div>
        <InputGroup
          aria-label={i18n.t("sqlStudio.resource.searchColumns")}
          leftIcon="search"
          placeholder={i18n.t("sqlStudio.resource.searchColumns")}
          small
          value={columnSearch}
          onChange={(event) => setColumnSearch(event.currentTarget.value)}
        />
        <div className="sql-studio-selected-resource-column-list">
          {visibleColumns.map((column) => (
            <span key={column.id} title={column.comment}>
              <code>{column.label}</code>
              <small>
                {column.type}
                {column.nullable === false ? ` · ${i18n.t("sqlStudio.resource.required")}` : ""}
              </small>
            </span>
          ))}
          {visibleColumns.length === 0 ? (
            <p>{i18n.t("sqlStudio.resource.noMatchingColumns")}</p>
          ) : null}
        </div>
      </div>

      {!objectMode && table.tableFormat === "iceberg" ? (
        <div className="sql-studio-selected-resource-metadata">
          <div>
            <strong>{i18n.t("sqlStudio.resource.icebergMetadata")}</strong>
            <small>{i18n.t("sqlStudio.resource.icebergMetadataDescription")}</small>
          </div>
          {SQL_STUDIO_ICEBERG_METADATA_RELATIONS.map((relation) => (
            <div className="sql-studio-selected-resource-metadata-row" key={relation.kind}>
              <span>
                <code>{table.name}.{relation.kind}</code>
                <small>{i18n.t(`sqlStudio.resource.metadata.${relation.kind}`)}</small>
              </span>
              <Button
                aria-label={`${i18n.t("sqlStudio.resource.insertMetadata")} ${table.name}.${relation.kind}`}
                icon="insert"
                minimal
                small
                onClick={() => onInsertMetadataRelation(relation.kind)}
              />
            </div>
          ))}
        </div>
      ) : null}

      <div className={`sql-studio-selected-resource-actions${objectMode ? " is-object-mode" : ""}`}>
        {!objectMode ? (
          <Button
            aria-label={`${i18n.t("sqlStudio.resource.openSelectedDataset")} ${table.name}`}
            icon="document-open"
            small
            title={`${i18n.t("sqlStudio.resource.openSelectedDataset")} ${table.name}`}
            onClick={onOpenDataset}
          >
            {i18n.t("sqlStudio.resource.openSelectedDataset")}
          </Button>
        ) : null}
        <Button icon="insert" small onClick={onInsertTable}>
          {objectMode ? i18n.t("sqlStudio.objectMode.insertQuery") : i18n.t("sqlStudio.insertIntoCode")}
        </Button>
        <Button aria-label={i18n.t("sqlStudio.copyRid")} icon="clipboard" minimal small onClick={() => onCopyMetadata("rid")} />
        <Button aria-label={i18n.t("sqlStudio.copyPath")} icon="folder-close" minimal small onClick={() => onCopyMetadata("path")} />
      </div>
    </section>
  );
}
