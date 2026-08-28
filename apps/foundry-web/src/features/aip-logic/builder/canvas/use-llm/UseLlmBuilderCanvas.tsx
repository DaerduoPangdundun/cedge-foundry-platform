import { Button, FormGroup, HTMLSelect, Icon, NumericInput, Tag } from "@blueprintjs/core";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import { FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID } from "../../../AipLogicModel";
import type { LogicDraftBuilderConfig } from "../../logic-models";
import { valueTypeLabel } from "../../logic-run-utils";
import { ControlFlowBlocks } from "../control-flow/ControlFlowBlocks";
import type { LogicBuilderAddBlockKind } from "../control-flow/control-flow-shared";
import {
  BlockToolButtonRow,
  FormattedSearchOutputBlock,
  LogicBlockRemovedPlaceholder,
  SemanticSearchBlock,
  SemanticSearchInputCard,
  useLogicBlockTools
} from "../semantic-search/SemanticSearchBlocks";
import { buildUseLlmSummary, logicBlockStateClassName } from "../shared/BlockToolModel";
import { LogicBuilderAddBlockToolbar } from "../shared/CanvasControls";
import type { LogicInputPatch } from "../shared/InputInterfaceCard";
import {
  LlmSelectRow,
  LlmTypePickerRow,
  UseLlmOutputCard,
  defaultPromptVariablePropertyIdsForInput,
  formatOutputTypeSummary,
  promptVariablePropertiesForInput,
  resolveLogicOutputTypeMenuItem,
  richPromptLinesFromVariables,
  taskPromptTextareaRows,
  type PromptVariableOption
} from "./UseLlmConfiguration";

