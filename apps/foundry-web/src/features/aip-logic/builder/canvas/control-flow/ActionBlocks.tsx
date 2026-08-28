import { Icon, Switch, Tag } from "@blueprintjs/core";
import { useRef, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import type { ActionParameter, ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicParameterDefinition } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import { EditableBlockTitle } from "../shared/EditableBlockTitle";
import { BlockToolButtonRow, LogicBlockRemovedPlaceholder, useLogicBlockTools } from "../semantic-search/SemanticSearchBlocks";
import {
  actionBindingValueForTypedInput,
  decodeActionLiteralBinding,
  formatActionLiteralPreview,
  rankActionBindingOptions,
  resolveActionBindingSelection,
  sourceMatchesActionQuery
} from "./action-binding-model";
import {
  actionVariableOptions,
  ControlSection,
  useConditionMenuDismiss,
  type ActionLogicBlock,
  type ConditionVariableOption,
  type ControlPathActions
} from "./control-flow-shared";

type BlockCatalogItem = {
  action?: () => void;
  actionType?: ActionType;
  icon: string;
  label: string;
};

export function ActionBlock({
  actionTypes,
  block,
  blocks,
  inputs,
  outputs,
  onCopyBlock,
  onUpdateBlockLabel,
  onUpdateBlockConfiguration,
  onUpdateActionInputBinding
}: {
  actionTypes: ActionType[];
  block: ActionLogicBlock;
  blocks: LogicBlockDefinition[];
  inputs: LogicParameterDefinition[];
  outputs: LogicParameterDefinition[];
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateBlockConfiguration?: (blockId: string, patch: Partial<LogicBlockDefinition>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const i18n = useI18n();
  const action = actionTypes.find((item) => item.id === block.actionTypeId) ?? null;
  const blockLabel = logicDisplayText(block.label, i18n, action?.title ?? block.actionTypeId ?? i18n.t("logic.applyAction"));
  const variableOptions = actionVariableOptions(blocks, block.id, inputs, outputs, i18n);
  const parameters = action?.parameters ?? [];
  const bindings = block.inputBindings ?? {};
  const boundParameterCount = parameters.filter((parameter) => Boolean(bindings[parameter.id])).length;
  const missingRequiredCount = parameters.filter((parameter) => parameter.required && !bindings[parameter.id]).length;
  const objectLabel = action ? actionCatalogObjectLabel(action) : block.actionTypeId ?? i18n.t("logic.noValueSet");
  const reviewLabel = action?.approvalRequired ? i18n.t("logic.actionApprovalRequired") : i18n.t("logic.actionProposalOnly");
  const blockTools = useLogicBlockTools(`${blockLabel}: ${i18n.t("logic.ontologyEdits")}`, {
    onCopy: () => onCopyBlock?.(block.id)
  });
  if (blockTools.state.removed) {
    return <LogicBlockRemovedPlaceholder blockLabel={blockLabel} onRestore={blockTools.restore} />;
  }
  const stateClassName = blockTools.state.disabled ? " is-disabled" : blockTools.state.collapsed ? " is-collapsed" : "";
  return (
    <article className={`logic-builder-control-block logic-builder-action-block${stateClassName}`}>
      <span className="logic-builder-block-description">{i18n.t("logic.addDescription")}</span>
      <span className="logic-builder-block-handle" aria-hidden="true">
        ::
      </span>
      <header>
        <div className="logic-builder-control-title">
          <Icon icon="clean" />
          <EditableBlockTitle
            disabled={blockTools.state.disabled || !onUpdateBlockLabel}
            fallback={action?.title ?? block.actionTypeId ?? i18n.t("logic.applyAction")}
            value={blockLabel}
            onChange={(label) => onUpdateBlockLabel?.(block.id, label)}
          />
          <Tag className="logic-builder-action-kind-badge" minimal>{i18n.t("logic.ontologyEdits")}</Tag>
        </div>
        <Tag className="logic-builder-output-badge" minimal>
          {i18n.t("logic.output")}
        </Tag>
        <BlockToolButtonRow blockLabel={blockLabel} includeCollapse noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
      </header>
      {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}
      {!blockTools.state.collapsed ? (
        <div className="logic-builder-control-body">
          <div className="logic-builder-action-summary" aria-label={i18n.t("logic.applyAction")}>
            <span>
              <Icon icon="cube" />
              <small>{i18n.t("logic.actionTarget")}</small>
              <strong>{objectLabel}</strong>
            </span>
            <span>
              <Icon icon={action?.approvalRequired ? "endorsed" : "document"} />
              <small>{i18n.t("logic.executionMode")}</small>
              <strong>{reviewLabel}</strong>
            </span>
            <span>
              <Icon icon="arrow-top-right" />
              <small>{i18n.t("logic.output")}</small>
              <strong>{block.outputKey ?? i18n.t("logic.valueTypeActionProposal")}</strong>
            </span>
          </div>
          {parameters.length ? (
            <div className={`logic-builder-action-readiness${missingRequiredCount ? " is-warning" : " is-ready"}`}>
              <Icon icon={missingRequiredCount ? "warning-sign" : "tick-circle"} />
              <span>
                {missingRequiredCount
                  ? i18n.t("logic.actionBindingsMissing", { count: missingRequiredCount })
                  : i18n.t("logic.actionBindingsReady", { bound: boundParameterCount, total: parameters.length })}
              </span>
            </div>
          ) : null}
          <ControlSection title={i18n.t("logic.parameters")}>
            {parameters.length ? (
              <div className="logic-builder-action-parameters">
                {parameters.map((parameter) => (
                  <ActionParameterBindingRow
                    disabled={blockTools.state.disabled}
                    key={parameter.id}
                    parameter={parameter}
                    value={bindings[parameter.id] ?? ""}
                    variableOptions={variableOptions}
                    onChange={(value) => onUpdateActionInputBinding(block.id, parameter.id, value)}
                  />
                ))}
              </div>
            ) : (
              <p>{i18n.t("logic.noConfigurationNeeded")}</p>
            )}
          </ControlSection>
          <ControlSection title={i18n.t("logic.proposalSubmission")}>
            <Switch
              checked={block.actionProposalPersistence === "persist"}
              disabled={blockTools.state.disabled || !onUpdateBlockConfiguration}
              label={i18n.t("logic.persistProposalForReview")}
              onChange={(event) => onUpdateBlockConfiguration?.(block.id, {
                actionProposalPersistence: event.currentTarget.checked ? "persist" : "preview_only"
              })}
            />
            <p>{i18n.t("logic.persistProposalForReviewDescription")}</p>
          </ControlSection>
        </div>
      ) : null}
    </article>
  );
}

function ActionParameterBindingRow({
  disabled,
  parameter,
  value,
  variableOptions,
  onChange
}: {
  disabled: boolean;
  parameter: ActionParameter;
  value: string;
  variableOptions: ConditionVariableOption[];
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const selectedBinding = resolveActionBindingSelection(value, variableOptions);
  const { field: selectedField, literalValue, option: selectedOption } = selectedBinding;
  const hasValue = Boolean(value);
  const missing = parameter.required && !hasValue;
  const displayValue = selectedOption
    ? selectedField ? `${selectedOption.label}.${selectedField.label}` : selectedOption.label
    : literalValue ?? (hasValue ? value : i18n.t("logic.noValueSet"));
  const bindingReference = selectedOption
    ? selectedField ? `${selectedOption.id}.${selectedField.id}` : selectedOption.id
    : literalValue ?? (hasValue ? value : i18n.t("logic.noValueSet"));
  const sourceLabel = selectedOption
    ? selectedOption.detail
    : literalValue !== null
    ? i18n.t("logic.actionBindingLiteral")
    : hasValue
    ? i18n.t("logic.manualValue")
    : i18n.t("logic.noValueSet");
  return (
    <article className={`logic-builder-action-parameter-row${missing ? " is-missing" : ""}`}>
      <div className="logic-builder-action-parameter-meta">
        <Icon icon={actionParameterIcon(parameter.type) as never} />
        <span>
          <strong>
            {parameter.label ?? parameter.id}
            {parameter.required ? <b aria-label={i18n.t("logic.required")}>*</b> : null}
          </strong>
          <small>
            {actionParameterTypeLabel(parameter.type, i18n)}
            {" - "}
            {parameter.required ? i18n.t("logic.required") : i18n.t("logic.optional")}
          </small>
        </span>
      </div>
      <ActionBindingField
        disabled={disabled}
        parameter={parameter}
        value={value}
        variableOptions={variableOptions}
        onChange={onChange}
      />
      <span className={`logic-builder-action-binding-state${missing ? " is-missing" : ""}`}>
        <small>{i18n.t("logic.actionBindingSource")}</small>
        <strong>{missing ? i18n.t("logic.selectVariableOrValue") : sourceLabel}</strong>
        <em title={bindingReference}>{displayValue}</em>
        {hasValue && !missing ? <code title={bindingReference}>{bindingReference}</code> : null}
      </span>
    </article>
  );
}

function ActionBindingField({
  disabled,
  parameter,
  value,
  variableOptions,
  onChange
}: {
  disabled: boolean;
  parameter: ActionParameter;
  value: string;
  variableOptions: ConditionVariableOption[];
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fieldQuery, setFieldQuery] = useState("");
  const selectedBinding = resolveActionBindingSelection(value, variableOptions);
  const { field: selectedField, literalValue, option: selectedOption } = selectedBinding;
  const [activeSourceId, setActiveSourceId] = useState<string | null>(selectedOption?.id ?? null);
  const displayValue = selectedOption?.label ?? literalValue ?? (value || i18n.t("logic.selectVariableOrValue"));
  const typedValue = query.trim();
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = rankActionBindingOptions(
    normalizedQuery ? variableOptions.filter((option) => sourceMatchesActionQuery(option, normalizedQuery)) : variableOptions,
    parameter
  );
  const activeSource =
    filteredOptions.find((option) => option.id === activeSourceId) ??
    (selectedField && selectedOption?.fields?.length ? selectedOption : null) ??
    null;
  const normalizedFieldQuery = fieldQuery.trim().toLowerCase();
  const activeFields = activeSource?.fields ?? [];
  const filteredFields = normalizedFieldQuery
    ? activeFields.filter((field) =>
      field.id.toLowerCase().includes(normalizedFieldQuery) ||
      field.label.toLowerCase().includes(normalizedFieldQuery) ||
      (field.matchKeys ?? []).some((key) => key.toLowerCase().includes(normalizedFieldQuery))
    )
    : activeFields;
  useConditionMenuDismiss(open, fieldRef, setOpen);

  return (
    <div className="logic-builder-action-binding-field" ref={fieldRef}>
      <button
        className={`logic-builder-action-binding-trigger${value ? " is-selected" : ""}`}
        disabled={disabled}
        type="button"
        onClick={() => {
          setQuery(literalValue ?? "");
          setFieldQuery("");
          setActiveSourceId(selectedField && selectedOption?.fields?.length ? selectedOption.id : null);
          setOpen(true);
        }}
      >
        <Icon icon={(selectedOption?.icon ?? actionParameterIcon(parameter.type)) as never} />
        <span>{displayValue}</span>
        <Icon icon="caret-down" />
      </button>
      {open && !disabled ? (
        <div className={`logic-builder-action-binding-menu${activeSource?.fields?.length ? " has-properties" : ""}`} role="listbox">
          <label className="logic-builder-action-binding-search">
            <Icon icon="search" />
            <input
              autoFocus
              ref={searchInputRef}
              aria-label={i18n.t("logic.selectVariableOrValue")}
              placeholder={i18n.t("logic.selectVariableOrValue")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && typedValue) {
                  event.preventDefault();
                  onChange(actionBindingValueForTypedInput(typedValue, parameter.type, variableOptions));
                  setOpen(false);
                }
              }}
            />
          </label>
          <div className="logic-builder-action-binding-picker">
            <div className="logic-builder-action-binding-list">
              <button
                className="logic-builder-action-binding-literal"
                onMouseDown={(event) => {
                  event.preventDefault();
                  if (typedValue) {
                    onChange(actionBindingValueForTypedInput(typedValue, parameter.type, variableOptions));
                    setOpen(false);
                    return;
                  }
                  searchInputRef.current?.focus();
                }}
                role="option"
                type="button"
              >
                <Icon icon={actionParameterIcon(parameter.type) as never} />
                <span>
                  <strong>{i18n.t("logic.manualValue")}</strong>
                  <small>{typedValue ? formatActionLiteralPreview(typedValue, parameter.type) : i18n.t("logic.enterValue")}</small>
                </span>
                <em>{i18n.t("logic.enterValue")}</em>
              </button>
              {filteredOptions.map((option) => (
                <button
                  className={option.id === (activeSource?.id ?? selectedOption?.id) ? "is-active" : undefined}
                  key={option.id}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    if (option.fields?.length) {
                      setActiveSourceId(option.id);
                      setFieldQuery("");
                      return;
                    }
                    onChange(option.id);
                    setOpen(false);
                  }}
                  onMouseEnter={() => {
                    if (option.fields?.length) setActiveSourceId(option.id);
                  }}
                  role="option"
                  type="button"
                >
                  <Icon icon={option.icon as never} />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.detail}</small>
                  </span>
                  {option.fields?.length ? <Icon icon="caret-right" /> : null}
                </button>
              ))}
              {filteredOptions.length ? null : (
                <span className="logic-builder-action-binding-empty">{i18n.t("logic.variableMenuEmpty")}</span>
              )}
            </div>
            {activeSource?.fields?.length ? (
              <div className="logic-builder-action-binding-properties">
                <label className="logic-builder-action-binding-property-search">
                  <Icon icon="search" />
                  <input
                    aria-label={i18n.t("detail.filterProperties")}
                    placeholder={i18n.t("detail.filterProperties")}
                    value={fieldQuery}
                    onChange={(event) => setFieldQuery(event.currentTarget.value)}
                  />
                </label>
                <div className="logic-builder-action-binding-property-list">
                  {filteredFields.map((field) => {
                    const bindingValue = `${activeSource.id}.${field.id}`;
                    return (
                      <button
                        className={bindingValue === value ? "is-active" : undefined}
                        key={field.id}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          onChange(bindingValue);
                          setOpen(false);
                        }}
                        role="option"
                        type="button"
                      >
                        <Icon icon={field.icon as never} />
                        <span>
                          <strong>{field.label}</strong>
                          <small>{actionParameterTypeLabel(field.type, i18n)} - {bindingValue}</small>
                        </span>
                        <em>{actionParameterTypeLabel(field.type, i18n)}</em>
                      </button>
                    );
                  })}
                  {filteredFields.length ? null : (
                    <span className="logic-builder-action-binding-empty">{i18n.t("logic.variableMenuEmpty")}</span>
                  )}
                </div>
              </div>
            ) : null}
          </div>
          <footer>
            <button
              disabled={!value}
              onMouseDown={(event) => {
                event.preventDefault();
                onChange("");
                setOpen(false);
              }}
              type="button"
            >
              {i18n.t("logic.clear")}
            </button>
          </footer>
        </div>
      ) : null}
    </div>
  );
}

