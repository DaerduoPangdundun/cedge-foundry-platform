import type { PipelinePreviewColumn, PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import { selectedRightColumnKeys, suggestedEmbeddingJoinKeys, suggestedJoinKey } from "../domain/pipelineJoinModel";
import type { JoinConfig } from "../core/pipelineTypes";

export type JoinEditorColumnSide = "left" | "right";

export function createJoinEditorController({
  config,
  i18n,
  preview,
  onUpdate
}: {
  config: JoinConfig;
  i18n: I18nApi;
  preview: PipelinePreviewResponse | null;
  onUpdate: (patch: Partial<JoinConfig>) => void;
}) {
  const joinTypeLabel = i18n.t(`pipeline.join.type.${config.joinType}` as MessageKey);
  const joinTypeDescription = i18n.t(`pipeline.join.description.${config.joinType}` as MessageKey);
  const leftColumns = preview?.inputs?.left?.columns ?? [];
  const rightColumns = preview?.inputs?.right?.columns ?? [];
  const leftSelectColumns = leftColumns.length ? leftColumns : [{ key: config.leftKey, label: config.leftKey, type: "unknown" }];
  const rightSelectColumns = rightColumns.length ? rightColumns : [{ key: config.rightKey, label: config.rightKey, type: "unknown" }];
  const selectedRightKeys = selectedRightColumnKeys(leftColumns, rightColumns, config);
  const selectedRightSet = new Set(selectedRightKeys);
  const leftKeySet = new Set(leftColumns.map((column) => column.key));
  const rightPrefix = config.rightPrefix ?? "";
  const conflictingRightKeys = new Set(selectedRightKeys.filter((key) => !rightPrefix && leftKeySet.has(key)));
  const hasConflicts = conflictingRightKeys.size > 0;
  const embeddingSuggestion = suggestedEmbeddingJoinKeys(leftColumns, rightColumns);
  const suggestion = suggestedJoinKey(leftColumns, rightColumns);
  const previewTabs = [
    i18n.t("pipeline.join.preview.leftInput"),
    i18n.t("pipeline.join.preview.rightInput"),
    i18n.t("pipeline.join.preview.joined"),
    i18n.t("pipeline.join.preview.errors")
  ];

  function displayColumn(column: PipelinePreviewColumn, side: JoinEditorColumnSide): PipelinePreviewColumn {
    if (side === "left" || !rightPrefix) return column;
    return { ...column, key: `${rightPrefix}${column.key}`, label: `${rightPrefix}${column.label}` };
  }

  function toggleRightColumn(key: string) {
    const next = selectedRightSet.has(key)
      ? selectedRightKeys.filter((item) => item !== key)
      : [...selectedRightKeys, key];
    onUpdate({ rightSelectedColumnKeys: next });
  }

  function selectAllRight() {
    onUpdate({ rightSelectedColumnKeys: rightColumns.map((column) => column.key) });
  }

  function deselectAllRight() {
    onUpdate({ rightSelectedColumnKeys: [] });
  }

  function deselectConflictingRight() {
    if (!conflictingRightKeys.size) return;
    onUpdate({
      rightSelectedColumnKeys: selectedRightKeys.filter((key) => !conflictingRightKeys.has(key))
    });
  }

  function selectRightKey(rightKey: string) {
    onUpdate({
      rightKey,
      rightSelectedColumnKeys: rightPrefix ? selectedRightKeys : selectedRightKeys.filter((key) => key !== rightKey)
    });
  }

  function applySuggestion() {
    if (!suggestion) return;
    onUpdate({
      leftKey: suggestion,
      rightKey: suggestion,
      rightSelectedColumnKeys: rightPrefix ? selectedRightKeys : selectedRightKeys.filter((key) => key !== suggestion)
    });
  }

  return {
    applySuggestion,
    conflictingRightKeys,
    deselectAllRight,
    deselectConflictingRight,
    displayColumn,
    hasConflicts,
    embeddingSuggestion,
    joinTypeDescription,
    joinTypeLabel,
    leftColumns,
    leftSelectColumns,
    previewTabs,
    rightColumns,
    rightPrefix,
    rightSelectColumns,
    selectAllRight,
    selectedRightKeys,
    selectedRightSet,
    selectRightKey,
    suggestion,
    toggleRightColumn
  };
}
