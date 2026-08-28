import { useEffect, useMemo, useState } from "react";
import type { PipelineCustomFunctionDefinition, PipelineParameterDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { buildPipelinePreviewProfileModel } from "../preview/pipelinePreviewProfileModel";
import type { PipelineNode, PipelineTransformStep } from "../core/pipelineTypes";
import {
  buildPipelineTransformEditorPreviewModel,
  type TransformPreviewTab
} from "./pipelineTransformEditorPreviewModel";
import type { TransformDefinition } from "./pipelineTransformCatalog";
import type { TransformDraft } from "./pipelineTransformDraftModel";

export function useTransformEditorViewController({
  activeTransformDefinitions,
  appliedSignature,
  columns,
  draft,
  i18n,
  name,
  node,
  previewTab,
  query,
  rows,
  steps,
  parameters,
  customFunctions
}: {
  activeTransformDefinitions: TransformDefinition[];
  appliedSignature: string;
  columns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  name: string;
  node: PipelineNode;
  previewTab: TransformPreviewTab;
  query: string;
  rows: string[][];
  steps: PipelineTransformStep[];
  parameters: PipelineParameterDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
}) {
  const [selectedPreviewColumnKey, setSelectedPreviewColumnKey] = useState("");
  const [previewColumnMenuKey, setPreviewColumnMenuKey] = useState<string | null>(null);
  const [previewProfileColumnKey, setPreviewProfileColumnKey] = useState<string | null>(null);
  const [previewProfileLoading, setPreviewProfileLoading] = useState(false);
  const [cellTooltip, setCellTooltip] = useState<{ value: string; x: number; y: number } | null>(null);

  useEffect(() => {
    setSelectedPreviewColumnKey("");
    setPreviewColumnMenuKey(null);
    setPreviewProfileColumnKey(null);
    setPreviewProfileLoading(false);
    setCellTooltip(null);
  }, [node.id]);

  const filteredTransforms = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return activeTransformDefinitions;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return activeTransformDefinitions.filter((definition) => {
      const label = i18n.t(definition.labelKey).toLowerCase();
      return label.includes(trimmed)
        || definition.keywords.some((keyword) => keyword.includes(trimmed))
        || tokens.every((token) => label.includes(token) || definition.keywords.some((keyword) => keyword.includes(token)));
    });
  }, [activeTransformDefinitions, i18n, query]);

  const editorPreview = useMemo(() =>
    buildPipelineTransformEditorPreviewModel({
      appliedSignature,
      columns,
      draft,
      name,
      previewTab,
      rows,
      steps,
      parameters,
      customFunctions
    }), [appliedSignature, columns, customFunctions, draft, name, parameters, previewTab, rows, steps]);
  const { activeColumns, activeRows } = editorPreview;

  const displayColumns = useMemo(() => {
    if (activeColumns.length) return activeColumns;
    return [{
      key: "empty",
      label: i18n.t("pipeline.transform.noColumns"),
      type: "unknown"
    }] satisfies PipelinePreviewColumn[];
  }, [activeColumns, i18n]);

  const previewProfile = useMemo(() =>
    buildPipelinePreviewProfileModel({
      columns: activeColumns,
      rows: activeRows,
      columnKey: previewProfileColumnKey
    }), [activeColumns, activeRows, previewProfileColumnKey]);

  useEffect(() => {
    if (!previewProfileColumnKey) {
      setPreviewProfileLoading(false);
      return undefined;
    }
    setPreviewProfileLoading(true);
    const timer = window.setTimeout(() => setPreviewProfileLoading(false), 280);
    return () => window.clearTimeout(timer);
  }, [activeRows, previewProfileColumnKey]);

  useEffect(() => {
    if (selectedPreviewColumnKey && !activeColumns.some((column) => column.key === selectedPreviewColumnKey)) {
      setSelectedPreviewColumnKey("");
    }
    if (previewColumnMenuKey && !activeColumns.some((column) => column.key === previewColumnMenuKey)) {
      setPreviewColumnMenuKey(null);
    }
    if (previewProfileColumnKey && !activeColumns.some((column) => column.key === previewProfileColumnKey)) {
      setPreviewProfileColumnKey(null);
    }
  }, [activeColumns, previewColumnMenuKey, previewProfileColumnKey, selectedPreviewColumnKey]);

  function openPreviewColumnProfile(columnKey: string) {
    setSelectedPreviewColumnKey(columnKey);
    setPreviewProfileColumnKey(columnKey);
    setPreviewColumnMenuKey(null);
  }

  function copyPreviewColumnName(column: PipelinePreviewColumn) {
    void navigator.clipboard?.writeText(column.label).catch(() => undefined);
    setPreviewColumnMenuKey(null);
  }

  function openPreviewColumnMenu(columnKey: string) {
    setSelectedPreviewColumnKey(columnKey);
    setPreviewColumnMenuKey((current) => current === columnKey ? null : columnKey);
  }

  function selectPreviewColumn(columnKey: string) {
    setSelectedPreviewColumnKey(columnKey);
    setPreviewProfileColumnKey(null);
  }

  return {
    cellTooltip,
    copyPreviewColumnName,
    displayColumns,
    editorPreview,
    filteredTransforms,
    openPreviewColumnMenu,
    openPreviewColumnProfile,
    previewColumnMenuKey,
    previewProfile,
    previewProfileLoading,
    selectPreviewColumn,
    selectedPreviewColumnKey,
    setCellTooltip,
    setPreviewColumnMenuKey,
    setPreviewProfileColumnKey,
    setSelectedPreviewColumnKey
  };
}
