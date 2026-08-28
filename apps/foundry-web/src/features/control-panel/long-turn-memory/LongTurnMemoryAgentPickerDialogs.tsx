import type { AgentOntologyContextOption } from "./longTurnMemoryAgentDemoModel";
import type {
  LongTurnMemoryAgentActionTypeOption,
  LongTurnMemoryKnowledgeSourcePickerOption
} from "./longTurnMemoryAgentDerivedState";
import { LongTurnMemoryActionToolPickerDialog } from "./LongTurnMemoryActionToolPickerDialog";
import { LongTurnMemoryKnowledgeSourcePickerDialog } from "./LongTurnMemoryKnowledgeSourcePickerDialog";
import { LongTurnMemoryOntologyContextPickerDialog } from "./LongTurnMemoryOntologyContextPickerDialog";

export function LongTurnMemoryAgentPickerDialogs({
  actionPickerOpen,
  actionPickerQuery,
  knowledgePickerDatasetId,
  knowledgePickerOpen,
  knowledgePickerOptions,
  knowledgePickerQuery,
  onActionPickerClose,
  onActionPickerQueryChange,
  onConfirmActionToolSelection,
  onConfirmOntologyContext,
  onKnowledgePickerClose,
  onKnowledgePickerDatasetChange,
  onKnowledgePickerQueryChange,
  onOntologyPickerClose,
  onOntologyPickerQueryChange,
  onOntologySelectionChange,
  onSaveKnowledgeSource,
  ontologyPickerOpen,
  ontologyPickerQuery,
  ontologySelectedContextId,
  selectedOntologyContext,
  visibleActionTypeOptions,
  visibleKnowledgePickerOptions,
  visibleOntologyContextOptions
}: {
  actionPickerOpen: boolean;
  actionPickerQuery: string;
  knowledgePickerDatasetId: string;
  knowledgePickerOpen: boolean;
  knowledgePickerOptions: LongTurnMemoryKnowledgeSourcePickerOption[];
  knowledgePickerQuery: string;
  onActionPickerClose: () => void;
  onActionPickerQueryChange: (query: string) => void;
  onConfirmActionToolSelection: () => void;
  onConfirmOntologyContext: () => void;
  onKnowledgePickerClose: () => void;
  onKnowledgePickerDatasetChange: (datasetId: string) => void;
  onKnowledgePickerQueryChange: (query: string) => void;
  onOntologyPickerClose: () => void;
  onOntologyPickerQueryChange: (query: string) => void;
  onOntologySelectionChange: (contextId: string) => void;
  onSaveKnowledgeSource: () => void;
  ontologyPickerOpen: boolean;
  ontologyPickerQuery: string;
  ontologySelectedContextId: string;
  selectedOntologyContext: AgentOntologyContextOption;
  visibleActionTypeOptions: LongTurnMemoryAgentActionTypeOption[];
  visibleKnowledgePickerOptions: LongTurnMemoryKnowledgeSourcePickerOption[];
  visibleOntologyContextOptions: AgentOntologyContextOption[];
}) {
  return (
    <>
      {knowledgePickerOpen ? (
        <LongTurnMemoryKnowledgeSourcePickerDialog
          knowledgePickerDatasetId={knowledgePickerDatasetId}
          knowledgePickerOptions={knowledgePickerOptions}
          knowledgePickerQuery={knowledgePickerQuery}
          onClose={onKnowledgePickerClose}
          onDatasetChange={onKnowledgePickerDatasetChange}
          onQueryChange={onKnowledgePickerQueryChange}
          onSave={onSaveKnowledgeSource}
          visibleKnowledgePickerOptions={visibleKnowledgePickerOptions}
        />
      ) : null}

      {actionPickerOpen ? (
        <LongTurnMemoryActionToolPickerDialog
          actionPickerQuery={actionPickerQuery}
          onClose={onActionPickerClose}
          onConfirmSelection={onConfirmActionToolSelection}
          onQueryChange={onActionPickerQueryChange}
          visibleActionTypeOptions={visibleActionTypeOptions}
        />
      ) : null}

      {ontologyPickerOpen ? (
        <LongTurnMemoryOntologyContextPickerDialog
          onClose={onOntologyPickerClose}
          onConfirmSelection={onConfirmOntologyContext}
          onQueryChange={onOntologyPickerQueryChange}
          onSelectionChange={onOntologySelectionChange}
          ontologyPickerQuery={ontologyPickerQuery}
          ontologySelectedContextId={ontologySelectedContextId}
          selectedOntologyContext={selectedOntologyContext}
          visibleOntologyContextOptions={visibleOntologyContextOptions}
        />
      ) : null}
    </>
  );
}
