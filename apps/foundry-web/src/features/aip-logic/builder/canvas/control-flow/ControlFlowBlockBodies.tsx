import { Button, Icon, Tag } from "@blueprintjs/core";
import { useRef, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import type {
  ActionType,
  LogicActionBlockPlacement,
  LogicBlockDefinition,
  LogicParameterDefinition
} from "../../../../../shared/types";
import { ActionBlock, PathBlockCatalog } from "./ActionBlocks";
import { CreateVariableConfigurationEditor } from "./CreateVariableConfigurationEditor";
import {
  ControlSection,
  loopElementVariable,
  loopIndexVariable,
  loopVariableOptions,
  useConditionMenuDismiss,
  type ActionLogicBlock,
  type ConditionVariableOption,
  type ControlPathActions
} from "./control-flow-shared";

type ConditionOperator = "==" | "!=";

type ConditionEditorValue = {
  left: string;
  operator: ConditionOperator;
  right: string;
  rightLiteralType?: LiteralValueType;
};

type LiteralValueType =
  | "array"
  | "binary"
  | "boolean"
  | "byte"
  | "date"
  | "decimal"
  | "double"
  | "float"
  | "integer"
  | "long"
  | "string";

type LiteralValueTypeOption = {
  icon: string;
  id: LiteralValueType;
  label: string;
};

export function ConditionalBlockBody({
  actionBlocks,
  actionTypes,
  block,
  blocks,
  disabled,
  inputs,
  outputs,
  pathActions,
  variableOptions,
  onCopyBlock,
  onUpdateBlockLabel,
  onUpdateCondition,
  onUpdateActionInputBinding
}: {
  actionBlocks: ActionLogicBlock[];
  actionTypes: ActionType[];
  block: LogicBlockDefinition;
  blocks: LogicBlockDefinition[];
  disabled: boolean;
  inputs: LogicParameterDefinition[];
  outputs: LogicParameterDefinition[];
  pathActions: ControlPathActions;
  variableOptions: ConditionVariableOption[];
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateCondition: (blockId: string, condition: string) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const i18n = useI18n();
  const condition = parseConditionExpression(block.condition);
  const updateCondition = (patch: Partial<ConditionEditorValue>) => {
    onUpdateCondition(block.id, buildConditionExpression({ ...condition, ...patch }, variableOptions.map((option) => option.id)));
  };
  return (
    <>
      <ControlSection title={i18n.t("logic.when")}>
        <div className="logic-builder-condition-row">
          <ConditionVariableField
            disabled={disabled}
            icon="(x)"
            options={variableOptions}
            placeholder={i18n.t("logic.selectVariableOrValue")}
            value={condition.left}
            onChange={(left) => updateCondition({ left })}
          />
          <select
            disabled={disabled}
            value={condition.operator}
            onChange={(event) => updateCondition({ operator: event.currentTarget.value as ConditionOperator })}
          >
            <option value="==">{i18n.t("logic.equals")}</option>
            <option value="!=">{i18n.t("logic.notEquals")}</option>
          </select>
          <ConditionValueField
            disabled={disabled}
            icon={valueIcon(condition.right, condition.rightLiteralType)}
            variableOptions={variableOptions}
            placeholder="true"
            value={condition.right}
            valueType={condition.rightLiteralType}
            onChange={(right, rightLiteralType) => updateCondition({ right, rightLiteralType })}
          />
        </div>
        <div className="logic-builder-condition-actions">
          <Button disabled={disabled} icon="plus" minimal small>{i18n.t("logic.addCondition")}</Button>
          <Button disabled={disabled} icon="add-row-bottom" minimal small>{i18n.t("logic.addConditionGroup")}</Button>
        </div>
      </ControlSection>
      <ControlPathSection
        actionBlocks={actionBlocks.filter((actionBlock) => actionBlock.parentPath !== "else")}
        actionTypes={actionTypes}
        blocks={blocks}
        inputs={inputs}
        outputs={outputs}
        parentBlockId={block.id}
        pathActions={pathActions}
        pathKey="then"
        showAddCase
        title={i18n.t("logic.then")}
        onCopyBlock={onCopyBlock}
        onUpdateBlockLabel={onUpdateBlockLabel}
        onUpdateActionInputBinding={onUpdateActionInputBinding}
      />
      <ControlPathSection
        actionBlocks={actionBlocks.filter((actionBlock) => actionBlock.parentPath === "else")}
        actionTypes={actionTypes}
        blocks={blocks}
        inputs={inputs}
        outputs={outputs}
        parentBlockId={block.id}
        pathActions={pathActions}
        pathKey="else"
        title={i18n.t("logic.else")}
        onCopyBlock={onCopyBlock}
        onUpdateBlockLabel={onUpdateBlockLabel}
        onUpdateActionInputBinding={onUpdateActionInputBinding}
      />
    </>
  );
}

export function LoopBlockBody({
  actionBlocks,
  actionTypes,
  block,
  blocks,
  disabled,
  inputs,
  outputs,
  pathActions,
  variableOptions,
  onCopyBlock,
  onUpdateBlockLabel,
  onUpdateCondition,
  onUpdateLoopConfiguration,
  onUpdateActionInputBinding
}: {
  actionBlocks: ActionLogicBlock[];
  actionTypes: ActionType[];
  block: LogicBlockDefinition;
  blocks: LogicBlockDefinition[];
  disabled: boolean;
  inputs: LogicParameterDefinition[];
  outputs: LogicParameterDefinition[];
  pathActions: ControlPathActions;
  variableOptions: ConditionVariableOption[];
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateCondition: (blockId: string, condition: string) => void;
  onUpdateLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const i18n = useI18n();
  const loopVariables = loopVariableOptions(i18n, block);
  const elementVariable = loopElementVariable(block);
  const indexVariable = loopIndexVariable(block);
  const inputKind = block.loop?.inputKind ?? "list";
  const updateCollection = (collectionRef: string) => {
    onUpdateCondition(block.id, collectionRef);
    onUpdateLoopConfiguration(block.id, { collectionRef });
  };
  return (
    <>
      <ControlSection title={i18n.t("logic.forEachItem")}>
        <div className="logic-builder-condition-row logic-builder-loop-source-row">
          <ConditionVariableField
            disabled={disabled}
            icon="[]"
            options={variableOptions}
            placeholder={i18n.t("logic.collectionToLoop")}
            value={block.loop?.collectionRef ?? block.condition ?? ""}
            onChange={updateCollection}
          />
          <select
            aria-label={i18n.t("logic.loopInputKind")}
            disabled={disabled}
            value={inputKind}
            onChange={() => onUpdateLoopConfiguration(block.id, { inputKind: "list" })}
          >
            <option value="list">{i18n.t("logic.loopInputList")}</option>
          </select>
        </div>
        <div className="logic-builder-condition-row logic-builder-loop-variable-inputs">
          <input
            aria-label={i18n.t("logic.loopElementVariableLabel")}
            disabled={disabled}
            value={elementVariable}
            onChange={(event) => onUpdateLoopConfiguration(block.id, { elementVariable: event.currentTarget.value })}
          />
          <input
            aria-label={i18n.t("logic.loopIndexVariableLabel")}
            disabled={disabled}
            value={indexVariable}
            onChange={(event) => onUpdateLoopConfiguration(block.id, { indexVariable: event.currentTarget.value })}
          />
        </div>
        <div className="logic-builder-loop-variable-row" aria-label={i18n.t("logic.loopVariables")}>
          {loopVariables.map((variable) => (
            <span key={variable.id}>
              <Icon icon={variable.icon as never} />
              <small>{variable.detail}</small>
              <strong>{variable.label}</strong>
              <code>{variable.id}</code>
            </span>
          ))}
        </div>
      </ControlSection>
      <ControlPathSection
        actionBlocks={actionBlocks}
        actionTypes={actionTypes}
        blocks={blocks}
        inputs={inputs}
        outputs={outputs}
        parentBlockId={block.id}
        pathActions={pathActions}
        pathKey="then"
        title={i18n.t("logic.loopTransformEach")}
        onCopyBlock={onCopyBlock}
        onUpdateBlockLabel={onUpdateBlockLabel}
        onUpdateActionInputBinding={onUpdateActionInputBinding}
      />
    </>
  );
}

export function ArrayToListBlockBody({
  block,
  disabled,
  variableOptions,
  onUpdateCondition
}: {
  block: LogicBlockDefinition;
  disabled: boolean;
  variableOptions: ConditionVariableOption[];
  onUpdateCondition: (blockId: string, condition: string) => void;
}) {
  const i18n = useI18n();
  return (
    <ControlSection title={i18n.t("logic.arrayToListSource")}>
      <div className="logic-builder-condition-row logic-builder-loop-source-row">
        <ConditionVariableField
          disabled={disabled}
          icon="[]"
          options={variableOptions}
          placeholder={i18n.t("logic.collectionToLoop")}
          value={block.condition ?? block.inputRefs?.[0] ?? ""}
          onChange={(sourceRef) => onUpdateCondition(block.id, sourceRef)}
        />
        <Tag minimal>{i18n.t("logic.arrayToListOutput")}</Tag>
      </div>
    </ControlSection>
  );
}

export function CreateArrayBlockBody({
  block,
  disabled,
  variableOptions,
  onUpdateInputRefs
}: {
  block: LogicBlockDefinition;
  disabled: boolean;
  variableOptions: ConditionVariableOption[];
  onUpdateInputRefs: (blockId: string, inputRefs: string[]) => void;
}) {
  const i18n = useI18n();
  const inputRefs = block.inputRefs?.length ? block.inputRefs : [""];
  function updateRef(index: number, value: string) {
    const next = [...inputRefs];
    next[index] = value;
    onUpdateInputRefs(block.id, next);
  }
  function removeRef(index: number) {
    onUpdateInputRefs(block.id, inputRefs.filter((_, currentIndex) => currentIndex !== index));
  }
  return (
    <ControlSection title={i18n.t("logic.createArrayExpressions")}>
      <div className="logic-builder-create-array-expressions">
        {inputRefs.map((inputRef, index) => (
          <div className="logic-builder-condition-row logic-builder-create-array-row" key={`${index}:${inputRef}`}>
            <ConditionVariableField
              disabled={disabled}
              icon="(x)"
              options={variableOptions}
              placeholder={i18n.t("logic.selectVariableOrValue")}
              value={inputRef}
              onChange={(value) => updateRef(index, value)}
            />
              <Button
                disabled={disabled || inputRefs.length <= 1}
                icon="cross"
                minimal
                title={i18n.t("logic.removeInput")}
                onClick={() => removeRef(index)}
              />
          </div>
        ))}
      </div>
      <Button
        disabled={disabled}
        icon="plus"
        minimal
        onClick={() => onUpdateInputRefs(block.id, [...inputRefs, ""])}
      >
        {i18n.t("logic.addArrayExpression")}
      </Button>
      <p>{i18n.t("logic.createArrayExpressionsDescription")}</p>
    </ControlSection>
  );
}

export function CreateVariableBlockBody({
  availableValues,
  block,
  disabled,
  onUpdateConfiguration
}: {
  availableValues: LogicParameterDefinition[];
  block: LogicBlockDefinition;
  disabled: boolean;
  onUpdateConfiguration: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
}) {
  const i18n = useI18n();
  return (
    <ControlSection title={i18n.t("logic.createVariable")}>
      <CreateVariableConfigurationEditor
        availableValues={availableValues}
        block={block}
        disabled={disabled}
        onUpdate={onUpdateConfiguration}
      />
    </ControlSection>
  );
}

export function ConditionVariableField({
  compatibleOptionIds,
  disabled,
  icon,
  options,
  placeholder,
  value,
  onChange
}: {
  compatibleOptionIds?: Set<string>;
  disabled: boolean;
  icon: string;
  options: ConditionVariableOption[];
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedOption = options.find((option) => option.id === value);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = normalizedQuery
    ? options.filter((option) =>
      option.id.toLowerCase().includes(normalizedQuery) ||
      option.label.toLowerCase().includes(normalizedQuery) ||
      (option.matchKeys ?? []).some((key) => key.toLowerCase().includes(normalizedQuery))
    )
    : options;
  const compatibleOptions = compatibleOptionIds
    ? filteredOptions.filter((option) => compatibleOptionIds.has(option.id))
    : filteredOptions;
  const incompatibleOptions = compatibleOptionIds
    ? filteredOptions.filter((option) => !compatibleOptionIds.has(option.id))
    : [];
  useConditionMenuDismiss(open, fieldRef, setOpen);

  function renderOption(option: ConditionVariableOption) {
    return (
      <button
        key={option.id}
        onMouseDown={(event) => {
          event.preventDefault();
          onChange(option.id);
          setOpen(false);
        }}
        role="option"
        type="button"
      >
        <Icon icon={option.icon as never} />
        <span>
          <strong>{option.label}</strong>
          <small>{option.detail}</small>
        </span>
      </button>
    );
  }

  return (
    <div className="logic-builder-condition-field" ref={fieldRef}>
      <button
        className={`logic-builder-condition-picker${selectedOption ? " is-selected" : ""}`}
        disabled={disabled}
        type="button"
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        {selectedOption ? <Icon icon={selectedOption.icon as never} /> : <span aria-hidden="true">{icon}</span>}
        <strong>{selectedOption?.label ?? (value || placeholder)}</strong>
        <Icon icon="caret-down" />
      </button>
      {open && !disabled ? (
        <div className="logic-builder-condition-variable-menu" role="listbox">
          <input
            autoFocus
            aria-label={i18n.t("logic.filter")}
            placeholder={i18n.t("logic.filter")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          <button
            onMouseDown={(event) => {
              event.preventDefault();
              if (query.trim()) onChange(query.trim());
              setOpen(false);
            }}
            role="option"
            type="button"
          >
            <Icon icon="edit" />
            <span>
              <strong>{i18n.t("logic.manualValue")}</strong>
              <small>{i18n.t("logic.enterValue")}</small>
            </span>
          </button>
          {compatibleOptionIds ? <div className="logic-builder-condition-variable-group">{i18n.t("logic.compatibleVariables")}</div> : null}
          {compatibleOptions.map(renderOption)}
          {compatibleOptionIds && incompatibleOptions.length ? (
            <div className="logic-builder-condition-variable-group is-muted">{i18n.t("logic.incompatibleVariables")}</div>
          ) : null}
          {incompatibleOptions.map(renderOption)}
        </div>
      ) : null}
    </div>
  );
}

function ConditionValueField({
  disabled,
  icon,
  placeholder,
  value,
  valueType: parsedValueType,
  variableOptions,
  onChange
}: {
  disabled: boolean;
  icon: string;
  placeholder: string;
  value: string;
  valueType?: LiteralValueType;
  variableOptions: ConditionVariableOption[];
  onChange: (value: string, valueType?: LiteralValueType) => void;
}) {
  const i18n = useI18n();
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [valueType, setValueType] = useState<LiteralValueType>(() => parsedValueType ?? inferLiteralValueType(value, variableOptions));
  const variableOption = variableOptions.find((option) => option.id === value);
  const literalTypes = literalValueTypeOptions(i18n);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredTypes = normalizedQuery
    ? literalTypes.filter((item) => item.id.includes(normalizedQuery) || item.label.toLowerCase().includes(normalizedQuery))
    : literalTypes;
  const filteredVariables = normalizedQuery
    ? variableOptions.filter((option) =>
      option.id.toLowerCase().includes(normalizedQuery) ||
      option.label.toLowerCase().includes(normalizedQuery) ||
      (option.matchKeys ?? []).some((key) => key.toLowerCase().includes(normalizedQuery))
    )
    : variableOptions;
  useConditionMenuDismiss(open, fieldRef, setOpen);

  function applyLiteral(nextValue: string) {
    onChange(nextValue, valueType);
    setValueType(valueType);
    setOpen(false);
  }

  function selectType(type: LiteralValueType) {
    setValueType(type);
    const defaultValue = type === "string" ? value : defaultLiteralValue(type);
    if (defaultValue !== null) onChange(defaultValue, type);
  }

  return (
    <div className="logic-builder-condition-field" ref={fieldRef}>
      <button
        className={`logic-builder-condition-picker${value ? " is-selected" : ""}`}
        disabled={disabled}
        type="button"
        onClick={() => {
          setQuery("");
          setValueType(parsedValueType ?? inferLiteralValueType(value, variableOptions));
          setOpen(true);
        }}
      >
        {variableOption ? <Icon icon={variableOption.icon as never} /> : <span aria-hidden="true">{icon}</span>}
        <strong>{variableOption?.label ?? (formatLiteralDisplay(value, parsedValueType) || placeholder)}</strong>
        <Icon icon="caret-down" />
      </button>
      {open && !disabled ? (
        <div className="logic-builder-condition-value-menu" role="listbox">
          <div className="logic-builder-condition-value-toolbar">
            <select
              value={valueType}
              onChange={(event) => selectType(event.currentTarget.value as LiteralValueType)}
            >
              {literalTypes.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
            {valueType === "boolean" ? (
              <>
                <button type="button" onMouseDown={(event) => { event.preventDefault(); applyLiteral("true"); }}>{i18n.t("logic.true")}</button>
                <button type="button" onMouseDown={(event) => { event.preventDefault(); applyLiteral("false"); }}>{i18n.t("logic.false")}</button>
              </>
            ) : (
              <input
                aria-label={i18n.t("logic.enterValue")}
                className="logic-builder-condition-literal-input"
                placeholder={i18n.t("logic.enterValue")}
                value={value}
                onChange={(event) => onChange(event.currentTarget.value, valueType)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    setOpen(false);
                  }
                }}
              />
            )}
            <button className="logic-builder-condition-more-button" title={i18n.t("logic.builderToolUnavailable")} type="button">
              ...
            </button>
            <button
              aria-label={i18n.t("logic.clear")}
              className="is-clear logic-builder-condition-clear-button"
              title={i18n.t("logic.clear")}
              type="button"
              onMouseDown={(event) => { event.preventDefault(); applyLiteral(""); }}
            >
              <Icon icon="cross" />
            </button>
          </div>
          <input
            aria-label={i18n.t("logic.filter")}
            placeholder={i18n.t("logic.filter")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          {query.trim() && valueType !== "boolean" ? (
            <button className="logic-builder-condition-enter-query" type="button" onMouseDown={(event) => { event.preventDefault(); applyLiteral(query.trim()); }}>
              {i18n.t("logic.enterValue")}
            </button>
          ) : null}
          <div className="logic-builder-condition-value-list">
            {filteredTypes.map((item) => (
              <button
                className={item.id === valueType ? "is-active" : undefined}
                key={item.id}
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectType(item.id);
                }}
                role="option"
                type="button"
              >
                <Icon icon={item.icon as never} />
                <span>{item.label}</span>
              </button>
            ))}
            {filteredVariables.map((option) => (
              <button
                key={`var-${option.id}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(option.id, undefined);
                  setOpen(false);
                }}
                role="option"
                type="button"
              >
                <Icon icon={option.icon as never} />
                <span>{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ControlPathSection({
  actionBlocks,
  actionTypes,
  blocks,
  inputs,
  outputs,
  parentBlockId,
  pathActions,
  pathKey,
  showAddCase = false,
  title,
  onCopyBlock,
  onUpdateBlockLabel,
  onUpdateActionInputBinding
}: {
  actionBlocks: ActionLogicBlock[];
  actionTypes: ActionType[];
  blocks: LogicBlockDefinition[];
  inputs: LogicParameterDefinition[];
  outputs: LogicParameterDefinition[];
  parentBlockId: string;
  pathActions: ControlPathActions;
  pathKey: LogicActionBlockPlacement["parentPath"];
  showAddCase?: boolean;
  title: string;
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const i18n = useI18n();
  const [pathOpen, setPathOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const showDesigner = pathOpen || actionBlocks.length > 0;
  return (
    <section className="logic-builder-control-section">
      <div className="logic-builder-control-section-title">
        <strong>{title}</strong>
        <button type="button">{i18n.t("logic.clear")}</button>
      </div>
      {showDesigner ? (
        <div className="logic-builder-path-designer">
          <div className="logic-builder-path-add-row">
            <Icon icon="grid" />
            <span>{i18n.t("logic.addBlockPlaceholder")}</span>
            <button aria-label={i18n.t("logic.clear")} type="button" onClick={() => setPathOpen(false)}>
              <Icon icon="cross" />
            </button>
          </div>
          {actionBlocks.length ? (
            <div className="logic-builder-path-blocks">
              {actionBlocks.map((actionBlock) => (
                <ActionBlock
                  actionTypes={actionTypes}
                  block={actionBlock}
                  blocks={blocks}
                  inputs={inputs}
                  outputs={outputs}
                  key={actionBlock.id}
                  onCopyBlock={onCopyBlock}
                  onUpdateBlockLabel={onUpdateBlockLabel}
                  onUpdateActionInputBinding={onUpdateActionInputBinding}
                />
              ))}
            </div>
          ) : null}
          <div className="logic-builder-path-toolbar">
            <span>{i18n.t("logic.addBlock")}</span>
            <PathAddBlockToolbar
              catalogOpen={catalogOpen}
              parentBlockId={parentBlockId}
              pathActions={pathActions}
              pathKey={pathKey}
              onToggleCatalog={() => setCatalogOpen((current) => !current)}
            />
          </div>
          {catalogOpen ? (
            <PathBlockCatalog
              parentBlockId={parentBlockId}
              pathActions={pathActions}
              pathKey={pathKey}
              onClose={() => setCatalogOpen(false)}
            />
          ) : null}
        </div>
      ) : (
        <div className="logic-builder-path-row">
          <button type="button" onClick={() => setPathOpen(true)}>
            <Icon icon="plus" />
            {i18n.t("logic.definePath")}
          </button>
          <span>{i18n.t("logic.or")}</span>
          <button
            aria-pressed="true"
            className="logic-builder-no-action-button"
            type="button"
            onClick={() => setPathOpen(false)}
          >
            <Icon icon="disable" />
            {i18n.t("logic.takeNoAction")}
          </button>
        </div>
      )}
      {showAddCase ? (
        <Button className="logic-builder-add-case" icon="plus" minimal small>
          {i18n.t("logic.addCase")}
        </Button>
      ) : null}
    </section>
  );
}

function PathAddBlockToolbar({
  catalogOpen,
  parentBlockId,
  pathActions,
  pathKey,
  onToggleCatalog
}: {
  catalogOpen: boolean;
  parentBlockId: string;
  pathActions: ControlPathActions;
  pathKey: LogicActionBlockPlacement["parentPath"];
  onToggleCatalog: () => void;
}) {
  const i18n = useI18n();
  const unavailableTitle = i18n.t("logic.builderToolUnavailable");
  const pasteBlockTitle = i18n.t("logic.blockToolPaste");
  return (
    <div className="logic-builder-initial-toolbar">
      <Button active={catalogOpen} icon="search" minimal onClick={onToggleCatalog}>{i18n.t("logic.allBlocks")} <kbd>/</kbd></Button>
      <Button icon={"data-lineage" as never} minimal onClick={pathActions.onAddUseLlm}>{i18n.t("logic.useLlm")}</Button>
      <Button icon="search" minimal onClick={pathActions.onAddSemanticSearch}>{i18n.t("logic.semanticSearch")}</Button>
      <Button icon={"git-branch" as never} minimal rightIcon="caret-down" onClick={() => pathActions.onAddControlFlowBlock("condition")}>
        {i18n.t("logic.controlFlow")}
      </Button>
      <Button disabled icon="cube" minimal rightIcon="caret-down" title={unavailableTitle}>{i18n.t("logic.ontology")}</Button>
      <Button disabled minimal title={unavailableTitle}>(x)</Button>
      <Button disabled icon={"panel-table" as never} minimal title={unavailableTitle} />
      <Button
        aria-label={pasteBlockTitle}
        disabled={!pathActions.canPasteBlock}
        icon="clipboard"
        minimal
        title={pasteBlockTitle}
        onClick={() => pathActions.onPasteBlock({ parentBlockId, parentPath: pathKey })}
      />
    </div>
  );
}

export function parseConditionExpression(condition: string | undefined): ConditionEditorValue {
  const expression = condition?.trim() || "true";
  if (expression === "true" || expression === "false") {
    return { left: "", operator: "==", right: expression };
  }
  const comparison = expression.match(/^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(===|==|!==|!=)\s*(.+)$/);
  if (comparison) {
    const right = parseConditionRightLiteral(comparison[3].trim());
    const parsed: ConditionEditorValue = {
      left: comparison[1],
      operator: comparison[2].includes("!") ? "!=" : "==",
      right: right.value
    };
    if (right.valueType) parsed.rightLiteralType = right.valueType;
    return parsed;
  }
  return { left: expression, operator: "==", right: "true" };
}

export function buildConditionExpression(value: ConditionEditorValue, variableIds: string[] = []): string {
  const left = value.left.trim();
  const rightFallback = value.rightLiteralType === "string" ? "" : "true";
  const right = value.right.trim() || rightFallback;
  if (!left) return formatConditionLiteral(right, variableIds, value.rightLiteralType);
  return `${left} ${value.operator} ${formatConditionLiteral(right, variableIds, value.rightLiteralType)}`;
}

function parseConditionRightLiteral(value: string): { value: string; valueType?: LiteralValueType } {
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return {
      value: unquoteConditionLiteral(value),
      valueType: "string"
    };
  }
  return { value };
}

function formatConditionLiteral(value: string, variableIds: string[] = [], valueType?: LiteralValueType): string {
  const trimmed = value.trim();
  if (valueType === "string") return JSON.stringify(unquoteConditionLiteral(trimmed));
  if (/^(true|false|null|undefined)$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) return trimmed;
  if (variableIds.includes(trimmed)) return trimmed;
  return JSON.stringify(trimmed);
}

function unquoteConditionLiteral(value: string): string {
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function valueIcon(value: string, valueType?: LiteralValueType): string {
  if (valueType === "string") return "''";
  const trimmed = value.trim();
  if (trimmed === "true" || trimmed === "false") return "tf";
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return "#";
  return "''";
}

function formatLiteralDisplay(value: string, valueType?: LiteralValueType): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (valueType === "string") return JSON.stringify(unquoteConditionLiteral(trimmed));
  if (/^(true|false|null|undefined)$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) return trimmed;
  return JSON.stringify(trimmed);
}

function inferLiteralValueType(value: string, variableOptions: ConditionVariableOption[]): LiteralValueType {
  const trimmed = value.trim();
  if (variableOptions.some((option) => option.id === trimmed)) return "string";
  if (/^(true|false)$/i.test(trimmed)) return "boolean";
  if (/^-?\d+$/.test(trimmed)) return "integer";
  if (/^-?\d+\.\d+$/.test(trimmed)) return "decimal";
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) return "array";
  return "string";
}

function defaultLiteralValue(type: LiteralValueType): string | null {
  switch (type) {
    case "boolean":
      return "true";
    case "array":
      return "[]";
    case "binary":
    case "byte":
    case "integer":
    case "long":
      return "0";
    case "decimal":
    case "double":
    case "float":
      return "0.0";
    case "date":
      return "";
    case "string":
      return null;
  }
}

function literalValueTypeOptions(i18n: ReturnType<typeof useI18n>): LiteralValueTypeOption[] {
  return [
    { id: "array", label: i18n.t("logic.array"), icon: "array" },
    { id: "binary", label: i18n.t("logic.binary"), icon: "binary-number" },
    { id: "boolean", label: i18n.t("logic.boolean"), icon: "toggle" },
    { id: "byte", label: i18n.t("logic.byte"), icon: "numerical" },
    { id: "date", label: i18n.t("logic.date"), icon: "calendar" },
    { id: "decimal", label: i18n.t("logic.decimal"), icon: "numerical" },
    { id: "double", label: i18n.t("logic.double"), icon: "numerical" },
    { id: "float", label: i18n.t("logic.float"), icon: "numerical" },
    { id: "integer", label: i18n.t("logic.integer"), icon: "numerical" },
    { id: "long", label: i18n.t("logic.long"), icon: "numerical" },
    { id: "string", label: i18n.t("logic.string"), icon: "citation" }
  ];
}
