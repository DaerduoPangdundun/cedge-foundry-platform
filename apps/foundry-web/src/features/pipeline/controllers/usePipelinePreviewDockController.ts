import { useEffect, useMemo, useState } from "react";
import type { PipelinePreviewColumn, PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  buildPipelinePreviewDockModel,
  type PreviewFilter,
  type PreviewSort
} from "../preview/pipelinePreviewDockModel";
import type { PipelineNode, PreviewTab, Source } from "../core/pipelineTypes";
import {
  readPipelinePreviewRowCountPreference,
  writePipelinePreviewRowCountPreference
} from "../preview/pipelinePreviewRowCountPreference";

export function usePipelinePreviewDockController({
  activeNode,
  graphNodes,
  i18n,
  preview,
  previewTab,
  sources
}: {
  activeNode: PipelineNode | null;
  graphNodes: PipelineNode[];
  i18n: I18nApi;
  preview: PipelinePreviewResponse | null;
  previewTab: PreviewTab;
  sources: Source[];
}) {
  const [profileColumnKey, setProfileColumnKey] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [selectedProfileValues, setSelectedProfileValues] = useState<string[]>([]);
  const [filters, setFilters] = useState<PreviewFilter[]>([]);
  const [sort, setSort] = useState<PreviewSort | null>(null);
  const [columnMenuKey, setColumnMenuKey] = useState<string | null>(null);
  const [calculateRowCount, setCalculateRowCount] = useState(
    readPipelinePreviewRowCountPreference
  );

  const previewModel = useMemo(() => buildPipelinePreviewDockModel({
    activeNode,
    calculateRowCount,
    filters,
    graphNodes,
    i18n,
    preview,
    previewTab,
    profileColumnKey,
    sort,
    sources
  }), [activeNode, calculateRowCount, filters, graphNodes, i18n, preview, previewTab, profileColumnKey, sort, sources]);
  const { tableColumns } = previewModel;

  useEffect(() => {
    setProfileColumnKey(null);
    setSelectedProfileValues([]);
    setFilters([]);
    setSort(null);
    setColumnMenuKey(null);
  }, [activeNode?.id, preview?.generatedAt]);

  useEffect(() => {
    if (!profileColumnKey) {
      setProfileLoading(false);
      return undefined;
    }
    setProfileLoading(true);
    const timer = window.setTimeout(() => setProfileLoading(false), 280);
    return () => window.clearTimeout(timer);
  }, [filters, profileColumnKey]);

  function openColumnProfile(columnKey: string) {
    setProfileColumnKey(columnKey);
    setSelectedProfileValues([]);
    setColumnMenuKey(null);
  }

  function toggleProfileValue(value: string) {
    setSelectedProfileValues((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]);
  }

  function applyKeepValues() {
    if (!profileColumnKey || !selectedProfileValues.length) return;
    setFilters((current) => [
      ...current.filter((filter) => filter.columnKey !== profileColumnKey),
      { columnKey: profileColumnKey, mode: "include", values: selectedProfileValues }
    ]);
    setSelectedProfileValues([]);
  }

  function applyRemoveValues() {
    if (!profileColumnKey || !selectedProfileValues.length) return;
    setFilters((current) => [
      ...current.filter((filter) => filter.columnKey !== profileColumnKey),
      { columnKey: profileColumnKey, mode: "exclude", values: selectedProfileValues }
    ]);
    setSelectedProfileValues([]);
  }

  function clearFilter(columnKey: string) {
    setFilters((current) => current.filter((filter) => filter.columnKey !== columnKey));
  }

  function applySort(columnKey: string, direction: PreviewSort["direction"]) {
    setSort({ columnKey, direction });
    setColumnMenuKey(null);
  }

  function clearSort() {
    setSort(null);
  }

  function closeProfile() {
    setProfileColumnKey(null);
    setSelectedProfileValues([]);
  }

  function filterLabel(filter: PreviewFilter): string {
    const column = tableColumns.find((item) => item.key === filter.columnKey);
    const label = column?.label ?? filter.columnKey;
    const operator = filter.mode === "include" ? ":" : "!=";
    return filter.values.length === 1
      ? `${label} ${operator} ${filter.values[0]}`
      : `${label} ${operator} ${filter.values[0]}...`;
  }

  function sortLabel(): string {
    if (!sort) return "";
    const column = tableColumns.find((item) => item.key === sort.columnKey);
    return column?.label ?? sort.columnKey;
  }

  function copyColumnName(column: PipelinePreviewColumn) {
    void navigator.clipboard?.writeText(column.label).catch(() => undefined);
    setColumnMenuKey(null);
  }

  function toggleColumnMenu(columnKey: string) {
    setColumnMenuKey((current) => current === columnKey ? null : columnKey);
  }

  function closeColumnMenu() {
    setColumnMenuKey(null);
  }

  function updateCalculateRowCount(enabled: boolean) {
    setCalculateRowCount(enabled);
    writePipelinePreviewRowCountPreference(enabled);
  }

  return {
    applyKeepValues,
    applyRemoveValues,
    applySort,
    clearFilter,
    clearSort,
    closeColumnMenu,
    closeProfile,
    calculateRowCount,
    columnMenuKey,
    copyColumnName,
    filterLabel,
    filters,
    openColumnProfile,
    previewModel,
    profileColumnKey,
    profileLoading,
    selectedProfileValues,
    sort,
    sortLabel,
    toggleColumnMenu,
    toggleProfileValue,
    updateCalculateRowCount
  };
}
