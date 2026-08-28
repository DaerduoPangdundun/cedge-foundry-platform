import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { FormEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  FileExplorerRecord,
  PlatformProjectRecord
} from "../../../shared/types";
import { useProjectDiscoverability } from "./useProjectDiscoverability";

type ProjectDiscoverabilityDetailsPanelProps = {
  canManage: boolean;
  project: PlatformProjectRecord;
  projectName: string;
  onClose: () => void;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord) => void;
};

export function ProjectDiscoverabilityDetailsPanel({
  canManage,
  project,
  projectName,
  onClose,
  onProjectChanged,
  onProjectContextChange
}: ProjectDiscoverabilityDetailsPanelProps) {
  const i18n = useI18n();
  const discoverability = useProjectDiscoverability({
    project,
    onProjectChanged,
    onProjectContextChange
  });

  function addTags(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    discoverability.addDraftTags();
  }

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{i18n.t("files.toolDiscoverability")}</div>
          <div>
            <Icon icon="search-text" />
            <strong>{projectName}</strong>
          </div>
        </div>
        <Button aria-label={i18n.t("files.closeDetails")} icon="cross" minimal onClick={onClose} />
      </div>
      <section className="project-discoverability-section">
        <p>{i18n.t("files.discoverability.description")}</p>
        <dl className="project-metadata">
          <div>
            <dt>{i18n.t("files.status")}</dt>
            <dd><Tag intent={project.status === "active" ? "success" : "none"} minimal>{project.status}</Tag></dd>
          </div>
          <div>
            <dt>{i18n.t("files.portfolio")}</dt>
            <dd>{project.portfolio || i18n.t("files.noPortfolio")}</dd>
          </div>
        </dl>
      </section>
      <section className="project-discoverability-section">
        <div className="project-section-title">
          <h2>{i18n.t("files.tags")}</h2>
          <Tag minimal>{discoverability.tags.length}</Tag>
        </div>
        <div className="project-discoverability-tags" aria-label={i18n.t("files.tags")}>
          {discoverability.tags.length ? discoverability.tags.map((tag) => (
            <Tag
              key={tag}
              minimal
              onRemove={canManage ? () => discoverability.removeTag(tag) : undefined}
            >
              {tag}
            </Tag>
          )) : <span>{i18n.t("files.noTags")}</span>}
        </div>
        {canManage ? (
          <form className="project-discoverability-add" onSubmit={addTags}>
            <InputGroup
              aria-label={i18n.t("files.discoverability.addTags")}
              disabled={discoverability.saving}
              placeholder={i18n.t("files.discoverability.tagsPlaceholder")}
              value={discoverability.tagDraft}
              onChange={(event) => discoverability.setTagDraft(event.currentTarget.value)}
            />
            <Button
              disabled={!discoverability.tagDraft.trim() || discoverability.saving}
              icon="add"
              type="submit"
            >
              {i18n.t("files.add")}
            </Button>
          </form>
        ) : <Callout icon="lock">{i18n.t("files.discoverability.readOnly")}</Callout>}
        {discoverability.error ? <Callout icon="error" intent="danger">{discoverability.error}</Callout> : null}
        {canManage ? (
          <div className="project-discoverability-actions">
            <Button
              disabled={!discoverability.dirty || discoverability.saving}
              onClick={discoverability.reset}
            >
              {i18n.t("common.cancel")}
            </Button>
            <Button
              disabled={!discoverability.dirty}
              intent="primary"
              loading={discoverability.saving}
              onClick={() => void discoverability.save()}
            >
              {i18n.t("common.save")}
            </Button>
          </div>
        ) : null}
      </section>
    </>
  );
}
