import { useCallback, useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, PlatformProjectResourceRecord, SectionId, Selection } from "../../../shared/types";
import {
  contourAnalysisResources,
  contourAnalysisSelectionId,
  contourDatasetResources,
  contourSourceDatasetForAnalysis
} from "../ContourAnalysisModel";
import { notionalContourDemoUploadResources } from "../ContourAnalysisWorkspaceFixtures";
import { metadataString } from "../AnalysisViewModel";
import { loadAnalysisProjectResource } from "../services/analysisService";
import { useAnalysisProjectResources } from "./useAnalysisProjectResources";

export function useContourAnalysisHomeController({
  i18n,
  projectContext,
  onNavigate,
  onSelect
}: {
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [datasetPickerOpen, setDatasetPickerOpen] = useState(false);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const handleResourceLoadError = useCallback(() => {
    setNotice(i18n.t("contourHome.datasetLoadFailed"));
  }, [i18n]);
  const { loading, refreshResources, resources } = useAnalysisProjectResources({
    projectId: projectContext?.id,
    onError: handleResourceLoadError
  });
  const demoResources = useMemo(() => notionalContourDemoUploadResources(
    projectContext?.id,
    projectContext?.name ?? undefined
  ), [projectContext?.id, projectContext?.name]);
  const effectiveResources = useMemo(() => {
    return contourDatasetResources(resources, 1).length ? resources : demoResources;
  }, [demoResources, resources]);
  const datasets = useMemo(() => contourDatasetResources(effectiveResources, 6), [effectiveResources]);
  const savedAnalyses = useMemo(() => contourAnalysisResources(resources, 6), [resources]);
  const selectedDataset = datasets.find((resource) => resource.resourceId === selectedDatasetId) ?? datasets[0] ?? null;

  useEffect(() => {
    if (!projectContext?.id) setNotice(null);
  }, [projectContext?.id]);

  const closeDatasetPicker = useCallback(() => {
    setDatasetPickerOpen(false);
  }, []);

  const startAnalysis = useCallback((resource: (typeof datasets)[number]) => {
    onSelect({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: {
        resource,
        requestedAt: new Date().toISOString(),
        source: "contour-home"
      }
    });
    onNavigate("analysis");
  }, [onNavigate, onSelect]);

  const startSavedAnalysis = useCallback(async (analysisResource: (typeof savedAnalyses)[number]) => {
    const dataset = contourSourceDatasetForAnalysis(effectiveResources, analysisResource, projectContext?.id)
      ?? await loadSourceDatasetResource({
        analysisResource,
        projectId: projectContext?.id,
        resources: effectiveResources
      });
    if (!dataset) {
      setNotice(i18n.t("contourHome.missingDataset"));
      return;
    }
    onSelect({
      type: "contourAnalysisDataset",
      id: contourAnalysisSelectionId(dataset, analysisResource),
      payload: {
        resource: dataset,
        analysisResource,
        requestedAt: metadataString(analysisResource.metadata, "requestedAt") ?? analysisResource.createdAt,
        source: "contour-home-saved-analysis"
      }
    });
    onNavigate("analysis");
  }, [effectiveResources, i18n, onNavigate, onSelect, projectContext?.id]);

  const startNewAnalysis = useCallback(() => {
    if (datasets.length) {
      setSelectedDatasetId((current) => (
        current && datasets.some((resource) => resource.resourceId === current)
          ? current
          : datasets[0]?.resourceId ?? null
      ));
      setDatasetPickerOpen(true);
      return;
    }
    onNavigate("files");
  }, [datasets, onNavigate]);

  const confirmDatasetSelection = useCallback(() => {
    if (!selectedDataset) return;
    setDatasetPickerOpen(false);
    startAnalysis(selectedDataset);
  }, [selectedDataset, startAnalysis]);

  return {
    closeDatasetPicker,
    confirmDatasetSelection,
    datasetPickerOpen,
    datasets,
    loading,
    notice,
    refreshResources,
    savedAnalyses,
    selectedDataset,
    setDatasetPickerOpen,
    setSelectedDatasetId,
    startAnalysis,
    startNewAnalysis,
    startSavedAnalysis
  };
}

async function loadSourceDatasetResource({
  analysisResource,
  projectId,
  resources
}: {
  analysisResource: PlatformProjectResourceRecord;
  projectId?: string;
  resources: readonly PlatformProjectResourceRecord[];
}) {
  const sourceDatasetResourceId = metadataString(analysisResource.metadata, "sourceDatasetResourceId");
  const sourceDatasetProjectId = metadataString(analysisResource.metadata, "sourceDatasetProjectId") ?? projectId;
  if (!sourceDatasetResourceId || !sourceDatasetProjectId) return null;
  if (projectId && sourceDatasetProjectId !== projectId) return null;
  const existing = resources.find((resource) =>
    resource.projectId === sourceDatasetProjectId &&
    resource.resourceId === sourceDatasetResourceId &&
    resource.resourceType === "upload-files" &&
    resource.status !== "archived"
  );
  if (existing) return existing;
  try {
    const response = await loadAnalysisProjectResource(sourceDatasetProjectId, sourceDatasetResourceId);
    return response.resource.resourceType === "upload-files" && response.resource.status !== "archived"
      ? response.resource
      : null;
  } catch {
    return null;
  }
}
