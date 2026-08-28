import { Button, Icon, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { LongTurnMemoryKnowledgeSourcePickerOption } from "./longTurnMemoryAgentDerivedState";

export function LongTurnMemoryKnowledgeSourcePickerDialog({
  knowledgePickerDatasetId,
  knowledgePickerOptions,
  knowledgePickerQuery,
  onClose,
  onDatasetChange,
  onQueryChange,
  onSave,
  visibleKnowledgePickerOptions
}: {
  knowledgePickerDatasetId: string;
  knowledgePickerOptions: LongTurnMemoryKnowledgeSourcePickerOption[];
  knowledgePickerQuery: string;
  onClose: () => void;
  onDatasetChange: (datasetId: string) => void;
  onQueryChange: (query: string) => void;
  onSave: () => void;
  visibleKnowledgePickerOptions: LongTurnMemoryKnowledgeSourcePickerOption[];
}) {
  const i18n = useI18n();
  const selectedKnowledgeOption = knowledgePickerOptions.find((option) => option.id === knowledgePickerDatasetId);

  return (
    <div
      className="aip-control-long-turn-knowledge-picker-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="aip-control-long-turn-knowledge-picker" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.knowledgePickerTitle")}</strong>
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-knowledge-picker-body">
          <aside>
            <InputGroup
              leftIcon="search"
              value={knowledgePickerQuery}
              placeholder={i18n.t("aipControl.longTurnMemory.searchKnowledgeSources")}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
            />
            <div>
              {visibleKnowledgePickerOptions.map((option) => (
                <Button
                  key={option.id}
                  className={`aip-control-long-turn-knowledge-picker-option${knowledgePickerDatasetId === option.id ? " is-selected" : ""}`}
                  icon={option.icon}
                  minimal
                  onClick={() => onDatasetChange(option.id)}
                >
                  <span>
                    <strong>{option.title}</strong>
                    <small>{option.id}</small>
                  </span>
                  <Tag minimal>{option.subtitle}</Tag>
                </Button>
              ))}
              {!visibleKnowledgePickerOptions.length ? (
                <NonIdealState
                  icon="search"
                  title={i18n.t("aipControl.longTurnMemory.noKnowledgeSources")}
                  description={i18n.t("aipControl.longTurnMemory.noKnowledgeSourcesHint")}
                />
              ) : null}
            </div>
          </aside>
          <main>
            <h3>{i18n.t("aipControl.longTurnMemory.selectedKnowledgeSource")}</h3>
            <p>{i18n.t("aipControl.longTurnMemory.knowledgePickerHint")}</p>
            <article>
              <Icon icon={selectedKnowledgeOption?.icon ?? "database"} />
              <span>
                <strong>{selectedKnowledgeOption?.title ?? knowledgePickerDatasetId}</strong>
                <small>{knowledgePickerDatasetId}</small>
              </span>
            </article>
          </main>
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button intent="primary" disabled={!knowledgePickerDatasetId} onClick={onSave}>
            {i18n.t("common.save")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
