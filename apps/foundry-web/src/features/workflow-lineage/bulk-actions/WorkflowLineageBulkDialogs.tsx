import type { useI18n } from "../../../i18n/context";
import type { useWorkflowLineageController } from "../controllers/useWorkflowLineageController";
import { WorkflowLineageBulkActionCriteriaDialog } from "./WorkflowLineageBulkActionCriteriaDialog";
import { WorkflowLineageBulkDeleteDialog } from "./WorkflowLineageBulkDeleteDialog";
import { WorkflowLineageBulkFunctionUpgradeDialog } from "./WorkflowLineageBulkFunctionUpgradeDialog";
import { WorkflowLineageBulkModelReplacementDialog } from "./WorkflowLineageBulkModelReplacementDialog";
import { WorkflowLineageBulkPublishDialog } from "./WorkflowLineageBulkPublishDialog";
import { WorkflowLineageBulkWorkshopFunctionUpgradeDialog } from "./WorkflowLineageBulkWorkshopFunctionUpgradeDialog";

type WorkflowLineageBulkDialogsProps = {
  bulk: ReturnType<typeof useWorkflowLineageController>["bulk"];
  i18n: ReturnType<typeof useI18n>;
};

export function WorkflowLineageBulkDialogs({ bulk, i18n }: WorkflowLineageBulkDialogsProps) {
  const {
    bulkActionCriteria,
    bulkDelete,
    bulkFunctionUpgrade,
    bulkModelReplacement,
    bulkPublish,
    bulkWorkshopFunctionUpgrade
  } = bulk;

  return (
    <>
      <WorkflowLineageBulkDeleteDialog
        busy={bulkDelete.busy}
        error={bulkDelete.error}
        i18n={i18n}
        open={bulkDelete.open}
        preflight={bulkDelete.preflight}
        onCancel={bulkDelete.closeDialog}
        onConfirm={() => { void bulkDelete.createProposal(); }}
      />
      <WorkflowLineageBulkPublishDialog
        busy={bulkPublish.busy}
        candidates={bulkPublish.candidates}
        i18n={i18n}
        open={bulkPublish.open}
        onClose={bulkPublish.closeDialog}
        onOpenWorkshop={bulkPublish.openWorkshop}
        onPublish={() => { void bulkPublish.publishSelected(); }}
        onToggle={bulkPublish.toggleCandidate}
      />
      <WorkflowLineageBulkActionCriteriaDialog
        busy={bulkActionCriteria.busy}
        candidates={bulkActionCriteria.candidates}
        i18n={i18n}
        open={bulkActionCriteria.open}
        scope={bulkActionCriteria.scope}
        submitterMode={bulkActionCriteria.submitterMode}
        onApply={() => { void bulkActionCriteria.createDrafts(); }}
        onClose={bulkActionCriteria.closeDialog}
        onOpenDraft={bulkActionCriteria.openDraft}
        onScopeChange={bulkActionCriteria.setScope}
        onSubmitterModeChange={bulkActionCriteria.setSubmitterMode}
        onToggle={bulkActionCriteria.toggleCandidate}
      />
      <WorkflowLineageBulkFunctionUpgradeDialog
        busy={bulkFunctionUpgrade.busy}
        candidates={bulkFunctionUpgrade.candidates}
        i18n={i18n}
        open={bulkFunctionUpgrade.open}
        onClose={bulkFunctionUpgrade.closeDialog}
        onOpenDraft={bulkFunctionUpgrade.openDraft}
        onToggle={bulkFunctionUpgrade.toggleCandidate}
        onUpgrade={() => { void bulkFunctionUpgrade.createDrafts(); }}
      />
      <WorkflowLineageBulkWorkshopFunctionUpgradeDialog
        busy={bulkWorkshopFunctionUpgrade.busy}
        candidates={bulkWorkshopFunctionUpgrade.candidates}
        i18n={i18n}
        open={bulkWorkshopFunctionUpgrade.open}
        strategy={bulkWorkshopFunctionUpgrade.strategy}
        onClose={bulkWorkshopFunctionUpgrade.closeDialog}
        onStrategyChange={bulkWorkshopFunctionUpgrade.setStrategy}
        onToggle={bulkWorkshopFunctionUpgrade.toggleCandidate}
        onUpgrade={() => { void bulkWorkshopFunctionUpgrade.updateSelected(); }}
      />
      <WorkflowLineageBulkModelReplacementDialog
        busy={bulkModelReplacement.busy}
        candidates={bulkModelReplacement.candidates}
        error={bulkModelReplacement.error}
        i18n={i18n}
        loadingModels={bulkModelReplacement.loadingModels}
        modelOptions={bulkModelReplacement.modelOptions}
        open={bulkModelReplacement.open}
        sourceModelId={bulkModelReplacement.sourceModelId}
        targetModelId={bulkModelReplacement.targetModelId}
        onClose={bulkModelReplacement.closeDialog}
        onReplace={() => { void bulkModelReplacement.replaceSelected(); }}
        onSourceModelChange={bulkModelReplacement.changeSourceModel}
        onTargetModelChange={bulkModelReplacement.setTargetModelId}
        onToggle={bulkModelReplacement.toggleCandidate}
      />
    </>
  );
}
