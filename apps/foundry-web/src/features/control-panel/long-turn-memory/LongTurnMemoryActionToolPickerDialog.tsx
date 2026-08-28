import { Button, FormGroup, HTMLSelect, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { LongTurnMemoryAgentActionTypeOption } from "./longTurnMemoryAgentDerivedState";

export function LongTurnMemoryActionToolPickerDialog({
  actionPickerQuery,
  onClose,
  onConfirmSelection,
  onQueryChange,
  visibleActionTypeOptions
}: {
  actionPickerQuery: string;
  onClose: () => void;
  onConfirmSelection: () => void;
  onQueryChange: (query: string) => void;
  visibleActionTypeOptions: LongTurnMemoryAgentActionTypeOption[];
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
            value={actionPickerQuery}
            placeholder={i18n.t("aipControl.longTurnMemory.searchActionTypes")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
          />
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-action-picker-body">
          <aside>
            <strong>{i18n.t("aipControl.longTurnMemory.filters")}</strong>
            <FormGroup label={i18n.t("aipControl.longTurnMemory.objectType")} labelFor="agent-action-object-type-filter">
              <InputGroup id="agent-action-object-type-filter" value={i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")} readOnly />
            </FormGroup>
          </aside>
          <main>
            {visibleActionTypeOptions.map((option) => (
              <Button
                key={option.id}
                className="aip-control-long-turn-action-picker-option is-selected"
                icon="clean"
                minimal
                onClick={onConfirmSelection}
              >
                <span>
                  <strong>{option.title}</strong>
                  <small>{option.id}</small>
                </span>
                <Tag minimal>{option.subtitle}</Tag>
              </Button>
            ))}
            {!visibleActionTypeOptions.length ? (
              <NonIdealState icon="search" title={i18n.t("aipControl.longTurnMemory.noActionTypes")} description={i18n.t("aipControl.longTurnMemory.noActionTypesHint")} />
            ) : null}
          </main>
          <section>
            <h3>{i18n.t("aipControl.longTurnMemory.selectionOverview")}</h3>
            <p>{visibleActionTypeOptions[0]?.description ?? i18n.t("aipControl.longTurnMemory.noActionTypesHint")}</p>
          </section>
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button intent="primary" disabled={!visibleActionTypeOptions.length} onClick={onConfirmSelection}>
            {i18n.t("aipControl.longTurnMemory.confirmSelection")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
