import type { PlatformMcpProtocolContext } from "../platform_mcp_protocol.js";
import { PROJECT_OPERATIONS } from "../../projects/operations/project_operation_contract.js";
import type { PlatformMcpAppsInput } from "./platform_mcp_apps_contract.js";
import { pagePlatformMcpAppsCapabilities } from "./platform_mcp_apps_capabilities.js";
import { ONTOLOGY_OPERATIONS } from "../../../ontology/operations/ontology_operation_contract.js";
import { platformMcpToolIsCallable } from "../platform_mcp_tool_availability.js";
import { ACTION_OPERATIONS } from "../../../actions/operations/action_operations.js";
import {parseCadDelivery,projectCadDelivery} from "../platform_mcp_cad_delivery.js";
import {cadSavedEdit} from "../platform_mcp_cad_reopen.js";
import {importedStepAction} from "../platform_mcp_cad_imported_step.js";
import {importedDrawingAction} from "../platform_mcp_cad_imported_drawing.js";
import {drawingFileKindForName} from "../../cad/cad_drawing_repair_contract.js";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const unavailable = () => Object.assign(new Error("The workspace source is not available to this connection."), { code: -32002 });
const fields = (value: unknown, keys: string[]) => Object.fromEntries(keys.flatMap(key => {
  const field = object(value)[key]; return typeof field === "string" || typeof field === "number" ? [[key, field]] : [];
}));
const projectFields = ["projectId", "name", "description", "status", "updatedAt"];
const resourceFields = ["projectId", "resourceId", "name", "resourceType", "kind", "status", "updatedAt"];
function page(value: unknown, keys: string[]) {
  const data = object(value), paging = object(data.page);
  return { items: (Array.isArray(data.items) ? data.items : []).map(item => fields(item, keys)),
    nextCursor: typeof paging.nextCursor === "string" ? paging.nextCursor : null };
}

/** Presentation only: execute existing read operations, then read their full result under the same native policy. */
async function readOperation(context: PlatformMcpProtocolContext, name: string, input: Record<string, unknown>, optional = false) {
  context.signal?.throwIfAborted();
  const tool = context.findReadOperationTool ? await context.findReadOperationTool(name, context.signal)
    : (await context.mcp.toolSurface(context.surfaceOptions)).tools.find(tool => tool.kind === "platform_operation" && tool.source.id === name);
  context.signal?.throwIfAborted();
  if (!tool || tool.governance.permission !== "read" || tool.governance.destructive || !context.runOperationTool) {
    if (optional) return undefined;
    throw unavailable();
  }
  const response = await context.runOperationTool(tool, input, context.signal);
  context.signal?.throwIfAborted();
  if (!response.ok) throw unavailable();
  const result = response.resultRetention === "ephemeral" ? response.result
    : response.resultRef && context.resources ? object(object(await context.resources.readResult(response.resultRef.resultId, context.signal)).record).result : undefined;
  context.signal?.throwIfAborted();
  const data = object(result).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw unavailable();
  return object(data);
}

export interface PlatformMcpAppsWorkspaceScope { projectId?: string; resourceId?: string; resourceType?: string; }
/** Inputs may narrow a connection, but cannot widen a connection's fixed scope. */
export function platformMcpAppsScopedUrl(connectionUrl: URL, input: PlatformMcpAppsInput): URL {
  const url = new URL(connectionUrl);
  for (const key of ["projectId", "resourceId", "resourceType"] as const) {
    const fixed = connectionUrl.searchParams.get(key);
    const chosen = input[key];
    if (fixed && chosen !== undefined && chosen !== fixed) throw Object.assign(new Error("Workspace selection is outside the connection scope."), { code: -32602 });
    if (chosen !== undefined && !fixed) url.searchParams.set(key, chosen);
  }
  if (url.searchParams.has("resourceId") && !url.searchParams.has("projectId")) throw Object.assign(new Error("A resource selection requires a project."), { code: -32602 });
  return url;
}

