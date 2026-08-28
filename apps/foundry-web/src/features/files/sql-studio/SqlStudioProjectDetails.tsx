import { Button, Icon } from "@blueprintjs/core";
import {
  projectResourceFromWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import type { FileExplorerRecord, PlatformProjectResourceRecord } from "../../../shared/types";

type SqlStudioProjectText = {
  add: string;
  closeDetails: string;
  collections: string;
  copiedToClipboard: string;
  copy: string;
  copyFullPathToClipboard: string;
  copyMetadata: (label: string) => string;
  created: string;
  description: string;
  documentation: string;
  enterDescription: string;
  lastModified: string;
  location: string;
  metadata: string;
  noCollections: string;
  noDocumentation: string;
  noPortfolio: string;
  noStatus: string;
  noTags: string;
  portfolio: string;
  projectOverview: string;
  projectPointOfContact: string;
  projectPointOfContactDescription: string;
  rid: string;
  space: string;
  status: string;
  tags: string;
  timestampByActor: (timestamp: string, actor: string) => string;
  views: string;
};

export function SqlStudioProjectDetails({
  activeProject,
  copiedMetadataId,
  currentFolder,
  onClose,
  onCopy,
  projectText,
  selectedProjectFile
}: {
  activeProject: FileExplorerRecord | null;
  copiedMetadataId: string | null;
  currentFolder: ProjectWorkspaceFile | null;
  onClose: () => void;
  onCopy: (value: string, rowId: string) => void;
  projectText: SqlStudioProjectText;
  selectedProjectFile: ProjectWorkspaceFile | null;
}) {
  const detailTarget = selectedProjectFile ?? currentFolder;
  const resource = detailTarget ? projectResourceFromWorkspaceFile(detailTarget) : null;
  const detail = sqlStudioDetail(activeProject, detailTarget, resource, projectText.timestampByActor);
  const metadataRows = [
    { id: "rid", label: projectText.rid, value: detail.rid, copy: detail.rid },
    { id: "location", label: projectText.location, value: detail.location, copy: detail.location, linkCopy: true },
    { id: "space", label: projectText.space, value: activeProject?.portfolio ?? projectText.noPortfolio, muted: !activeProject?.portfolio },
    { id: "tags", label: projectText.tags, value: detail.tags.length ? detail.tags.join(", ") : projectText.noTags, muted: !detail.tags.length },
    { id: "portfolio", label: projectText.portfolio, value: activeProject?.portfolio ?? projectText.noPortfolio, muted: !activeProject?.portfolio },
    { id: "status", label: projectText.status, value: detail.status ?? projectText.noStatus, muted: !detail.status },
    { id: "collections", label: projectText.collections, value: projectText.noCollections, muted: true },
    { id: "created", label: projectText.created, value: detail.created },
    { id: "lastModified", label: projectText.lastModified, value: detail.lastModified },
    { id: "views", label: projectText.views, value: detail.views }
  ];

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{projectText.projectOverview}</div>
          <div>
            <Icon icon={detail.icon as never} />
            <strong>{detail.name}</strong>
          </div>
        </div>
        <Button aria-label={projectText.closeDetails} icon="cross" minimal onClick={onClose} />
      </div>
      <section>
        <h2>{projectText.description}</h2>
        <p>{projectText.enterDescription}</p>
      </section>
      <section>
        <div className="project-section-title">
          <h2>{projectText.documentation}</h2>
          <button disabled type="button">
            <Icon icon="add" />
            {projectText.add}
            <Icon icon="chevron-right" />
          </button>
        </div>
        <p>{projectText.noDocumentation}</p>
      </section>
      <section>
        <div className="project-section-title">
          <h2>{projectText.projectPointOfContact}</h2>
          <button disabled type="button">
            <Icon icon="add" />
            {projectText.add}
          </button>
        </div>
        <p>{projectText.projectPointOfContactDescription}</p>
      </section>
      <section>
        <h2>{projectText.metadata}</h2>
        <dl className="project-metadata sql-studio-project-metadata">
          {metadataRows.map((row) => (
            <div key={row.id}>
              <dt>{row.label}</dt>
              <dd className={row.muted ? "is-muted" : undefined}>
                <span>{row.value}</span>
                {row.copy ? (
                  <button
                    aria-label={projectText.copyMetadata(row.label)}
                    className={row.linkCopy ? "sql-studio-project-copy-link" : "sql-studio-project-copy-button"}
                    data-copy-visible={row.linkCopy && copiedMetadataId === row.id ? "true" : undefined}
                    data-tooltip={row.linkCopy ? (copiedMetadataId === row.id ? projectText.copiedToClipboard : projectText.copyFullPathToClipboard) : undefined}
                    onClick={() => onCopy(row.copy, row.id)}
                    type="button"
                  >
                    {row.linkCopy ? projectText.copy : <Icon icon="clipboard" />}
                  </button>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

function metadataString(resource: PlatformProjectResourceRecord | null, key: string): string | undefined {
  const value = resource?.metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function metadataNumber(resource: PlatformProjectResourceRecord | null, key: string): number | undefined {
  const value = resource?.metadata?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function formatSqlStudioTimestamp(
  value: string | undefined,
  actor: string | undefined,
  timestampByActor: (timestamp: string, actor: string) => string
): string {
  if (!value) return "";
  const date = new Date(value);
  const formatted = Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
  return actor ? timestampByActor(formatted, actor) : formatted;
}

function sqlStudioDetail(
  activeProject: FileExplorerRecord | null,
  detailTarget: ProjectWorkspaceFile | null,
  resource: PlatformProjectResourceRecord | null,
  timestampByActor: (timestamp: string, actor: string) => string
) {
  const projectPayload = activeProject?.payload;
  const projectRecord = projectPayload && typeof projectPayload === "object" && "projectId" in projectPayload
    ? projectPayload as { projectId?: string; status?: string; createdAt?: string; createdBy?: string; updatedAt?: string; updatedBy?: string; tags?: string[] }
    : null;
  return {
    created: resource
      ? formatSqlStudioTimestamp(resource.createdAt, resource.createdBy, timestampByActor)
      : formatSqlStudioTimestamp(projectRecord?.createdAt, projectRecord?.createdBy, timestampByActor),
    icon: detailTarget?.icon ?? activeProject?.icon ?? "folder-close",
    lastModified: resource
      ? formatSqlStudioTimestamp(resource.updatedAt, resource.updatedBy, timestampByActor)
      : formatSqlStudioTimestamp(projectRecord?.updatedAt ?? activeProject?.lastViewed, projectRecord?.updatedBy, timestampByActor),
    location: metadataString(resource, "path") ?? `/${[activeProject?.portfolio, activeProject?.name, detailTarget?.name].filter(Boolean).join("/")}`,
    name: detailTarget?.name ?? activeProject?.name ?? "",
    rid: resource?.resourceId ?? activeProject?.id ?? "",
    status: resource?.status ?? projectRecord?.status,
    tags: resource?.tags ?? projectRecord?.tags ?? [],
    views: String(metadataNumber(resource, "views") ?? "")
  };
}
