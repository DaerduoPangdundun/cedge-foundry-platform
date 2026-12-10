import { Button, Tag } from "@blueprintjs/core";
import type {
  ModelStudioDirectDeploymentRecord,
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioPublishedFunctionReference,
  ModelStudioTrainingJobRecord
} from "#shared";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord, SectionId, Selection } from "../../shared/types";
import { ModelDetail } from "./ModelStudioDetail";
import { EmptyState } from "./ModelStudioPanels";
import { formatDate, latestModelVersion, metricText } from "./shared/modelStudioFormat";
import { selectedModelForSelection } from "./shared/modelStudioScope";

export function SummaryMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="model-studio__metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function ExperimentsTable({
  jobs,
  selectedJobId,
  onSelect
}: {
  jobs: ModelStudioTrainingJobRecord[];
  selectedJobId?: string | null;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  if (!jobs.length) {
    return <EmptyState title={i18n.t("modelStudio.empty.trainingJobsTitle")} detail={i18n.t("modelStudio.empty.trainingJobsDetail")} />;
  }

  return (
    <div className="model-studio-table">
      <div className="model-studio-table__head">
        <span>{i18n.t("modelStudio.table.name")}</span>
        <span>{i18n.t("modelStudio.table.status")}</span>
        <span>{i18n.t("modelStudio.table.framework")}</span>
        <span>{i18n.t("modelStudio.table.target")}</span>
        <span>{i18n.t("modelStudio.table.metrics")}</span>
        <span>{i18n.t("modelStudio.table.updated")}</span>
      </div>
      {jobs.map((job) => (
        <button
          aria-current={selectedJobId === job.jobId ? "true" : undefined}
          className={selectedJobId === job.jobId ? "model-studio-table__row active" : "model-studio-table__row"}
          key={job.jobId}
          onClick={() => onSelect({ type: "modelTrainingJob", id: job.jobId, payload: job })}
          type="button"
        >
          <span>
            <strong>{job.name}</strong>
            <small>{job.inputDataset.name}</small>
          </span>
          <span><Tag minimal intent={job.status === "failed" ? "danger" : job.status === "succeeded" ? "success" : "warning"}>{i18n.status(job.status)}</Tag></span>
          <span>{job.framework}</span>
          <span>{job.targetColumn}</span>
          <span>{metricText(job.metrics, i18n)}</span>
          <span>{formatDate(job.updatedAt, i18n)}</span>
        </button>
      ))}
    </div>
  );
}

export function ModelsTable({
  models,
  projectContext,
  selection,
  trainingJobs,
  onNavigate,
  onOpenTrainingJob,
  onPromoteVersion,
  onPublishDeploymentFunction,
  onStartDirectDeployment,
  promotingVersionId,
  onSelect
}: {
  models: ModelStudioModelRecord[];
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  trainingJobs: ModelStudioTrainingJobRecord[];
  onNavigate: (section: SectionId) => void;
  onOpenTrainingJob: (job: ModelStudioTrainingJobRecord) => void;
  onPromoteVersion: (model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord) => Promise<void>;
  onPublishDeploymentFunction: (
    model: ModelStudioModelRecord,
    deploymentId: string,
    functionName: string,
    apiName: string
  ) => Promise<ModelStudioPublishedFunctionReference>;
  onStartDirectDeployment: (
    model: ModelStudioModelRecord,
    version: ModelStudioModelVersionRecord
  ) => Promise<ModelStudioDirectDeploymentRecord>;
  promotingVersionId: string | null;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  if (!models.length) {
    return <EmptyState title={i18n.t("modelStudio.empty.modelsTitle")} detail={i18n.t("modelStudio.empty.modelsDetail")} />;
  }

  const activeModel = selectedModelForSelection(models, trainingJobs, selection, projectContext) ?? models[0];
  const activeVersion = latestModelVersion(activeModel);
  const trainingJob = activeVersion?.trainingJobId
    ? trainingJobs.find((job) => job.jobId === activeVersion.trainingJobId)
    : undefined;
  if (activeVersion && selectedModelForSelection(models, trainingJobs, selection, projectContext)) {
    return (
      <ModelDetail
        model={activeModel}
        projectContext={projectContext}
        version={activeVersion}
        trainingJob={trainingJob}
        trainingJobs={trainingJobs}
        onNavigate={onNavigate}
        onOpenTrainingJob={onOpenTrainingJob}
        onPromoteVersion={onPromoteVersion}
        onPublishDeploymentFunction={onPublishDeploymentFunction}
        onStartDirectDeployment={onStartDirectDeployment}
        promotingVersionId={promotingVersionId}
        onSelect={onSelect}
      />
    );
  }

  return (
    <div className="model-studio-models">
      {models.map((model) => (
        <article className="model-studio-model" key={model.modelId}>
          <div>
            <strong>{model.name}</strong>
            <span>{model.description}</span>
          </div>
          <div className="model-studio-model__meta">
            <Tag minimal>{model.taskType}</Tag>
            <Tag minimal intent={model.status === "published" ? "success" : "none"}>{i18n.status(model.status)}</Tag>
            <span>{i18n.t("modelStudio.model.versionCount", { count: model.versions.length })}</span>
          </div>
          <div className="model-studio-model__actions">
            <Button minimal icon="selection" text={i18n.t("modelStudio.action.select")} onClick={() => onSelect({ type: "model", id: model.modelId, payload: model })} />
            <Button minimal icon="flow-linear" text={i18n.t("modelStudio.action.useInPipeline")} onClick={() => onNavigate("pipeline")} />
          </div>
        </article>
      ))}
    </div>
  );
}
