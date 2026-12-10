import { createHash } from "node:crypto";
import { mcpToolDefinitionFromSurface, type McpListToolsResult } from "#shared/mcp-protocol";
import { createPlatformOperationCursor } from "../operations/platform_operation_cursor.js";
import type { PlatformMcpProtocolContext } from "./platform_mcp_protocol.js";
import { platformMcpAppsToolDefinition } from "./apps/platform_mcp_apps_contract.js";
import { platformMcpToolIsCallable } from "./platform_mcp_tool_availability.js";
import { platformMcpDiscoveryToolDefinitions, platformMcpExecuteToolDefinition } from "./platform_mcp_discovery_contract.js";
import { isCoreMcpTool } from "./platform_mcp_catalog_priority.js";
import { dwgAttachmentDefinition } from "./platform_mcp_dwg_attachment.js";
import { FILE_UPLOAD_OPERATIONS } from "../projects/file-operations/file_upload_contract.js";
import { CAD_DELIVERY_URI, isCadDeliveryModelOperation } from "./platform_mcp_cad_delivery.js";
import { cadSaveToolDefinition } from "./platform_mcp_cad_save.js";
import { cadReopenToolDefinition } from "./platform_mcp_cad_reopen.js";
import { CAD_IMPORTED_STEP_BODY_SPLIT_TOOL, CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,CAD_IMPORTED_STEP_DRAFT_TOOL,
  CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL, CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL, CAD_IMPORTED_STEP_FACE_MERGE_TOOL,
  CAD_IMPORTED_STEP_FACE_OFFSET_TOOL, CAD_IMPORTED_STEP_FACE_REPLACE_TOOL, CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,
  CAD_IMPORTED_STEP_FIND_FACES_TOOL,CAD_IMPORTED_STEP_FIND_EDGES_TOOL,CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL,CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,
  CAD_IMPORTED_STEP_HOLE_HEAL_TOOL, CAD_IMPORTED_STEP_HOLE_TOOL, importedStepDraftToolDefinition, importedStepFaceOffsetToolDefinition,
  importedStepEdgeFinishRemovalToolDefinition, importedStepEdgeFinishResizeToolDefinition, importedStepFaceMergeToolDefinition, importedStepFaceReplaceToolDefinition,
  importedStepBodySplitToolDefinition, importedStepDirectionalExtrusionToolDefinition, importedStepFaceSplitToolDefinition, importedStepHoleHealToolDefinition, importedStepHoleToolDefinition,
  importedStepFindTopologyToolDefinition,importedStepFaceDistanceToolDefinition,importedStepFaceAlignmentToolDefinition,importedStepToolDefinition } from "./platform_mcp_cad_imported_step.js";
import { importedDrawingToolDefinition } from "./platform_mcp_cad_imported_drawing.js";
import { CAD_MODELING_OPERATIONS } from "../cad/modeling/cad_modeling_operation_contract.js";
import { CAD_DRAFTING_CREATE } from "../cad/drafting/cad_drafting_contract.js";
import { cadDraftRevisionTools } from "./platform_mcp_cad_draft_revision.js";

const cursorCodec = createPlatformOperationCursor();
const stepSpecialists=[CAD_IMPORTED_STEP_HOLE_TOOL,CAD_IMPORTED_STEP_HOLE_HEAL_TOOL,CAD_IMPORTED_STEP_DRAFT_TOOL,CAD_IMPORTED_STEP_FACE_OFFSET_TOOL,
  CAD_IMPORTED_STEP_FACE_REPLACE_TOOL,CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,CAD_IMPORTED_STEP_FACE_MERGE_TOOL,
  CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,
  CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL];

