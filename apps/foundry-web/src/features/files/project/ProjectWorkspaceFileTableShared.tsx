import { HTMLSelect, InputGroup } from "@blueprintjs/core";
import { Link, Tools } from "@carbon/icons-react";
import { SectionCarbonIcon, sectionCarbonIconAvailable } from "../../../components/layout/SectionCarbonIcon";
import { useI18n } from "../../../i18n/context";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE
} from "../../../shared/project-resource-types";
import type { PlatformProjectResourceRecord, SectionId } from "../../../shared/types";
import type { FilesCatalogSort } from "../catalog/filesExplorerCatalog";
import {
  projectResourceFromWorkspaceFile,
  RUNTIME_AGENT_RESOURCE_TYPE,
  RUNTIME_ANALYSIS_RESOURCE_TYPE,
  RUNTIME_FREE_APPLICATION_RESOURCE_TYPE,
  RUNTIME_LOGIC_RESOURCE_TYPE,
  RUNTIME_WORKSHOP_RESOURCE_TYPE,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import { projectResourceFileType, projectResourceTypeExtensions, type ProjectFilePresentationSource } from "../model/projectFilePresentation";
import { ProjectFileTypeIcon } from "./ProjectFileTypeIcon";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import { projectSectionIconTone } from "../model/projectIconColors";

export const PROJECT_FILE_RENDER_BATCH_SIZE = 150;

const resourceTypeSectionIcons: Record<string, SectionId> = {
  [CODE_REPOSITORY_RESOURCE_TYPE]: "code",
  [DATA_PIPELINE_RESOURCE_TYPE]: "pipeline",
  [MODEL_RESOURCE_TYPE]: "modelStudio",
  [MODEL_TRAINING_JOB_RESOURCE_TYPE]: "modelStudio",
  [RUNTIME_AGENT_RESOURCE_TYPE]: "agentStudio",
  [RUNTIME_ANALYSIS_RESOURCE_TYPE]: "analysis",
  [RUNTIME_FREE_APPLICATION_RESOURCE_TYPE]: "workshop",
  [RUNTIME_LOGIC_RESOURCE_TYPE]: "aipLogic",
  [RUNTIME_NOTEPAD_RESOURCE_TYPE]: "notepad",
  [RUNTIME_WORKSHOP_RESOURCE_TYPE]: "workshop",
  "data-connection-source": "dataConnection",
  "data-connection-sync-configuration": "dataConnection",
  "dataset": "datasetPreview",
  "pipeline-output": "datasetPreview",
  "virtual-table": "datasetPreview",
  "upload-files": "datasetPreview"
};

export function ProjectResourceIcon({
  resourceType,
  kind,
  section,
  fileName,
  fileNames,
  files,
  fileCount,
  className = "project-file-name__carbon-icon"
}: {
  resourceType?: string;
  kind?: PlatformProjectResourceRecord["kind"];
  section?: SectionId;
  icon: string;
  fileName?: string;
  fileNames?: readonly string[];
  files?: ProjectFilePresentationSource["files"];
  fileCount?: number;
  className?: string;
}) {
  if (kind === "folder" || resourceType === "folder") return <ProjectFolderIcon className={className} />;
  if (resourceType === "web-link") return <Link className={className} size={24} data-project-icon-tone="blue" aria-hidden />;
  if (resourceType === "toolbox") return <Tools className={className} size={24} data-project-icon-tone="teal" aria-hidden />;
  const fileType = projectResourceFileType({ kind, resourceType, name: fileName, fileNames, files, fileCount });
  if (fileType) {
    return <ProjectFileTypeIcon type={fileType} className={className} />;
  }
  const sectionId = resourceTypeSectionIcons[resourceType ?? ""] ?? section;
  return sectionCarbonIconAvailable(sectionId)
    ? <SectionCarbonIcon className={className} sectionId={sectionId} iconTone={projectSectionIconTone(sectionId)} />
    : <ProjectFileTypeIcon type="unknown" className={className} />;
}

export function ProjectWorkspaceFileIcon({ file }: { file: ProjectWorkspaceFile }) {
  if (file.applicationEntry) {
    return <SectionCarbonIcon className="project-file-name__carbon-icon" sectionId="workshop" iconTone={projectSectionIconTone("workshop")} />;
  }
  const resource = projectResourceFromWorkspaceFile(file);
  return <ProjectResourceIcon
    kind={resource?.kind ?? file.kind}
    resourceType={file.kind === "folder" ? undefined : resource?.resourceType}
    section={file.kind === "folder" ? undefined : file.section}
    icon={file.icon}
    fileName={file.kind === "folder" ? undefined : file.name}
    fileNames={resource?.fileNames}
    files={resource?.files}
    fileCount={resource?.fileCount}
  />;
}

export function ProjectWorkspaceFileName({ file, strong = false }: { file: ProjectWorkspaceFile; strong?: boolean }) {
  const resource = projectResourceFromWorkspaceFile(file);
  const extensions = file.applicationEntry || resource?.resourceType === RUNTIME_FREE_APPLICATION_RESOURCE_TYPE
    ? [".app"] : resource ? projectResourceTypeExtensions(resource) : [];
  const Name = strong ? "strong" : "span";
  return <>
    <Name title={file.name}>{file.name}</Name>
    {extensions.length ? <small className="project-file-extensions" title={extensions.join(", ")}>{extensions.join(" · ")}</small> : null}
  </>;
}

type ProjectFilesFilterToolbarProps = {
  query: string;
  sort: FilesCatalogSort;
  onQueryChange: (query: string) => void;
  onSortChange: (sort: FilesCatalogSort) => void;
};

export function ProjectFilesFilterToolbar({
  query,
  sort,
  onQueryChange,
  onSortChange
}: ProjectFilesFilterToolbarProps) {
  const i18n = useI18n();
  return (
    <div className="project-files-toolbar">
      <InputGroup
        aria-label={i18n.t("common.search")}
        leftIcon="search"
        placeholder={i18n.t("files.searchPlaceholder")}
        value={query}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      <HTMLSelect
        aria-label={i18n.t("files.lastModified")}
        value={sort}
        onChange={(event) => onSortChange(event.currentTarget.value as FilesCatalogSort)}
      >
        <option value="updated-desc">{i18n.t("files.lastModified")} ↓</option>
        <option value="updated-asc">{i18n.t("files.lastModified")} ↑</option>
        <option value="name-asc">{i18n.t("files.name")} A–Z</option>
        <option value="name-desc">{i18n.t("files.name")} Z–A</option>
      </HTMLSelect>
    </div>
  );
}
