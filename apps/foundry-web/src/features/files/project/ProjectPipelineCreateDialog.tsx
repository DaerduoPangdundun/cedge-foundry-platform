import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import type { FormEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type { PipelineCreateType } from "../catalog/filesExplorerCatalog";

type ProjectPipelineCreateDialogProps = {
  busy: boolean;
  locationLabel: string;
  name: string;
  onClose: () => void;
  onNameChange: (name: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTypeChange: (type: PipelineCreateType) => void;
  type: PipelineCreateType;
};

export function ProjectPipelineCreateDialog({
  busy,
  locationLabel,
  name,
  onClose,
  onNameChange,
  onSubmit,
  onTypeChange,
  type
}: ProjectPipelineCreateDialogProps) {
  const i18n = useI18n();

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <form
        aria-busy={busy}
        aria-label={i18n.t("files.pipelineCreate.title")}
        aria-modal="true"
        className="project-modal project-resource-modal project-pipeline-modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="flow-linear" />
            <strong>{i18n.t("files.pipelineCreate.title")}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body project-resource-modal__body project-pipeline-modal__body">
          <section className="project-pipeline-location">
            <label className="project-form-field">
              <span>{i18n.t("files.pipelineCreate.nameAndLocation")}</span>
              <InputGroup
                autoFocus
                disabled={busy}
                leftIcon="flow-linear"
                value={name}
                onChange={(event) => onNameChange(event.currentTarget.value)}
              />
            </label>
            <div className="project-pipeline-location__path">
              <ProjectFolderIcon open size={16} />
              <span>{locationLabel}</span>
            </div>
          </section>
          <section className="project-pipeline-type" aria-label={i18n.t("files.pipelineCreate.type")}>
            <h3>{i18n.t("files.pipelineCreate.type")}</h3>
            <label className={type === "batch" ? "active" : ""}>
              <input
                checked={type === "batch"}
                disabled={busy}
                name="pipeline-create-type"
                onChange={() => onTypeChange("batch")}
                type="radio"
              />
              <span>
                <strong>{i18n.t("files.pipelineCreate.batch")}</strong>
                <small>{i18n.t("files.pipelineCreate.batchDescription")}</small>
              </span>
            </label>
            <label className={type === "streaming" ? "active" : ""}>
              <input
                checked={type === "streaming"}
                disabled={busy}
                name="pipeline-create-type"
                onChange={() => onTypeChange("streaming")}
                type="radio"
              />
              <span>
                <strong>{i18n.t("files.pipelineCreate.streaming")}</strong>
                <small>{i18n.t("files.pipelineCreate.streamingDescription")}</small>
              </span>
            </label>
          </section>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy} icon="arrow-left" onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button disabled={!name.trim() || busy} intent="success" loading={busy} type="submit">
            {i18n.t("files.pipelineCreate.submit")}
          </Button>
        </div>
      </form>
    </div>
  );
}
