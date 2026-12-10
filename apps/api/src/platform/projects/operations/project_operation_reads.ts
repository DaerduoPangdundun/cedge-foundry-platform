import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "../platform_project_contract.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { platformOperationAuthorityDigest, type resolvePlatformOperationProjectAuthority } from "../../operations/platform_operation_project_authority.js";
import { createPlatformOperationCursor } from "../../operations/platform_operation_cursor.js";
import type { ProjectOperation, ProjectOperationServices } from "./project_operation_contract.js";

export type ProjectOperationAuthority = Awaited<ReturnType<typeof resolvePlatformOperationProjectAuthority>>;
const publicProject = ({ projectId, name, status, createdAt, updatedAt, description }: PlatformProjectRecord) =>
  ({ projectId, name, status, createdAt, updatedAt, ...(description ? { description } : {}) });
const publicResource = ({ projectId, resourceId, name, resourceType, kind, status, createdAt, updatedAt }: PlatformProjectResourceRecord) =>
  ({ projectId, resourceId, name, resourceType, kind, status, createdAt, updatedAt });
const unavailable = () => new PlatformOperationError("project_operation_unavailable", "The project operation or its current source is unavailable.", 404);

/** Only safe domain views cross this boundary; storage URLs, configuration, kernel proofs and ACL members stay private. */
export function createProjectOperationReader(services: ProjectOperationServices) {
  const cursors = createPlatformOperationCursor();
  const bindingFor = (action: ProjectOperation, input: Readonly<Record<string, unknown>>, authority: ProjectOperationAuthority) => {
    const { cursor: _cursor, ...query } = input;
    return platformOperationAuthorityDigest({ action, query, authority: authority.fingerprint });
  };
  const read = async (action: ProjectOperation, input: Readonly<Record<string, unknown>>, authority: ProjectOperationAuthority) => {
    const service = services.projects(); if (!service) throw unavailable();
    const { project, resource, projectAccess } = authority;
    if (action === "inspect") { if (!project) throw unavailable(); return { project: publicProject(project) }; }
    if (action === "resource") { if (!resource) throw unavailable(); return { resource: publicResource(resource) }; }
    const cursorValue = input.cursor, limit = input.limit as number | undefined ?? 25;
    const binding = bindingFor(action, input, authority);
    const cursor = cursorValue ? cursors.decode(binding, cursorValue as string) : undefined;
    const scopedPage = (items: unknown[], next?: string | null) => ({ items, page: { limit, nextCursor: next ? cursors.encode(binding, next) : null } });
    if (action === "catalog") {
      if (project) { if (cursor) throw unavailable(); return scopedPage([publicProject(project)]); }
      const response = await service.listProjects({ ...projectAccess, limit, cursor });
      const items = [];
      for (const entry of response.items) {
        if (entry.metadata?.directoryVisibility === "internal") continue;
        const current = (await service.getProject(entry.projectId, projectAccess)).project;
        if (current && current.metadata?.directoryVisibility !== "internal") items.push(publicProject(current));
      }
      return scopedPage(items, response.page.nextCursor);
    }
    if (!project) throw unavailable();
    if (action === "resources" || action === "search") {
      if (resource) {
        if (cursor) throw unavailable();
        const matches = action !== "search" || resource.name.toLocaleLowerCase().includes(String(input.query).toLocaleLowerCase())
          && (!input.resourceTypeFilter || input.resourceTypeFilter === resource.resourceType);
        return scopedPage(matches ? [publicResource(resource)] : []);
      }
      const response = action === "resources"
        ? await service.listResources(project.projectId, { ...projectAccess, limit, cursor, readShape: "directory", metadataKeys: [] })
        : service.searchResources ? await service.searchResources({ ...projectAccess, projectId: project.projectId, limit, limitPerProject: limit, cursor,
          query: input.query as string, resourceType: input.resourceTypeFilter as string | undefined, readShape: "directory", metadataKeys: [] }) : null;
      if (!response) throw unavailable();
      const items = [];
      for (const entry of response.items) {
        if (entry.projectId !== project.projectId || !service.getResource) throw unavailable();
        try { const current = (await service.getResource(project.projectId, entry.resourceId, projectAccess)).resource; if (current) items.push(publicResource(current)); }
        catch (error) { if (![403, 404].includes((error as { status?: number }).status ?? 0)) throw error; }
      }
      return scopedPage(items, response.page.nextCursor);
    }
    if (!resource) throw unavailable();
    if (action === "files") {
      const response = await service.listResourceFiles(project.projectId, resource.resourceId, { ...projectAccess, limit, cursor, branchName: input.branchName as string | undefined });
      return scopedPage(response.items.map(({ fileId, fileName, sizeBytes, sha256, mimeType, createdAt }) =>
        ({ fileId, fileName, sizeBytes, sha256, createdAt, ...(mimeType ? { mimeType } : {}) })), response.page.nextCursor);
    }
    if (action === "branches") {
      if (!service.listResourceFileBranches) throw unavailable();
      const response = await service.listResourceFileBranches(project.projectId, resource.resourceId, { ...projectAccess, limit, cursor });
      return scopedPage(response.items.map(({ branchName, transactionId, transactionCommittedAt, parentBranchName, createdAt, updatedAt }) =>
        ({ branchName, createdAt, updatedAt, ...(transactionId ? { transactionId } : {}), ...(transactionCommittedAt ? { transactionCommittedAt } : {}), ...(parentBranchName ? { parentBranchName } : {}) })), response.page.nextCursor);
    }
    if (!service.listResourceFileTransactions) throw unavailable();
    const response = await service.listResourceFileTransactions(project.projectId, resource.resourceId, { ...projectAccess, limit, cursor });
    return scopedPage(response.items.map(({ transactionId, transactionType, status, committedAt, createdAt, fileCount }) =>
      ({ transactionId, transactionType, status, committedAt, createdAt, fileCount })), response.page.nextCursor);
  };
  return { read, validatePageCursor(action: ProjectOperation, input: Readonly<Record<string, unknown>>, authority: ProjectOperationAuthority, saved: Record<string, unknown>) {
    const page = saved.page as Record<string, unknown> | undefined;
    if (typeof page?.nextCursor === "string") cursors.decode(bindingFor(action, input, authority), page.nextCursor);
  } };
}
