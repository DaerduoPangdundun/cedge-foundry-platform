import { Button, Card, Icon, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import { AGENT_MEMORY_LOGIC_EXAMPLES } from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicWorkspaceHome({
  logicFileName,
  logicFileSavedAt,
  onCreateLogic,
  onOpenEditor
}: {
  logicFileName: string;
  logicFileSavedAt: string | null;
  onCreateLogic: () => void;
  onOpenEditor: () => void;
}) {
  const i18n = useI18n();

  return (
    <>
      <div className="aip-control-long-turn-logic-hero">
        <h3>{i18n.t("aipControl.longTurnMemory.buildNoCodeOntologyFunctions")}</h3>
        <p>{i18n.t("aipControl.longTurnMemory.buildNoCodeOntologyFunctionsHint")}</p>
      </div>
      <div className="aip-control-long-turn-logic-tabs">
        <strong>{i18n.t("aipControl.longTurnMemory.viewFunctions")}</strong>
        <Tag round intent={Intent.PRIMARY}>{i18n.t("aipControl.longTurnMemory.viewRecents")}</Tag>
        <Tag round>{i18n.t("aipControl.longTurnMemory.viewFavorites")}</Tag>
        <Tag round>{i18n.t("aipControl.longTurnMemory.viewAll")}</Tag>
      </div>
      <Card className="aip-control-long-turn-logic-empty-table">
        <header>
          <span>{i18n.t("aipControl.longTurnMemory.logicFile")}</span>
          <span>{i18n.t("aipControl.longTurnMemory.creator")}</span>
          <span>{i18n.t("aipControl.longTurnMemory.lastEditedByColumn")}</span>
          <span>{i18n.t("aipControl.longTurnMemory.lastViewed")}</span>
        </header>
        {logicFileSavedAt ? (
          <Button className="aip-control-long-turn-logic-file-row" minimal onClick={onOpenEditor}>
            <span><Icon icon="flows" />{logicFileName}</span>
            <span>Gena Coblentz</span>
            <span>{compactDateTimeLabel(logicFileSavedAt)}</span>
            <span>{i18n.t("aipControl.longTurnMemory.justNow")}</span>
          </Button>
        ) : (
          <div className="aip-control-long-turn-logic-empty-state">
            <NonIdealState
              icon="add-to-artifact"
              title={i18n.t("aipControl.longTurnMemory.createFunctionsNoCode")}
              description={i18n.t("aipControl.longTurnMemory.createFunctionsNoCodeHint")}
              action={(
                <Button icon="add" intent={Intent.PRIMARY} onClick={onCreateLogic}>
                  {i18n.t("aipControl.longTurnMemory.createNewLogicFunction")}
                </Button>
              )}
            />
          </div>
        )}
      </Card>
      <section className="aip-control-long-turn-logic-examples">
        <header>
          <h3>{i18n.t("aipControl.longTurnMemory.exploreReferenceExamples")}</h3>
          <p>{i18n.t("aipControl.longTurnMemory.exploreReferenceExamplesHint")}</p>
        </header>
        <div>
          {AGENT_MEMORY_LOGIC_EXAMPLES.map((example) => (
            <Card key={example.id} interactive>
              <span className="control-panel-task-card-icon"><Icon icon={example.icon} /></span>
              <h4>{i18n.t(example.titleKey)}</h4>
              <p>{i18n.t(example.descriptionKey)}</p>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
