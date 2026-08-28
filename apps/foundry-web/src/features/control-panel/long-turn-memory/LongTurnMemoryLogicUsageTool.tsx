import { Button, Callout, Icon, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";

export function LongTurnMemoryLogicUsageTool({
  logicFileName,
  logicFunctionDisplayName,
  logicPublishedAt,
  logicPublishedTimeLabel,
  logicPublishDialogOpen,
  openLogicActionWizard,
  setEnterpriseSearchOpen,
  setLogicPublishDialogOpen
}: {
  logicFileName: string;
  logicFunctionDisplayName: string;
  logicPublishedAt: string | null;
  logicPublishedTimeLabel: string;
  logicPublishDialogOpen: boolean;
  openLogicActionWizard: () => void;
  setEnterpriseSearchOpen: Dispatch<SetStateAction<boolean>>;
  setLogicPublishDialogOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const i18n = useI18n();

  return (
    <>
      <header>
        <div>
          <strong>{i18n.t("aipControl.longTurnMemory.logicUsage")}</strong>
          {logicPublishedAt ? <Tag intent={Intent.SUCCESS} icon="tick-circle">{i18n.t("aipControl.longTurnMemory.logicPublished")}</Tag> : null}
        </div>
        <p>{i18n.t("aipControl.longTurnMemory.logicUsageHint")}</p>
      </header>
      {logicPublishDialogOpen ? (
        <Callout
          intent={Intent.SUCCESS}
          icon="tick-circle"
          title={i18n.t("aipControl.longTurnMemory.logicPublishComplete")}
        >
          <div className="aip-control-long-turn-logic-publish-callout">
            <span>{i18n.t("aipControl.longTurnMemory.logicPublishCompleteHint")}</span>
            <Button minimal small onClick={() => setLogicPublishDialogOpen(false)}>
              {i18n.t("common.close")}
            </Button>
          </div>
        </Callout>
      ) : null}
      <section className="aip-control-long-turn-logic-usage-section">
        <strong><Icon icon="tick-circle" />{i18n.t("aipControl.longTurnMemory.logicPublishedFunction")}</strong>
        <p>{i18n.t("aipControl.longTurnMemory.logicPublishedFunctionHint")}</p>
        {logicPublishedAt ? (
          <article className="aip-control-long-turn-logic-published-card">
            <Icon icon="function" />
            <span>
              <strong>{logicFunctionDisplayName || logicFileName}</strong>
              <small>v1.0.0 {i18n.t("aipControl.longTurnMemory.logicPublishedAt", { time: logicPublishedTimeLabel })}</small>
            </span>
            <Button icon="share" minimal small aria-label={i18n.t("aipControl.longTurnMemory.openPublishedFunction")} />
          </article>
        ) : (
          <p>{i18n.t("aipControl.longTurnMemory.logicUsageUnpublished")}</p>
        )}
      </section>
      <section className="aip-control-long-turn-logic-usage-section">
        <strong><Icon icon="add" />{i18n.t("aipControl.longTurnMemory.logicCreateAction")}</strong>
        <p>{i18n.t("aipControl.longTurnMemory.logicCreateActionHint")}</p>
        <Button
          icon="clean"
          intent={Intent.PRIMARY}
          fill
          onClick={openLogicActionWizard}
        >
          {i18n.t("aipControl.longTurnMemory.logicCreateAction")}
        </Button>
      </section>
      <section className="aip-control-long-turn-logic-usage-section">
        <strong><Icon icon="add" />{i18n.t("aipControl.longTurnMemory.logicCreateDeployment")}</strong>
        <p>{i18n.t("aipControl.longTurnMemory.logicCreateDeploymentHint")}</p>
        <Button icon="automatic-updates" fill onClick={() => setEnterpriseSearchOpen(true)}>
          {i18n.t("aipControl.longTurnMemory.logicCreateAutomation")}
        </Button>
      </section>
      <section className="aip-control-long-turn-logic-app-shortcuts">
        <span>{i18n.t("aipControl.longTurnMemory.logicUseInApps")}</span>
        <div>
          <Button icon="panel-stats" minimal aria-label={i18n.t("section.workshop.label")} />
          <Button icon="document" minimal aria-label={i18n.t("aipControl.longTurnMemory.appShortcut.quiver")} />
          <Button icon="dashboard" minimal aria-label={i18n.t("aipControl.longTurnMemory.appShortcut.dashboard")} />
        </div>
      </section>
    </>
  );
}
