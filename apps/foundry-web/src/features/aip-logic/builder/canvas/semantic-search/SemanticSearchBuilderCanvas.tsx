import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import { ControlFlowBlocks } from "../control-flow/ControlFlowBlocks";
import type { LogicBuilderAddBlockKind } from "../control-flow/control-flow-shared";
import { LogicBuilderAddBlockToolbar } from "../shared/CanvasControls";
import type { LogicInputPatch } from "../shared/InputInterfaceCard";
import { SemanticSearchBlock, SemanticSearchInputCard } from "./SemanticSearchBlocks";

export function SemanticSearchBuilderCanvas({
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
  const semanticSearchBlock = blocks.find((block) => block.id === "semantic-search" || block.kind === "execute_function");
  const semanticSearchLabel = semanticSearchBlock
    ? logicDisplayText(semanticSearchBlock.label, i18n, i18n.t("logic.semanticSearch"))
    : i18n.t("logic.semanticSearch");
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
      <SemanticSearchBlock
        blockLabel={semanticSearchLabel}
        configured={false}
        inputs={inputs}
        ontology={ontology}
        semanticSearch={semanticSearchBlock?.semanticSearch}
        onBlockLabelChange={semanticSearchBlock ? (label) => onUpdateBlockLabel(semanticSearchBlock.id, label) : undefined}
        onConfigurationChange={semanticSearchBlock
          ? (semanticSearch) => onUpdateBlockConfiguration(semanticSearchBlock.id, { semanticSearch })
          : undefined}
        onCopyBlock={semanticSearchBlock ? () => onCopyBlock(semanticSearchBlock.id) : undefined}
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

      <div className="logic-builder-initial-blocks">
        <span>{i18n.t("logic.addBlock")}</span>
        <LogicBuilderAddBlockToolbar
          active="semantic"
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

      <section className="logic-builder-output-card is-semantic">
        <header>
          <Icon icon="arrow-top-right" />
          <strong>{i18n.t("logic.output")}</strong>
        </header>
        <p>{i18n.t("logic.outputDescription")}</p>
        <label className="logic-builder-output-select">
          {i18n.t("logic.selectBlock")}
          <select disabled value={semanticSearchLabel}>
            <option>{semanticSearchLabel}</option>
          </select>
        </label>
      </section>
    </div>
  );
}
