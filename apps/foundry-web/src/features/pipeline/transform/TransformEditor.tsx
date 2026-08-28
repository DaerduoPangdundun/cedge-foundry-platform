import { Button, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import type {
  PipelineCustomFunctionDefinition,
  PipelineParameterDefinition,
  PipelinePreviewColumn,
  PipelinePreviewResponse,
  PipelineTransformExpressionValue
} from "#shared/pipeline";
import { useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { PipelineNode, PipelineTransformStep } from "../core/pipelineTypes";
import {
  castTypes,
  categoryKeys,
  fileCategoryKeys,
  fileTransformDefinitions,
  transformDefinitions
} from "./pipelineTransformCatalog";
import type { TransformDefinition } from "./pipelineTransformCatalog";
import {
  type AggregateFunction,
  type FilterConditionDraft,
  type TransformDraft
} from "./pipelineTransformDraftModel";
import {
  TransformFilePreviewPanel,
  TransformTablePreviewPanel
} from "./TransformPreviewPanel";
import { TransformDraftCardHost } from "./TransformDraftCardHost";
import {
  TransformCatalogPanel,
} from "./TransformCatalogPanel";
import { TransformEditorToolbar } from "./TransformEditorToolbar";
import { TransformPreviewFooter } from "./TransformPreviewFooter";
import { TransformWorkbench } from "./TransformWorkbench";
import type { PipelineTransformEditorCommit } from "./pipelineTransformEditorTypes";
import { useTransformEditorActionController } from "./useTransformEditorActionController";
import { useTransformEditorDraftController } from "./useTransformEditorDraftController";
import { useTransformEditorSession } from "./useTransformEditorSession";
import { useTransformEditorViewController } from "./useTransformEditorViewController";
import "./PipelineTransformEditor.css";

export type TransformEditorProps = {
  i18n: I18nApi;
  initialTransformKind?: TransformDefinition["id"] | null;
  name: string;
  node: PipelineNode;
  preview: PipelinePreviewResponse | null;
  parameters: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  onClose: () => void;
  onCommit: (commit: PipelineTransformEditorCommit) => void;
  onNameChange: (name: string) => void;
};

export function TransformEditor({
  i18n,
  initialTransformKind,
  name,
  node,
  preview,
  parameters,
  customFunctions = [],
  onClose,
  onCommit,
  onNameChange
}: TransformEditorProps) {
  const [customFunctionId, setCustomFunctionId] = useState<string | null>(null);
  const [customFunctionArguments, setCustomFunctionArguments] = useState<
    Record<string, PipelineTransformExpressionValue>
  >({});
  const [customFunctionOutputColumn, setCustomFunctionOutputColumn] = useState("");
  const {
    appliedSignature,
    applyDraft,
    beginTransform,
    closeDraft,
    draft,
    addConcatenateExpression,
    addFilterCondition,
    expressionHelpId,
    generateSuggestedTransform,
    generationSummary,
    jsonExampleCollapsed,
    previewRecomputing,
    previewTab,
    query,
    searchFocused,
    setAppliedSignature,
    setDraft,
    setExpressionHelpId,
    setGenerationSummary,
    setJsonExampleCollapsed,
    setPreviewRecomputing,
    setPreviewTab,
    setQuery,
    setSearchFocused,
    setSteps,
    setStructValidation,
    removeConcatenateExpression,
    removeDropColumn,
    removeFilterCondition,
    removeAggregateGroupColumn,
    selectAggregateFunction,
    selectAggregateGroupColumn,
    selectDropColumn,
    sortAggregateGroupColumns,
    steps,
    structValidation,
    updateConcatenateExpression,
    updateFilterCondition
  } = useTransformEditorSession(node.id);
  const columns = preview?.columns ?? node.localPreview?.columns ?? [];
  const rows = preview?.rows ?? node.localPreview?.rows ?? [];
  const rowCount = preview?.rowCount ?? node.localPreview?.rowCount ?? rows.length;
  const tableName = preview?.datasetName ?? node.localPreview?.datasetName ?? node.label;
  const fileTransformMode = node.localPreview?.kind === "unstructured" || (!columns.length && Boolean(node.localPreview));
  const fileOutputTableMode = fileTransformMode && steps.some((step) => step.kind === "extractJsonRows" || step.kind === "extractTextFromImage");
  const fileSourceOnlyMode = fileTransformMode && !fileOutputTableMode;
  const activeTransformDefinitions = fileSourceOnlyMode ? fileTransformDefinitions : transformDefinitions;
  const activeCategoryKeys = fileSourceOnlyMode ? fileCategoryKeys : categoryKeys;
  const sourceFilePreview = node.localPreview;
  const selectedCustomFunction = useMemo(
    () => customFunctions.find((definition) => definition.id === customFunctionId) ?? null,
    [customFunctionId, customFunctions]
  );

  const {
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
  } = useTransformEditorViewController({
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
  });
  const {
    activeColumns,
    activeRows,
    committedTransformed,
    currentSignature,
    isDirty,
    transformed
  } = editorPreview;
  const draftActiveColumns = committedTransformed.columns;
  const draftRows = committedTransformed.rows;
  const dismissedInitialTransformKeyRef = useRef("");
  const initialTransformKey = initialTransformKind ? `${node.id}:${initialTransformKind}` : "";

  useEffect(() => {
    if (!initialTransformKind || dismissedInitialTransformKeyRef.current === initialTransformKey || draft || steps.length) return;
    beginTransform({
      activeColumns: draftActiveColumns,
      columns,
      kind: initialTransformKind,
      selectedPreviewColumnKey
    });
  }, [
    beginTransform,
    columns,
    draft,
    draftActiveColumns,
    initialTransformKey,
    initialTransformKind,
    selectedPreviewColumnKey,
    steps.length
  ]);

  function closeActiveDraft() {
    if (initialTransformKey) dismissedInitialTransformKeyRef.current = initialTransformKey;
    closeDraft();
  }

  const {
    applyCurrentDraft,
    generateTransformSuggestion,
    handleApplyAll,
    handleClose,
    openTransform
  } = useTransformEditorActionController({
    activeColumns: draftActiveColumns,
    columns,
    committedTransformed,
    currentSignature,
    draft,
    draftRows,
    i18n,
    isDirty,
    name,
    nodeId: node.id,
    rows,
    parameters,
    customFunctions,
    selectedPreviewColumnKey,
    sourceFilePreview,
    steps,
    tableName,
    applyDraft,
    beginTransform,
    generateSuggestedTransform,
    onClose,
    onCommit,
    setAppliedSignature,
    setPreviewRecomputing
  });
  const {
    filteredStructExpressions,
    filterExpressionColumns,
    generateJsonSchema,
    pasteJsonSample,
    prettifyJsonSample,
    selectJsonInputColumn,
    selectStructExpression,
    sortAggregateGroupsByLabel
  } = useTransformEditorDraftController({
    activeColumns: draftActiveColumns,
    columns: draftActiveColumns,
    draft,
    rows: draftRows,
    setDraft,
    setJsonExampleCollapsed,
    setStructValidation,
    sortAggregateGroupColumns
  });

  function renderWorkbench() {
    return (
      <TransformWorkbench
        activeCategoryKeys={activeCategoryKeys}
        activeColumns={draftActiveColumns}
        draft={draft}
        draftCardHostProps={{
          aggregateProps: {
            activeColumns: draftActiveColumns,
            draft,
            i18n,
            onApply: applyCurrentDraft,
            removeAggregateGroupColumn,
            selectAggregateFunction,
            selectAggregateGroupColumn,
            setDraft,
            sortAggregateGroupsByLabel
          },
          arrayElementProps: {
            activeColumns: draftActiveColumns,
            i18n,
            onApply: applyCurrentDraft,
            setDraft
          },
          arrayElementsToColumnsProps: {
            activeColumns: draftActiveColumns,
            i18n,
            onApply: applyCurrentDraft,
            setDraft
          },
          castTrimProps: {
            activeColumns: draftActiveColumns,
            activeGenerationSummary: draft?.generationSummary || generationSummary,
            closeDraft: closeActiveDraft,
            i18n,
            onApply: applyCurrentDraft,
            setDraft,
            setGenerationSummary
          },
          concatenateProps: {
            activeColumns: draftActiveColumns,
            addConcatenateExpression,
            draft,
            i18n,
            onApply: applyCurrentDraft,
            parameters,
            removeConcatenateExpression,
            setDraft,
            updateConcatenateExpression
          },
          draft,
          dropColumnsProps: {
            activeColumns: draftActiveColumns,
            draft,
            i18n,
            onApply: applyCurrentDraft,
            removeDropColumn,
            selectDropColumn,
            setDraft
          },
          extractJsonRowsProps: {
            draft,
            generateJsonSchema,
            i18n,
            jsonExampleCollapsed,
            onApply: applyCurrentDraft,
            onClose: closeActiveDraft,
            prettifyJsonSample,
            setDraft,
            setJsonExampleCollapsed
          },
          extractTextFromImageProps: {
            activeColumns: draftActiveColumns,
            draft,
            i18n,
            onApply: applyCurrentDraft,
            setDraft
          },
          filterProps: {
            columns: draftActiveColumns,
            customFunctions,
            draft,
            filterExpressionColumns,
            i18n,
            onAddCondition: addFilterCondition,
            onApply: applyCurrentDraft,
            onRemoveCondition: removeFilterCondition,
            setDraft,
            updateFilterCondition
          },
          flattenProps: {
            activeColumns: draftActiveColumns,
            columns: draftActiveColumns,
            draft,
            expressionHelpId,
            filteredStructExpressions,
            generateJsonSchema,
            i18n,
            onApply: applyCurrentDraft,
            onClose: closeActiveDraft,
            pasteJsonSample,
            selectJsonInputColumn,
            selectStructExpression,
            setDraft,
            setExpressionHelpId,
            structValidation
          },
          imageEmbeddingProps: {
            activeColumns: draftActiveColumns,
            draft,
            i18n,
            onApply: applyCurrentDraft,
            setDraft
          },
          ontologyGeoPointProps: {
            activeColumns: draftActiveColumns,
            i18n,
            onApply: applyCurrentDraft,
            setDraft
          },
          splitStringProps: {
            activeColumns: draftActiveColumns,
            i18n,
            onClose: closeActiveDraft,
            onApply: applyCurrentDraft,
            setDraft
          }
        }}
        fileOutputTableMode={fileOutputTableMode}
        fileSourceOnlyMode={fileSourceOnlyMode}
        fileTransformMode={fileTransformMode}
        filteredTransforms={filteredTransforms}
        customFunctions={customFunctions}
        generateTransformSuggestion={generateTransformSuggestion}
        i18n={i18n}
        node={node}
        openTransform={openTransform}
        openCustomFunction={(definition) => {
          setCustomFunctionId(definition.id);
          setCustomFunctionArguments(Object.fromEntries(
            definition.arguments.map((argument) => [
              argument.id,
              defaultCustomFunctionBinding(draftActiveColumns)
            ])
          ));
          setCustomFunctionOutputColumn(definition.name);
        }}
        query={query}
        searchFocused={searchFocused}
        setQuery={setQuery}
        setSearchFocused={setSearchFocused}
        setSelectedPreviewColumnKey={setSelectedPreviewColumnKey}
        steps={steps}
        tableName={tableName}
      />
    );
  }

  function renderCatalog() {
    return (
      <TransformCatalogPanel
        activeCategoryKeys={activeCategoryKeys}
        columns={columns}
        filteredTransforms={filteredTransforms}
        customFunctions={customFunctions}
        i18n={i18n}
        node={node}
        query={query}
        onBeginTransform={openTransform}
        onBeginCustomFunction={(definition) => {
          setCustomFunctionId(definition.id);
          setCustomFunctionArguments(Object.fromEntries(
            definition.arguments.map((argument) => [
              argument.id,
              defaultCustomFunctionBinding(columns)
            ])
          ));
          setCustomFunctionOutputColumn(definition.name);
        }}
        onGenerateSuggestedTransform={generateTransformSuggestion}
        onQueryChange={setQuery}
      />
    );
  }

  function renderFilePreview() {
    return (
      <TransformFilePreviewPanel
        i18n={i18n}
        node={node}
        tableName={tableName}
      />
    );
  }

  function renderPreviewTable() {
    return (
      <TransformTablePreviewPanel
        activeColumns={draftActiveColumns}
        activeRows={activeRows}
        columnMenuKey={previewColumnMenuKey}
        displayColumns={displayColumns}
        i18n={i18n}
        node={node}
        previewProfile={previewProfile}
        previewProfileLoading={previewProfileLoading}
        previewRecomputing={previewRecomputing}
        previewTab={previewTab}
        rowCount={rowCount}
        selectedColumnKey={selectedPreviewColumnKey}
        tableName={tableName}
        onCellTooltipChange={setCellTooltip}
        onCloseColumnMenu={() => setPreviewColumnMenuKey(null)}
        onCloseProfile={() => setPreviewProfileColumnKey(null)}
        onCopyColumnName={copyPreviewColumnName}
        onOpenColumnMenu={openPreviewColumnMenu}
        onOpenProfile={openPreviewColumnProfile}
        onSelectColumn={selectPreviewColumn}
      />
    );
  }

  return (
    <section className="pipeline-transform-editor">
      <Dialog
        isOpen={Boolean(selectedCustomFunction)}
        onClose={() => setCustomFunctionId(null)}
        title={selectedCustomFunction?.name ?? i18n.t("pipeline.customFunctions.title")}
      >
        <DialogBody>
          {selectedCustomFunction?.arguments.map((argument) => (
            <FormGroup key={argument.id} label={`${argument.name} · ${argument.valueType}`}>
              <CustomFunctionArgumentBinding
                binding={customFunctionArguments[argument.id]}
                columnOnly={argument.bindingMode === "column"}
                columns={draftActiveColumns}
                i18n={i18n}
                parameters={parameters}
                onChange={(binding) => setCustomFunctionArguments({
                  ...customFunctionArguments,
                  [argument.id]: binding
                })}
              />
            </FormGroup>
          ))}
          <FormGroup label={i18n.t("pipeline.customFunctions.outputColumn")}>
            <InputGroup
              value={customFunctionOutputColumn}
              onChange={(event) => setCustomFunctionOutputColumn(event.currentTarget.value)}
            />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={<>
            <Button onClick={() => setCustomFunctionId(null)}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={!selectedCustomFunction
                || !customFunctionOutputColumn.trim()
                || selectedCustomFunction.arguments.some((argument) =>
                  !validCustomFunctionBinding(customFunctionArguments[argument.id]))}
              intent="primary"
              onClick={() => {
                if (!selectedCustomFunction) return;
                setSteps((current) => [...current, {
                  id: `custom-function-step-${Date.now()}`,
                  kind: "customFunction",
                  columnKey: "",
                  customFunctionId: selectedCustomFunction.id,
                  customFunctionArguments: Object.fromEntries(
                    selectedCustomFunction.arguments.map((argument) => [
                      argument.id,
                      customFunctionArguments[argument.id]!
                    ])
                  ),
                  outputColumnKey: customFunctionOutputColumn.trim()
                }]);
                setCustomFunctionId(null);
                setQuery("");
                setSearchFocused(false);
              }}
            >
              {i18n.t("pipeline.customFunctions.apply")}
            </Button>
          </>}
        />
      </Dialog>
      <TransformEditorToolbar
        i18n={i18n}
        isDirty={isDirty}
        name={name}
        onApplyAll={handleApplyAll}
        onClose={handleClose}
        onNameChange={onNameChange}
      />

      {steps.length || draft || fileTransformMode ? renderWorkbench() : renderCatalog()}

      <TransformPreviewFooter
        activeColumnCount={activeColumns.length}
        activeRowCount={activeRows.length}
        fileOutputTableMode={fileOutputTableMode}
        fileTransformMode={fileTransformMode}
        i18n={i18n}
        previewTab={previewTab}
        rowCount={rowCount}
        stepCount={steps.length}
        tableName={tableName}
        onPreviewTabChange={setPreviewTab}
      >
        {fileTransformMode && !fileOutputTableMode ? renderFilePreview() : renderPreviewTable()}
      </TransformPreviewFooter>
      {cellTooltip ? (
        <div
          className="pipeline-transform-cell-tooltip"
          style={{ left: cellTooltip.x + 12, top: cellTooltip.y - 34 }}
        >
          {cellTooltip.value}
        </div>
      ) : null}
    </section>
  );
}

function CustomFunctionArgumentBinding({
  binding,
  columnOnly,
  columns,
  i18n,
  parameters,
  onChange
}: {
  binding: PipelineTransformExpressionValue | undefined;
  columnOnly: boolean;
  columns: PipelinePreviewColumn[];
  i18n: I18nApi;
  parameters: PipelineParameterDefinition[];
  onChange: (binding: PipelineTransformExpressionValue) => void;
}) {
  return (
    <div className="pipeline-custom-function-binding">
      {columnOnly ? (
        <span className="pipeline-custom-function-binding-kind">
          {i18n.t("pipeline.customFunctions.binding.column")}
        </span>
      ) : (
        <HTMLSelect
          value={binding?.kind ?? "column"}
          onChange={(event) => {
            const kind = event.currentTarget.value as "column" | "literal" | "parameter";
            onChange(kind === "column"
              ? defaultCustomFunctionBinding(columns)
              : kind === "parameter"
                ? { kind: "parameter", parameterId: parameters[0]?.id ?? "" }
                : { kind: "literal", value: "" });
          }}
        >
          <option value="column">{i18n.t("pipeline.customFunctions.binding.column")}</option>
          <option value="literal">{i18n.t("pipeline.customFunctions.binding.literal")}</option>
          <option value="parameter">{i18n.t("pipeline.customFunctions.binding.parameter")}</option>
        </HTMLSelect>
      )}
      {binding?.kind === "literal" ? (
        <InputGroup
          value={binding.value}
          onChange={(event) => onChange({ kind: "literal", value: event.currentTarget.value })}
        />
      ) : binding?.kind === "parameter" ? (
        <HTMLSelect
          fill
          value={binding.parameterId}
          onChange={(event) => onChange({ kind: "parameter", parameterId: event.currentTarget.value })}
        >
          <option value="">{i18n.t("pipeline.customFunctions.selectParameter")}</option>
          {parameters.map((parameter) => (
            <option key={parameter.id} value={parameter.id}>{parameter.name}</option>
          ))}
        </HTMLSelect>
      ) : (
        <HTMLSelect
          fill
          value={binding?.kind === "column" ? binding.columnKey : ""}
          onChange={(event) => onChange({ kind: "column", columnKey: event.currentTarget.value })}
        >
          <option value="">{i18n.t("pipeline.customFunctions.selectColumn")}</option>
          {columns.map((column) => (
            <option key={column.key} value={column.key}>{column.label}</option>
          ))}
        </HTMLSelect>
      )}
    </div>
  );
}

function defaultCustomFunctionBinding(
  columns: PipelinePreviewColumn[]
): PipelineTransformExpressionValue {
  return columns[0]
    ? { kind: "column", columnKey: columns[0].key }
    : { kind: "literal", value: "" };
}

function validCustomFunctionBinding(value: PipelineTransformExpressionValue | undefined): boolean {
  if (!value) return false;
  if (value.kind === "column") return Boolean(value.columnKey);
  if (value.kind === "parameter") return Boolean(value.parameterId);
  return value.kind === "literal";
}
