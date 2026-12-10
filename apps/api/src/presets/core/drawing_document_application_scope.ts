import {withProjectAuthorityMetadata} from "../../platform/projects/access/platform_project_authority_metadata_snapshot.js";
import {isDeepStrictEqual} from "node:util";
import type {PlatformProjectAccessOptions, PlatformProjectResourceFileRecord, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {freeApplicationPublication} from "../../platform/applications/publication/free_application_publication.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {assertProjectLifecycleOperation} from "../../platform/projects/lifecycle/platform_project_lifecycle.js";
import {agentIdFromAgentInput, agentRuntimeFiltersFromAgentInput, projectAccessFromAgentInput,
  projectIdFromAgentInput, recordValue} from "./platform_core_runtime_tool_helpers.js";

const TOOL = "agent.inspect_drawing_document";
const MAX_RESOURCES = 100, MAX_TOOLS = 16, MAX_FILE_PAGES = 20, FILE_PAGE_SIZE = 100;
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && value.trim() === value;

export class DrawingDocumentApplicationScopeError extends Error {
  constructor(message: string, readonly statusCode = 403) {super(message); this.name = "DrawingDocumentApplicationScopeError";}
}
const denied = (message: string, statusCode = 403): never => {throw new DrawingDocumentApplicationScopeError(message, statusCode);};

/** Same signature as the document index/measurement/revision source locator. */
export type DrawingDocumentScopedFileLocator = (projects: PlatformProjectService, projectId: string, fileId: string,
  access: PlatformProjectAccessOptions, resourceId?: string) => Promise<{resourceId: string; file: PlatformProjectResourceFileRecord}>;

export type DrawingDocumentApplicationScopeServices = {
  projects: () => PlatformProjectService | undefined;
  agents: () => Pick<PlatformAgentStudioService, "getPublishedApp"> | undefined;
  auth: () => Pick<PlatformAuthService, "resolveObjectSecurityPrincipal"> | undefined;
};
type MetadataProjectServices = PlatformProjectService & Required<Pick<PlatformProjectService, "getProject" | "getResource" | "listResourceFiles">>;
export type DrawingDocumentApplicationIdentity = Readonly<{
  resourceId: string; version: number; artifactSha256: string;
  agentId: string; agentResourceId: string; agentVersion: number;
}>;
/** Complete server-owned source identity; a public input cannot issue a fence. */
export type DrawingDocumentApplicationSourceBinding = Readonly<{
  organizationId: string; spaceId: string; actor: string; projectId: string; agentId: string;
  sourceResourceId: string; fileId: string; sourceSha256: string; pageNumber: number; expectedBytes: number;
}>;
export interface DrawingDocumentApplicationSourceFence {readonly kind: "drawing-document-application-source-fence.v1"}
type SourceAuthority = DrawingDocumentApplicationIdentity & {sourceResourceIds: string[]};
const scopedSourceLocators = new WeakMap<DrawingDocumentScopedFileLocator,
  (source: DrawingDocumentApplicationSourceBinding) => () => Promise<SourceAuthority>>();
const sourceFences = new WeakMap<DrawingDocumentApplicationSourceFence,
  {source: DrawingDocumentApplicationSourceBinding; validate: () => Promise<SourceAuthority>}>();

/** Unregistered ordinary locators retain their original source/authority ports.
 * Each execution re-reads authority before and after the directory read; this
 * capability never caches an authority result or a validation Promise. */
export function prepareDrawingDocumentApplicationSourceFence(locator: DrawingDocumentScopedFileLocator,
  source: DrawingDocumentApplicationSourceBinding): DrawingDocumentApplicationSourceFence | undefined {
  const prepare = scopedSourceLocators.get(locator); if (!prepare) return undefined;
  const captured = structuredClone(source), validate = prepare(captured);
  const fence = Object.freeze({kind: "drawing-document-application-source-fence.v1" as const});
  sourceFences.set(fence, {source: captured, validate}); return fence;
}
export async function revalidateDrawingDocumentApplicationSourceFence(fence: DrawingDocumentApplicationSourceFence,
  expected: DrawingDocumentApplicationSourceBinding): Promise<SourceAuthority> {
  const state = sourceFences.get(fence);
  if (!state || !isDeepStrictEqual(state.source, expected))
    return denied("The combined document fence is not server-issued for this exact source.");
  return state.validate();
}

export type DrawingDocumentApplicationScope = {
  application?: DrawingDocumentApplicationIdentity;
  /** undefined for an ordinary server-authorized Agent, never a caller-provided allowlist. */
  allowedResourceIds?: readonly string[];
  locateFile: DrawingDocumentScopedFileLocator;
  /** Re-read current actor, publication, Agent and every source resource used by this invocation. */
  revalidate: () => Promise<void>;
};

/**
 * Restrict an App invocation to its current published bridge. This is metadata
 * authority only: it never reads PDF/file bytes, changes grants, or stores data.
 * The caller must revalidate after its operation and before publishing a result.
 */
export async function restrictDrawingDocumentApplicationScope(input: unknown,
  services: DrawingDocumentApplicationScopeServices, baseLocateFile: DrawingDocumentScopedFileLocator,
  options: {signal?: AbortSignal} = {}): Promise<DrawingDocumentApplicationScope> {
  options.signal?.throwIfAborted();
  const raw = recordValue(input), projectId = projectIdFromAgentInput(input);
  // Authority comes from the existing server-owned verified access symbol,
  // never body.actor, verified:true, groups, permissions or tenant flags.
  const verifiedAccess = projectAccessFromAgentInput(input);
  if (!id(projectId) || !id(verifiedAccess.actor) || !id(verifiedAccess.organizationId) || !id(verifiedAccess.spaceId))
    return denied("Document access requires its authenticated project actor and tenant.");
  if (raw.applicationBinding === undefined) {
    return {locateFile: baseLocateFile, revalidate: async () => {options.signal?.throwIfAborted();}};
  }

  const binding = recordValue(raw.applicationBinding), agentId = agentIdFromAgentInput(input), runtime = agentRuntimeFiltersFromAgentInput(input);
  if (!id(binding.resourceId) || !Number.isSafeInteger(binding.version) || Number(binding.version) < 1
    || !id(agentId) || !id(runtime.resourceId) || runtime.resourceType !== "runtime-agent"
    || raw.actor !== undefined && raw.actor !== verifiedAccess.actor)
    return denied("Document access requires the current App and its authenticated Agent/runtime binding.");
  // Capture only explicit verified identity fields; caller objects may change
  // while async metadata loads run, and are never the authority snapshot.
  const scope = {projectId, actor: verifiedAccess.actor, organizationId: verifiedAccess.organizationId,
    spaceId: verifiedAccess.spaceId, appResourceId: binding.resourceId, appVersion: Number(binding.version),
    agentId, agentResourceId: runtime.resourceId};

  async function currentAuthority() {
    options.signal?.throwIfAborted();
    const projects = services.projects(), agents = services.agents(), auth = services.auth();
    if (!projects?.getProject || !projects.getResource || !projects.listResourceFiles
      || !agents?.getPublishedApp || !auth?.resolveObjectSecurityPrincipal)
      return denied("Document App authority services are unavailable.", 503);
    // Capture ports on their actual service objects before the principal await.
    const loadPrincipal = auth.resolveObjectSecurityPrincipal.bind(auth), loadProject = projects.getProject.bind(projects),
      loadResource = projects.getResource.bind(projects), loadAgent = agents.getPublishedApp.bind(agents);
    const principal = await loadPrincipal(scope.actor,
      {organizationId: scope.organizationId, spaceId: scope.spaceId});
    if (!principal || principal.id !== scope.actor) return denied("The document actor is no longer authorized.");
    const groups = [...(principal.groups ?? [])], permissions = [...(principal.permissions ?? [])], markings = [...(principal.markingIds ?? [])];
    if (![groups, permissions, markings].every(values => values.every(value => typeof value === "string")))
      return denied("The current document identity grants are invalid.");
    const access: PlatformProjectAccessOptions = {actor: scope.actor, organizationId: scope.organizationId, spaceId: scope.spaceId,
      actorGroups: groups, actorPermissions: permissions, actorMarkingIds: markings,
      ...(permissions.includes("project.manage") ? projectManageAccessElevation(scope.actor) : {})};
    // These authorized metadata reads have independent request arguments. Drain
    // all reads on rejection and validate every response before admitting work.
    const checks = await withProjectAuthorityMetadata(projects, scope, () => Promise.allSettled([
      Promise.resolve().then(() => loadProject(scope.projectId, access)).then(value => structuredClone(value)),
      Promise.resolve().then(() => loadResource(scope.projectId, scope.appResourceId, access)).then(value => structuredClone(value)),
      Promise.resolve().then(() => loadResource(scope.projectId, scope.agentResourceId, access)).then(value => structuredClone(value)),
      Promise.resolve().then(() => loadAgent(scope.agentId, {...access, projectId: scope.projectId, resourceId: scope.agentResourceId,
        resourceType: "runtime-agent"})).then(value => structuredClone(value))
    ] as const));
    for (const check of checks) if (check.status === "rejected") throw check.reason;
    const fulfilled = <T>(check: PromiseSettledResult<T>): T => {if (check.status === "rejected") throw check.reason; return check.value;};
    options.signal?.throwIfAborted();
    const project = fulfilled(checks[0]).project;
    if (!project || project.projectId !== scope.projectId) return denied("The document App project is unavailable.", 404);
    assertProjectLifecycleOperation(project, "read");
    const resource = fulfilled(checks[1]).resource;
    const publication = resource && freeApplicationPublication(resource), bridge = publication?.bridge;
    if (!resource || resource.status !== "active" || resource.projectId !== scope.projectId || resource.resourceId !== scope.appResourceId
      || !publication || publication.version !== scope.appVersion)
      return denied("The document App publication changed or is unavailable.", 409);
    if (!bridge?.agent || !Number.isSafeInteger(bridge.agent.version) || bridge.agent.version < 1
      || bridge.tools.length > MAX_TOOLS || bridge.resourceIds.length > MAX_RESOURCES
      || new Set(bridge.tools).size !== bridge.tools.length || new Set(bridge.resourceIds).size !== bridge.resourceIds.length
      || !bridge.resourceIds.every(id) || !bridge.tools.includes(TOOL)
      || bridge.agent.agentId !== scope.agentId || bridge.agent.resourceId !== scope.agentResourceId)
      return denied("The document operation is outside the App's published Agent/resource capabilities.");
    const agentResource = fulfilled(checks[2]).resource;
    if (!agentResource || agentResource.status !== "active" || agentResource.projectId !== scope.projectId
      || agentResource.resourceId !== scope.agentResourceId || agentResource.resourceType !== "runtime-agent")
      return denied("The document App Agent resource is unavailable.", 404);
    const agent = fulfilled(checks[3]).app;
    if (!agent || agent.agentId !== scope.agentId || agent.status !== "published" || agent.resourceType !== "runtime-agent"
      || agent.version !== bridge.agent.version || agent.projectId !== scope.projectId || agent.resourceId !== scope.agentResourceId
      || !agent.toolNames.includes(TOOL) || bridge.tools.some(name => !agent.toolNames.includes(name)))
      return denied("The document App Agent publication changed.", 409);
    const allowed = Object.freeze([...bridge.resourceIds].sort());
    // Copy the immutable publication/grant identity, excluding mutable draft
    // source/resource timestamps that do not change the published application.
    const identity = structuredClone({scope, publication: {version: publication.version, sourceTransactionId: publication.sourceTransactionId,
      artifact: publication.artifact}, bridge: {...bridge, tools: [...bridge.tools].sort(), resourceIds: [...allowed]},
      agent: {appId: agent.appId, agentId: agent.agentId, status: agent.status, projectId: agent.projectId,
        resourceId: agent.resourceId, resourceType: agent.resourceType, version: agent.version,
        toolNames: [...agent.toolNames].sort(), toolBindings: agent.toolBindings ?? []},
      principal: {id: principal.id, groups: [...groups].sort(), permissions: [...permissions].sort(), markings: [...markings].sort()}});
    return {projects: projects as MetadataProjectServices, loadResource, access, allowed, identity, application: Object.freeze({resourceId: scope.appResourceId,
      version: publication.version, artifactSha256: publication.artifact.sha256, agentId: scope.agentId,
      agentResourceId: scope.agentResourceId, agentVersion: bridge.agent.version})};
  }

  const initial = await currentAuthority(), allowed = new Set(initial.allowed), usedResources = new Set<string>();
  const secondary = recordValue(recordValue(raw.comparison).secondary), measurement = recordValue(raw.measurement);
  // Eagerly deny both compare sides before any native index/manifest/PDF work.
  for (const value of [raw.sourceResourceId, secondary.sourceResourceId, measurement.sourceResourceId])
    if (value !== undefined && (!id(value) || !allowed.has(value)))
      return denied("A document source resource is not declared by this App.");

  const current = async () => {
    const latest = await currentAuthority();
    if (!isDeepStrictEqual(latest.identity, initial.identity))
      return denied("The document App/Agent publication or actor grants changed during this invocation.", 409);
    return latest;
  };
  const assertSourceResource = async (authority: Awaited<ReturnType<typeof currentAuthority>>, resourceId: string) => {
    if (!allowed.has(resourceId)) return denied("A document source resource is not declared by this App.");
    const resource = (await authority.loadResource(scope.projectId, resourceId, authority.access)).resource;
    if (!resource || resource.status !== "active" || resource.projectId !== scope.projectId || resource.resourceId !== resourceId)
      return denied("A declared document source resource is unavailable.", 404);
  };
  const revalidate = async () => {
    const authority = await current();
    for (const resourceId of usedResources) await assertSourceResource(authority, resourceId);
    options.signal?.throwIfAborted();
    return authority;
  };

  const locateWithAuthority = async (_projects: PlatformProjectService, requestedProjectId: string, fileId: string,
    requestAccess: PlatformProjectAccessOptions, requestedResourceId?: string) => {
    options.signal?.throwIfAborted();
    if (requestedProjectId !== scope.projectId || !id(fileId)
      || requestAccess.actor !== scope.actor || requestAccess.organizationId !== scope.organizationId || requestAccess.spaceId !== scope.spaceId)
      return denied("The document locator is outside its authenticated App project/actor/tenant scope.");
    if (requestedResourceId !== undefined && (!id(requestedResourceId) || !allowed.has(requestedResourceId)))
      return denied("A document source resource is not declared by this App.");
    const authority = await current();
    let resourceId = requestedResourceId;
    if (resourceId === undefined) {
      const matches: Array<{resourceId: string; file: PlatformProjectResourceFileRecord}> = [];
      for (const candidate of initial.allowed) {
        options.signal?.throwIfAborted();
        const resource = (await authority.projects.getResource(scope.projectId, candidate, authority.access)).resource;
        if (!resource || resource.status !== "active") continue;
        if (resource.projectId !== scope.projectId || resource.resourceId !== candidate)
          return denied("The App source directory returned a different resource identity.");
        let cursor: string | undefined;
        const cursors = new Set<string>();
        for (let page = 0; page < MAX_FILE_PAGES; page++) {
          options.signal?.throwIfAborted();
          const directory = await authority.projects.listResourceFiles(scope.projectId, candidate,
            {...authority.access, limit: FILE_PAGE_SIZE, ...(cursor ? {cursor} : {})});
          for (const file of directory.items) if (file.fileId === fileId) {
            if (file.projectId !== scope.projectId || file.resourceId !== candidate)
              return denied("The App source directory returned a different file identity.");
            matches.push({resourceId: candidate, file});
          }
          const next = directory.page.nextCursor ?? undefined;
          if (!next) break;
          if (typeof next !== "string" || cursors.has(next) || page + 1 === MAX_FILE_PAGES)
            return denied("The bounded App source directory did not finish or advance.", 413);
          cursors.add(next); cursor = next;
        }
      }
      if (matches.length !== 1) return denied(matches.length ? "The file identity is ambiguous across declared App resources."
        : "The PDF file is unavailable in the declared App resources.", matches.length ? 409 : 404);
      resourceId = matches[0]!.resourceId;
    }
    await assertSourceResource(authority, resourceId);
    // Always use the current server factory/access, never the passed service or
    // a caller's stale groups/permissions/elevation. The underlying locator
    // still performs its existing file-directory integrity/ACL checks.
    const selected = await baseLocateFile(authority.projects, scope.projectId, fileId, authority.access, resourceId);
    if (selected.resourceId !== resourceId || selected.file.projectId !== scope.projectId
      || selected.file.resourceId !== resourceId || selected.file.fileId !== fileId)
      return denied("The document locator returned a different source identity.");
    usedResources.add(resourceId);
    const latest = await revalidate();
    return {selected, authority: latest};
  };
  const locateFile: DrawingDocumentScopedFileLocator = async (...args) => (await locateWithAuthority(...args)).selected;
  scopedSourceLocators.set(locateFile, source => {
    if (source.organizationId !== scope.organizationId || source.spaceId !== scope.spaceId || source.actor !== scope.actor
      || source.projectId !== scope.projectId || source.agentId !== scope.agentId || !allowed.has(source.sourceResourceId)
      || !id(source.fileId) || !/^[a-f0-9]{64}$/u.test(source.sourceSha256)
      || !Number.isSafeInteger(source.expectedBytes) || source.expectedBytes < 1 || source.expectedBytes > 32 * 1024 * 1024
      || !Number.isSafeInteger(source.pageNumber) || source.pageNumber < 1 || source.pageNumber > 500)
      return denied("The combined document fence is outside its verified source/App scope.");
    return async () => {
      const {selected, authority} = await locateWithAuthority(initial.projects, scope.projectId, source.fileId, initial.access, source.sourceResourceId);
      if (selected.file.sha256 !== source.sourceSha256 || selected.file.sizeBytes !== source.expectedBytes)
        return denied("The original PDF was revised, removed or revoked during indexing.", 409);
      return {...authority.application, sourceResourceIds: [...authority.allowed]};
    };
  });
  return {application: initial.application, allowedResourceIds: initial.allowed, locateFile,
    revalidate: async () => {await revalidate();}};
}