export function UseLlmBuilderCanvas({
  blocks,
  actionTypes,
  blockName,
  canPasteBlock,
  config,
  debuggerOpen,
  inputs,
  functionDefinitions = [],
  outputs,
  modelOptions,
  ontology,
  onAddSemanticSearch,
  onAddUseLlm,
  onAddControlFlowBlock,
  onAddFunction,
  onAddAction,
  onAddInput,
  onConfigChange,
  onCopyBlock,
  onPasteBlock,
  onRemoveInput,
  onReorderInput,
  onUpdateInput,
  onUpdateBlockLabel,
  onUpdateBlockCondition,
  onUpdateBlockConfiguration = () => undefined,
  onUpdateBlockInputRefs,
  onUpdateBlockLoopConfiguration,
  onUpdateActionInputBinding,
  onBlockNameChange,
  onOpenAipControl,
  onRunPreview
}: {
  blocks: LogicBlockDefinition[];
  actionTypes: ActionType[];
  blockName: string;
  canPasteBlock: boolean;
  config: LogicDraftBuilderConfig;
  debuggerOpen: boolean;
  inputs: LogicParameterDefinition[];
  functionDefinitions?: LogicFunctionDefinition[];
  outputs: LogicParameterDefinition[];
  modelOptions: string[];
  ontology?: OntologyRegistryResponse | null;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddInput: () => void;
  onConfigChange: (patch: Partial<LogicDraftBuilderConfig>) => void;
  onCopyBlock: (blockId: string) => void;
  onPasteBlock: (placement?: LogicActionBlockPlacement) => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
  onUpdateBlockLabel: (blockId: string, label: string) => void;
  onUpdateBlockCondition: (blockId: string, condition: string) => void;
  onUpdateBlockConfiguration?: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateBlockInputRefs: (blockId: string, inputRefs: string[]) => void;
  onUpdateBlockLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
  onBlockNameChange: (label: string) => void;
  onOpenAipControl: () => void;
  onRunPreview: () => void;
}) {
  const i18n = useI18n();
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const titleEditCancelledRef = useRef(false);
  const taskPromptRef = useRef<HTMLTextAreaElement | null>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(blockName);
  const [variableMenu, setVariableMenu] = useState<{ activeIndex: number; query: string; slashIndex: number } | null>(null);
  const [selectedVariablePropertyIds, setSelectedVariablePropertyIds] = useState<string[]>([]);
  const blockLabel = (titleEditing ? titleDraft : blockName).trim() || i18n.t("logic.useLlm");
  const useLlmBlockId = blocks.find((block) => block.kind === "use_llm" || block.id === "use-llm")?.id;
  const useLlmBlockIndex = blocks.findIndex((block) => block.id === useLlmBlockId);
  const semanticSearchBlock = blocks.find((block) => block.id === "semantic-search");
  const formattedSearchBlock = blocks.find((block) => block.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID);
  const actionToolBlocks = blocks.filter((block) => block.kind === "apply_action" && !block.parentBlockId);
  const hasOntologyEdits = actionToolBlocks.length > 0;
  const downstreamBlocks = blocks.filter((block) =>
    block.id !== "semantic-search" &&
    block.id !== FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID
  );
  const systemPromptPreview = config.systemPrompt.trim() || i18n.t("logic.noValueSet");
  const variableOptions = useMemo(() => {
    const priorBlocks = useLlmBlockIndex > 0 ? blocks.slice(0, useLlmBlockIndex) : blocks;
    const priorBlockOptions = priorBlocks
      .filter((block) => block.outputKey)
      .map((block) => ({
        id: block.outputKey as string,
        label: logicDisplayText(block.label, i18n, block.outputKey as string),
        defaultPropertyIds: [],
        properties: []
      }));
    const inputOptions = inputs.map((input) => ({
      id: input.id,
      label: logicDisplayText(input.label, i18n, input.id),
      defaultPropertyIds: defaultPromptVariablePropertyIdsForInput(input, ontology),
      properties: promptVariablePropertiesForInput(input, ontology, i18n)
    }));
    const priorOutputIds = new Set(priorBlocks.map((block) => block.outputKey).filter((outputKey): outputKey is string => Boolean(outputKey)));
    const outputOptions: PromptVariableOption[] = [];
    for (const output of outputs) {
      if (!priorOutputIds.has(output.id)) continue;
      outputOptions.push({
        id: output.id,
        label: logicDisplayText(output.label, i18n, output.id),
        defaultPropertyIds: [],
        properties: []
      });
    }
    const options = [...priorBlockOptions, ...inputOptions, ...outputOptions];
    const seen = new Set<string>();
    return options.filter((option) => {
      const label = option.label.trim();
      if (!label || seen.has(option.id)) return false;
      seen.add(option.id);
      return true;
    });
  }, [blocks, i18n, inputs, ontology, outputs, useLlmBlockIndex]);
  const filteredVariables = useMemo(() => {
    if (!variableMenu) return variableOptions;
    const normalizedQuery = variableMenu.query.trim().toLowerCase();
    if (!normalizedQuery) return variableOptions;
    return variableOptions.filter((input) =>
      input.id.toLowerCase().includes(normalizedQuery) ||
      input.label.toLowerCase().includes(normalizedQuery)
    );
  }, [variableMenu, variableOptions]);
  const activeVariable = variableMenu
    ? filteredVariables[Math.min(variableMenu.activeIndex, Math.max(0, filteredVariables.length - 1))] ?? null
    : null;
  const taskPromptFilled = Boolean(config.taskPrompt.trim());
  const taskPromptRows = taskPromptTextareaRows(config.taskPrompt);
  const richTaskPromptLines = richPromptLinesFromVariables(config.taskPrompt, variableOptions);
  const outputTypeMenuItem = resolveLogicOutputTypeMenuItem(config.outputType, config.outputTypeMenuItemId);
  const outputTypeLabel = outputTypeMenuItem
    ? formatOutputTypeSummary(outputTypeMenuItem, config.outputType, config.outputStructFields ?? [], i18n)
    : valueTypeLabel(config.outputType, i18n);
  const outputTypeIcon = outputTypeMenuItem?.icon ?? "citation";
  const blockTools = useLogicBlockTools(
    buildUseLlmSummary(config, blockLabel, i18n.t, systemPromptPreview),
    {
      onCopy: useLlmBlockId ? () => onCopyBlock(useLlmBlockId) : undefined,
      onRun: onRunPreview
    }
  );
  const blockStateClassName = logicBlockStateClassName(blockTools.state);
  const llmControlsDisabled = blockTools.state.disabled;
  const titleEditable = !llmControlsDisabled && !debuggerOpen;

  useEffect(() => {
    if (!titleEditing) setTitleDraft(blockName);
  }, [blockName, titleEditing]);

  useEffect(() => {
    if (!activeVariable?.properties.length || !activeVariable.defaultPropertyIds.length) return;
    const variablePrefix = `${activeVariable.id}:`;
    setSelectedVariablePropertyIds((current) => {
      if (current.some((item) => item.startsWith(variablePrefix))) return current;
      const defaults = activeVariable.defaultPropertyIds
        .filter((propertyId) => activeVariable.properties.some((property) => property.id === propertyId))
        .map((propertyId) => `${activeVariable.id}:${propertyId}`);
      return defaults.length ? [...current, ...defaults] : current;
    });
  }, [activeVariable]);

  useEffect(() => {
    if (!titleEditing) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [titleEditing]);

  function startTitleEdit() {
    if (!titleEditable) return;
    titleEditCancelledRef.current = false;
    setTitleDraft(blockName);
    setTitleEditing(true);
  }

  function commitTitleEdit() {
    if (titleEditCancelledRef.current) {
      titleEditCancelledRef.current = false;
      return;
    }
    const nextLabel = titleDraft.trim();
    onBlockNameChange(nextLabel);
    setTitleDraft(nextLabel);
    setTitleEditing(false);
  }

  function cancelTitleEdit() {
    titleEditCancelledRef.current = true;
    setTitleDraft(blockName);
    setTitleEditing(false);
  }

  function handleTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      commitTitleEdit();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancelTitleEdit();
    }
  }

  function syncVariableMenu(value: string, cursorIndex: number | null) {
    if (cursorIndex === null || llmControlsDisabled) {
      setVariableMenu(null);
      return;
    }
    const beforeCursor = value.slice(0, cursorIndex);
    const slashIndex = beforeCursor.lastIndexOf("/");
    if (slashIndex === -1) {
      setVariableMenu(null);
      return;
    }
    const query = beforeCursor.slice(slashIndex + 1);
    if (/\s/.test(query)) {
      setVariableMenu(null);
      return;
    }
    setVariableMenu((current) => ({
      activeIndex: current && current.slashIndex === slashIndex ? current.activeIndex : 0,
      query,
      slashIndex
    }));
  }

  function updateTaskPrompt(value: string, cursorIndex: number | null) {
    onConfigChange({ taskPrompt: value });
    syncVariableMenu(value, cursorIndex);
  }

  function insertTaskVariable(variableName: string) {
    const textarea = taskPromptRef.current;
    const cursorIndex = textarea?.selectionStart ?? config.taskPrompt.length;
    const slashIndex = variableMenu?.slashIndex ?? config.taskPrompt.lastIndexOf("/", cursorIndex);
    const insertStart = slashIndex >= 0 ? slashIndex : cursorIndex;
    const nextValue = `${config.taskPrompt.slice(0, insertStart)}${variableName}${config.taskPrompt.slice(cursorIndex)}`;
    const nextCursor = insertStart + variableName.length;
    onConfigChange({ taskPrompt: nextValue });
    setVariableMenu(null);
    window.setTimeout(() => {
      textarea?.focus();
      textarea?.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  }

  function insertSelectedVariableProperties(variable: PromptVariableOption) {
    const selectedProperties = variable.properties.filter((property) =>
      selectedVariablePropertyIds.includes(`${variable.id}:${property.id}`)
    );
    if (!selectedProperties.length) return;
    const propertyLines = selectedProperties
      .map((property) => `${property.label}: ${variable.label}.${property.label}`)
      .join("\n");
    const textarea = taskPromptRef.current;
    const cursorIndex = textarea?.selectionStart ?? config.taskPrompt.length;
    const slashIndex = variableMenu?.slashIndex ?? config.taskPrompt.lastIndexOf("/", cursorIndex);
    const insertStart = slashIndex >= 0 ? slashIndex : cursorIndex;
    const before = config.taskPrompt.slice(0, insertStart).replace(/[ \t]+$/, "");
    const after = config.taskPrompt.slice(cursorIndex).replace(/^[ \t]+/, "");
    const separator = before && !before.endsWith("\n") ? "\n" : "";
    const suffix = after && !after.startsWith("\n") ? "\n" : "";
    const nextValue = `${before}${separator}${propertyLines}${suffix}${after}`;
    const nextCursor = `${before}${separator}${propertyLines}`.length;
    onConfigChange({ taskPrompt: nextValue });
    setVariableMenu(null);
    window.setTimeout(() => {
      textarea?.focus();
      textarea?.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  }

  function handleTaskPromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!variableMenu) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setVariableMenu(null);
      return;
    }
    if (!filteredVariables.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setVariableMenu((current) => current ? {
        ...current,
        activeIndex: (current.activeIndex + 1) % filteredVariables.length
      } : current);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setVariableMenu((current) => current ? {
        ...current,
        activeIndex: (current.activeIndex - 1 + filteredVariables.length) % filteredVariables.length
      } : current);
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      insertTaskVariable(filteredVariables[Math.min(variableMenu.activeIndex, filteredVariables.length - 1)].label);
    }
  }

  return (
    <div className="logic-builder-configured-flow-content">
      <SemanticSearchInputCard
        inputs={inputs}
        ontology={ontology}
        onAddInput={onAddInput}
        onRemoveInput={onRemoveInput}
        onReorderInput={onReorderInput}
        onUpdateInput={onUpdateInput}
      />
      {!semanticSearchBlock ? null : (
        <SemanticSearchBlock
          blockLabel={logicDisplayText(semanticSearchBlock.label, i18n, i18n.t("logic.semanticSearch"))}
          configured
          inputs={inputs}
          ontology={ontology}
          semanticSearch={semanticSearchBlock.semanticSearch}
          onBlockLabelChange={(label) => onUpdateBlockLabel(semanticSearchBlock.id, label)}
          onConfigurationChange={(semanticSearch) => onUpdateBlockConfiguration(semanticSearchBlock.id, { semanticSearch })}
          onCopyBlock={() => onCopyBlock(semanticSearchBlock.id)}
        />
      )}
      {!formattedSearchBlock ? null : (
        <FormattedSearchOutputBlock
          blockLabel={logicDisplayText(formattedSearchBlock.label, i18n, i18n.t("logic.findRelevantPartsFormatted"))}
          onBlockLabelChange={(label) => onUpdateBlockLabel(formattedSearchBlock.id, label)}
          onCopyBlock={() => onCopyBlock(formattedSearchBlock.id)}
        />
      )}
      {blockTools.state.removed ? (
        <LogicBlockRemovedPlaceholder blockLabel={blockLabel} onRestore={blockTools.restore} />
      ) : (
        <article className={["logic-builder-llm-block", blockStateClassName].filter(Boolean).join(" ")}>
          <span className="logic-builder-block-description">{i18n.t("logic.addDescription")}</span>
          <span className="logic-builder-block-handle" aria-hidden="true">
            ::
          </span>
          <header>
            <div className="logic-builder-semantic-title">
              <Icon icon={"data-lineage" as never} />
              {titleEditing ? (
                <input
                  ref={titleInputRef}
                  aria-label={i18n.t("logic.useLlmBlockName")}
                  className="logic-builder-llm-title-input"
                  disabled={!titleEditable}
                  placeholder={i18n.t("logic.useLlm")}
                  value={titleDraft}
                  onBlur={commitTitleEdit}
                  onChange={(event) => setTitleDraft(event.currentTarget.value)}
                  onKeyDown={handleTitleKeyDown}
                  onMouseDown={(event) => event.stopPropagation()}
                />
              ) : (
                <button
                  aria-label={i18n.t("logic.useLlmBlockName")}
                  className="logic-builder-llm-title-display"
                  disabled={!titleEditable}
                  title={blockLabel}
                  type="button"
                  onClick={startTitleEdit}
                  onMouseDown={(event) => event.stopPropagation()}
                >
                  {blockLabel}
                </button>
              )}
              <Tag minimal>
                <Icon icon={outputTypeIcon as never} /> {outputTypeLabel}
              </Tag>
              {hasOntologyEdits ? (
                <Tag minimal>{i18n.t("logic.ontologyEdits")}</Tag>
              ) : null}
            </div>
            <Tag className="logic-builder-output-badge" minimal>
              {i18n.t("logic.output")}
            </Tag>
            <BlockToolButtonRow blockLabel={blockLabel} includeCollapse noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
          </header>
          {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}

          <div className="logic-builder-llm-body">
            <section className="logic-builder-llm-section">
              <div className="logic-builder-llm-label-row">
                <strong>{i18n.t("logic.systemPrompt")}</strong>
                <Button disabled={llmControlsDisabled} icon="help" minimal small>{i18n.t("logic.showHelp")}</Button>
              </div>
              <textarea
                className={config.systemPrompt.trim() ? "is-filled" : undefined}
                disabled={llmControlsDisabled}
                placeholder={i18n.t("logic.systemPromptPlaceholder")}
                readOnly={debuggerOpen}
                value={config.systemPrompt}
                onChange={(event) => onConfigChange({ systemPrompt: event.currentTarget.value })}
              />
            </section>

            <section className="logic-builder-llm-section">
              <div className="logic-builder-llm-label-row">
                <strong>{i18n.t("logic.tools")}</strong>
                <Button
                  disabled={llmControlsDisabled}
                  icon={config.evidenceToolEnabled ? "cross" : "plus"}
                  outlined={!config.evidenceToolEnabled}
                  small
                  onClick={() => onConfigChange({ evidenceToolEnabled: !config.evidenceToolEnabled })}
                >
                  {config.evidenceToolEnabled ? i18n.t("logic.clear") : i18n.t("logic.addTool")}
                </Button>
              </div>
              {config.evidenceToolEnabled ? (
                <div className="logic-builder-llm-tool-card">
                  <Icon icon="search" />
                  <div>
                    <strong>search.evidence</strong>
                    <small>{i18n.t("logic.toolsDescription")}</small>
                  </div>
                  <Tag minimal>{i18n.t("logic.object")}</Tag>
                </div>
              ) : null}
              {actionToolBlocks.map((actionBlock) => {
                const action = actionTypes.find((item) => item.id === actionBlock.actionTypeId) ?? null;
                return (
                  <div className="logic-builder-llm-tool-card is-ontology-action" key={actionBlock.id}>
                    <Icon icon="clean" />
                    <div>
                      <strong>{logicDisplayText(actionBlock.label, i18n, action?.title ?? actionBlock.actionTypeId ?? i18n.t("logic.applyAction"))}</strong>
                      <small>{action?.effects?.[0]?.target ?? i18n.t("logic.ontologyEdits")}</small>
                    </div>
                    <Tag minimal>{i18n.t("logic.ontologyEdits")}</Tag>
                  </div>
                );
              })}
            </section>

            <section className="logic-builder-llm-section">
              <strong>{i18n.t("logic.taskPrompt")}</strong>
              <div className={`logic-builder-task-prompt-wrap${taskPromptFilled ? " is-filled" : ""}`}>
                <textarea
                  ref={taskPromptRef}
                  aria-expanded={Boolean(variableMenu)}
                  aria-label={i18n.t("logic.taskPrompt")}
                  className={`logic-builder-task-prompt-input${taskPromptFilled ? " is-filled" : ""}${richTaskPromptLines ? " has-rich-rendering" : ""}`}
                  disabled={llmControlsDisabled}
                  placeholder={i18n.t("logic.taskPromptPlaceholder")}
                  rows={taskPromptRows}
                  value={config.taskPrompt}
                  onBlur={() => window.setTimeout(() => setVariableMenu(null), 100)}
                  onChange={(event) =>
                    updateTaskPrompt(event.currentTarget.value, event.currentTarget.selectionStart)
                  }
                  onClick={(event) =>
                    syncVariableMenu(event.currentTarget.value, event.currentTarget.selectionStart)
                  }
                  onKeyDown={handleTaskPromptKeyDown}
                  onSelect={(event) =>
                    syncVariableMenu(event.currentTarget.value, event.currentTarget.selectionStart)
                  }
                />
                {richTaskPromptLines ? (
                  <div className="logic-builder-task-prompt-rich" aria-hidden="true">
                    {richTaskPromptLines.map((line, index) => (
                      <p key={index}>
                        {line.map((part, partIndex) =>
                          part.kind === "chip"
                            ? <span className="logic-builder-task-prompt-chip" key={partIndex}>{part.text}</span>
                            : <span key={partIndex}>{part.text}</span>
                        )}
                      </p>
                    ))}
                  </div>
                ) : null}
                {variableMenu ? (
                  <div className="logic-builder-variable-menu" role="listbox">
                    {filteredVariables.length ? filteredVariables.map((variable, index) => (
                      <button
                        aria-selected={index === variableMenu.activeIndex}
                        className={index === variableMenu.activeIndex ? "is-active" : undefined}
                        key={variable.id}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          if (variable.properties.length) {
                            setVariableMenu((current) => current ? { ...current, activeIndex: index } : current);
                            return;
                          }
                          insertTaskVariable(variable.label);
                        }}
                        onMouseEnter={() => setVariableMenu((current) => current ? { ...current, activeIndex: index } : current)}
                        role="option"
                        type="button"
                      >
                        <Icon icon="citation" />
                        <span>{variable.label}</span>
                        {variable.properties.length ? <Icon icon="caret-right" /> : null}
                      </button>
                    )) : (
                      <span className="logic-builder-variable-menu__empty">{i18n.t("logic.variableMenuEmpty")}</span>
                    )}
                    {activeVariable?.properties.length ? (
                      <section className="logic-builder-variable-properties" aria-label={`Select ${activeVariable.label} properties`}>
                        <header>
                          <strong>{i18n.t("logic.selectObjectProperty")}</strong>
                          <button type="button">{i18n.t("logic.clear")}</button>
                        </header>
                        <label>
                          <Icon icon="search" />
                          <input placeholder={i18n.t("logic.searchObjectTypes")} readOnly value="" />
                        </label>
                        <div>
                          {activeVariable.properties.map((property) => {
                            const selectedKey = `${activeVariable.id}:${property.id}`;
                            const selected = selectedVariablePropertyIds.includes(selectedKey);
                            return (
                              <button
                                className={selected ? "is-selected" : undefined}
                                key={property.id}
                                type="button"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  setSelectedVariablePropertyIds((current) =>
                                    current.includes(selectedKey)
                                      ? current.filter((item) => item !== selectedKey)
                                      : [...current, selectedKey]
                                  );
                                }}
                              >
                                <Icon icon={selected ? "tick" : "blank"} />
                                <span>{property.label}</span>
                              </button>
                            );
                          })}
                        </div>
                        {selectedVariablePropertyIds.filter((item) => item.startsWith(`${activeVariable.id}:`)).length ? (
                          <button
                            className="logic-builder-variable-properties__add"
                            type="button"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              insertSelectedVariableProperties(activeVariable);
                            }}
                          >
                            {`Add ${selectedVariablePropertyIds.filter((item) => item.startsWith(`${activeVariable.id}:`)).length} properties`}
                          </button>
                        ) : null}
                      </section>
                    ) : null}
                    <footer>
                      <kbd>Up</kbd>
                      <kbd>Down</kbd>
                      <span>{i18n.t("logic.variableMenuKeyboardHint")}</span>
                    </footer>
                  </div>
                ) : null}
              </div>
              <small>{i18n.t("logic.insertVariableHint")}</small>
            </section>

            <LlmSelectRow
              disabled={llmControlsDisabled}
              icon="cube"
              label={i18n.t("logic.model")}
              options={modelOptions}
              value={config.model}
              withSettings
              onChange={(model) => onConfigChange({ model })}
              onSettingsClick={onOpenAipControl}
            />
            <section className="logic-builder-llm-parameters">
              <FormGroup label={i18n.t("logic.llmTemperature")} helperText={i18n.t("logic.llmProviderDefaultHelp")}>
                <NumericInput
                  disabled={llmControlsDisabled}
                  fill
                  min={0}
                  max={2}
                  stepSize={0.1}
                  placeholder={i18n.t("logic.llmProviderDefault")}
                  value={config.llmTemperature ?? ""}
                  onValueChange={(value, text) => onConfigChange({
                    llmTemperature: text.trim() ? value : undefined
                  })}
                />
              </FormGroup>
              <FormGroup label={i18n.t("logic.llmMaxTokens")} helperText={i18n.t("logic.llmProviderDefaultHelp")}>
                <NumericInput
                  disabled={llmControlsDisabled}
                  fill
                  min={1}
                  max={1_000_000}
                  stepSize={256}
                  placeholder={i18n.t("logic.llmProviderDefault")}
                  value={config.llmMaxTokens ?? ""}
                  onValueChange={(value, text) => onConfigChange({
                    llmMaxTokens: text.trim() ? Math.floor(value) : undefined
                  })}
                />
              </FormGroup>
              <FormGroup label={i18n.t("logic.llmThinkingMode")}>
                <HTMLSelect
                  disabled={llmControlsDisabled}
                  fill
                  value={config.llmThinkingMode ?? ""}
                  onChange={(event) => onConfigChange({
                    llmThinkingMode: event.currentTarget.value === "enabled" || event.currentTarget.value === "disabled"
                      ? event.currentTarget.value
                      : undefined
                  })}
                  options={[
                    { value: "", label: i18n.t("logic.llmProviderDefault") },
                    { value: "enabled", label: i18n.t("logic.llmThinkingEnabled") },
                    { value: "disabled", label: i18n.t("logic.llmThinkingDisabled") }
                  ]}
                />
              </FormGroup>
            </section>
            <LlmSelectRow
              disabled
              icon="link"
              label={i18n.t("logic.promptingStrategy")}
              note={i18n.t("logic.recommendedSingleCompletion")}
              options={[i18n.t("logic.chainOfThought")]}
              value={i18n.t("logic.chainOfThought")}
            />
            <LlmTypePickerRow
              disabled={llmControlsDisabled}
              label={i18n.t("logic.outputType")}
              selectedItemId={config.outputTypeMenuItemId}
              structFields={config.outputStructFields ?? []}
              value={config.outputType}
              onChange={(item) => onConfigChange({ outputType: item.value, outputTypeMenuItemId: item.id })}
              onStructFieldsChange={(outputStructFields) => onConfigChange({ outputStructFields })}
            />

            <div className="logic-builder-llm-validator">
              <Button disabled={llmControlsDisabled} icon="plus" outlined small>{i18n.t("logic.addValidator")}</Button>
            </div>
          </div>
        </article>
      )}

      {debuggerOpen ? null : (
        <ControlFlowBlocks
          actionTypes={actionTypes}
          blocks={downstreamBlocks}
          canPasteBlock={canPasteBlock}
          inputs={inputs}
          ontology={ontology}
          outputs={outputs}
          functionDefinitions={functionDefinitions}
          onAddAction={onAddAction}
          onAddControlFlowBlock={onAddControlFlowBlock}
          onAddSemanticSearch={onAddSemanticSearch}
          onAddUseLlm={onAddUseLlm}
          onCopyBlock={onCopyBlock}
          onPasteBlock={onPasteBlock}
          onUpdateBlockLabel={onUpdateBlockLabel}
          onUpdateCondition={onUpdateBlockCondition}
          onUpdateBlockConfiguration={onUpdateBlockConfiguration}
          onUpdateInputRefs={onUpdateBlockInputRefs}
          onUpdateLoopConfiguration={onUpdateBlockLoopConfiguration}
          onUpdateActionInputBinding={onUpdateActionInputBinding}
        />
      )}

      {debuggerOpen ? null : (
        <div className="logic-builder-initial-blocks">
          <span>{i18n.t("logic.addBlock")}</span>
          <LogicBuilderAddBlockToolbar
            active="llm"
            actionTypes={actionTypes}
            canPasteBlock={canPasteBlock}
            onAddAction={(action) => onAddAction(action)}
            onAddControlFlowBlock={onAddControlFlowBlock}
            functionDefinitions={functionDefinitions}
            onAddFunction={onAddFunction}
            onAddSemanticSearch={onAddSemanticSearch}
            onAddUseLlm={onAddUseLlm}
            onPasteBlock={() => onPasteBlock()}
          />
        </div>
      )}

      {debuggerOpen ? null : (
        <UseLlmOutputCard blockName={blockName} blocks={blocks} outputs={outputs} />
      )}
    </div>
  );
}
