import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import { valueTypeLabel } from "../../logic-run-utils";
import { BlockToolButtonRow, LogicBlockRemovedPlaceholder, useLogicBlockTools } from "../semantic-search/SemanticSearchBlocks";
import { EditableBlockTitle } from "../shared/EditableBlockTitle";
import { ActionBlock } from "./ActionBlocks";
import {
  ArrayToListBlockBody,
  ConditionVariableField,
  ConditionalBlockBody,
  CreateArrayBlockBody,
  CreateVariableBlockBody,
  LoopBlockBody
} from "./ControlFlowBlockBodies";
import { QueryObjectsConfigurationEditor } from "./QueryObjectsConfigurationEditor";
import {
  conditionVariableOptions,
  ControlSection,
  type ActionLogicBlock,
  type ControlFlowBlockKind,
  type ControlPathActions,
  type FunctionLogicBlock
} from "./control-flow-shared";

type RenderedLogicBlock = (LogicBlockDefinition & { kind: ControlFlowBlockKind }) | ActionLogicBlock | FunctionLogicBlock;

export {
  buildConditionExpression,
  parseConditionExpression
} from "./ControlFlowBlockBodies";

export function ControlFlowBlocks({
  actionTypes,
  blocks,
  canPasteBlock = false,
  functionDefinitions = [],
  inputs,
  ontology,
  outputs,
  onAddAction,
  onAddControlFlowBlock,
  onAddSemanticSearch,
  onAddUseLlm,
  onCopyBlock,
  onPasteBlock = () => undefined,
  onUpdateBlockLabel,
  onUpdateCondition,
  onUpdateBlockConfiguration = (blockId, blockPatch) => {
    if (typeof blockPatch.calculationSource === "string") {
      onUpdateCondition(blockId, blockPatch.calculationSource);
    }
  },
  onUpdateInputRefs,
  onUpdateLoopConfiguration,
  onUpdateActionInputBinding
}: {
  actionTypes: ActionType[];
  blocks: LogicBlockDefinition[];
  canPasteBlock?: boolean;
  functionDefinitions?: LogicFunctionDefinition[];
  inputs: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  outputs: LogicParameterDefinition[];
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddControlFlowBlock: (kind: ControlFlowBlockKind) => void;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onCopyBlock?: (blockId: string) => void;
  onPasteBlock?: (placement?: LogicActionBlockPlacement) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateCondition: (blockId: string, condition: string) => void;
  onUpdateBlockConfiguration?: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateInputRefs: (blockId: string, inputRefs: string[]) => void;
  onUpdateLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const pathActions = {
    actionTypes,
    canPasteBlock,
    onAddAction,
    onAddControlFlowBlock,
    onAddSemanticSearch,
    onAddUseLlm,
    onPasteBlock
  };
  return (
    <>
      {blocks
        .filter(isRenderedLogicBlock)
        .filter((block) => block.kind !== "apply_action" || !block.parentBlockId)
        .map((block) => (
          isActionBlock(block) ? (
            <ActionBlock
              actionTypes={actionTypes}
              block={block}
              blocks={blocks}
              inputs={inputs}
              outputs={outputs}
              key={block.id}
              onCopyBlock={onCopyBlock}
              onUpdateBlockConfiguration={onUpdateBlockConfiguration}
              onUpdateBlockLabel={onUpdateBlockLabel}
              onUpdateActionInputBinding={onUpdateActionInputBinding}
            />
          ) : isFunctionBlock(block) ? (
            <FunctionBlock
              block={block}
              blocks={blocks}
              functionDefinition={functionDefinitions.find((definition) => definition.id === block.functionId)}
              inputs={inputs}
              outputs={outputs}
              key={block.id}
              onCopyBlock={onCopyBlock}
              onUpdateBlockLabel={onUpdateBlockLabel}
              onUpdateBlockConfiguration={onUpdateBlockConfiguration}
              onUpdateInputRefs={onUpdateInputRefs}
            />
          ) : (
            <ControlFlowBlock
              block={block}
              blocks={blocks}
              inputs={inputs}
              ontology={ontology}
              outputs={outputs}
              key={block.id}
              pathActions={pathActions}
              onCopyBlock={onCopyBlock}
              onUpdateBlockLabel={onUpdateBlockLabel}
              onUpdateCondition={onUpdateCondition}
              onUpdateBlockConfiguration={onUpdateBlockConfiguration}
              onUpdateInputRefs={onUpdateInputRefs}
              onUpdateLoopConfiguration={onUpdateLoopConfiguration}
              onUpdateActionInputBinding={onUpdateActionInputBinding}
            />
          )
        ))}
    </>
  );
}

function isControlFlowBlock(block: LogicBlockDefinition): block is LogicBlockDefinition & { kind: ControlFlowBlockKind } {
  return block.kind === "condition" || block.kind === "loop" || block.kind === "array_to_list" || block.kind === "create_array" || block.kind === "create_variable" || block.kind === "query_objects";
}

function isRenderedLogicBlock(block: LogicBlockDefinition): block is RenderedLogicBlock {
  return isControlFlowBlock(block) || block.kind === "apply_action" || block.kind === "execute_function";
}

function isActionBlock(block: RenderedLogicBlock): block is ActionLogicBlock {
  return block.kind === "apply_action";
}

function isFunctionBlock(block: RenderedLogicBlock): block is FunctionLogicBlock {
  return block.kind === "execute_function";
}

function FunctionBlock({
  block,
  blocks,
  functionDefinition,
  inputs,
  ontology,
  outputs,
  onCopyBlock,
  onUpdateBlockConfiguration,
  onUpdateBlockLabel,
  onUpdateInputRefs
}: {
  block: FunctionLogicBlock;
  blocks: LogicBlockDefinition[];
  functionDefinition?: LogicFunctionDefinition;
  inputs: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  outputs: LogicParameterDefinition[];
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockConfiguration?: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateInputRefs: (blockId: string, inputRefs: string[]) => void;
}) {
  const i18n = useI18n();
  const blockLabel = logicDisplayText(block.label, i18n, block.functionId ?? i18n.t("logic.function"));
  const isRuntimeEmbedding = block.functionId === "runtime-default-embedding";
  const functionTitle = functionDefinition
    ? logicDisplayText(functionDefinition.title, i18n, functionDefinition.id)
    : isRuntimeEmbedding ? i18n.t("logic.embedding") : block.functionId ?? i18n.t("logic.function");
  const functionDescription = functionDefinition
    ? logicDisplayText(functionDefinition.description, i18n, i18n.t("logic.noDocumentationProvided"))
    : isRuntimeEmbedding
      ? `${i18n.t("logic.textEmbeddingAda002Description")} ${i18n.t("logic.embedding")}`
      : i18n.t("logic.builderToolUnavailable");
  const outputSignature = functionDefinition
    ? functionOutputSignature(functionDefinition, i18n)
    : i18n.t("logic.textEmbeddingOutputSignature");
  const variableOptions = conditionVariableOptions(blocks, block.id, inputs, outputs, i18n);
  const compatibleInputOptionIds = new Set(variableOptions.filter((option) => option.detail === i18n.t("logic.blockOutput")).map((option) => option.id));
  const blockTools = useLogicBlockTools(`${blockLabel}: ${block.inputRefs?.join(", ") ?? ""}`, {
    onCopy: () => onCopyBlock?.(block.id)
  });
  if (blockTools.state.removed) {
    return <LogicBlockRemovedPlaceholder blockLabel={blockLabel} onRestore={blockTools.restore} />;
  }
  const inputRef = block.inputRefs?.[0] ?? "";
  const paramsRef = block.inputRefs?.[1] ?? "";
  const stateClassName = blockTools.state.disabled ? " is-disabled" : blockTools.state.collapsed ? " is-collapsed" : "";
  return (
    <article className={`logic-builder-control-block${stateClassName}`}>
      <span className="logic-builder-block-description">{i18n.t("logic.addDescription")}</span>
      <span className="logic-builder-block-handle" aria-hidden="true">
        ::
      </span>
      <header>
        <div className="logic-builder-control-title">
          <Icon icon="function" />
          <EditableBlockTitle
            disabled={blockTools.state.disabled || !onUpdateBlockLabel}
            fallback={block.functionId ?? i18n.t("logic.function")}
            value={blockLabel}
            onChange={(label) => onUpdateBlockLabel?.(block.id, label)}
          />
          <Tag minimal>{functionDefinition?.version ?? (isRuntimeEmbedding ? "1.133.0" : i18n.t("logic.builderToolUnavailable"))}</Tag>
          <span aria-hidden="true">-&gt;</span>
          <Tag minimal>{outputSignature}</Tag>
        </div>
        <Tag className="logic-builder-output-badge" minimal>
          {i18n.t("logic.output")}
        </Tag>
        <BlockToolButtonRow blockLabel={blockLabel} includeCollapse noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
      </header>
      {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}
      <div className="logic-builder-control-body">
        <ControlSection title={`${functionTitle} | ${i18n.t("logic.functionInput")}`}>
          {functionDefinition?.inputs.length ? functionDefinition.inputs.map((input, index) => {
            const value = block.inputBindings?.[input.id] ?? block.inputRefs?.[index] ?? "";
            return (
              <div className="logic-builder-condition-row logic-builder-function-param-row" key={input.id}>
                <label className="logic-builder-function-param-label">{logicDisplayText(input.label, i18n, input.id)}</label>
                <ConditionVariableField
                  disabled={blockTools.state.disabled}
                  icon="function"
                  options={variableOptions}
                  placeholder={i18n.t("logic.selectVariableOrValue")}
                  compatibleOptionIds={compatibleInputOptionIds}
                  value={value}
                  onChange={(nextValue) => onUpdateFunctionInput(block, input.id, nextValue, functionDefinition, onUpdateBlockConfiguration ?? (() => undefined), onUpdateInputRefs)}
                />
              </div>
            );
          }) : (
            <>
              <div className="logic-builder-condition-row logic-builder-function-param-row">
                <label className="logic-builder-function-param-label">{i18n.t("logic.requiredInputs")}</label>
                <ConditionVariableField
                  disabled={blockTools.state.disabled}
                  icon="function"
                  options={variableOptions}
                  placeholder={i18n.t("logic.selectVariableOrValue")}
                  compatibleOptionIds={compatibleInputOptionIds}
                  value={inputRef}
                  onChange={(value) => onUpdateInputRefs(block.id, [value, paramsRef].filter(Boolean))}
                />
              </div>
              <div className="logic-builder-condition-row logic-builder-function-param-row">
                <label className="logic-builder-function-param-label">{i18n.t("logic.parameters")}</label>
                <ConditionVariableField
                  disabled={blockTools.state.disabled}
                  icon="function"
                  options={variableOptions}
                  placeholder={i18n.t("logic.selectVariableOrValue")}
                  value={paramsRef}
                  onChange={(value) => onUpdateInputRefs(block.id, [inputRef, value].filter(Boolean))}
                />
              </div>
            </>
          )}
          <p>{functionDescription}</p>
        </ControlSection>
      </div>
    </article>
  );
}

function ControlFlowBlock({
  block,
  blocks,
  inputs,
  ontology,
  outputs,
  pathActions,
  onCopyBlock,
  onUpdateBlockLabel,
  onUpdateCondition,
  onUpdateBlockConfiguration,
  onUpdateInputRefs,
  onUpdateLoopConfiguration,
  onUpdateActionInputBinding
}: {
  block: LogicBlockDefinition & { kind: ControlFlowBlockKind };
  blocks: LogicBlockDefinition[];
  inputs: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  outputs: LogicParameterDefinition[];
  pathActions: ControlPathActions;
  onCopyBlock?: (blockId: string) => void;
  onUpdateBlockLabel?: (blockId: string, label: string) => void;
  onUpdateCondition: (blockId: string, condition: string) => void;
  onUpdateBlockConfiguration: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateInputRefs: (blockId: string, inputRefs: string[]) => void;
  onUpdateLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
}) {
  const i18n = useI18n();
  const blockLabel = logicDisplayText(block.label, i18n, controlFlowBlockFallbackLabel(block.kind, i18n));
  const variableOptions = conditionVariableOptions(blocks, block.id, inputs, outputs, i18n);
  const availableValueIds = new Set(variableOptions.map((option) => option.id));
  const availableValues = [
    ...inputs,
    ...outputs.filter((output) =>
      availableValueIds.has(output.id) && !inputs.some((input) => input.id === output.id))
  ];
  const childActionBlocks = blocks.filter((candidate): candidate is ActionLogicBlock =>
    candidate.kind === "apply_action" && candidate.parentBlockId === block.id
  );
  const declaredOutput = block.outputKey
    ? outputs.find((output) => output.id === block.outputKey)
    : undefined;
  const blockTools = useLogicBlockTools(`${blockLabel}: ${block.condition ?? "true"}`, {
    onCopy: () => onCopyBlock?.(block.id)
  });
  if (blockTools.state.removed) {
    return <LogicBlockRemovedPlaceholder blockLabel={blockLabel} onRestore={blockTools.restore} />;
  }

  const stateClassName = blockTools.state.disabled ? " is-disabled" : blockTools.state.collapsed ? " is-collapsed" : "";
  return (
    <article className={`logic-builder-control-block${stateClassName}`}>
      <span className="logic-builder-block-description">{i18n.t("logic.addDescription")}</span>
      <span className="logic-builder-block-handle" aria-hidden="true">
        ::
      </span>
      <header>
        <div className="logic-builder-control-title">
          <Icon icon={controlFlowBlockIcon(block.kind) as never} />
          <EditableBlockTitle
            disabled={blockTools.state.disabled || !onUpdateBlockLabel}
            fallback={controlFlowBlockFallbackLabel(block.kind, i18n)}
            value={blockLabel}
            onChange={(label) => onUpdateBlockLabel?.(block.id, label)}
          />
          <span aria-hidden="true">-&gt;</span>
          <Tag minimal>
            {block.kind === "condition"
              ? i18n.t("logic.string")
              : block.kind === "create_variable"
                ? valueTypeLabel(declaredOutput?.type ?? "number", i18n)
                : block.kind === "query_objects"
                  ? valueTypeLabel(declaredOutput?.type ?? "object_set", i18n)
                : i18n.t("logic.array")}
          </Tag>
        </div>
        <Tag className="logic-builder-output-badge" minimal>
          {i18n.t("logic.output")}
        </Tag>
        <BlockToolButtonRow blockLabel={blockLabel} includeCollapse noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
      </header>
      {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}
      <div className="logic-builder-control-body">
        {block.kind === "condition" ? (
          <ConditionalBlockBody
            block={block}
            disabled={blockTools.state.disabled}
            inputs={inputs}
            outputs={outputs}
            actionBlocks={childActionBlocks}
            actionTypes={pathActions.actionTypes}
            blocks={blocks}
            pathActions={pathActions}
            variableOptions={variableOptions}
            onCopyBlock={onCopyBlock}
            onUpdateBlockLabel={onUpdateBlockLabel}
            onUpdateCondition={onUpdateCondition}
            onUpdateActionInputBinding={onUpdateActionInputBinding}
          />
        ) : block.kind === "array_to_list" ? (
          <ArrayToListBlockBody
            block={block}
            disabled={blockTools.state.disabled}
            variableOptions={variableOptions}
            onUpdateCondition={onUpdateCondition}
          />
        ) : block.kind === "create_array" ? (
          <CreateArrayBlockBody
            block={block}
            disabled={blockTools.state.disabled}
            variableOptions={variableOptions}
            onUpdateInputRefs={onUpdateInputRefs}
          />
        ) : block.kind === "create_variable" ? (
          <CreateVariableBlockBody
            availableValues={availableValues}
            block={block}
            disabled={blockTools.state.disabled}
            onUpdateConfiguration={onUpdateBlockConfiguration}
          />
        ) : block.kind === "query_objects" ? (
          <QueryObjectsConfigurationEditor
            block={block}
            disabled={blockTools.state.disabled}
            ontology={ontology}
            onUpdate={onUpdateBlockConfiguration}
          />
        ) : (
          <LoopBlockBody
            actionBlocks={childActionBlocks}
            actionTypes={pathActions.actionTypes}
            block={block}
            blocks={blocks}
            disabled={blockTools.state.disabled}
            inputs={inputs}
            outputs={outputs}
            pathActions={pathActions}
            variableOptions={variableOptions}
            onCopyBlock={onCopyBlock}
            onUpdateBlockLabel={onUpdateBlockLabel}
            onUpdateCondition={onUpdateCondition}
            onUpdateLoopConfiguration={onUpdateLoopConfiguration}
            onUpdateActionInputBinding={onUpdateActionInputBinding}
          />
        )}
      </div>
    </article>
  );
}

function controlFlowBlockIcon(kind: ControlFlowBlockKind): string {
  if (kind === "condition") return "git-branch";
  if (kind === "array_to_list" || kind === "create_array") return "panel-table";
  if (kind === "create_variable") return "variable";
  if (kind === "query_objects") return "search";
  return "repeat";
}

function functionOutputSignature(
  definition: LogicFunctionDefinition,
  i18n: ReturnType<typeof useI18n>
): string {
  if (!definition.outputs.length) return i18n.t("logic.noValueSet");
  if (definition.outputs.length === 1) return parameterOutputSignature(definition.outputs[0]!, i18n);
  return `Struct{${definition.outputs.map((output) => `${output.id}: ${parameterOutputSignature(output, i18n)}`).join(", ")}}`;
}

function parameterOutputSignature(
  output: LogicParameterDefinition,
  i18n: ReturnType<typeof useI18n>
): string {
  if (output.structFields?.length) {
    return `Struct{${output.structFields.map((field) => `${field.name || field.id}: ${valueTypeLabel(field.type, i18n)}`).join(", ")}}`;
  }
  return valueTypeLabel(output.type, i18n);
}

function onUpdateFunctionInput(
  block: FunctionLogicBlock,
  inputId: string,
  value: string,
  definition: LogicFunctionDefinition,
  onUpdateBlockConfiguration: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void,
  onUpdateInputRefs: (blockId: string, inputRefs: string[]) => void
): void {
  if (block.inputBindings || definition.inputs.some((input) => input.id === inputId)) {
    onUpdateBlockConfiguration(block.id, {
      inputBindings: { ...(block.inputBindings ?? {}), [inputId]: value }
    });
    return;
  }
  onUpdateInputRefs(block.id, [value].filter(Boolean));
}

function controlFlowBlockFallbackLabel(kind: ControlFlowBlockKind, i18n: ReturnType<typeof useI18n>): string {
  if (kind === "condition") return i18n.t("logic.conditional");
  if (kind === "array_to_list") return i18n.t("logic.arrayToList");
  if (kind === "create_array") return i18n.t("logic.createArray");
  if (kind === "create_variable") return i18n.t("logic.createVariable");
  if (kind === "query_objects") return i18n.t("logic.queryObjects");
  return i18n.t("logic.loop");
}
