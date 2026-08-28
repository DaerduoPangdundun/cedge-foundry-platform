import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../shared/types";
import { InitialBuilderCanvas as DefaultInitialBuilderCanvas } from "./draft/InitialBuilderCanvas";
import { SemanticSearchBuilderCanvas as DefaultSemanticSearchBuilderCanvas } from "./semantic-search/SemanticSearchBuilderCanvas";
import { UseLlmBuilderCanvas as DefaultUseLlmBuilderCanvas } from "./use-llm/UseLlmBuilderCanvas";
import type { LogicDraftBuilderConfig } from "../logic-models";
import type { LogicBuilderAddBlockKind } from "./control-flow/control-flow-shared";
import type { LogicInputPatch } from "./shared/InputInterfaceCard";

type ConfiguredBuilderCanvasComponents = {
  InitialBuilderCanvas?: typeof DefaultInitialBuilderCanvas;
  SemanticSearchBuilderCanvas?: typeof DefaultSemanticSearchBuilderCanvas;
  UseLlmBuilderCanvas?: typeof DefaultUseLlmBuilderCanvas;
};

export function ConfiguredBuilderCanvas({
  actionTypes,
  canPasteBlock,
  components,
  definition,
  draftConfig,
  debuggerOpen,
  functionDefinitions = [],
  modelOptions,
  ontology,
  semanticSearch,
  useLlm,
  useLlmBlockLabel,
  onAddAction,
  onAddControlFlowBlock,
  onAddFunction,
  onAddInput,
  onAddSemanticSearch,
  onAddUseLlm,
  onCopyBlock,
  onDraftConfigChange,
  onOpenAipControl,
  onPasteBlock,
  onRemoveInput,
  onReorderInput,
  onRunPreview,
  onUpdateActionInputBinding,
  onUpdateBlockCondition,
  onUpdateBlockConfiguration = () => undefined,
  onUpdateBlockInputRefs,
  onUpdateBlockLabel,
  onUpdateBlockLoopConfiguration,
  onUpdateInput
}: {
  actionTypes: ActionType[];
  canPasteBlock: boolean;
  components?: ConfiguredBuilderCanvasComponents;
  definition: LogicFunctionDefinition;
  draftConfig: LogicDraftBuilderConfig;
  debuggerOpen: boolean;
  functionDefinitions?: LogicFunctionDefinition[];
  modelOptions: string[];
  ontology: OntologyRegistryResponse | null;
  semanticSearch: boolean;
  useLlm: boolean;
  useLlmBlockLabel: string;
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onAddInput: () => void;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onCopyBlock: (blockId: string) => void;
  onDraftConfigChange: (patch: Partial<LogicDraftBuilderConfig>) => void;
  onOpenAipControl: () => void;
  onPasteBlock: (placement?: LogicActionBlockPlacement) => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onRunPreview: () => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
  onUpdateBlockCondition: (blockId: string, condition: string) => void;
  onUpdateBlockConfiguration?: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateBlockInputRefs: (blockId: string, inputRefs: string[]) => void;
  onUpdateBlockLabel: (blockId: string, label: string) => void;
  onUpdateBlockLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
}) {
  const InitialBuilderCanvas = components?.InitialBuilderCanvas ?? DefaultInitialBuilderCanvas;
  const SemanticSearchBuilderCanvas = components?.SemanticSearchBuilderCanvas ?? DefaultSemanticSearchBuilderCanvas;
  const UseLlmBuilderCanvas = components?.UseLlmBuilderCanvas ?? DefaultUseLlmBuilderCanvas;

  if (useLlm) {
    return (
      <UseLlmBuilderCanvas
        blocks={definition.blocks}
        actionTypes={actionTypes}
        blockName={useLlmBlockLabel}
        functionDefinitions={functionDefinitions}
        canPasteBlock={canPasteBlock}
        config={draftConfig}
        debuggerOpen={debuggerOpen}
        inputs={definition.inputs}
        outputs={definition.outputs}
        modelOptions={modelOptions}
        ontology={ontology}
        onAddSemanticSearch={onAddSemanticSearch}
        onAddUseLlm={onAddUseLlm}
        onAddControlFlowBlock={onAddControlFlowBlock}
        onAddFunction={onAddFunction}
        onAddAction={onAddAction}
        onAddInput={onAddInput}
        onCopyBlock={onCopyBlock}
        onConfigChange={onDraftConfigChange}
        onPasteBlock={onPasteBlock}
        onRemoveInput={onRemoveInput}
        onReorderInput={onReorderInput}
        onUpdateInput={onUpdateInput}
        onUpdateBlockLabel={onUpdateBlockLabel}
        onUpdateBlockCondition={onUpdateBlockCondition}
        onUpdateBlockConfiguration={onUpdateBlockConfiguration}
        onUpdateBlockInputRefs={onUpdateBlockInputRefs}
        onUpdateBlockLoopConfiguration={onUpdateBlockLoopConfiguration}
        onUpdateActionInputBinding={onUpdateActionInputBinding}
        onBlockNameChange={(label) => onUpdateBlockLabel("use-llm", label)}
        onOpenAipControl={onOpenAipControl}
        onRunPreview={onRunPreview}
      />
    );
  }

  if (semanticSearch) {
    return (
      <SemanticSearchBuilderCanvas
        blocks={definition.blocks}
        actionTypes={actionTypes}
        functionDefinitions={functionDefinitions}
        canPasteBlock={canPasteBlock}
        inputs={definition.inputs}
        ontology={ontology}
        outputs={definition.outputs}
        onAddSemanticSearch={onAddSemanticSearch}
        onAddUseLlm={onAddUseLlm}
        onAddControlFlowBlock={onAddControlFlowBlock}
        onAddFunction={onAddFunction}
        onAddAction={onAddAction}
        onAddInput={onAddInput}
        onCopyBlock={onCopyBlock}
        onPasteBlock={onPasteBlock}
        onRemoveInput={onRemoveInput}
        onReorderInput={onReorderInput}
        onUpdateInput={onUpdateInput}
        onUpdateBlockLabel={onUpdateBlockLabel}
        onUpdateBlockCondition={onUpdateBlockCondition}
        onUpdateBlockConfiguration={onUpdateBlockConfiguration}
        onUpdateBlockInputRefs={onUpdateBlockInputRefs}
        onUpdateBlockLoopConfiguration={onUpdateBlockLoopConfiguration}
        onUpdateActionInputBinding={onUpdateActionInputBinding}
      />
    );
  }

  return (
    <InitialBuilderCanvas
      blocks={definition.blocks}
      actionTypes={actionTypes}
      functionDefinitions={functionDefinitions}
      canPasteBlock={canPasteBlock}
      inputs={definition.inputs}
      ontology={ontology}
      outputs={definition.outputs}
      onAddSemanticSearch={onAddSemanticSearch}
      onAddUseLlm={onAddUseLlm}
      onAddControlFlowBlock={onAddControlFlowBlock}
      onAddFunction={onAddFunction}
      onAddAction={onAddAction}
      onAddInput={onAddInput}
      onCopyBlock={onCopyBlock}
      onPasteBlock={onPasteBlock}
      onRemoveInput={onRemoveInput}
      onReorderInput={onReorderInput}
      onUpdateInput={onUpdateInput}
      onUpdateBlockLabel={onUpdateBlockLabel}
      onUpdateBlockCondition={onUpdateBlockCondition}
      onUpdateBlockConfiguration={onUpdateBlockConfiguration}
      onUpdateBlockInputRefs={onUpdateBlockInputRefs}
      onUpdateBlockLoopConfiguration={onUpdateBlockLoopConfiguration}
      onUpdateActionInputBinding={onUpdateActionInputBinding}
    />
  );
}
