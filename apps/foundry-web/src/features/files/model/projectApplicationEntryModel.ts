import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { projectFreeApplications } from "../../free-application/bridge/freeApplicationWorkspaceModel";
import { cadWorkspacePath } from "../../../shared/cad-workspace-route";

export type ProjectApplicationEntry = {
  projectId: string;
  resourceId: string;
  slug: string;
  title: string;
};

export function projectDrawingApplicationEntries(resources: PlatformProjectResourceRecord[]): Map<PlatformProjectResourceRecord, ProjectApplicationEntry> {
  const entries = new Map<PlatformProjectResourceRecord, ProjectApplicationEntry>();
  const applications = [...new Set(resources.map(resource => resource.projectId))]
    .flatMap(projectId => projectFreeApplications(resources.filter(resource => !resource.reference), projectId));
  for (const resource of resources) {
    if (resource.status !== "active" || resource.reference) continue;
    const publishedApplication = applications.find(application => application.projectId === resource.projectId
      && application.resourceId === resource.resourceId);
    if (publishedApplication && applications.filter(application => application.projectId === resource.projectId
      && application.publication.slug === publishedApplication.publication.slug).length === 1) {
      entries.set(resource, {
        projectId: publishedApplication.projectId,
        resourceId: publishedApplication.resourceId,
        slug: publishedApplication.publication.slug,
        title: publishedApplication.publication.title
      });
      continue;
    }
    if (resource.kind !== "file" || resource.resourceType !== "upload-files"
      || resource.metadata?.purpose !== "application-drawing-inbox") continue;
    const matches = applications.filter(application => application.projectId === resource.projectId
      && application.publication.bridge?.uploadResourceId === resource.resourceId);
    if (matches.length !== 1) continue;
    const application = matches[0];
    entries.set(resource, {
      projectId: application.projectId,
      resourceId: application.resourceId,
      slug: application.publication.slug,
      title: application.publication.title
    });
  }
  return entries;
}

export function projectApplicationEntryPath(entry: ProjectApplicationEntry): string {
  if (entry.slug === "cad-cost") return cadWorkspacePath(entry.projectId);
  return `/foundry/?${new URLSearchParams({ section: "workshop", projectId: entry.projectId, freeApp: entry.slug })}`;
}
