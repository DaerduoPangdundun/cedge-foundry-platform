import { useEffect, useMemo, useState } from "react";
import type {
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  activePreviewForSource,
  activeSchemaForSource,
  filterSourceFields,
  previewPanelModel,
  previewRequestModel
} from "../../domain/dataConnectionPreviewModel";
import type { Source } from "../../domain/dataConnectionModel";
import {
  loadDataConnectionSourcePreview,
  loadDataConnectionSourceSchema
} from "../services/dataConnectionClient";

export type DataConnectionPreviewLabels = {
  loading: string;
  noRowsLoaded: string;
  previewUnavailable: string;
  translateText: (value: string) => string;
};

export function useDataConnectionPreviewController({
  activeSource,
  currentProjectId,
  labels
}: {
  activeSource: Source | null;
  currentProjectId: string | null;
  labels: DataConnectionPreviewLabels;
}) {
  const [fieldQuery, setFieldQuery] = useState("");
  const [columnLimit, setColumnLimit] = useState(50);
  const [sourceSchema, setSourceSchema] = useState<DataConnectionSourceSchemaResponse | null>(null);
  const [sourcePreview, setSourcePreview] = useState<DataConnectionSourcePreviewResponse | null>(null);
  const [sourceSchemaLoading, setSourceSchemaLoading] = useState(false);
  const [sourceSchemaFailed, setSourceSchemaFailed] = useState(false);
  const [sourcePreviewLoading, setSourcePreviewLoading] = useState(false);
  const [sourcePreviewFailed, setSourcePreviewFailed] = useState(false);
  const activeSourceId = activeSource?.id;
  const activeSchema = activeSchemaForSource(sourceSchema, activeSourceId);
  const activePreview = activePreviewForSource(sourcePreview, activeSourceId);
  const allFields = useMemo(() => activeSchema?.fields ?? [], [activeSchema]);
  const fields = useMemo(() => filterSourceFields(allFields, fieldQuery, columnLimit), [allFields, columnLimit, fieldQuery]);
  const previewRequest = useMemo(() => previewRequestModel(fields, columnLimit), [columnLimit, fields]);
  const previewStatus = !activeSource
    ? "idle"
    : sourceSchemaLoading || sourcePreviewLoading
      ? "loading"
      : sourceSchemaFailed || sourcePreviewFailed
        ? "error"
        : activePreview
          ? "ready"
          : "loading";
  const previewPanel = previewPanelModel({
    preview: activePreview,
    status: previewStatus,
    errorLabel: labels.previewUnavailable,
    loadingLabel: labels.loading,
    noRowsLoadedLabel: labels.noRowsLoaded
  });

  useEffect(() => {
    if (!activeSourceId) {
      setSourceSchema(null);
      setSourcePreview(null);
      setSourceSchemaLoading(false);
      setSourceSchemaFailed(false);
      setSourcePreviewLoading(false);
      setSourcePreviewFailed(false);
      return;
    }
    let cancelled = false;
    setSourceSchemaLoading(true);
    setSourceSchemaFailed(false);
    setSourcePreviewFailed(false);
    setSourcePreview(null);
    loadDataConnectionSourceSchema(activeSourceId, currentProjectId)
      .then((schema) => {
        if (cancelled) return;
        setSourceSchema(schema);
      })
      .catch(() => {
        if (cancelled) return;
        setSourceSchema(null);
        setSourceSchemaFailed(true);
      })
      .finally(() => {
        if (!cancelled) setSourceSchemaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSourceId, currentProjectId]);

  useEffect(() => {
    const fieldNames = previewRequest.fieldNames;
    if (!activeSourceId || !fieldNames.length) {
      setSourcePreview(null);
      setSourcePreviewLoading(false);
      return;
    }
    let cancelled = false;
    setSourcePreviewLoading(true);
    setSourcePreviewFailed(false);
    loadDataConnectionSourcePreview({
      fieldNames,
      limit: previewRequest.limit,
      projectId: currentProjectId,
      sourceId: activeSourceId
    })
      .then((preview) => {
        if (!cancelled) setSourcePreview(preview);
      })
      .catch(() => {
        if (!cancelled) {
          setSourcePreview(null);
          setSourcePreviewFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSourcePreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSourceId, currentProjectId, previewRequest.fieldNamesKey, previewRequest.limit]);

  return {
    activePreview,
    activeSchema,
    allFields,
    columnLimit,
    fieldQuery,
    fields,
    previewPanel,
    previewRequest,
    setColumnLimit,
    setFieldQuery,
    sourceSchemaLoading
  };
}

export type DataConnectionPreviewController = ReturnType<typeof useDataConnectionPreviewController>;
