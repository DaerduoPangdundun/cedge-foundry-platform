import type { I18nApi } from "../../../i18n";
import {
  projectResourceFromWorkspaceFile,
  projectResourceInspectorRows,
  type NewResourceItem,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

type UseSelectedProjectResourceDetailsOptions = {
  formatDate: (value?: string) => string;
  i18n: I18nApi;
  resourceTypeItems: NewResourceItem[];
  selectedProjectFile: ProjectWorkspaceFile | null;
  safeExternalResourceUrl: (value: string) => string | null;
};

export function useSelectedProjectResourceDetails({
  formatDate,
  i18n,
  resourceTypeItems,
  selectedProjectFile,
  safeExternalResourceUrl
}: UseSelectedProjectResourceDetailsOptions) {
  const selectedProjectResource = selectedProjectFile ? projectResourceFromWorkspaceFile(selectedProjectFile) : null;
  const selectedProjectResourceType = selectedProjectResource
    ? resourceTypeItems.find((item) => item.id === selectedProjectResource.resourceType) ?? null
    : null;
  const selectedProjectResourceSourceUrl = selectedProjectResource?.sourceUrl
    ? safeExternalResourceUrl(selectedProjectResource.sourceUrl)
    : null;
  const selectedProjectResourceRows = selectedProjectResource
    ? projectResourceInspectorRows(selectedProjectResource, i18n.t, formatDate)
    : [];

  return {
    selectedProjectResource,
    selectedProjectResourceRows,
    selectedProjectResourceSourceUrl,
    selectedProjectResourceType
  };
}
