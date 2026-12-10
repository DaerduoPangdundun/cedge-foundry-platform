import { Icon } from "@blueprintjs/core";
import { useMemo } from "react";
import { useI18n } from "../../../../i18n/context";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../../shared/types";
import { datasetColumnProfiles, isDatasetFileBundle, type DatasetPreviewTable } from "../../domain/datasetPreviewModel";
import { datasetDisplayRid, metadataString } from "../../domain/datasetPreviewMetadata";
import { DatasetInfoRow, datasetCustomMetadataEntries, datasetMetadataList, formatBytes, formatRelativeTime } from "../../shared/datasetPreviewPresentation";
export function DatasetAbout({
  file,
  files,
  i18n,
  location,
  resource,
  sizeBytes,
  columnCount,
  rowCount,
  onExploreDataLineage
}: {
  file: PlatformProjectResourceFileRecord | null;
  files: PlatformProjectResourceFileRecord[];
  i18n: ReturnType<typeof useI18n>;
  location: string;
  resource: PlatformProjectResourceRecord;
  sizeBytes: number;
  columnCount: number;
  rowCount: number;
  onExploreDataLineage: () => void;
}) {
  const sizeDisplay = metadataString(resource.metadata, "sizeDisplay");
  const typeDisplay = metadataString(resource.metadata, "typeDisplay");
  const updatedDisplay = metadataString(resource.metadata, "updatedDisplay");
  const createdDisplay = metadataString(resource.metadata, "createdDisplay");
  const updatedViaDisplay = metadataString(resource.metadata, "updatedViaDisplay");
  const inputDatasetDisplay = metadataString(resource.metadata, "inputDatasetDisplay");
  const inputModelDisplay = metadataString(resource.metadata, "inputModelDisplay");
  const inputLocationDisplay = metadataString(resource.metadata, "inputLocationDisplay");
  const description = metadataString(resource.metadata, "description");
  const displayRid = datasetDisplayRid(resource);
  const tags = datasetMetadataList(resource.metadata?.tags);
  const customMetadata = datasetCustomMetadataEntries(resource.metadata);
  const fileBundle = isDatasetFileBundle(resource, files);
  const pipelineOutput = resource.resourceType === "pipeline-output" || resource.metadata?.source === "pipeline-output"
    || Boolean(resource.metadata?.pipelineOutput) || resource.tags.includes("pipeline-output");

  return (
    <div className="dataset-preview-about">
      {description ? <p className="dataset-preview-description">{description}</p> : null}
      <DatasetInfoRow label={i18n.t("datasetPreview.updated")} value={updatedDisplay ?? formatRelativeTime(resource.updatedAt, i18n.locale)} />
      <DatasetInfoRow label={i18n.t("datasetPreview.created")} value={createdDisplay ?? formatRelativeTime(resource.createdAt, i18n.locale)} />
      <DatasetInfoRow copyable label={i18n.t("datasetPreview.location")} value={location || resource.projectId} />
      <DatasetInfoRow label={i18n.t("datasetPreview.type")} value={fileBundle ? i18n.t("datasetPreview.fileBundle") : pipelineOutput ? i18n.t("datasetPreview.generatedDataset") : typeDisplay ?? i18n.t("datasetPreview.rawDataset")} />
      <DatasetInfoRow copyable label={i18n.t("datasetPreview.rid")} value={displayRid} monospace />
      <DatasetInfoRow label={i18n.t("datasetPreview.size")} value={fileBundle ? i18n.t("datasetPreview.fileBundleSize", { files: i18n.number(files.length), size: formatBytes(sizeBytes) }) : sizeDisplay ?? i18n.t("datasetPreview.sizeValue", {
        columns: i18n.number(columnCount),
        rows: i18n.number(rowCount),
        files: i18n.number(files.length || resource.fileCount || 0),
        size: formatBytes(sizeBytes || file?.sizeBytes || 0)
      })} />
      <DatasetInfoRow label={i18n.t("datasetPreview.updatedVia")} value={pipelineOutput ? i18n.t("datasetPreview.pipelineBuild") : updatedViaDisplay ?? i18n.t("datasetPreview.fileImports")} />
      <section>
        <h2>{i18n.t("datasetPreview.tags")}</h2>
        {tags.length ? (
          <div className="dataset-preview-tag-list">
            {tags.map((tag) => (
              <span key={tag}>
                <Icon icon="tag" size={12} />
                <span>{tag}</span>
              </span>
            ))}
          </div>
        ) : null}
      </section>
      {inputDatasetDisplay || inputModelDisplay ? (
        <section className="dataset-preview-inputs">
          <header>
            <h2>{i18n.t("datasetPreview.inputs")}</h2>
            <button type="button" onClick={onExploreDataLineage}>
              <Icon icon="data-lineage" />
              {i18n.t("datasetPreview.exploreDataLineage")}
            </button>
          </header>
          {inputDatasetDisplay ? (
            <div className="dataset-preview-input-item">
              <Icon icon="panel-table" />
              <span>
                <strong>{inputDatasetDisplay}</strong>
                {inputLocationDisplay ? <small>{inputLocationDisplay}</small> : null}
              </span>
            </div>
          ) : null}
          {inputModelDisplay ? (
            <div className="dataset-preview-input-item">
              <Icon icon="folder-open" />
              <span>
                <strong>{inputModelDisplay}</strong>
                {inputLocationDisplay ? <small>{inputLocationDisplay}</small> : null}
              </span>
            </div>
          ) : null}
        </section>
      ) : null}
      <section>
        <h2>{i18n.t("datasetPreview.customMetadata")}</h2>
        {customMetadata.length ? (
          <dl className="dataset-preview-custom-metadata-list">
            {customMetadata.map((item) => (
              <div key={item.key}>
                <dt>{item.key}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>
    </div>
  );
}

export function DatasetColumns({
  table,
  onSelectColumn
}: {
  table: DatasetPreviewTable;
  onSelectColumn: (column: DatasetPreviewTable["columns"][number]) => void;
}) {
  const i18n = useI18n();
  const columnProfiles = useMemo(() => datasetColumnProfiles(table), [table]);
  return (
    <div className="dataset-preview-column-list">
      {columnProfiles.map((column) => (
        <button className="dataset-preview-column" key={column.id} onClick={() => onSelectColumn(column)} type="button">
          <Icon icon={column.type === "integer" || column.type === "double" ? "numerical" : column.type === "date" || column.type === "timestamp" ? "calendar" : column.type === "boolean" ? "tick-circle" : "new-text-box"} />
          <span>
            <strong>{column.label}</strong>
            <small>{column.type}</small>
            <small className="dataset-preview-column-profile">
              {i18n.t("contourAnalysis.profileMeta", {
                distinct: i18n.number(column.distinctValues),
                filled: i18n.number(column.filledRows)
              })}
              {column.emptyRows ? ` | ${i18n.t("datasetPreview.emptyCells", { count: i18n.number(column.emptyRows) } as never)}` : ""}
            </small>
            {column.sampleValues.length ? (
              <span className="dataset-preview-column-samples">
                {column.sampleValues.map((value) => (
                  <em key={value}>{value}</em>
                ))}
              </span>
            ) : null}
          </span>
        </button>
      ))}
    </div>
  );
}

