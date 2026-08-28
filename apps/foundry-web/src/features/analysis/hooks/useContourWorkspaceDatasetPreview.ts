import { useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import {
  emptyDatasetPreview,
  isPreviewableDelimitedFile,
  parseDatasetPreviewText,
  preferredDatasetFile,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import { loadAnalysisDatasetPreviewText, loadAnalysisResourceFiles } from "../services/analysisService";

export function useContourWorkspaceDatasetPreview({
  basePreviewTable,
  i18n,
  inlinePreviewTable,
  notionalPreviewTable,
  resource
}: {
  basePreviewTable: DatasetPreviewTable;
  i18n: I18nApi;
  inlinePreviewTable?: DatasetPreviewTable;
  notionalPreviewTable: DatasetPreviewTable | null;
  resource: PlatformProjectResourceRecord;
}) {
  const [files, setFiles] = useState<PlatformProjectResourceFileRecord[]>(() => resource.files ?? []);
  const [table, setTable] = useState<DatasetPreviewTable>(() => basePreviewTable);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const previewFile = useMemo(() => preferredDatasetFile(files), [files]);

  useEffect(() => {
    setFiles(resource.files ?? []);
    setTable(basePreviewTable);
    setLoading(false);
    setNotice(null);
  }, [basePreviewTable, resource]);

  useEffect(() => {
    if (inlinePreviewTable || notionalPreviewTable) return undefined;
    if (resource.files?.length) return undefined;
    let cancelled = false;
    loadAnalysisResourceFiles(resource.projectId, resource.resourceId)
      .then((response) => {
        if (!cancelled) setFiles(response.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setNotice(i18n.t("datasetPreview.fileListFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [i18n, inlinePreviewTable, notionalPreviewTable, resource]);

  useEffect(() => {
    if (inlinePreviewTable || notionalPreviewTable) return undefined;
    if (!previewFile) return undefined;
    if (!isPreviewableDelimitedFile(previewFile)) {
      setTable(emptyDatasetPreview());
      setNotice(i18n.t("datasetPreview.unsupportedPreview"));
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setNotice(null);
    loadAnalysisDatasetPreviewText(resource.projectId, resource.resourceId, previewFile.fileId)
      .then((text) => {
        if (cancelled) return;
        const parsed = parseDatasetPreviewText(text, previewFile.fileName);
        setTable(parsed);
        if (!parsed.rows.length) setNotice(i18n.t("datasetPreview.emptyPreview"));
      })
      .catch(() => {
        if (cancelled) return;
        setTable(emptyDatasetPreview());
        setNotice(i18n.t("datasetPreview.previewFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [i18n, inlinePreviewTable, notionalPreviewTable, previewFile, resource]);

  return {
    files,
    loading,
    notice,
    previewFile,
    setNotice,
    setTable,
    table
  };
}
