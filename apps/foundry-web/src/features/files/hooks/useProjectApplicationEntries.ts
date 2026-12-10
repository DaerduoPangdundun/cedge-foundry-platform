import { useEffect, useState } from "react";
import { apiGet } from "../../../shared/api";
import type { PlatformProjectResourceRecord, PlatformProjectResourceResponse } from "../../../shared/types";
import { projectFreeApplications } from "../../free-application/bridge/freeApplicationWorkspaceModel";
import { projectDrawingApplicationEntries, type ProjectApplicationEntry } from "../model/projectApplicationEntryModel";

const emptyEntries = new Map<string, ProjectApplicationEntry>();

export function useProjectApplicationEntries(projectId: string | undefined, resources: readonly PlatformProjectResourceRecord[]): ReadonlyMap<string, ProjectApplicationEntry> {
  const candidates = resources.filter(resource => resource.projectId === projectId && resource.status === "active" && !resource.reference
    && (resource.resourceType === "runtime-free-application" || resource.resourceType === "upload-files"));
  const signature = candidates.map(resource => `${resource.resourceId}:${resource.updatedAt}`).sort().join("\u001f");
  const [state, setState] = useState<{ projectId?: string; signature: string; entries: Map<string, ProjectApplicationEntry> }>({ signature: "", entries: emptyEntries });

  useEffect(() => {
    let active = true;
    const applications = candidates.filter(resource => resource.resourceType === "runtime-free-application");
    if (!projectId || !applications.length) return;
    async function loadResource(resourceId: string): Promise<PlatformProjectResourceRecord> {
      const result = await apiGet<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId!)}/resources/${encodeURIComponent(resourceId)}`, { retry: false, dedupe: false });
      if (result.resource.projectId !== projectId || result.resource.resourceId !== resourceId) throw new Error("Project resource binding mismatch");
      return result.resource;
    }
    void (async () => {
      const results = await Promise.allSettled(applications.map(application => loadResource(application.resourceId)));
      if (!active) return;
      if (results.some(result => result.status === "rejected")) {
        setState({ projectId, signature, entries: emptyEntries });
        return;
      }
      const loadedApplications = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      const inboxIds = [...new Set(projectFreeApplications(loadedApplications, projectId)
        .flatMap(application => application.publication.bridge?.uploadResourceId ? [application.publication.bridge.uploadResourceId] : []))]
        .filter(resourceId => candidates.some(resource => resource.resourceId === resourceId && resource.kind === "file" && resource.resourceType === "upload-files"));
      const inboxResults = await Promise.allSettled(inboxIds.map(loadResource));
      if (!active) return;
      const inboxes = inboxResults.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      const entries = new Map([...projectDrawingApplicationEntries([...loadedApplications, ...inboxes])]
        .map(([resource, entry]) => [resource.resourceId, entry]));
      setState({ projectId, signature, entries });
    })();
    return () => { active = false; };
  }, [projectId, signature]);

  return state.projectId === projectId && state.signature === signature ? state.entries : emptyEntries;
}
