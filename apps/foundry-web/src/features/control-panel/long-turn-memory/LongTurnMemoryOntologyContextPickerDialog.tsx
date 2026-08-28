import { Button, HTMLSelect, Icon, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_ONTOLOGY_CONTEXT_GROUPS,
  agentOntologyContextRetrievalMode,
  agentOntologyContextTitle,
  type AgentOntologyContextOption
} from "./longTurnMemoryAgentDemoModel";

export function LongTurnMemoryOntologyContextPickerDialog({
  onClose,
  onConfirmSelection,
  onQueryChange,
  onSelectionChange,
  ontologyPickerQuery,
  ontologySelectedContextId,
  selectedOntologyContext,
  visibleOntologyContextOptions
}: {
  onClose: () => void;
  onConfirmSelection: () => void;
  onQueryChange: (query: string) => void;
  onSelectionChange: (contextId: string) => void;
  ontologyPickerQuery: string;
  ontologySelectedContextId: string;
  selectedOntologyContext: AgentOntologyContextOption;
  visibleOntologyContextOptions: AgentOntologyContextOption[];
}) {
  const i18n = useI18n();

  return (
    <div
      className="aip-control-long-turn-knowledge-picker-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="aip-control-long-turn-knowledge-picker aip-control-long-turn-action-picker" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <HTMLSelect value="all" options={[{ label: i18n.t("aipControl.longTurnMemory.allOntologies"), value: "all" }]} />
          <InputGroup
            leftIcon="search"
            value={ontologyPickerQuery}
            placeholder={i18n.t("aipControl.longTurnMemory.searchObjectTypes")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
          />
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-action-picker-body">
          <aside>
            <strong>{i18n.t("aipControl.longTurnMemory.filters")}</strong>
            <Button className="aip-control-long-turn-action-picker-filter is-selected" minimal>
              <span>{i18n.t("aipControl.longTurnMemory.all")}</span>
            </Button>
            <Button className="aip-control-long-turn-action-picker-filter" minimal>
              <span>{i18n.t("aipControl.longTurnMemory.favorites")}</span>
            </Button>
            <strong>{i18n.t("aipControl.longTurnMemory.groups")}</strong>
            {AGENT_ONTOLOGY_CONTEXT_GROUPS.map((group) => (
              <Button
                key={group.id}
                className={`aip-control-long-turn-action-picker-filter${group.title === selectedOntologyContext.group ? " is-selected" : ""}`}
                minimal
              >
                <span>{group.title}</span>
                <Tag minimal>{group.count}</Tag>
              </Button>
            ))}
          </aside>
          <main>
            <header className="aip-control-long-turn-object-type-results-header">
              <span>
                <strong>{i18n.t("aipControl.longTurnMemory.objectTypes")}</strong>
                <small>
                  {ontologyPickerQuery.trim()
                    ? i18n.t("aipControl.longTurnMemory.resultsForQuery", { query: ontologyPickerQuery.trim() })
                    : i18n.t("aipControl.longTurnMemory.allOntologies")}
                </small>
              </span>
              <Tag minimal>{visibleOntologyContextOptions.length}</Tag>
            </header>
            {visibleOntologyContextOptions.map((option) => (
              <Button
                key={option.id}
                className={`aip-control-long-turn-action-picker-option${ontologySelectedContextId === option.id ? " is-selected" : ""}`}
                icon="diagram-tree"
                minimal
                onClick={() => onSelectionChange(option.id)}
              >
                <span>
                  <strong>{agentOntologyContextTitle(option, i18n)}</strong>
                  <small>{option.group} / {agentOntologyContextRetrievalMode(option, i18n)}</small>
                </span>
                <Tag minimal>{option.objectCount}</Tag>
              </Button>
            ))}
            {!visibleOntologyContextOptions.length ? (
              <NonIdealState icon="search" title={i18n.t("aipControl.longTurnMemory.noObjectTypes")} description={i18n.t("aipControl.longTurnMemory.noObjectTypesHint")} />
            ) : null}
          </main>
          <section>
            <h3>{i18n.t("aipControl.longTurnMemory.selectionOverview")}</h3>
            <p>{agentOntologyContextRetrievalMode(selectedOntologyContext, i18n)}</p>
            <article className="aip-control-long-turn-object-type-summary">
              <Icon icon="diagram-tree" />
              <span>
                <strong>{agentOntologyContextTitle(selectedOntologyContext, i18n)}</strong>
                <small>{selectedOntologyContext.group}</small>
              </span>
              <Tag minimal>{selectedOntologyContext.objectCount}</Tag>
            </article>
            <small>{i18n.t("aipControl.longTurnMemory.ontologyContextPickerHint")}</small>
          </section>
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button intent="primary" disabled={!visibleOntologyContextOptions.length} onClick={onConfirmSelection}>
            {i18n.t("aipControl.longTurnMemory.confirmSelection")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
