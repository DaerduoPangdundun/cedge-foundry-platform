import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import { pipelineWelcomeActions } from "../core/pipelineConstants";
import type {
  PipelineCreateRequest,
  PipelineExecutionMode,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";

export function PipelineWelcomeCard({
  i18n,
  onCreatePipeline,
  onTour
}: {
  i18n: I18nApi;
  onCreatePipeline: (request: PipelineCreateRequest) => Promise<boolean>;
  onTour: () => void;
}) {
  const [pipelineName, setPipelineName] = useState(i18n.t("pipeline.create.defaultName"));
  const [pipelineType, setPipelineType] = useState<PipelineExecutionMode>("batch");
  const [creatingAction, setCreatingAction] = useState<PipelineWelcomeActionId | null>(null);
  const createPipeline = async (startAction: PipelineWelcomeActionId) => {
    const name = pipelineName.trim();
    if (!name || creatingAction) return;
    setCreatingAction(startAction);
    const created = await onCreatePipeline({
      executionMode: pipelineType,
      name,
      startAction
    });
    if (!created) setCreatingAction(null);
  };

  return (
    <section className="pipeline-welcome-card" onPointerDown={(event) => event.stopPropagation()}>
      <div className="pipeline-welcome-hero">
        <div className="pipeline-welcome-copy">
          <h2>{i18n.t("pipeline.welcome.title")}</h2>
          <p>{i18n.t("pipeline.welcome.description")}</p>
          <Button icon="info-sign" onClick={onTour} small>{i18n.t("pipeline.welcome.tour")}</Button>
        </div>
        <div className="pipeline-welcome-art" aria-hidden>
          <span className="pipeline-welcome-art-window" />
          <span className="pipeline-welcome-art-dataset"><Icon icon="panel-table" /></span>
          <span className="pipeline-welcome-art-line line-a" />
          <span className="pipeline-welcome-art-line line-b" />
          <span className="pipeline-welcome-art-node node-a" />
          <span className="pipeline-welcome-art-node node-b" />
          <span className="pipeline-welcome-art-node node-c" />
        </div>
      </div>
      <div className="pipeline-welcome-create">
        <div className="pipeline-welcome-create__header">
          <strong>{i18n.t("pipeline.create.title")}</strong>
          <Tag minimal>{i18n.t(pipelineType === "batch" ? "pipeline.create.type.batch.short" : "pipeline.create.type.streaming.short")}</Tag>
        </div>
        <label className="pipeline-welcome-create__field">
          <span>{i18n.t("pipeline.create.name")}</span>
          <InputGroup
            aria-label={i18n.t("pipeline.create.name")}
            onChange={(event) => setPipelineName(event.currentTarget.value)}
            small
            value={pipelineName}
          />
        </label>
        <div className="pipeline-welcome-create__location">
          <Icon icon="folder-open" />
          <span>{i18n.t("pipeline.create.location")}</span>
          <strong>{i18n.t("pipeline.create.defaultLocation")}</strong>
        </div>
        <div className="pipeline-welcome-create__types" role="group" aria-label={i18n.t("pipeline.create.type")}>
          {([
            ["batch", "pipeline.create.type.batch.title", "pipeline.create.type.batch.description"],
            ["streaming", "pipeline.create.type.streaming.title", "pipeline.create.type.streaming.description"]
          ] as const).map(([type, titleKey, descriptionKey]) => (
            <button
              aria-pressed={pipelineType === type}
              className={pipelineType === type ? "active" : ""}
              key={type}
              onClick={() => setPipelineType(type)}
              type="button"
            >
              <Icon icon={type === "batch" ? "flows" : "changes"} />
              <span>
                <strong>{i18n.t(titleKey)}</strong>
                <small>{i18n.t(descriptionKey)}</small>
              </span>
            </button>
          ))}
        </div>
        <Button
          disabled={!pipelineName.trim() || Boolean(creatingAction)}
          icon="add"
          intent="primary"
          loading={creatingAction === "manualEntry"}
          onClick={() => void createPipeline("manualEntry")}
          small
        >
          {i18n.t("pipeline.create.submit")}
        </Button>
      </div>
      <div className="pipeline-welcome-options">
        {pipelineWelcomeActions.map((action) => (
          <button
            className="pipeline-welcome-option"
            disabled={Boolean(creatingAction)}
            key={action.id}
            type="button"
            onClick={() => void createPipeline(action.id)}
          >
            <Icon icon={action.icon as never} />
            <span className="pipeline-welcome-option-copy">
              <strong className="pipeline-welcome-option-title">{i18n.t(action.titleKey)}</strong>
              <small className="pipeline-welcome-option-description">{i18n.t(action.descriptionKey)}</small>
            </span>
            {creatingAction === action.id ? <Icon icon="refresh" className="pipeline-welcome-option-spinner" /> : null}
          </button>
        ))}
      </div>
    </section>
  );
}
