import { useEffect } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectRecord } from "../../../shared/types";
import { useProjectMemberManagement } from "../project/useProjectMemberManagement";

type UseProjectMembersControllerOptions = {
  activePlatformProject: PlatformProjectRecord | null;
  canManageActiveProjectMembers: boolean;
  i18n: I18nApi;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  persistedProjects: PlatformProjectRecord[];
};

export function useProjectMembersController({
  activePlatformProject,
  canManageActiveProjectMembers,
  i18n,
  onProjectChanged,
  persistedProjects
}: UseProjectMembersControllerOptions) {
  const memberManagement = useProjectMemberManagement({
    activePlatformProject,
    canManageActiveProjectMembers,
    i18n,
    onProjectChanged
  });

  useEffect(() => {
    memberManagement.syncProjectMembers(persistedProjects);
  }, [persistedProjects]);

  return memberManagement;
}
