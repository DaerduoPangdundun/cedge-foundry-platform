import { useCallback, useEffect, useMemo, useState } from "react";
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
  // Pipeline output is mutable through Actions. Always read its current file,
  // rather than treating a saved or dataset-preview sample as the working set.
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refresh = useCallback(() => setRefreshVersion(version => version + 1), []);
  const useInlineTable = refreshVersion === 0 && !!inlinePreviewTable && resource.metadata?.source !== "pipeline-output"
    && inlinePreviewTable.rows.length === inlinePreviewTable.totalRows;
  const initialTable = useInlineTable || notionalPreviewTable ? basePreviewTable : null;
  const [files, setFiles] = useState<PlatformProjectResourceFileRecord[]>(() => resource.files ?? []);
  const [table, setTable] = useState<DatasetPreviewTable>(() => initialTable ?? emptyDatasetPreview());
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const previewFile = useMemo(() => preferredDatasetFile(files), [files]);

  useEffect(() => {
    let cancelled = false;
    setNotice(null);
    if (useInlineTable || notionalPreviewTable) {
      setTable(initialTable ?? emptyDatasetPreview());
      setLoading(false);
      return undefined;
    }
    // One traversal owns both file discovery and content, so an old file or
    // a delayed response cannot win over a refresh or project change.
    setLoading(true);
    setTable(emptyDatasetPreview());
    async function loadCurrentSource() {
      let phase: "files" | "content" = "files";
      try {
        const currentFiles = refreshVersion === 0 && resource.files?.length
          ? resource.files
          : (await loadAnalysisResourceFiles(resource.projectId, resource.resourceId)).items ?? [];
        if (cancelled) return;
        setFiles(currentFiles);
        const file = preferredDatasetFile(currentFiles);
        if (!file || !isPreviewableDelimitedFile(file)) {
          setNotice(i18n.t(file ? "datasetPreview.unsupportedPreview" : "datasetPreview.emptyPreview"));
          return;
        }
        phase = "content";
        const text = await loadAnalysisDatasetPreviewText(resource.projectId, resource.resourceId, file.fileId);
        if (cancelled) return;
        const parsed = parseDatasetPreviewText(text, file.fileName, Number.POSITIVE_INFINITY);
        setTable(parsed);
        if (!parsed.rows.length) setNotice(i18n.t("datasetPreview.emptyPreview"));
      } catch {
        if (cancelled) return;
        setTable(emptyDatasetPreview());
        setNotice(i18n.t(phase === "files" ? "datasetPreview.fileListFailed" : "datasetPreview.previewFailed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadCurrentSource();
    return () => { cancelled = true; };
  }, [i18n, initialTable, useInlineTable, notionalPreviewTable, resource, refreshVersion]);

  return {
    files,
    loading,
    notice,
    previewFile,
    refresh,
    setNotice,
    setTable,
    table
  };
}
