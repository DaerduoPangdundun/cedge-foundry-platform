import type { SqlStudioTable } from "#shared/sql-studio";
import { useEffect, useState } from "react";
import type { DataConnectionSyncRunRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import {
  emptyDatasetPreview,
  isPreviewableDatasetFile,
  preferredDatasetFile,
  type DatasetPreviewTable
} from "../domain/datasetPreviewModel";
import { metadataString } from "../domain/datasetPreviewMetadata";
import {
  loadDatasetFilePreview,
  loadDatasetResourceFiles,
  loadDatasetSyncHistory
} from "../clients/datasetPreviewClient";
import { loadDatasetComparisonCandidates } from "../integrations/sql-studio/datasetPreviewSqlStudioClient";
import type { DatasetPreviewRouteTab } from "../routing/datasetPreviewRoute";

type DatasetPreviewResourceMessages = {
  compareLoadFailed: string;
  emptyPreview: string;
  fileListFailed: string;
  historyLoadFailed: string;
  previewFailed: string;
  unsupportedPreview: string;
};

export function useDatasetPreviewResourceData({
  activeTab,
  inlinePreviewTable,
  messages,
  resource
}: {
  activeTab: DatasetPreviewRouteTab;
  inlinePreviewTable: DatasetPreviewTable | null;
  messages: DatasetPreviewResourceMessages;
  resource: PlatformProjectResourceRecord;
}) {
  const [files, setFiles] = useState(() => resource.files ?? []);
  const [filesLoading, setFilesLoading] = useState(() => !inlinePreviewTable && !resource.files?.length && resource.resourceType !== "virtual-table");
  const [table, setTable] = useState(() => inlinePreviewTable ?? emptyDatasetPreview());
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyRuns, setHistoryRuns] = useState<DataConnectionSyncRunRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [comparisonTables, setComparisonTables] = useState<SqlStudioTable[]>([]);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);
  const previewFile = preferredDatasetFile(files);

  useEffect(() => {
    setFiles(resource.files ?? []);
    setFilesLoading(!inlinePreviewTable && !resource.files?.length && resource.resourceType !== "virtual-table");
    setTable(inlinePreviewTable ?? emptyDatasetPreview());
    setLoading(false);
    setNotice(null);
    setHistoryRuns([]);
    setHistoryError(null);
    setComparisonTables([]);
    setComparisonError(null);
  }, [inlinePreviewTable, resource]);

  useEffect(() => {
    if (inlinePreviewTable || resource.files?.length || resource.resourceType === "virtual-table") return undefined;
    let active = true;
    setFilesLoading(true);
    void loadDatasetResourceFiles(resource)
      .then((nextFiles) => { if (active) setFiles(nextFiles); })
      .catch(() => { if (active) setNotice(messages.fileListFailed); })
      .finally(() => { if (active) setFilesLoading(false); });
    return () => { active = false; };
  }, [inlinePreviewTable, messages.fileListFailed, resource]);

  useEffect(() => {
    if (!previewFile) return undefined;
    if (inlinePreviewTable) {
      setTable(inlinePreviewTable);
      setNotice(null);
      setLoading(false);
      return undefined;
    }
    if (!isPreviewableDatasetFile(previewFile)) {
      setTable(emptyDatasetPreview());
      setNotice(messages.unsupportedPreview);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setNotice(null);
    void loadDatasetFilePreview(resource, previewFile)
      .then((nextTable) => {
        if (!active) return;
        setTable(nextTable);
        if (!nextTable.rows.length) setNotice(messages.emptyPreview);
      })
      .catch(() => {
        if (!active) return;
        setTable(emptyDatasetPreview());
        setNotice(messages.previewFailed);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [inlinePreviewTable, messages.emptyPreview, messages.previewFailed, messages.unsupportedPreview, previewFile, resource]);

  useEffect(() => {
    if (activeTab !== "history") return undefined;
    const sourceId = metadataString(resource.metadata, "dataConnectionSourceId");
    const syncId = metadataString(resource.metadata, "dataConnectionSyncId");
    if (!sourceId || !syncId) {
      setHistoryRuns([]);
      setHistoryError(null);
      setHistoryLoading(false);
      return undefined;
    }
    let active = true;
    setHistoryLoading(true);
    setHistoryError(null);
    void loadDatasetSyncHistory(resource, sourceId, syncId)
      .then((runs) => { if (active) setHistoryRuns(runs); })
      .catch((error: unknown) => {
        if (!active) return;
        setHistoryRuns([]);
        setHistoryError(error instanceof Error ? error.message : messages.historyLoadFailed);
      })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [activeTab, messages.historyLoadFailed, resource]);

  useEffect(() => {
    if (activeTab !== "compare") return undefined;
    let active = true;
    setComparisonLoading(true);
    setComparisonError(null);
    void loadDatasetComparisonCandidates(resource, table)
      .then((candidates) => { if (active) setComparisonTables(candidates); })
      .catch(() => { if (active) setComparisonError(messages.compareLoadFailed); })
      .finally(() => { if (active) setComparisonLoading(false); });
    return () => { active = false; };
  }, [activeTab, messages.compareLoadFailed, resource, table]);

  return {
    comparisonError,
    comparisonLoading,
    comparisonTables,
    files,
    filesLoading,
    historyError,
    historyLoading,
    historyRuns,
    loading,
    notice,
    previewFile,
    setNotice,
    table
  };
}