export async function readPlatformMcpAppsWorkspace(
  input: PlatformMcpAppsInput,
  authorize: (input: PlatformMcpAppsInput) => Promise<PlatformMcpProtocolContext>,
  fixed: PlatformMcpAppsWorkspaceScope,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const root = await authorize({}); root.signal = signal;
  // OAuth grants are pinned to one target and cannot delegate the tenant-wide
  // project catalog. A fixed connection presents only its already-known scope.
  const sources: string[] = [];
  async function read(context: PlatformMcpProtocolContext, name: string, args: Record<string, unknown>, optional = false) {
    const data = await readOperation(context, name, args, optional);
    if (data) sources.push(name);
    return data;
  }
  let projects = { items: [] as Record<string, unknown>[], nextCursor: null as string | null };
  if (!fixed.projectId) projects = page(await read(root, PROJECT_OPERATIONS.catalog,
    { limit: 50, ...(input.projectCursor ? { cursor: input.projectCursor } : {}) }), projectFields);
  const projectId = fixed.projectId ?? input.projectId;
  const resourceId = fixed.resourceId ?? input.resourceId;
  if (input.fileCursor && !resourceId) throw Object.assign(new Error("A file page requires a selected resource."), { code: -32602 });
  const scope = { ...(projectId ? { projectId } : {}), ...(resourceId ? { resourceId } : {}), projectLocked: Boolean(fixed.projectId), resourceLocked: Boolean(fixed.resourceId) };
  const current = projectId ? await authorize(input) : root; current.signal = signal;
  let objectView: Record<string, unknown> | undefined;
  let objectActions: Record<string, unknown>[] = [];
  if (input.view === "objects" || input.objectTypeId) {
    if (!projectId) throw Object.assign(new Error("Select a project to read Objects."), { code: -32602 });
    if (input.objectCursor && !input.objectTypeId) throw Object.assign(new Error("An Object cursor requires its Object type."), { code: -32602 });
    const types = await read(current, ONTOLOGY_OPERATIONS.types, { limit: 100 });
    const type = input.objectTypeId ? await read(current, ONTOLOGY_OPERATIONS.type, { objectTypeId: input.objectTypeId }) : undefined;
    const records = input.objectTypeId ? await read(current, ONTOLOGY_OPERATIONS.query,
      { objectTypeId: input.objectTypeId, limit: 25, ...(input.objectCursor ? { cursor: input.objectCursor } : {}) }) : undefined;
    objectView = { types, ...(type ? { type } : {}), ...(records ? { records } : {}) };
    if (type) {
      const catalog = await read(current, ACTION_OPERATIONS.catalog, {}, true);
      objectActions = Array.isArray(catalog?.items) ? catalog.items.map(object) : [];
    }
  }
  let project: Record<string, unknown> | undefined;
  let resources = { items: [] as Record<string, unknown>[], nextCursor: null as string | null };
  let selection: Record<string, unknown> | undefined;
  const availability = { projectMetadata: false, resourceListing: false, resourceMetadata: false, files: false };
  if (projectId) {
    const metadata = await read(current, PROJECT_OPERATIONS.inspect, {}, Boolean(fixed.projectId));
    availability.projectMetadata = Boolean(metadata);
    project = metadata ? fields(metadata.project, projectFields) : { projectId, name: projectId };
    if (fixed.projectId) projects.items = [project];
    if (!fixed.resourceId) {
      const name = input.query ? PROJECT_OPERATIONS.search : PROJECT_OPERATIONS.resources;
      const listing = await read(current, name, { limit: 25, ...(input.cursor ? { cursor: input.cursor } : {}),
        ...(input.query ? { query: input.query } : {}) }, Boolean(fixed.projectId));
      if (listing) { resources = page(listing, resourceFields); availability.resourceListing = true; }
    }
    if (resourceId) {
      const metadata = await read(current, PROJECT_OPERATIONS.resource, {}, Boolean(fixed.projectId));
      const fileData = await read(current, PROJECT_OPERATIONS.files, { limit: 10, ...(input.fileCursor ? { cursor: input.fileCursor } : {}) }, Boolean(fixed.projectId));
      availability.resourceMetadata = Boolean(metadata); availability.files = Boolean(fileData);
      const resource = metadata ? fields(metadata.resource, resourceFields) : { projectId, resourceId, name: resourceId,
        ...(fixed.resourceType ?? input.resourceType ? { resourceType: fixed.resourceType ?? input.resourceType } : {}) };
      const files = page(fileData, ["fileId", "fileName", "sizeBytes", "mimeType", "sha256", "createdAt"]);
      const accessibleEdit=root.selectOperationScope || fixed.projectId && !fixed.resourceId;
      const edits=accessibleEdit && resourceId.startsWith("mcp-upload-") ? root.resources?.cadDelivery : undefined;
      const hasFile=(pattern:RegExp)=>accessibleEdit && files.items.some(file=>typeof file.fileName==="string"&&pattern.test(file.fileName));
      const delivery=root.resources?.cadDelivery;
      const [rawStep,drawingFormats]=await Promise.all([
        hasFile(/\.(step|stp)$/iu)?delivery?.importedStepAvailable?.(projectId,signal):false,
        hasFile(/\.(dwg|dxf)$/iu)?delivery?.importedDrawingFormats?.(projectId,signal):undefined,
      ]);
      const items = current.resources?.cadDelivery ? await Promise.all(files.items.map(async file => {
        const download = projectCadDelivery(file, {projectId,resourceId,resourceType:resource.resourceType});
        if (!download) return file;
        let edit;
        if (edits?.savedRevision) {
          const reference=parseCadDelivery(download.uri);
          try {
            const revision=reference.kind==="project-file"?await edits.savedRevision(reference,signal):undefined;
            if(revision)edit=cadSavedEdit(download,revision.kind);
          } catch {signal?.throwIfAborted();}
        }
        const drawingKind=drawingFileKindForName(download.name);
        const drawingEdit=drawingFormats?.some(format=>drawingKind===(format==="ascii-dxf"?"dxf":"dwg"));
        return {...file,download,...(edit?{edit}:rawStep&&download.mimeType==="model/step"?{stepEdit:importedStepAction(download)}:
          drawingEdit?{drawingEdit:importedDrawingAction(download)}:{})};
      })) : files.items;
      selection = { resource, files: {...files,items} };
      if (fixed.resourceId) resources.items = [resource];
    }
  }
  // Rebuild the authorized catalog after reading data, so revoked credentials cannot reuse an earlier snapshot.
  const fresh = await authorize(input); fresh.signal = signal;
  const surface = await fresh.mcp.toolSurface(fresh.surfaceOptions); signal?.throwIfAborted();
  if (objectView) {
    const proposal = surface.tools.find(tool => tool.kind === "platform_operation" && tool.source.id === ACTION_OPERATIONS.propose && platformMcpToolIsCallable(tool, fresh));
    objectView.actions = proposal ? surface.tools.filter(tool => tool.kind === "ontology_action"
      && tool.ontology?.objectTypeIds.includes(input.objectTypeId ?? "") && objectActions.some(action => action.actionTypeId === tool.source.actionTypeId))
      .map(tool => ({ ...fields(objectActions.find(action => action.actionTypeId === tool.source.actionTypeId), ["actionTypeId", "actionTypeVersion", "definitionSha256"]),
        name: proposal.name, title: typeof tool.title === "string" ? tool.title : tool.title.default,
        inputs: tool.schema.inputs, requiresConfirmation: Boolean(tool.governance.approvalRequired) })) : [];
  }
  return { kind: "foundry_mcp_workspace", version: 1, generatedAt: new Date().toISOString(), scope, projects,
    ...(project ? { project } : {}), resources, ...(selection ? { selection } : {}), availability,
    ...(objectView ? { objectView } : {}),
    ...pagePlatformMcpAppsCapabilities(fresh, surface.tools, input),
    provenance: { source: "authorized_platform_operations", operations: sources, catalog: "current_authorized_mcp_surface" } };
}
