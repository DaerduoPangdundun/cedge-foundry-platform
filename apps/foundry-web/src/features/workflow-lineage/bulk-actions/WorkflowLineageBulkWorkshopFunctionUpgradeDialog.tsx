import { Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, Icon, Radio, RadioGroup, Tag } from "@blueprintjs/core";
import type { WorkshopDraftPayload, WorkshopFunctionParameterSignature } from "#shared/workshop";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageWorkshopUpgradeStrategy = "all" | "partial";
export type WorkflowLineageWorkshopFunctionUpgradeState = "latest" | "ready" | "updating" | "updated" | "failed";
export type WorkflowLineageWorkshopFunctionReference = {
  widgetId: string;
  functionId: string;
  functionTitle: string;
  currentVersion: string;
  latestVersion: string;
  compatibility: "compatible" | "breaking" | "unknown";
  reasons: string[];
  canUpgrade: boolean;
  latestInputSignature?: WorkshopFunctionParameterSignature[];
  latestOutputSignature?: WorkshopFunctionParameterSignature[];
};

export type WorkflowLineageWorkshopFunctionUpgradeCandidate = {
  draftId: string;
  error?: string;
  projectId: string;
  purpose: string;
  resourceId: string;
  selected: boolean;
  sourcePayload: WorkshopDraftPayload;
  state: WorkflowLineageWorkshopFunctionUpgradeState;
  title: string;
  upgrades: WorkflowLineageWorkshopFunctionReference[];
};

export function workshopCandidateUpgrades(
  candidate: WorkflowLineageWorkshopFunctionUpgradeCandidate,
  strategy: WorkflowLineageWorkshopUpgradeStrategy
): WorkflowLineageWorkshopFunctionReference[] {
  return candidate.upgrades.filter((upgrade) => upgrade.canUpgrade && (strategy === "all" || upgrade.compatibility !== "breaking"));
}

export function WorkflowLineageBulkWorkshopFunctionUpgradeDialog({
  busy,
  candidates,
  i18n,
  open,
  strategy,
  onClose,
  onStrategyChange,
  onToggle,
  onUpgrade
}: {
  busy: boolean;
  candidates: WorkflowLineageWorkshopFunctionUpgradeCandidate[];
  i18n: I18nApi;
  open: boolean;
  strategy: WorkflowLineageWorkshopUpgradeStrategy;
  onClose: () => void;
  onStrategyChange: (strategy: WorkflowLineageWorkshopUpgradeStrategy) => void;
  onToggle: (draftId: string, selected: boolean) => void;
  onUpgrade: () => void;
}) {
  const selected = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
  const breakingCount = selected.flatMap((candidate) => candidate.upgrades).filter((upgrade) => upgrade.canUpgrade && upgrade.compatibility === "breaking").length;
  const targetCount = selected.reduce((total, candidate) => total + workshopCandidateUpgrades(candidate, strategy).length, 0);
  const allBlocked = strategy === "all" && breakingCount > 0;
  const completed = candidates.some((candidate) => candidate.state === "updated") && !busy;

  return (
    <Dialog
      className="workflow-lineage-bulk-workshop-function-upgrade-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onClose}
      title={i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.title")}
    >
      <DialogBody>
        <p>{i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.intro")}</p>
        <RadioGroup
          inline
          label={i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.strategy")}
          onChange={(event) => onStrategyChange(event.currentTarget.value as WorkflowLineageWorkshopUpgradeStrategy)}
          selectedValue={strategy}
        >
          <Radio label={i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.strategy.all")} value="all" />
          <Radio label={i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.strategy.partial")} value="partial" />
        </RadioGroup>
        {allBlocked ? (
          <Callout intent="danger" title={i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.breakingBlockedTitle")}>
            {i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.breakingBlocked", { count: breakingCount })}
          </Callout>
        ) : strategy === "partial" && breakingCount ? (
          <Callout intent="warning">{i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.breakingSkipped", { count: breakingCount })}</Callout>
        ) : null}
        <section className="workflow-lineage-bulk-workshop-function-upgrade-list">
          {candidates.map((candidate) => {
            const upgradable = candidate.upgrades.filter((upgrade) => upgrade.canUpgrade);
            return (
              <article className={candidate.state} key={candidate.draftId}>
                <Checkbox
                  checked={candidate.selected}
                  disabled={busy || !upgradable.length || candidate.state === "updating" || candidate.state === "updated"}
                  onChange={(event) => onToggle(candidate.draftId, event.currentTarget.checked)}
                />
                <Icon icon="layout" />
                <span>
                  <strong>{candidate.title}</strong>
                  <small>{i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.functionCount", { count: candidate.upgrades.length })}</small>
                  {candidate.upgrades.map((upgrade) => (
                    <em className={upgrade.compatibility} key={`${upgrade.widgetId}:${upgrade.functionId}`}>
                      {upgrade.functionTitle} · {upgrade.currentVersion} → {upgrade.latestVersion}
                      {upgrade.reasons.length ? ` · ${upgrade.reasons.join(" ")}` : ""}
                    </em>
                  ))}
                  {candidate.error ? <em className="failed">{candidate.error}</em> : null}
                </span>
                <Tag intent={candidate.state === "failed" ? "danger" : candidate.state === "updated" ? "success" : upgradable.length ? "primary" : "none"} minimal>
                  {i18n.t(`workflowLineage.bulkWorkshopFunctionUpgrade.state.${candidate.state}` as never)}
                </Tag>
              </article>
            );
          })}
        </section>
        {!targetCount && !completed && !busy && !allBlocked ? <Callout>{i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.nothingToUpgrade")}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={busy} onClick={onClose}>{completed ? i18n.t("common.done") : i18n.t("common.cancel")}</Button>
        <Button
          disabled={!targetCount || allBlocked || busy}
          icon="refresh"
          intent="primary"
          loading={busy}
          onClick={onUpgrade}
        >
          {i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.upgradeCount", { count: targetCount })}
        </Button>
      </>}/>
    </Dialog>
  );
}
