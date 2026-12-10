import { Button, Icon, Tag } from "@blueprintjs/core";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { ProjectResourceInspectorRow, ProjectWorkspaceFile } from "../model/filesProjectModel";
import { projectResourceIcon } from "../../resource-management/resourceIcon";
import { ProjectResourceIcon } from "./ProjectWorkspaceFileTableShared";
import { projectResourceDisplayName, projectResourceTypeExtensions } from "../model/projectFilePresentation";
import { projectApplicationEntryPath } from "../model/projectApplicationEntryModel";
import { freeApplicationEditorPath } from "../../free-application/editor/freeApplicationStarter";

type ProjectResourceDetailsPanelProps = {
  canManage: boolean;
  file: ProjectWorkspaceFile | null;
  formatFileSize: (value: number) => string;
  onClearSelection: () => void;
  onOpenActions: (event: ReactMouseEvent<HTMLElement>, file: ProjectWorkspaceFile) => void;
  resource: PlatformProjectResourceRecord;
  resourceFileDownloadUrl: (resource: PlatformProjectResourceRecord, fileId: string) => string;
  resourceRows: ProjectResourceInspectorRow[];
  resourceTypeDescriptionKey?: string | null;
  sourceUrl: string | null;
};

export function ProjectResourceDetailsPanel({
  canManage,
  file,
  formatFileSize,
  onClearSelection,
  onOpenActions,
  resource,
  resourceFileDownloadUrl,
  resourceRows,
  resourceTypeDescriptionKey,
  sourceUrl
}: ProjectResourceDetailsPanelProps) {
  const i18n = useI18n();
  const applicationEntry = file?.applicationEntry;
  const extensions = applicationEntry ? [".app"] : projectResourceTypeExtensions(resource);

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{i18n.t("files.projectResourceDetails")}</div>
          <div>
            <ProjectResourceIcon
              kind={applicationEntry ? "workspace" : resource.kind}
              resourceType={applicationEntry ? "runtime-free-application" : resource.resourceType}
              section={file?.section}
              icon={projectResourceIcon(resource)}
              fileName={resource.name}
              fileNames={resource.fileNames}
              files={resource.files}
              fileCount={resource.fileCount}
              className="project-details-title__carbon-icon"
            />
            <strong>{applicationEntry ? resource.name : projectResourceDisplayName(resource)}</strong>
            {extensions.length ? (
              <small className="project-file-extensions">{extensions.join(" · ")}</small>
            ) : null}
          </div>
        </div>
        <Button aria-label={i18n.t("files.clearResourceSelection")} icon="cross" minimal onClick={onClearSelection} />
      </div>
      <section>
        <h2>{i18n.t("files.description")}</h2>
        <p>
          {applicationEntry
            ? i18n.t("files.newResource.freeApplicationDescription")
            : resourceTypeDescriptionKey
            ? i18n.t(resourceTypeDescriptionKey as MessageKey)
            : i18n.t("files.projectResourceDetailsDescription")}
        </p>
        <div className="project-resource-detail-actions">
          {applicationEntry ? <a href={projectApplicationEntryPath(applicationEntry)}>{i18n.t("freeApplication.open")} · {applicationEntry.title}</a> : null}
          {canManage && resource.resourceType === "runtime-free-application" ? (
            <a href={freeApplicationEditorPath(resource.projectId, resource.resourceId)}>{i18n.t("code.freeApplication.edit")}</a>
          ) : null}
          {canManage && file ? (
            <Button
              aria-label={i18n.t("files.actions")}
              minimal
              rightIcon="caret-down"
              small
              title={i18n.t("files.actions")}
              onClick={(event) => onOpenActions(event, file)}
            >
              {i18n.t("files.actions")}
            </Button>
          ) : (
            <Tag minimal>{i18n.t("files.readOnlyResource")}</Tag>
          )}
        </div>
      </section>
      {sourceUrl ? (
        <section>
          <h2>{i18n.t("files.sourceUrl")}</h2>
          <a className="project-resource-source-link" href={sourceUrl} rel="noreferrer" target="_blank">
            <Icon icon="link" />
            <span>{sourceUrl}</span>
          </a>
        </section>
      ) : null}
      {resource.files?.length ? (
        <section>
          <h2>{i18n.t("files.uploadedFiles")}</h2>
          <div className="project-resource-file-list">
            {resource.files.map((resourceFile) => (
              <a
                aria-label={i18n.t("files.downloadResourceFile", { name: resourceFile.fileName })}
                className="project-resource-file-card"
                download={resourceFile.fileName}
                href={resourceFileDownloadUrl(resource, resourceFile.fileId)}
                key={resourceFile.fileId}
              >
                <ProjectResourceIcon
                  icon="document"
                  fileName={resourceFile.fileName}
                  files={[resourceFile]}
                  className="project-resource-file-card__icon"
                />
                <span>
                  <strong>{resourceFile.fileName}</strong>
                  <small>{formatFileSize(resourceFile.sizeBytes)} - {resourceFile.sha256.slice(0, 12)}</small>
                </span>
                <Icon icon="download" />
              </a>
            ))}
          </div>
        </section>
      ) : null}
      <section>
        <h2>{i18n.t("files.metadata")}</h2>
        <dl className="project-metadata project-resource-metadata">
          {resourceRows.map((row) => (
            <div key={row.id}>
              <dt>{i18n.t(row.labelKey)}</dt>
              <dd className={row.monospace ? "is-monospace" : undefined}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
