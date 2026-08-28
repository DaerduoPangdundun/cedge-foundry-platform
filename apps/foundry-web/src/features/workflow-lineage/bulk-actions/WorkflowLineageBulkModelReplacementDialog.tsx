import { Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, HTMLSelect, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { LogicDraftStatus, LogicFunctionDefinition } from "#shared/logic";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageModelReplacementState = "ready" | "updating" | "updated" | "failed";
export type WorkflowLineageModelReplacementCandidate = {
  config?: Record<string, unknown>;
  draftId: string;
  error?: string;
  functionId: string;
  inputDrafts?: Record<string, string>;
  modelIds: string[];
  projectId: string;
  resourceId: string;
  selected: boolean;
  sourceDefinition: LogicFunctionDefinition;
  state: WorkflowLineageModelReplacementState;
  status: LogicDraftStatus;
  title: string;
};

export type WorkflowLineageModelOption = {
  id: string;
  label: string;
  provider: string;
};

export function WorkflowLineageBulkModelReplacementDialog({
  busy,
  candidates,
  error,
  i18n,
  loadingModels,
  modelOptions,
  open,
  sourceModelId,
  targetModelId,
  onClose,
  onReplace,
  onSourceModelChange,
  onTargetModelChange,
  onToggle
}: {
  busy: boolean;
  candidates: WorkflowLineageModelReplacementCandidate[];
  error: string | null;
  i18n: I18nApi;
  loadingModels: boolean;
  modelOptions: WorkflowLineageModelOption[];
  open: boolean;
  sourceModelId: string;
  targetModelId: string;
  onClose: () => void;
  onReplace: () => void;
  onSourceModelChange: (modelId: string) => void;
  onTargetModelChange: (modelId: string) => void;
  onToggle: (draftId: string, selected: boolean) => void;
}) {
  const affected = candidates.filter((candidate) => candidate.selected && candidate.modelIds.includes(sourceModelId) && (candidate.state === "ready" || candidate.state === "failed"));
  const completed = candidates.some((candidate) => candidate.state === "updated") && !busy;
  const targetOptions = modelOptions.filter((model) => model.id !== sourceModelId);

  return (
    <Dialog
      className="workflow-lineage-bulk-model-replacement-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onClose}
      title={i18n.t("workflowLineage.bulkModelReplacement.title")}
    >
      <DialogBody>
        <p>{i18n.t("workflowLineage.bulkModelReplacement.intro")}</p>
        <Callout icon="edit" intent="warning">{i18n.t("workflowLineage.bulkModelReplacement.directUpdateNotice")}</Callout>
        {error ? <Callout intent="danger">{error}</Callout> : null}
        <div className="workflow-lineage-bulk-model-replacement-controls">
          <label>
            <span>{i18n.t("workflowLineage.bulkModelReplacement.sourceModel")}</span>
            <HTMLSelect disabled={busy} fill onChange={(event) => onSourceModelChange(event.currentTarget.value)} value={sourceModelId}>
              {[...new Set(candidates.flatMap((candidate) => candidate.modelIds))].map((modelId) => <option key={modelId} value={modelId}>{modelId}</option>)}
            </HTMLSelect>
          </label>
          <Icon icon="arrow-right" />
          <label>
            <span>{i18n.t("workflowLineage.bulkModelReplacement.targetModel")}</span>
            {loadingModels ? <Spinner size={18} /> : (
              <HTMLSelect disabled={busy || !targetOptions.length} fill onChange={(event) => onTargetModelChange(event.currentTarget.value)} value={targetModelId}>
                <option value="">{i18n.t("workflowLineage.bulkModelReplacement.selectTarget")}</option>
                {targetOptions.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.provider}</option>)}
              </HTMLSelect>
            )}
          </label>
        </div>
        <section className="workflow-lineage-bulk-model-replacement-list">
          {candidates.map((candidate) => {
            const usesSource = candidate.modelIds.includes(sourceModelId);
            return (
              <article className={candidate.state} key={candidate.draftId}>
                <Checkbox
                  checked={candidate.selected}
                  disabled={busy || !usesSource || candidate.state === "updating" || candidate.state === "updated"}
                  onChange={(event) => onToggle(candidate.draftId, event.currentTarget.checked)}
                />
                <Icon icon="function" />
                <span>
                  <strong>{candidate.title}</strong>
                  <small>{candidate.modelIds.join(", ")}</small>
                  {candidate.error ? <em>{candidate.error}</em> : null}
                </span>
                <Tag intent={candidate.state === "failed" ? "danger" : candidate.state === "updated" ? "success" : usesSource ? "primary" : "none"} minimal>
                  {i18n.t(`workflowLineage.bulkModelReplacement.state.${candidate.state}` as never)}
                </Tag>
              </article>
            );
          })}
        </section>
        {!affected.length && !completed && !busy ? <Callout>{i18n.t("workflowLineage.bulkModelReplacement.noAffectedFunctions")}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={busy} onClick={onClose}>{completed ? i18n.t("common.done") : i18n.t("common.cancel")}</Button>
        <Button
          disabled={!affected.length || !targetModelId || targetModelId === sourceModelId || loadingModels || busy}
          icon="exchange"
          intent="primary"
          loading={busy}
          onClick={onReplace}
        >
          {i18n.t("workflowLineage.bulkModelReplacement.replaceCount", { count: affected.length })}
        </Button>
      </>}/>
    </Dialog>
  );
}