/** Both catalog views apply the same current authorization and execution policy. */
export async function readPlatformMcpCatalog(context: PlatformMcpProtocolContext, view: "default" | "all" = "all") {
  context.signal?.throwIfAborted();
  const core = view === "default" && context.focusedToolCatalog && context.capabilityDiscovery;
  const surface = await context.mcp.toolSurface(core ? { ...context.surfaceOptions, coreToolsOnly: true } : context.surfaceOptions);
  const records = surface.tools.filter(tool => (!core || isCoreMcpTool(tool)) && platformMcpToolIsCallable(tool, context))
    .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  const recordDefinitions = records.map(tool=>{
    const definition=mcpToolDefinitionFromSurface(tool);
    const delivery=context.resources?.cadDelivery;
    if (context.apps && delivery && tool.kind==="platform_operation"
        && ["platform.cad.modeling.result.read.v1","platform.cad.modeling.source.result.read.v1"].includes(tool.name)) {
      return {...definition,_meta:{...definition._meta,ui:{visibility:["model","app"]},"openai/widgetAccessible":true}};
    }
    if (context.apps && delivery && tool.kind==="platform_operation"
        && (isCadDeliveryModelOperation(tool.name) || tool.name===CAD_DRAFTING_CREATE && delivery.registerDraft))
      return {...definition,_meta:{...definition._meta,ui:{resourceUri:CAD_DELIVERY_URI},"openai/outputTemplate":CAD_DELIVERY_URI}};
    return definition;
  });
  const canUpload=[FILE_UPLOAD_OPERATIONS.begin, FILE_UPLOAD_OPERATIONS.chunk, FILE_UPLOAD_OPERATIONS.commit]
    .every(name => records.some(record => record.name === name));
  const scope=context.resources?.scope;
  const exactProject=Boolean(scope?.projectId && !scope.resourceId && !scope.resourceType);
  const projectOperation=Boolean(context.selectOperationScope || exactProject);
  const canRevise=projectOperation && context.resources?.cadDelivery?.draftRecipe && records.some(record=>record.name===CAD_DRAFTING_CREATE);
  const canReopen=projectOperation && context.resources?.cadDelivery?.savedRevision && records.some(record=>
    record.name===CAD_DRAFTING_CREATE || record.name===CAD_MODELING_OPERATIONS.preview || record.name===CAD_MODELING_OPERATIONS.fromSource);
  const canRepairStep=projectOperation && context.resources?.cadDelivery?.importedStep && records.some(record=>record.name===CAD_MODELING_OPERATIONS.preview);
  const canFindStepFaces=canRepairStep&&Boolean(context.resources?.cadDelivery?.importedStepFindFacesNearPoint);
  const canFindStepEdges=canRepairStep&&Boolean(context.resources?.cadDelivery?.importedStepFindEdgesNearPoint);
  const canMeasureFaceDistance=canRepairStep&&Boolean(context.resources?.cadDelivery?.importedStepFaceDistance);
  const canRepairDrawing=projectOperation && context.resources?.cadDelivery?.importedDrawing && records.some(record=>record.name===CAD_DRAFTING_CREATE);
  const builtins = [...(context.capabilityDiscovery ? platformMcpDiscoveryToolDefinitions : []),
    ...(context.capabilityDiscovery && context.focusedToolCatalog ? [context.apps
      ? {...platformMcpExecuteToolDefinition,_meta:{ui:{visibility:["model","app"]},"openai/widgetAccessible":true}}
      : platformMcpExecuteToolDefinition] : []),
    ...(context.apps ? [platformMcpAppsToolDefinition] : []),
    ...(canUpload && context.selectOperationScope ? [dwgAttachmentDefinition] : []),
    ...(canUpload && context.resources?.cadDelivery && projectOperation ? [cadSaveToolDefinition] : []),
    ...(canReopen ? [cadReopenToolDefinition] : []),
    ...(canRepairStep ? [importedStepToolDefinition(Boolean(context.apps))] : []),
    ...(canRepairStep && !core ? [importedStepHoleToolDefinition(Boolean(context.apps)),importedStepHoleHealToolDefinition(Boolean(context.apps)),importedStepDraftToolDefinition(Boolean(context.apps)),
      importedStepFaceOffsetToolDefinition(Boolean(context.apps)),importedStepFaceReplaceToolDefinition(Boolean(context.apps)),
      importedStepFaceSplitToolDefinition(Boolean(context.apps))] : []),
    ...(canRepairStep && view==="all" ? [importedStepBodySplitToolDefinition(Boolean(context.apps)),
      importedStepDirectionalExtrusionToolDefinition(Boolean(context.apps)),importedStepFaceMergeToolDefinition(Boolean(context.apps)),
      importedStepEdgeFinishRemovalToolDefinition(Boolean(context.apps)),importedStepEdgeFinishResizeToolDefinition(Boolean(context.apps)),
      importedStepFaceAlignmentToolDefinition(Boolean(context.apps))] : []),
    ...(canFindStepFaces && view==="all" ? [importedStepFindTopologyToolDefinition(Boolean(context.apps),"faces")] : []),
    ...(canFindStepEdges && view==="all" ? [importedStepFindTopologyToolDefinition(Boolean(context.apps),"edges")] : []),
    ...(canMeasureFaceDistance && view==="all" ? [importedStepFaceDistanceToolDefinition(Boolean(context.apps))] : []),
    ...(canRepairDrawing ? [importedDrawingToolDefinition(Boolean(context.apps))] : []),
    ...(canRevise ? cadDraftRevisionTools(Boolean(context.apps),Boolean(context.resources?.cadDelivery?.draftPreview)) : [])];
  const reservedNames=new Set(builtins.map(tool=>tool.name));
  if(canRepairStep)for(const name of stepSpecialists)reservedNames.add(name);
  if(canFindStepFaces)reservedNames.add(CAD_IMPORTED_STEP_FIND_FACES_TOOL);
  if(canFindStepEdges)reservedNames.add(CAD_IMPORTED_STEP_FIND_EDGES_TOOL);
  if(canMeasureFaceDistance)reservedNames.add(CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL);
  if (surface.tools.some(tool => reservedNames.has(tool.name) || tool.aliases?.some(alias=>reservedNames.has(alias))))
    throw Object.assign(new Error("A reserved MCP tool name conflicts with the authorized catalog."), { code: -32603 });
  context.signal?.throwIfAborted();
  return { records, recordDefinitions, definitions: [...builtins, ...recordDefinitions],
    onDemandBuiltins:context.focusedToolCatalog&&canRepairStep
      ?[...stepSpecialists,...(canFindStepFaces?[CAD_IMPORTED_STEP_FIND_FACES_TOOL]:[]),...(canFindStepEdges?[CAD_IMPORTED_STEP_FIND_EDGES_TOOL]:[]),
        ...(canMeasureFaceDistance?[CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL]:[])]:[] };
}

