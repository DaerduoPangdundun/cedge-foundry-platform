import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { ControlFlowBlocks } from "../control-flow/ControlFlowBlocks";
import type { LogicBuilderAddBlockKind } from "../control-flow/control-flow-shared";
import type { LogicInputPatch } from "../shared/InputInterfaceCard";
import { LogicInputInterfaceCard } from "../shared/InputInterfaceCard";
import { LogicBuilderAddBlockToolbar } from "../shared/CanvasControls";

export function InitialBuilderCanvas({
  blocks,
  actionTypes,
  canPasteBlock,
  inputs,
  functionDefinitions = [],
  ontology,
  outputs,
  onAddSemanticSearch,
  onAddUseLlm,
  onAddControlFlowBlock,
  onAddFunction,
  onAddAction,
  onAddInput,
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
  onUpdateActionInputBinding
}: {
  blocks: LogicBlockDefinition[];
  actionTypes: ActionType[];
  canPasteBlock: boolean;
  inputs: LogicParameterDefinition[];
  functionDefinitions?: LogicFunctionDefinition[];
  ontology: OntologyRegistryResponse | null;
  outputs: LogicParameterDefinition[];
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddInput: () => void;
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
}) {
  const i18n = useI18n();
  return (
    <div className="logic-builder-initial-flow-content">
      <LogicInputInterfaceCard
        inputs={inputs}
        ontology={ontology}
        onAddInput={onAddInput}
        onRemoveInput={onRemoveInput}
        onReorderInput={onReorderInput}
        onUpdateInput={onUpdateInput}
      />

      <ControlFlowBlocks
        actionTypes={actionTypes}
        blocks={blocks}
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

      <div
        aria-label={`${i18n.t("logic.startWithTemplate")}: ${i18n.t("logic.templateRagTitle")}`}
        className="logic-builder-initial-blocks"
      >
        <span>{i18n.t("logic.addBlock")}</span>
        <LogicBuilderAddBlockToolbar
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

      <section className="logic-builder-output-card is-empty">
        <header className="logic-builder-card-header">
          <span>
            <Icon icon="arrow-top-right" />
            <strong>{i18n.t("logic.output")}</strong>
          </span>
        </header>
        <div className="logic-builder-output-empty">
          <p>{i18n.t("logic.outputEmptyDescription")}</p>
          <div className="logic-builder-output-preview" aria-hidden="true">
            <span />
            <i />
            <b>{i18n.t("logic.output")}</b>
          </div>
        </div>
      </section>
    </div>
  );
}
