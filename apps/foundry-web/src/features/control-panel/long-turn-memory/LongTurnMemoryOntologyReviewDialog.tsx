import { Button, Icon, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_MEMORY_ACTION_TYPES,
  AGENT_MEMORY_ONTOLOGY_PROPERTIES,
  AGENT_MEMORY_REVIEW_CHANGES,
  type OntologyReviewTab
} from "./longTurnMemoryAgentMemoryActionModel";

export function LongTurnMemoryOntologyReviewDialog({
  onClose,
  onSave,
  open,
  reviewTab,
  setReviewTab
}: {
  onClose: () => void;
  onSave: () => void;
  open: boolean;
  reviewTab: OntologyReviewTab;
  setReviewTab: Dispatch<SetStateAction<OntologyReviewTab>>;
}) {
  const i18n = useI18n();
  if (!open) return null;

  return (
    <div
      className="aip-control-long-turn-review-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section className="aip-control-long-turn-review-modal" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.reviewChanges")}</strong>
          <Button aria-label={i18n.t("aipControl.longTurnMemory.closeReviewChanges")} icon="cross" minimal onClick={onClose} />
        </header>
        <nav className="aip-control-long-turn-review-tabs" aria-label={i18n.t("aipControl.longTurnMemory.reviewChanges")}>
          {([
            ["all", "reviewAllChanges", 42, "changes"] as const,
            ["warnings", "reviewWarnings", 1, "warning-sign"] as const,
            ["errors", "reviewErrors", 0, "error"] as const,
            ["transitions", "reviewTransitions", 0, "exchange"] as const,
            ["conflicts", "reviewConflicts", 0, "layout-grid"] as const
          ]).map(([tabId, labelKey, count, icon]) => (
            <Button
              key={tabId}
              className={reviewTab === tabId ? "is-active" : ""}
              minimal
              onClick={() => setReviewTab(tabId)}
            >
              <Icon icon={icon} />
              {i18n.t(`aipControl.longTurnMemory.${labelKey}`)}
              <Tag minimal>{count}</Tag>
            </Button>
          ))}
        </nav>
        <div className="aip-control-long-turn-review-body">
          {reviewTab === "all" ? (
            <article className="aip-control-long-turn-review-change-card">
              <header>
                <div>
                  <Icon icon="predictive-analysis" />
                  <strong>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")}</strong>
                </div>
                <Tag intent={Intent.SUCCESS} minimal>{i18n.t("aipControl.longTurnMemory.reviewCreated")}</Tag>
              </header>
              <section>
                <h4>{i18n.t("aipControl.longTurnMemory.reviewGeneralInformation")}</h4>
                <div className="aip-control-long-turn-review-fields">
                  {AGENT_MEMORY_REVIEW_CHANGES.map((change) => {
                    const previous = "previousKey" in change ? i18n.t(change.previousKey) : change.previous;
                    const next = "nextKey" in change ? i18n.t(change.nextKey) : change.next;
                    return (
                      <div key={change.id}>
                        <span>{i18n.t(change.labelKey)}</span>
                        <strong>
                          {previous ? <em>{previous}</em> : null}
                          {next}
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </section>
              <section>
                <h4>{i18n.t("aipControl.longTurnMemory.reviewDatasources")}</h4>
                <div className="aip-control-long-turn-review-fields">
                  <div>
                    <span>{i18n.t("aipControl.longTurnMemory.ontologyProperties")}</span>
                    <strong>{AGENT_MEMORY_ONTOLOGY_PROPERTIES.length}</strong>
                  </div>
                  <div>
                    <span>{i18n.t("aipControl.longTurnMemory.actionTypes")}</span>
                    <strong>{AGENT_MEMORY_ACTION_TYPES.length}</strong>
                  </div>
                </div>
              </section>
            </article>
          ) : (
            <NonIdealState
              icon={reviewTab === "warnings" ? "warning-sign" : "tick-circle"}
              title={i18n.t(`aipControl.longTurnMemory.${reviewTab === "warnings" ? "reviewWarningsTitle" : "reviewNoIssuesTitle"}`)}
              description={i18n.t(`aipControl.longTurnMemory.${reviewTab === "warnings" ? "reviewWarningsDescription" : "reviewNoIssuesDescription"}`)}
            />
          )}
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("aipControl.longTurnMemory.discardChanges")}</Button>
          <Button
            intent={Intent.SUCCESS}
            rightIcon="caret-down"
            onClick={onSave}
          >
            {i18n.t("aipControl.longTurnMemory.saveToOntology")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
