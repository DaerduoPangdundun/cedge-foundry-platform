import { Button, Icon, Tag } from "@blueprintjs/core";
import type {
  ModelStudioDatasetReference,
  ModelStudioSchemaField,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared";
import type { I18nApi } from "../../i18n";
import { useI18n } from "../../i18n/context";
import { schemaFieldType } from "./shared/modelStudioFormat";
import { normalizeModelStudioDatasetReference } from "./shared/modelStudioPipelineDataset";
import { renderPythonLine } from "./shared/modelStudioPython";

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="model-studio-empty">
      <Icon icon="cube" />
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

export function RuntimePanel({ workspace }: { workspace: ModelStudioWorkspaceResponse | null }) {
  const i18n = useI18n();
  const runtime = workspace?.runtime;
  return (
    <div className="model-studio-runtime">
      <div>
        <span>{i18n.t("modelStudio.table.status")}</span>
        <strong>{runtime?.status ? i18n.status(runtime.status) : i18n.t("status.unknown")}</strong>
      </div>
      <div>
        <span>{i18n.t("modelStudio.runtime.endpoint")}</span>
        <strong>{runtime?.endpoint ?? i18n.t("modelStudio.runtime.notConfiguredShort")}</strong>
      </div>
      <div>
        <span>{i18n.t("modelStudio.runtime.isolation")}</span>
        <strong>{runtimeIsolationLabel(runtime?.isolation, i18n)}</strong>
      </div>
      <div>
        <span>{i18n.t("modelStudio.runtime.executionCapability")}</span>
        <strong>{runtime?.trainingExecutionSupported
          ? i18n.t("modelStudio.runtime.trainingReady")
          : i18n.t("modelStudio.runtime.acceptanceScaffold")}</strong>
      </div>
      <div>
        <span>{i18n.t("modelStudio.runtime.artifacts")}</span>
        <strong>{runtime?.artifactRoot ?? "/model-artifacts"}</strong>
      </div>
      <div className="model-studio-runtime__wide">
        <span>{i18n.t("modelStudio.runtime.frameworks")}</span>
        <strong>{runtime?.defaultFrameworks.join(", ") ?? "sklearn, onnx"}</strong>
      </div>
    </div>
  );
}

function runtimeIsolationLabel(_value: ModelStudioWorkspaceResponse["runtime"]["isolation"] | undefined, i18n: I18nApi): string {
  return i18n.t("modelStudio.runtime.isolation.externalWorker");
}

export function CreatedFromPanel({
  onViewBuild,
  projectId,
  trainingJob
}: {
  onViewBuild?: (job: ModelStudioTrainingJobRecord) => void;
  projectId?: string;
  trainingJob: ModelStudioTrainingJobRecord | undefined;
}) {
  const i18n = useI18n();
  const inputDataset = normalizeModelStudioDatasetReference(trainingJob?.inputDataset);
  const evaluationDataset = normalizeModelStudioDatasetReference(trainingJob?.evaluationDataset);
  const inputDatasets = [inputDataset, evaluationDataset].filter((dataset): dataset is ModelStudioDatasetReference => Boolean(dataset));
  return (
    <section className="model-studio-panel model-studio-created-from">
      <div className="model-studio-panel__heading">
        <h2>{i18n.t("modelStudio.createdFrom.title")}</h2>
        <Icon icon="chevron-up" />
      </div>
      <div className="model-studio-created-from__body">
        <div className="model-studio-created-from__source">
          <Icon icon="code" />
          <span>{i18n.t("modelStudio.title")}</span>
        </div>
        <div className="model-studio-created-from__source model-studio-created-from__training">
          <Icon icon="learning" />
          <strong>{trainingJob?.name ?? i18n.t("modelStudio.sample.trainingName")}</strong>
        </div>
        <Button
          disabled={!trainingJob}
          icon="wrench"
          text={i18n.t("modelStudio.action.viewBuild")}
          onClick={() => trainingJob ? onViewBuild?.(trainingJob) : undefined}
        />
        <div className="model-studio-created-from__datasets">
          <strong>{i18n.t("modelStudio.createdFrom.inputDatasets", { count: inputDatasets.length })}</strong>
          {inputDatasets.length ? inputDatasets.map((dataset) => (
            <span key={dataset.datasetId}>
              <Icon icon="th" />
              <span>
                <strong>{dataset.name}</strong>
                <small>{datasetSourceDetail(dataset, i18n)}</small>
              </span>
            </span>
          )) : (
            <span><Icon icon="th" /> {i18n.t("modelStudio.createdFrom.noInputDataset")}</span>
          )}
        </div>
      </div>
    </section>
  );
}

function datasetSourceDetail(dataset: ModelStudioDatasetReference, i18n: I18nApi): string {
  const source = dataset.sourceId ?? dataset.datasetId;
  const projectResource = dataset.projectId && dataset.resourceId
    ? `${dataset.projectId}/${dataset.resourceId}${dataset.resourceType ? ` (${dataset.resourceType})` : ""}`
    : null;
  return projectResource
    ? i18n.t("modelStudio.createdFrom.datasetSourceWithResource", { source, projectResource })
    : i18n.t("modelStudio.createdFrom.datasetSource", { source });
}

export function SchemaPanel({ title, datasetName, fields }: { title: string; datasetName: string; fields: ModelStudioSchemaField[] }) {
  const i18n = useI18n();
  return (
    <div className="model-studio-schema">
      <h3>{title}</h3>
      <div className="model-studio-schema__dataset">
        <Icon icon="th" />
        <strong>{datasetName}</strong>
        <span>{i18n.t("modelStudio.schema.dataset")}</span>
        <Tag minimal>{i18n.t("modelStudio.schema.required")}</Tag>
      </div>
      <div className="model-studio-schema__fields">
        {fields.map((field) => (
          <div className="model-studio-schema__field" key={field.id}>
            <span>{field.label}</span>
            <small>{schemaFieldType(field, i18n)}</small>
            <Tag minimal>{field.required ? i18n.t("modelStudio.schema.required") : i18n.t("modelStudio.schema.optional")}</Tag>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PythonCodeViewer({
  ariaLabel,
  className = "",
  code
}: {
  ariaLabel?: string;
  className?: string;
  code: string;
}) {
  const i18n = useI18n();
  const lines = code.split("\n");
  const editorClassName = `model-studio-code-panel__editor${className ? ` ${className}` : ""}`;
  return (
    <>
      <div className={editorClassName} aria-label={ariaLabel ?? i18n.t("modelStudio.python.codeAria")} role="region">
        {lines.map((line, index) => (
          <div className="model-studio-code-line" key={`${index}-${line}`}>
            <span className="model-studio-code-line__number">{index + 1}</span>
            <code>{renderPythonLine(line)}</code>
          </div>
        ))}
      </div>
      <pre aria-hidden="true" className="model-studio-code-panel__copy-source">{code}</pre>
    </>
  );
}
