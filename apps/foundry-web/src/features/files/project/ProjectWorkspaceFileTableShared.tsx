import { HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { SectionCarbonIcon, sectionCarbonIconAvailable } from "../../../components/layout/SectionCarbonIcon";
import { useI18n } from "../../../i18n/context";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE
} from "../../../shared/project-resource-types";
import type { SectionId } from "../../../shared/types";
import type { FilesCatalogSort } from "../catalog/filesExplorerCatalog";
import {
  projectResourceFromWorkspaceFile,
  RUNTIME_AGENT_RESOURCE_TYPE,
  RUNTIME_ANALYSIS_RESOURCE_TYPE,
  RUNTIME_LOGIC_RESOURCE_TYPE,
  RUNTIME_WORKSHOP_RESOURCE_TYPE,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

export const PROJECT_FILE_RENDER_BATCH_SIZE = 150;

const resourceTypeSectionIcons: Record<string, SectionId> = {
  [CODE_REPOSITORY_RESOURCE_TYPE]: "code",
  [DATA_PIPELINE_RESOURCE_TYPE]: "pipeline",
  [MODEL_RESOURCE_TYPE]: "modelStudio",
  [MODEL_TRAINING_JOB_RESOURCE_TYPE]: "modelStudio",
  [RUNTIME_AGENT_RESOURCE_TYPE]: "agentStudio",
  [RUNTIME_ANALYSIS_RESOURCE_TYPE]: "analysis",
  [RUNTIME_LOGIC_RESOURCE_TYPE]: "aipLogic",
  [RUNTIME_NOTEPAD_RESOURCE_TYPE]: "notepad",
  [RUNTIME_WORKSHOP_RESOURCE_TYPE]: "workshop",
  "upload-files": "datasetPreview"
};

function carbonSectionForFile(file: ProjectWorkspaceFile): SectionId | undefined {
  if (file.kind === "folder") return undefined;
  const resource = projectResourceFromWorkspaceFile(file);
  const sectionId = resourceTypeSectionIcons[resource?.resourceType ?? ""] ?? file.section;
  return sectionCarbonIconAvailable(sectionId) ? sectionId : undefined;
}

export function ProjectWorkspaceFileIcon({ file }: { file: ProjectWorkspaceFile }) {
  const sectionId = carbonSectionForFile(file);
  return sectionId
    ? <SectionCarbonIcon className="project-file-name__carbon-icon" sectionId={sectionId} />
    : <Icon icon={file.icon as never} />;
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
