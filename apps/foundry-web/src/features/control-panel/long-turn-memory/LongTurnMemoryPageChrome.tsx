import { Button, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function LongTurnMemoryPageChrome({
  agentStudioLaunchToastOpen,
  loading,
  logicActionReloadToastOpen,
  logicActionSaving,
  logicPublishedAt,
  onCloseAgentStudioToast,
  onCloseLogicActionReloadToast,
  onCloseLogicPublishedToast,
  onDrainOne,
  onGenerateEvals,
  onOpenEnterpriseSearch,
  onRefresh,
  onShowLogicUsage,
  showHeader,
  scopeReady,
  working
}: {
  agentStudioLaunchToastOpen: boolean;
  loading: boolean;
  logicActionReloadToastOpen: boolean;
  logicActionSaving: boolean;
  logicPublishedAt: string | null;
  onCloseAgentStudioToast: () => void;
  onCloseLogicActionReloadToast: () => void;
  onCloseLogicPublishedToast: () => void;
  onDrainOne: () => void;
  onGenerateEvals: () => void;
  onOpenEnterpriseSearch: () => void;
  onRefresh: () => void | Promise<void>;
  onShowLogicUsage: () => void;
  showHeader: boolean;
  scopeReady: boolean;
  working: boolean;
}) {
  const i18n = useI18n();

  return (
    <>
      {logicPublishedAt ? (
        <div className="aip-control-long-turn-logic-publish-toast">
          <Tag icon="tick" intent={Intent.SUCCESS}>{i18n.t("aipControl.longTurnMemory.logicSuccessfullyPublished")}</Tag>
          <Button minimal small onClick={onShowLogicUsage}>{i18n.t("aipControl.longTurnMemory.logicShowFunction")}</Button>
          <Button minimal small icon="lab-test" onClick={onGenerateEvals}>{i18n.t("aipControl.longTurnMemory.logicGenerateEvals")}</Button>
          <Button icon="cross" minimal small aria-label={i18n.t("common.close")} onClick={onCloseLogicPublishedToast} />
        </div>
      ) : null}
      {logicActionReloadToastOpen ? (
        <div className="aip-control-long-turn-logic-publish-toast aip-control-long-turn-action-reload-toast">
          <Tag icon="tick" intent={Intent.SUCCESS}>{i18n.t("aipControl.longTurnMemory.actionReloadToast")}</Tag>
          <Button icon="cross" minimal small aria-label={i18n.t("common.close")} onClick={onCloseLogicActionReloadToast} />
        </div>
      ) : null}
      {logicActionSaving ? (
        <div className="aip-control-long-turn-logic-publish-toast aip-control-long-turn-action-saving-toast">
          <Spinner size={16} />
          <strong>{i18n.t("aipControl.longTurnMemory.savingActionType")}</strong>
        </div>
      ) : null}
      {agentStudioLaunchToastOpen ? (
        <div className="aip-control-long-turn-logic-publish-toast aip-control-long-turn-agent-studio-toast">
          <Tag icon="application" intent={Intent.PRIMARY}>{i18n.t("aipControl.longTurnMemory.agentStudioOpened")}</Tag>
          <Button icon="cross" minimal small aria-label={i18n.t("common.close")} onClick={onCloseAgentStudioToast} />
        </div>
      ) : null}
      {showHeader ? (
        <header className="control-panel-page-header">
          <div>
            <p className="aip-control-eyebrow">{i18n.t("aipControl.longTurnMemory.eyebrow")}</p>
            <h1>{i18n.t("aipControl.longTurnMemory.title")}</h1>
            <p>{i18n.t("aipControl.longTurnMemory.subtitle")}</p>
          </div>
          <div className="control-panel-page-actions">
            <Button icon="search" onClick={onOpenEnterpriseSearch}>
              {i18n.t("aipControl.longTurnMemory.enterpriseSearchButton")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!scopeReady} onClick={onRefresh}>
              {i18n.t("common.refresh")}
            </Button>
            <Button icon="play" intent={Intent.PRIMARY} loading={working} disabled={!scopeReady} onClick={onDrainOne}>
              {i18n.t("aipControl.longTurnMemory.drainOne")}
            </Button>
          </div>
        </header>
      ) : null}
    </>
  );
}