/** A signed position is bound to the current authorized catalog; changes require a fresh first page. */
export async function listPlatformMcpTools(context: PlatformMcpProtocolContext, params?: { cursor?: string }): Promise<McpListToolsResult> {
  const { records, recordDefinitions, definitions } = await readPlatformMcpCatalog(context, "default");
  const { objectAccess: _objectAccess, ...scope } = context.surfaceOptions ?? {};
  const binding = createHash("sha256").update(JSON.stringify({ purpose: "mcp-tools-list-v1", actor: context.actor,
    principal: context.principal, scope, apps: Boolean(context.apps), discovery: Boolean(context.capabilityDiscovery),
    focused: Boolean(context.focusedToolCatalog),
    definitions, tools: records.map((tool, index) => ({ source: tool.source, definition: recordDefinitions[index] })) })).digest("hex");
  let offset = 0;
  if (params?.cursor !== undefined) {
    try {
      const decoded = cursorCodec.decode(binding, params.cursor);
      if (!/^[1-9][0-9]*$/u.test(decoded)) throw new Error();
      offset = Number(decoded);
      if (!Number.isSafeInteger(offset) || offset >= definitions.length || offset % 100 !== 0) throw new Error();
    } catch { throw Object.assign(new Error("Tool cursor is invalid or the authorized catalog changed; restart tools/list."), { code: -32602 }); }
  }
  context.signal?.throwIfAborted();
  return { tools: definitions.slice(offset, offset + 100),
    ...(offset + 100 < definitions.length ? { nextCursor: cursorCodec.encode(binding, String(offset + 100)) } : {}) };
}
