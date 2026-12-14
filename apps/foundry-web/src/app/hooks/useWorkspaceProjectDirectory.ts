import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../i18n";
import type { PlatformProjectRecord } from "../../shared/types";
import { projectIdFromWorkspaceRoute } from "../../shared/workspace-route-state";
import type { WorkspaceNotice } from "../AppModel";
import { loadWorkspaceProjectDirectory, workspaceProjectDirectoryReloadDelayMs } from "./workspaceProjectDirectory";

export function useWorkspaceProjectDirectory({
  enabled, i18n, setPlatformProjects, setPlatformProjectsLoaded, setWorkspaceNotice
}: {
  enabled: boolean;
  i18n: I18nApi;
  setPlatformProjects: Dispatch<SetStateAction<PlatformProjectRecord[]>>;
  setPlatformProjectsLoaded: Dispatch<SetStateAction<boolean>>;
  setWorkspaceNotice: Dispatch<SetStateAction<string | WorkspaceNotice | null>>;
}) {
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const message = i18n.t("workspace.projectDirectoryUnavailable");
    let retryTimer: number | undefined;
    let attempt = 0;
    setPlatformProjectsLoaded(false);

    async function load() {
      const routedProjectId = projectIdFromWorkspaceRoute(window.location.href, window.history.state);
      try {
        const projects = await loadWorkspaceProjectDirectory(routedProjectId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setPlatformProjects(projects);
        setPlatformProjectsLoaded(true);
        setWorkspaceNotice((current) => typeof current !== "string" && current?.message === message ? null : current);
      } catch (error) {
        if (controller.signal.aborted) return;
        setWorkspaceNotice((current) => current ?? { intent: "warning", message });
        retryTimer = window.setTimeout(load, workspaceProjectDirectoryReloadDelayMs(error, ++attempt));
      }
    }

    void load();
    return () => {
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [enabled, i18n, setPlatformProjects, setPlatformProjectsLoaded, setWorkspaceNotice]);
}
