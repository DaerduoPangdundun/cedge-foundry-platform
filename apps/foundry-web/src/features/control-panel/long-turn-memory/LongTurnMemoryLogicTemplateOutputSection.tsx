import { Card, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { logicBlockDisplayName, type LogicBlockOption } from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicTemplateOutputSection({
  logicOutputBlock
}: {
  logicOutputBlock: LogicBlockOption | null;
}) {
  const i18n = useI18n();

  return (
    <>
      <section className="aip-control-long-turn-logic-template-panel">
        <span>{i18n.t("aipControl.longTurnMemory.startWithTemplate")}</span>
        <div>
          <Card interactive>
            <div className="aip-control-long-turn-logic-template-visual">
              <Tag>{i18n.t("aipControl.longTurnMemory.templateQuery")}</Tag>
              <Icon icon="predictive-analysis" />
              <Tag>{i18n.t("aipControl.longTurnMemory.templateAnswer")}</Tag>
            </div>
            <h4>{i18n.t("aipControl.longTurnMemory.ragTemplate")}</h4>
            <p>{i18n.t("aipControl.longTurnMemory.ragTemplateHint")}</p>
          </Card>
          <Card interactive>
            <div className="aip-control-long-turn-logic-template-visual">
              <Tag>{i18n.t("aipControl.longTurnMemory.templateInput")}</Tag>
              <Icon icon="predictive-analysis" />
              <Tag>{i18n.t("aipControl.longTurnMemory.templateEntities")}</Tag>
            </div>
            <h4>{i18n.t("aipControl.longTurnMemory.entityExtractionTemplate")}</h4>
            <p>{i18n.t("aipControl.longTurnMemory.entityExtractionTemplateHint")}</p>
          </Card>
        </div>
      </section>
      <Card className="aip-control-long-turn-logic-output">
        <header><strong><Icon icon="log-out" />{i18n.t("aipControl.longTurnMemory.output")}</strong></header>
        <div>
          <p>{logicOutputBlock ? i18n.t("aipControl.longTurnMemory.logicOutputBlockHint") : i18n.t("aipControl.longTurnMemory.logicOutputHint")}</p>
          <div className="aip-control-long-turn-logic-output-node">
            {logicOutputBlock ? (
              <>
                <Tag icon={logicOutputBlock.icon}>{logicBlockDisplayName(logicOutputBlock, i18n)}</Tag>
                <Icon icon="arrow-down" />
              </>
            ) : null}
            <span />
            <Icon icon="arrow-down" />
            <Tag icon="annotation">{i18n.t("aipControl.longTurnMemory.output")}</Tag>
          </div>
        </div>
      </Card>
    </>
  );
}
