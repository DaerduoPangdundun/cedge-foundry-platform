import { useEffect, useState } from "react";
import type { ModelStudioDatasetReference } from "#shared";
import type { I18nApi } from "../../../i18n";
import { copyTextToClipboard } from "../shared/modelStudioClipboard";

export function useCreatePipelineDialogController(datasetOptions: ModelStudioDatasetReference[]) {
  const [browseOpen, setBrowseOpen] = useState(false);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(() => datasetOptions[0]?.datasetId ?? null);
  const selectedDataset = datasetOptions.find((dataset) => dataset.datasetId === selectedDatasetId) ?? null;

  useEffect(() => {
    if (!datasetOptions.length) {
      setSelectedDatasetId(null);
      return;
    }
    setSelectedDatasetId((current) =>
      current && datasetOptions.some((dataset) => dataset.datasetId === current)
        ? current
        : datasetOptions[0]?.datasetId ?? null
    );
  }, [datasetOptions]);

  return {
    browseOpen,
    selectedDataset,
    setBrowseOpen,
    setSelectedDatasetId
  };
}

export function useModelStudioFilePickerController({
  datasetOptions,
  i18n,
  locationLabel
}: {
  datasetOptions: ModelStudioDatasetReference[];
  i18n: I18nApi;
  locationLabel: string;
}) {
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(() => datasetOptions[0]?.datasetId ?? null);
  const [loadingStage, setLoadingStage] = useState<"shell" | "browse" | "ready">("shell");
  const [copyStatus, setCopyStatus] = useState<"path" | "rid" | "error" | null>(null);
  const ready = loadingStage === "ready";
  const selectedDataset = datasetOptions.find((dataset) => dataset.datasetId === selectedDatasetId) ?? datasetOptions[0] ?? null;
  const selectedDatasetName = datasetDisplayName(selectedDataset) ?? "";
  const selectedDatasetPath = selectedDataset
    ? selectedDataset.path ?? i18n.t("modelStudio.filePicker.datasetPath", { location: locationLabel, dataset: selectedDatasetName })
    : "";
  const selectedDatasetRid = selectedDataset ? datasetRid(selectedDataset) : "";

  useEffect(() => {
    const browseTimer = window.setTimeout(() => setLoadingStage("browse"), 800);
    const readyTimer = window.setTimeout(() => setLoadingStage("ready"), 1800);
    return () => {
      window.clearTimeout(browseTimer);
      window.clearTimeout(readyTimer);
    };
  }, []);

  useEffect(() => {
    if (!datasetOptions.length) {
      setSelectedDatasetId(null);
      return;
    }
    setSelectedDatasetId((current) =>
      current && datasetOptions.some((dataset) => dataset.datasetId === current)
        ? current
        : datasetOptions[0]?.datasetId ?? null
    );
  }, [datasetOptions]);

  useEffect(() => {
    setCopyStatus(null);
  }, [selectedDatasetId]);

  useEffect(() => {
    if (!copyStatus) return undefined;
    const timeout = window.setTimeout(() => setCopyStatus(null), 1800);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  async function copyDatasetValue(target: "path" | "rid", value: string) {
    setCopyStatus(await copyTextToClipboard(value) ? target : "error");
  }

  return {
    copyDatasetValue,
    copyStatus,
    loadingStage,
    ready,
    selectedDataset,
    selectedDatasetName,
    selectedDatasetPath,
    selectedDatasetRid,
    setSelectedDatasetId
  };
}

export function datasetDisplayName(dataset: ModelStudioDatasetReference | null | undefined): string | null {
  return dataset?.name?.trim() || dataset?.datasetId?.trim() || null;
}

function datasetRid(dataset: ModelStudioDatasetReference): string {
  return dataset.resourceId ?? dataset.sourceId ?? dataset.datasetId;
}