export function PathBlockCatalog({
  parentBlockId,
  pathActions,
  pathKey,
  onClose
}: {
  parentBlockId: string;
  pathActions: ControlPathActions;
  pathKey: LogicActionBlockPlacement["parentPath"];
  onClose: () => void;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const actionItems: BlockCatalogItem[] = pathActions.actionTypes.map((action) => ({
    action: () => {
      pathActions.onAddAction(action, { parentBlockId, parentPath: pathKey });
      onClose();
    },
    actionType: action,
    icon: "clean",
    label: actionCatalogLabel(action)
  }));
  const items: BlockCatalogItem[] = [
    { icon: "variable", label: i18n.t("logic.variable"), action: () => pathActions.onAddControlFlowBlock("create_variable") },
    { icon: "search", label: i18n.t("logic.queryObjects"), action: () => pathActions.onAddControlFlowBlock("query_objects") },
    { icon: "git-branch", label: i18n.t("logic.conditional"), action: () => pathActions.onAddControlFlowBlock("condition") },
    { icon: "repeat", label: i18n.t("logic.loop"), action: () => pathActions.onAddControlFlowBlock("loop") },
    { icon: "data-lineage", label: i18n.t("logic.useLlm"), action: pathActions.onAddUseLlm },
    { icon: "search", label: i18n.t("logic.semanticSearch"), action: pathActions.onAddSemanticSearch },
    ...actionItems,
    { icon: "code", label: i18n.t("logic.inlineCodeBlock") },
    { icon: "flows", label: i18n.t("logic.reduceElements") },
    { icon: "time", label: i18n.t("logic.computeWithTimeout") }
  ];
  const filteredItems = normalizedQuery
    ? items.filter((item) => item.label.toLowerCase().includes(normalizedQuery))
    : items;
  const visibleActionItems = filteredItems.filter((item) => item.actionType);
  const fallbackAction = visibleActionItems[0]?.actionType ?? (normalizedQuery ? null : actionItems[0]?.actionType ?? null);
  const visibleActiveAction = visibleActionItems.find((item) => item.actionType?.id === activeActionId)?.actionType ?? null;
  const activeAction = visibleActiveAction ?? fallbackAction;
  const categories = [
    ["action", i18n.t("logic.action"), Math.max(actionItems.length, 0)],
    ["function", i18n.t("logic.function"), 25],
    ["object", i18n.t("logic.object"), 22],
    ["aggregate", i18n.t("logic.aggregate"), 5],
    ["array", i18n.t("logic.array"), 36],
    ["binary", i18n.t("logic.binary"), 6],
    ["boolean", i18n.t("logic.boolean"), 23],
    ["cast", i18n.t("logic.cast"), 16],
    ["data", i18n.t("logic.dataPreparation"), 8]
  ] as const;
  return (
    <div className="logic-builder-block-catalog">
      <div className="logic-builder-block-catalog-search">
        <button className="logic-builder-block-catalog-scope" type="button">
          <Icon icon="cube" />
          <span>{i18n.t("logic.allOntologies")}</span>
          <Icon icon="caret-down" />
        </button>
        <label>
          <Icon icon="search" />
          <input placeholder={i18n.t("logic.searchBlocks")} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        </label>
        <button type="button" onClick={onClose}>{i18n.t("logic.clear")}</button>
        <button aria-label={i18n.t("logic.clear")} type="button" onClick={onClose}><Icon icon="cross" /></button>
      </div>
      <div className="logic-builder-block-catalog-body">
        <nav aria-label={i18n.t("logic.allBlocks")}>
          <button className="is-active" type="button">{i18n.t("logic.all")}</button>
          {categories.map(([id, label, count]) => (
            <button key={id} type="button">
              <span>{label}</span>
              <small>{count}+</small>
            </button>
          ))}
        </nav>
        <div className="logic-builder-block-catalog-list">
          {filteredItems.map((item) => (
            <button
              className={item.actionType?.id === activeAction?.id ? "is-active" : undefined}
              disabled={!item.action}
              key={item.label}
              type="button"
              onFocus={() => {
                if (item.actionType) setActiveActionId(item.actionType.id);
              }}
              onMouseEnter={() => {
                if (item.actionType) setActiveActionId(item.actionType.id);
              }}
              onClick={item.action}
            >
              <Icon icon={item.icon as never} />
              <span>{item.label}</span>
            </button>
          ))}
          <div className="logic-builder-block-catalog-footer">
            <span>{i18n.t("logic.action")}</span>
            <Icon icon="caret-right" />
          </div>
          <div className="logic-builder-block-catalog-footer">
            <span>{i18n.t("logic.aggregate")}</span>
            <Icon icon="caret-right" />
          </div>
        </div>
        <ActionCatalogDetail
          action={activeAction}
          onSelect={(action) => {
            pathActions.onAddAction(action, { parentBlockId, parentPath: pathKey });
            onClose();
          }}
        />
      </div>
    </div>
  );
}

function ActionCatalogDetail({
  action,
  onSelect
}: {
  action: ActionType | null;
  onSelect: (action: ActionType) => void;
}) {
  const i18n = useI18n();
  if (!action) {
    return (
      <aside className="logic-builder-block-catalog-detail is-empty">
        <p>{i18n.t("logic.noNextActions")}</p>
      </aside>
    );
  }
  const title = actionCatalogLabel(action);
  const objectLabel = actionCatalogObjectLabel(action);
  const parameters = action.parameters ?? [];
  const documentation = action.id.startsWith("ontology:") ? "" : action.description?.trim();
  return (
    <aside className="logic-builder-block-catalog-detail" aria-label={title}>
      <header>
        <span className="logic-builder-block-catalog-detail-icon">
          <Icon icon="clean" />
        </span>
        <div>
          <strong>{title}</strong>
          <Tag minimal>{i18n.t("logic.ontologyEdits")}</Tag>
        </div>
      </header>
      <dl>
        <div>
          <dt>{i18n.t("logic.ontologyBinding")}</dt>
          <dd>{objectLabel}</dd>
        </div>
      </dl>
      <section>
        <strong>{i18n.t("logic.parameters")}</strong>
        {parameters.length ? (
          <ul>
            {parameters.map((parameter) => (
              <li key={parameter.id}>
                <Icon icon="citation" />
                <span>{parameter.label ?? parameter.id}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{i18n.t("logic.noConfigurationNeeded")}</p>
        )}
      </section>
      <p className="logic-builder-block-catalog-detail-doc">
        {documentation || i18n.t("logic.noDocumentationProvided")}
      </p>
      <button className="logic-builder-block-catalog-detail-select" type="button" onClick={() => onSelect(action)}>
        {i18n.t("logic.selectAction")}
      </button>
    </aside>
  );
}

function actionCatalogLabel(action: ActionType): string {
  return action.name ?? action.title ?? action.id;
}

function actionCatalogObjectLabel(action: ActionType): string {
  const titleObjectLabel = actionCatalogLabel(action).replace(/^(Create|Edit|Modify|Delete)\s+/i, "").trim();
  if (titleObjectLabel && titleObjectLabel !== actionCatalogLabel(action)) return titleObjectLabel;
  return action.ontology?.primaryObjectType ?? action.objectTypes?.[0] ?? action.id;
}

function actionParameterIcon(type: string | undefined): string {
  switch (type) {
    case "number":
      return "numerical";
    case "boolean":
      return "toggle";
    case "array":
      return "array";
    case "file":
      return "paperclip";
    case "object_ref":
      return "cube";
    case "enum":
      return "list";
    case "string":
    default:
      return "citation";
  }
}

function actionParameterTypeLabel(type: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  switch (type) {
    case "number":
      return i18n.t("logic.valueTypeNumber");
    case "boolean":
      return i18n.t("logic.valueTypeBoolean");
    case "array":
      return i18n.t("logic.valueTypeArray");
    case "object_ref":
      return i18n.t("logic.object");
    case "file":
      return "File";
    case "enum":
      return "Enum";
    case "string":
    default:
      return i18n.t("logic.string");
  }
}
