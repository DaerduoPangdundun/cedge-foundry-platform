import type {
  McpCallToolResult,
McpJsonRpcErrorResponse,
McpJsonRpcRequest,
} from "#shared/mcp-protocol";
import {
  mcpToolDefinitionFromSurface
} from "#shared/mcp-protocol";
import type {
  McpToolSurfaceRecord,
  McpToolSurfaceResponse
} from "#shared/mcp";
import type { ToolRunResponse } from "#shared";
import { CAD_SCENE_IMAGE_OPERATION, CAD_SCENE_WAIT_OPERATION, cadDuctReviewResponseSchema, cadComponentReviewResponseSchema } from "#shared/agents";
export type PlatformMcpToolRunResponse = ToolRunResponse;
import type {
  PlatformLogicService,
  PlatformMcpService,
  PlatformMcpSurfaceOptions,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";
import { mcpContentFromLogicOutputs, platformMcpToolResultFits, PlatformMcpContentLimitError, PLATFORM_MCP_CONTENT_MAX_BYTES,
  type PlatformMcpContentOptions } from "./platform_mcp_content.js";
import { validateMcpSchema } from "./platform_mcp_schema_validation.js";
import { listPlatformMcpTools, readPlatformMcpCatalog } from "./platform_mcp_catalog.js";
import { DWG_ATTACHMENT_TOOL, importDwgAttachment } from "./platform_mcp_dwg_attachment.js";
import type {PlatformMcpTasksExchange} from "./tasks/platform_mcp_tasks_protocol.js";
import { platformMcpResultResourceUri, type PlatformMcpResourceAccess } from "./platform_mcp_resources.js";
import { callPlatformMcpAppsTool, PLATFORM_MCP_APPS_TOOL, type PlatformMcpAppsAccess } from "./apps/platform_mcp_apps_contract.js";
import { listPlatformMcpAppsResources, readPlatformMcpAppsResource } from "./apps/platform_mcp_apps_resource.js";
import { platformMcpToolHasExecutionAdapter, platformMcpToolIsCallable } from "./platform_mcp_tool_availability.js";
import { PLATFORM_MCP_EXECUTE_TOOL, platformMcpDiscoveryToolDefinitions, platformMcpExecuteToolDefinition } from "./platform_mcp_discovery_contract.js";
import { callPlatformMcpDiscoveryTool } from "./platform_mcp_discovery.js";
import {McpCadQueueBusyError, withMcpCadQueue, withMcpCadStatusQueue, withMcpStepPreviewImageQueue, withMcpStepViewportQueue} from "./platform_mcp_cad_queue.js";
import {cadTimingRoot,cadTimingSpan,cadTimingSyncSpan} from "../cad/cad_timing.js";
import {CAD_DELIVERY_META,CAD_MODEL_PREVIEW_META,CAD_MODEL_REVISION_META,CAD_MODEL_VIEWPORT_META,CAD_MODEL_VIEWPORT_PAGE_META,CAD_SAVE_META,isCadDeliveryModelOperation,modelCadDelivery,modelCadRevision,projectCadDelivery} from "./platform_mcp_cad_delivery.js";
import {CAD_SAVE_TOOL,saveCadExport} from "./platform_mcp_cad_save.js";
import {CAD_REOPEN_TOOL,reopenSavedCad} from "./platform_mcp_cad_reopen.js";
import {CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,CAD_IMPORTED_STEP_DRAFT_TOOL,
  CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,CAD_IMPORTED_STEP_FACE_MERGE_TOOL,
  CAD_IMPORTED_STEP_FACE_OFFSET_TOOL,CAD_IMPORTED_STEP_FACE_REPLACE_TOOL,CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,CAD_IMPORTED_STEP_FIND_FACES_TOOL,CAD_IMPORTED_STEP_FIND_EDGES_TOOL,
  CAD_IMPORTED_STEP_HOLE_HEAL_TOOL,CAD_IMPORTED_STEP_HOLE_TOOL,CAD_IMPORTED_STEP_TOOL,callImportedStep,
  CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL,CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,findImportedStepTopology,measureImportedStepFaceDistance,
  type ImportedStepSpecialist} from "./platform_mcp_cad_imported_step.js";
import {CAD_IMPORTED_DRAWING_TOOL,callImportedDrawing} from "./platform_mcp_cad_imported_drawing.js";
import type {PlatformMcpFileUpload} from "./platform_mcp_project_file_upload.js";
import {FILE_OPERATIONS} from "../projects/file-operations/file_operation_contract.js";
import {FILE_UPLOAD_OPERATIONS} from "../projects/file-operations/file_upload_contract.js";
import {CAD_DRAFTING_CREATE} from "../cad/drafting/cad_drafting_contract.js";
import {CAD_MODELING_OPERATIONS} from "../cad/modeling/cad_modeling_operation_contract.js";
import {CAD_DRAFT_INSPECT_TOOL,CAD_DRAFT_PREVIEW_TOOL,CAD_DRAFT_REVISE_TOOL,CAD_DRAFT_REVISION_META,cadDraftRevision,callCadDraftRevision,previewCadDraft} from "./platform_mcp_cad_draft_revision.js";

export interface PlatformMcpProtocolActor {
  userId?: string;
  username?: string;
  displayName?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformMcpProtocolContext {
  /** Trusted transports opt in to capability discovery and the focused default list. */
  capabilityDiscovery?: boolean;
  focusedToolCatalog?: true;
  apps?: PlatformMcpAppsAccess;
  standardTasks?:PlatformMcpTasksExchange;
  mcp: PlatformMcpService;
  logic?: PlatformLogicService;
  objects?: PlatformObjectService;
  surfaceOptions?: PlatformMcpSurfaceOptions;
  contentOptions?: PlatformMcpContentOptions;
  objectAccess?: PlatformObjectSetAccessRequest;
  principal?: PlatformObjectSetPrincipal;
  actor?: PlatformMcpProtocolActor;
  signal?: AbortSignal;
  resources?: PlatformMcpResourceAccess;
  /** Trusted account transport unwraps public scope selectors before normal domain dispatch. */
  selectOperationScope?: (name:string,input:Record<string,unknown>,signal?:AbortSignal)=>Promise<{context:PlatformMcpProtocolContext;input:Record<string,unknown>}|undefined>;
  /** Calls originating from the account catalog use a scoped argument envelope for follow-up tools. */
  accountOperationArguments?: boolean;
  /** Call-time lookup authorizes only matching names/aliases, with the same current authority as discovery. */
  toolSurfaceForCall?: (name: string, signal?: AbortSignal) => Promise<McpToolSurfaceResponse>;
  /** Internal presentation reads authorize only their exact native operation; discovery still uses the complete surface. */
  findReadOperationTool?: (operationId: string, signal?: AbortSignal) => Promise<McpToolSurfaceRecord | undefined>;
  runRuntimeTool?: (name: string, input: Record<string, unknown>, signal?: AbortSignal) => Promise<PlatformMcpToolRunResponse>;
  runOperationTool?: (tool: McpToolSurfaceRecord, input: Record<string, unknown>, signal?: AbortSignal) => Promise<PlatformMcpToolRunResponse>;
}

/** Business dispatch shared with the official SDK; transport metadata never supplies authority. */
export async function callPlatformMcpTool(context: PlatformMcpProtocolContext, params: Record<string, unknown> | undefined): Promise<McpCallToolResult> {
  const name = typeof params?.name === "string" ? params.name.trim() : "";
  const findTopology=name===CAD_IMPORTED_STEP_FIND_FACES_TOOL||name===CAD_IMPORTED_STEP_FIND_EDGES_TOOL;
  const measureFaceDistance=name===CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL;
  const importedStep=name===CAD_IMPORTED_STEP_TOOL||findTopology||measureFaceDistance||stepSpecialist(name)!==undefined;
  if (!name.startsWith("platform.cad.") && !name.startsWith("platform.files.upload.") && name !== DWG_ATTACHMENT_TOOL && name !== CAD_SAVE_TOOL
      && name !== CAD_DRAFT_REVISE_TOOL && name !== CAD_DRAFT_PREVIEW_TOOL && name !== CAD_REOPEN_TOOL && !importedStep
      && name !== CAD_IMPORTED_DRAWING_TOOL) return dispatchTool(context, params);
  const drawingInput = name===CAD_IMPORTED_DRAWING_TOOL?params?.arguments as {operation?:unknown;defer?:unknown}|undefined:undefined;
  const drawingStatus = drawingInput?.operation==="preview" || drawingInput?.operation==="edit-status"
    || drawingInput?.defer===true && (drawingInput.operation==="repair"||drawingInput.operation==="draw");
  const reopenInput=name===CAD_REOPEN_TOOL?params?.arguments as {defer?:unknown;jobId?:unknown}|undefined:undefined;
  const reopenStatus=reopenInput?.defer===true||reopenInput?.jobId!==undefined;
  const queue = name === "platform.cad.jobs.get.v1" || name === CAD_SCENE_WAIT_OPERATION || drawingStatus || reopenStatus
    ? withMcpCadStatusQueue
    : withMcpCadQueue;
  try {
    const dispatch = () => dispatchTool(context, params);
    if (name === CAD_SCENE_IMAGE_OPERATION)
      return await cadTimingRoot("mcp.cad.image", () => queue(() => cadTimingSpan("mcp.cad.dispatch", dispatch), context.signal));
    if (name === CAD_SAVE_TOOL)
      return await cadTimingRoot("mcp.cad.save", () => queue(() => cadTimingSpan("mcp.cad.dispatch", dispatch), context.signal));
    if (name === CAD_IMPORTED_DRAWING_TOOL)
      return await cadTimingRoot("mcp.cad.drawing", () => queue(() => cadTimingSpan("mcp.cad.dispatch", dispatch), context.signal));
    if (importedStep) {
      const input=params?.arguments as {edit?:unknown;viewport?:unknown;previewImage?:unknown;inspectFaces?:unknown;inspectEdges?:unknown;inspectChamfer?:unknown;defer?:unknown;jobId?:unknown}|undefined;
      if(input?.defer===true||input?.jobId!==undefined)return await withMcpCadStatusQueue(dispatch,context.signal);
      const action=input?.viewport?"mcp.cad.step.viewport":input?.previewImage?"mcp.cad.step.image":input?.edit?"mcp.cad.step.edit"
        :findTopology||measureFaceDistance||input?.inspectFaces||input?.inspectEdges||input?.inspectChamfer?"mcp.cad.step.topology":"mcp.cad.step.open";
      const lane=input?.viewport?withMcpStepViewportQueue:input?.previewImage?withMcpStepPreviewImageQueue:queue;
      return await cadTimingRoot("mcp.cad.step",()=>cadTimingSpan(action,()=>lane(()=>cadTimingSpan("mcp.cad.dispatch",dispatch),context.signal)));
    }
    return await queue(dispatch, context.signal);
  } catch (error) {
    if (!(error instanceof McpCadQueueBusyError)) throw error;
    return {...toolError(error.message), structuredContent:{ok:false,error:error.message,failure:{code:"cad_mcp_queue_busy",status:429}}};
  }
}

function stepSpecialist(name:string):ImportedStepSpecialist|undefined {
  if(name===CAD_IMPORTED_STEP_HOLE_TOOL)return "drill-holes";
  if(name===CAD_IMPORTED_STEP_HOLE_HEAL_TOOL)return "heal-hole";
  if(name===CAD_IMPORTED_STEP_DRAFT_TOOL)return "draft-faces";
  if(name===CAD_IMPORTED_STEP_FACE_OFFSET_TOOL)return "offset-face";
  if(name===CAD_IMPORTED_STEP_FACE_REPLACE_TOOL)return "replace-face";
  if(name===CAD_IMPORTED_STEP_FACE_SPLIT_TOOL)return "split-face";
  if(name===CAD_IMPORTED_STEP_BODY_SPLIT_TOOL)return "split-body-plane";
  if(name===CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL)return "extrude-directional";
  if(name===CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL)return "align-body-to-face";
  if(name===CAD_IMPORTED_STEP_FACE_MERGE_TOOL)return "merge-faces";
  if(name===CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL)return "remove-edge-finish";
  if(name===CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL)return "resize-edge-finish";
}

function publishStepAppRoutes(context:PlatformMcpProtocolContext,result:McpCallToolResult):McpCallToolResult {
  const data=result.structuredContent;
  if(!context.apps||!context.focusedToolCatalog||!data)return result;
  const pending=data.kind==="foundry_cad_step_edit_pending"?(data.edit as {operation?:unknown}|undefined)?.operation:undefined;
  const hole=data.stepHoleEdits===true||pending==="drill-holes",draft=data.stepDraftEdits===true||pending==="draft-faces";
  const holeHeal=data.stepHoleHealEdits===true||pending==="heal-hole";
  const faceOffset=data.stepFaceOffsetEdits===true||data.stepMultiFaceOffsetEdits===true||pending==="offset-face"||pending==="offset-faces";
  const faceReplace=data.stepFaceReplaceEdits===true||pending==="replace-face";
  const faceSplit=data.stepFaceSplitEdits===true||pending==="split-face";
  const bodySplit=data.stepBodySplitEdits===true||pending==="split-body-plane";
  const directionalExtrusion=data.stepDirectionalExtrusionEdits===true||pending==="extrude-directional";
  const faceMerge=data.stepFaceMergeEdits===true||pending==="merge-faces";
  const edgeFinishRemoval=data.stepEdgeFinishRemovalEdits===true||pending==="remove-edge-finish";
  const edgeFinishResize=data.stepEdgeFinishResizeEdits===true||pending==="resize-edge-finish";
  const findFaces=data.stepFindFacesNearPoint===true;
  const findEdges=data.stepFindEdgesNearPoint===true;
  const measureFaceDistance=data.stepFaceDistanceMeasurements===true;
  const faceAlignment=data.stepFaceAlignmentEdits===true||pending==="align-body-to-face";
  return hole||holeHeal||draft||faceOffset||faceReplace||faceSplit||bodySplit||directionalExtrusion||faceMerge||edgeFinishRemoval||edgeFinishResize||findFaces||findEdges||measureFaceDistance||faceAlignment
    ?{...result,structuredContent:{...data,...(hole?{stepHoleOnDemand:true}:{}),
    ...(holeHeal?{stepHoleHealOnDemand:true}:{}),...(draft?{stepDraftOnDemand:true}:{}),...(faceOffset?{stepFaceOffsetOnDemand:true}:{}),
    ...(faceReplace?{stepFaceReplaceOnDemand:true}:{}),...(faceSplit?{stepFaceSplitOnDemand:true}:{}),...(bodySplit?{stepBodySplitOnDemand:true}:{}),...(faceMerge?{stepFaceMergeOnDemand:true}:{}),
    ...(directionalExtrusion?{stepDirectionalExtrusionOnDemand:true}:{}),
    ...(edgeFinishRemoval?{stepEdgeFinishRemovalOnDemand:true}:{}),...(edgeFinishResize?{stepEdgeFinishResizeOnDemand:true}:{}),
    ...(findFaces?{stepFindFacesNearPointOnDemand:true}:{}),...(findEdges?{stepFindEdgesNearPointOnDemand:true}:{}),
    ...(measureFaceDistance?{stepFaceDistanceMeasurementsOnDemand:true}:{}),...(faceAlignment?{stepFaceAlignmentOnDemand:true}:{})}}:result;
}

async function dispatchTool(context: PlatformMcpProtocolContext, params: Record<string, unknown> | undefined,
  selectedSurface?:McpToolSurfaceResponse): Promise<McpCallToolResult> {
  context.signal?.throwIfAborted();
  const name = typeof params?.name === "string" ? params.name.trim() : "";
  if (!name) throw protocolError(-32602, "tools/call requires params.name");
  if (name === PLATFORM_MCP_EXECUTE_TOOL && context.capabilityDiscovery && context.focusedToolCatalog) {
    const input = objectParams(params?.arguments);
    const validation = validateMcpSchema(platformMcpExecuteToolDefinition.inputSchema, input);
    if (!validation.valid) return toolError(`Invalid on-demand call arguments. ${validation.message}`);
    const target = String(input.name).trim();
    if (!target || target === PLATFORM_MCP_EXECUTE_TOOL || platformMcpDiscoveryToolDefinitions.some(tool => tool.name === target))
      return toolError("Choose an executable native tool returned by CEDGE discovery.");
    return callPlatformMcpTool(context, { name: target, arguments: input.arguments });
  }
  if (name === DWG_ATTACHMENT_TOOL) {
    const catalog = await readPlatformMcpCatalog(context, "default");
    if (!catalog.definitions.some(definition => definition.name === DWG_ATTACHMENT_TOOL)) return toolError("DWG attachment import is unavailable for this connection.");
    const input = objectParams(params?.arguments);
    if (typeof input.projectId !== "string" || !input.projectId || input.projectId.length > 512) return toolError("Select a Cedge project.");
    const upload=await openProjectUpload(context,input.projectId);
    if (!upload) return toolError("The selected project does not allow DWG uploads.");
    return importDwgAttachment(input,upload,context.signal);
  }
  if (name === CAD_SAVE_TOOL) {
    const access=context.resources?.cadDelivery;
    if (!access) return toolError("CAD save is unavailable for this connection.");
    return saveCadExport(params?.arguments,access,projectId=>openProjectUpload(context,projectId),context.signal);
  }
  if (name === CAD_REOPEN_TOOL) {
    const access=context.resources?.cadDelivery;
    if (!access) return toolError("Saved CAD revision is unavailable for this connection.");
    const result=publishStepAppRoutes(context,await reopenSavedCad(params?.arguments,access,(operation,scope,input,signal)=>
      dispatchCadCompute({...context,signal},operation,scope,input),context.signal));
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  const specialist=stepSpecialist(name);
  if(name===CAD_IMPORTED_STEP_FIND_FACES_TOOL||name===CAD_IMPORTED_STEP_FIND_EDGES_TOOL||name===CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL){
    const access=context.resources?.cadDelivery;
    if(!access)return toolError("STEP topology lookup is unavailable for this connection.");
    if(name===CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL)return measureImportedStepFaceDistance(params?.arguments,access,context.signal);
    return findImportedStepTopology(params?.arguments,access,name===CAD_IMPORTED_STEP_FIND_EDGES_TOOL?"edges":"faces",context.signal);
  }
  if (name === CAD_IMPORTED_STEP_TOOL || specialist) {
    const access=context.resources?.cadDelivery;
    if (!access?.importedStep) return toolError("STEP editing is unavailable for this connection.");
    const result=publishStepAppRoutes(context,await callImportedStep(params?.arguments,access,context.signal,specialist));
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if (name === CAD_IMPORTED_DRAWING_TOOL) {
    const access=context.resources?.cadDelivery;
    if (!access?.importedDrawing) return toolError("Imported DXF editing is unavailable for this connection.");
    const result=await callImportedDrawing(params?.arguments,access,context.signal);
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if (name === CAD_DRAFT_PREVIEW_TOOL) {
    const access=context.resources?.cadDelivery;
    if (!access) return toolError("DXF draft preview is unavailable for this connection.");
    const result=await previewCadDraft(params?.arguments,access,context.signal);
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if (name === CAD_DRAFT_INSPECT_TOOL || name === CAD_DRAFT_REVISE_TOOL) {
    const access=context.resources?.cadDelivery;
    if (!access) return toolError("DXF draft revision is unavailable for this connection.");
    const result=await callCadDraftRevision(name,params?.arguments,access,(scope,input)=>
      dispatchCadCompute(context,CAD_DRAFTING_CREATE,scope,input),context.signal);
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if (context.capabilityDiscovery && platformMcpDiscoveryToolDefinitions.some(tool => tool.name === name)) {
    const result = await callPlatformMcpDiscoveryTool(context, name, params?.arguments);
    context.signal?.throwIfAborted();
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if (context.apps && params?.name === PLATFORM_MCP_APPS_TOOL) {
    const result = await callPlatformMcpAppsTool(context.apps, params.arguments, context.signal);
    return platformMcpToolResultFits(result) ? result : toolDeliveryError(context);
  }
  if(context.selectOperationScope){
    const selected=await context.selectOperationScope(name,objectParams(params?.arguments),context.signal);
    if(selected)return dispatchTool({...selected.context,signal:context.signal,accountOperationArguments:true},{...params,arguments:selected.input});
  }
  const surface = selectedSurface ?? (context.toolSurfaceForCall ? await context.toolSurfaceForCall(name, context.signal)
    : await context.mcp.toolSurface(context.surfaceOptions));
  context.signal?.throwIfAborted();
  const result = await callToolResult(surface, params, context);
  context.signal?.throwIfAborted();
  return platformMcpToolResultFits(result) ? result : toolDeliveryError(context, {
    runId: result.structuredContent?.runId, status: result.structuredContent?.status,
    resultId: result.structuredContent?.ok === true ? recordField(result.structuredContent.resultRef)?.resultId : undefined
  });
}

function dispatchCadCompute(context:PlatformMcpProtocolContext,name:string,
  scope:{projectId:string;resourceId?:string;resourceType?:string},input:Record<string,unknown>) {
  const fixed=context.resources?.scope;
  if (!context.selectOperationScope && (fixed?.projectId!==scope.projectId || fixed.resourceId!==scope.resourceId || fixed.resourceType!==scope.resourceType)) {
    return Promise.resolve(toolError("CAD revision requires its original project or source resource scope."));
  }
  return dispatchTool(context,{name,arguments:context.selectOperationScope?{scope,input}:input});
}

async function openProjectUpload(context:PlatformMcpProtocolContext, projectId:string):Promise<PlatformMcpFileUpload|undefined> {
  const name=FILE_UPLOAD_OPERATIONS.begin;
  let scoped=context;
  if (context.selectOperationScope) {
    const selected=await context.selectOperationScope(name,{scope:{projectId},input:{}},context.signal);
    if (!selected) return undefined;
    scoped={...selected.context,signal:context.signal};
  }
  const scope=scoped.resources?.scope ?? scoped.surfaceOptions;
  if (scope?.projectId!==projectId || scope.resourceId || scope.resourceType) return undefined;
  const surface=await (scoped.toolSurfaceForCall?.(name,context.signal) ?? scoped.mcp.toolSurface(scoped.surfaceOptions));
  if (!surface.tools.some(tool=>tool.name===name && platformMcpToolIsCallable(tool,scoped))) return undefined;
  return (uploadName,args)=>dispatchTool(scoped,{name:uploadName,arguments:args},uploadName===name?surface:undefined);
}

async function callToolResult(
  surface: McpToolSurfaceResponse,
  params: Record<string, unknown> | undefined,
  context: PlatformMcpProtocolContext
): Promise<McpCallToolResult> {
  const name = typeof params?.name === "string" ? params.name.trim() : "";
  if (!name) throw protocolError(-32602, "tools/call requires params.name");
  const matches = surface.tools.filter((candidate) => candidate.name === name);
  if (matches.length > 1) throw protocolError(-32603, `ambiguous tool name: ${name}`);
  const aliases = matches.length ? [] : surface.tools.filter((candidate) => candidate.aliases?.includes(name));
  if (aliases.length > 1) throw protocolError(-32602, `ambiguous deprecated tool name: ${name}; refresh tools/list`);
  const tool = matches[0] ?? aliases[0];
  if (!tool) throw protocolError(-32602, `unknown tool: ${name}`);
  const input = objectParams(params?.arguments);
  if (!platformMcpToolHasExecutionAdapter(tool)) {
    return toolError(`${tool.name} is governed write-capable and is not callable through the external MCP protocol adapter yet.`);
  }
  const definition = mcpToolDefinitionFromSurface(tool);
  const validation = validateMcpSchema(definition.inputSchema, input);
  if (!validation.valid) {
    return toolError(validation.schemaInvalid ? validation.message : `Invalid tool arguments. ${validation.message}`);
  }
  let result: McpCallToolResult;
  try {
    result = await executeTool(tool, input, context, surface.tools);
  } catch {
    context.signal?.throwIfAborted();
    return toolError("Tool execution failed.");
  }
  if (definition.outputSchema) {
    const output = validateMcpSchema(definition.outputSchema, result.structuredContent);
    if (!output.valid) return toolError("Tool result does not match its declared output schema.");
  }
  return result;
}

async function executeTool(
  tool: McpToolSurfaceRecord,
  input: Record<string, unknown>,
  context: PlatformMcpProtocolContext,
  availableTools: McpToolSurfaceRecord[]
): Promise<McpCallToolResult> {
  if (tool.kind === "agent_function" || tool.kind === "logic_function") {
    return callLogicFunction(tool, input, context, availableTools);
  }
  if (tool.kind === "ontology_object_query") {
    return callObjectQuery(tool, input, context);
  }
  if (tool.kind === "runtime_tool" || tool.kind === "platform_operation") {
    if (tool.kind === "platform_operation" && !context.runOperationTool) {
      return toolError("Business operation execution is unavailable for this MCP connection.");
    }
    if (tool.kind === "runtime_tool" && (!context.surfaceOptions?.includeRuntimeTools || !context.runRuntimeTool)) {
      return toolError("Runtime tool execution is unavailable for this MCP connection.");
    }
    const result = tool.kind === "platform_operation"
      ? await cadTimingSpan("mcp.operation",()=>context.runOperationTool!(tool, input, context.signal))
      : await context.runRuntimeTool!(tool.source.id, input, context.signal);
    const nativeResult=recordField(result.result),nativeData=recordField(nativeResult?.data);
    const isModelRead=tool.kind==="platform_operation"&&(tool.name===CAD_MODELING_OPERATIONS.result||tool.name===CAD_MODELING_OPERATIONS.sourceResult);
    let viewPage:string|undefined,publicResult=result.result;
    if(result.ok&&isModelRead&&nativeData?.format==="viewport"
      && (nativeData.kind==="cad_modeling_viewport"||nativeData.kind==="cad_modeling_viewport_chunk")
      && typeof nativeData.content==="string"){
      const {content,...data}=nativeData;
      viewPage=content;
      publicResult={...nativeResult,data};
    }
    let projected: ReturnType<typeof mcpContentFromLogicOutputs>;
    try { projected = cadTimingSyncSpan("mcp.presentation",()=>mcpContentFromLogicOutputs({
      ...(result.resultRetention === "ephemeral" ? {result: publicResult, resultRetention: "ephemeral"}
        : {...(result.resultPreview !== undefined ? {result: result.resultPreview} : {}), ...(result.resultRef ? {resultRef: result.resultRef} : {})}),
      ...(result.error ? { error: result.error } : {}),
      ...(!result.ok&&result.failure?{failure:result.failure}:{}),
      ...(!result.ok && !result.error ? { error: "Runtime tool execution failed." } : {})
    }, context.contentOptions)); }
    catch (error) {
      if (!(error instanceof PlatformMcpContentLimitError)) throw error;
      return toolDeliveryError(context, { status: result.ok ? "response_received" : "returned_error",
        resultId: tool.kind === "platform_operation" && result.resultRetention !== "ephemeral" && result.ok ? result.resultRef?.resultId : undefined });
    }
    let evidenceText:string|undefined;
    if(tool.name==="platform.cad.jobs.result.v1"&&result.ok){
      const data=recordField(recordField(projected.structuredOutputs.result)?.data);
      const componentAction=recordField(input.componentReview)?.action;
      const review=["read","question","issues"].includes(String(componentAction))?cadComponentReviewResponseSchema.safeParse(data?.componentReview):
        recordField(input.ductReview)?.action==="read"?cadDuctReviewResponseSchema.safeParse(data?.ductReview):undefined;
      if(review?.success&&"evidenceText" in review.data)evidenceText=review.data.evidenceText;
    }
    const evidenceContent=evidenceText?[{type:"text" as const,text:evidenceText}]:[];
    const deliveryAccess=context.resources?.cadDelivery;
    const modelExport=isCadDeliveryModelOperation(tool.name);
    const draftExport=tool.name===CAD_DRAFTING_CREATE;
    const scope=context.resources?.scope;
    const fileInspection=tool.name===FILE_OPERATIONS.inspect
      ? recordField(recordField(projected.structuredOutputs.result)?.data) : undefined;
    const delivery=result.ok && tool.kind==="platform_operation" && deliveryAccess && scope
      ? modelExport ? modelCadDelivery(nativeData,scope)
      : draftExport ? await deliveryAccess.registerDraft?.(nativeData,input,context.signal)
      : fileInspection ? projectCadDelivery(recordField(fileInspection.value)??{},scope) : undefined
      : undefined;
    const revision=result.ok && modelExport && scope ? modelCadRevision(nativeData,scope) : undefined;
    const preview=revision && recordField(nativeData?.previewImage);
    const previewInput=preview && recordField(preview.arguments);
    const modelPreview=preview && previewInput && previewInput.modelId===revision?.modelId && previewInput.format==="png"
      ? {operation:preview.operation,arguments:context.accountOperationArguments?{scope,input:previewInput}:previewInput} : undefined;
    const viewport=revision&&recordField(nativeData?.componentViewport),viewportInput=recordField(viewport?.arguments);
    const modelViewport=viewport&&modelPreview&&viewport.operation===modelPreview.operation&&viewportInput?.format==="viewport"
      &&viewportInput.modelId===revision?.modelId&&viewportInput.expectedArtifactSha256===previewInput?.expectedArtifactSha256
      ? {operation:viewport.operation,arguments:context.accountOperationArguments?{scope,input:viewportInput}:viewportInput}:undefined;
    return {
      content: [...evidenceContent, ...projected.content, ...(delivery?[delivery]:[]), ...(tool.kind === "platform_operation" && result.resultRetention !== "ephemeral" && result.ok && result.resultRef && context.resources ? [{ type: "resource_link" as const,
        uri: platformMcpResultResourceUri(context.resources, result.resultRef.resultId), name: "Foundry operation result", mimeType: "application/json" }] : [])],
      structuredContent: { ok: result.ok, ...projected.structuredOutputs,
        ...(projected.images.length ? { mcp: { images: projected.images } } : {}) },
      ...(delivery || revision || viewPage ? {_meta:{...(delivery?{[CAD_DELIVERY_META]:delivery}:{}),
        ...(delivery && (modelExport || draftExport) ? {[CAD_SAVE_META]:{tool:CAD_SAVE_TOOL,uri:delivery.uri}} : {}),
        ...(modelViewport?{[CAD_MODEL_VIEWPORT_META]:modelViewport}:{}),
        ...(viewPage?{[CAD_MODEL_VIEWPORT_PAGE_META]:viewPage}:{}),
        ...(revision?{[CAD_MODEL_REVISION_META]:revision}:{}),
        ...(modelPreview?{[CAD_MODEL_PREVIEW_META]:modelPreview}:{}),
        ...(draftExport && delivery && deliveryAccess?.draftRecipe?{[CAD_DRAFT_REVISION_META]:{
          ...cadDraftRevision(delivery.uri),...(deliveryAccess.draftPreview?{preview:{operation:CAD_DRAFT_PREVIEW_TOOL,arguments:{uri:delivery.uri}}}:{})}}:{})}} : {}),
      ...(!result.ok ? { isError: true } : {})
    };
  }
  return toolError(`${tool.kind} is discoverable but not callable through the external MCP protocol adapter yet.`);
}

async function callLogicFunction(
  tool: McpToolSurfaceRecord,
  input: Record<string, unknown>,
  context: PlatformMcpProtocolContext,
  availableTools: McpToolSurfaceRecord[]
): Promise<McpCallToolResult> {
  if (!context.logic) return toolError("Logic service is unavailable.");
  const functionId = tool.source.functionId;
  if (!functionId) return toolError("MCP function surface is missing source.functionId.");
  const result = await context.logic.runFunction({
    functionId,
    input,
    mode: "read_only",
    actor: context.actor?.userId,
    credentialActor: context.actor,
    organizationId: context.actor?.organizationId,
    spaceId: context.actor?.spaceId
  }, {
    principal: context.principal,
    objectAccess: context.objectAccess,
    signal: context.signal
  });
  let projected: ReturnType<typeof mcpContentFromLogicOutputs>;
  try { projected = mcpContentFromLogicOutputs(result.run.outputs, context.contentOptions); }
  catch (error) {
    if (!(error instanceof PlatformMcpContentLimitError)) throw error;
    return toolDeliveryError(context, { runId: result.run.runId, status: result.run.status,
      recoverWith: functionRunRecoveryTool(availableTools, tool, context, result.run.runId) });
  }
  const executionFailed = result.run.status === "failed" || result.run.status === "blocked";
  return {
    content: executionFailed
      ? [{ type: "text", text: `Tool execution ${result.run.status}. Run ID: ${result.run.runId}. Outputs, if present, may be incomplete.` }, ...projected.content]
      : projected.content,
    ...(executionFailed ? { isError: true } : {}),
    structuredContent: {
      outputs: projected.structuredOutputs,
      runId: result.run.runId,
      status: result.run.status,
      ...(projected.images.length ? { mcp: { images: projected.images } } : {})
    }
  };
}

async function callObjectQuery(
  tool: McpToolSurfaceRecord,
  input: Record<string, unknown>,
  context: PlatformMcpProtocolContext
): Promise<McpCallToolResult> {
  if (!context.objects) return toolError("Object query service is unavailable.");
  const objectTypeId = tool.source.objectTypeId;
  if (!objectTypeId) return toolError("MCP object query surface is missing source.objectTypeId.");
  const result = await context.objects.query({
    objectTypeId,
    query: stringField(input.query),
    filters: recordField(input.filters),
    limit: positiveInteger(input.limit, 25),
    ...projectScopeFromTool(tool)
  }, context.objectAccess);
  return {
    content: [{
      type: "text",
      text: `Returned ${result.total} ${objectTypeId} object(s).`
    }],
    structuredContent: {
      total: result.total,
      objectTypeId: result.objectTypeId ?? objectTypeId,
      records: result.items,
      ...(result.rows ? { rows: result.rows } : {})
    }
  };
}

function projectScopeFromTool(tool: McpToolSurfaceRecord): Pick<PlatformMcpSurfaceOptions, "projectId" | "resourceId" | "resourceType"> {
  return {
    ...(tool.projectBinding?.projectId ? { projectId: tool.projectBinding.projectId } : {}),
    ...(tool.projectBinding?.resourceId ? { resourceId: tool.projectBinding.resourceId } : {}),
    ...(tool.projectBinding?.resourceType ? { resourceType: tool.projectBinding.resourceType } : {})
  };
}

function toolError(text: string): McpCallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: { ok: false, error: text },
    isError: true
  };
}

interface FunctionRunRecovery { tool: string; arguments: Record<string, unknown> }
function functionRunRecoveryTool(tools: McpToolSurfaceRecord[], source: McpToolSurfaceRecord, context: PlatformMcpProtocolContext, runId: string): FunctionRunRecovery | undefined {
  for (const reader of tools) {
    if (reader.kind !== "platform_operation" || reader.source.id !== "platform.logic.function.run.get.v1" || !platformMcpToolIsCallable(reader, context)) continue;
    const schema = reader.schema.inputSchema; if (!schema) continue;
    const properties = recordField(schema.properties);
    const functionId = recordField(properties?.functionId)?.const, version = recordField(properties?.version)?.const,
      definitionSha256 = recordField(properties?.definitionSha256)?.const;
    if (functionId !== source.source.functionId || typeof version !== "string" || typeof definitionSha256 !== "string"
      || !/^[a-f0-9]{64}$/u.test(definitionSha256)) continue;
    const input = { functionId, version, definitionSha256, runId };
    if (validateMcpSchema(schema, input).valid) return { tool: reader.name, arguments: input };
  }
  return undefined;
}
function toolDeliveryError(context: PlatformMcpProtocolContext, details: { resultId?: unknown; runId?: unknown; status?: unknown; recoverWith?: FunctionRunRecovery } = {}): McpCallToolResult {
  const boundedId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(value);
  let uri: string | undefined;
  if (context.resources && boundedId(details.resultId)) {
    try { uri = platformMcpResultResourceUri(context.resources, details.resultId); } catch { /* Never invent a result reference. */ }
  }
  const runId = boundedId(details.runId) ? details.runId : undefined;
  const status = boundedId(details.status) ? details.status : "response_received";
  const message = `MCP result delivery exceeds its ${PLATFORM_MCP_CONTENT_MAX_BYTES}-byte or safe content contract. `
    + "The business request has already been submitted or executed. Do not repeat it to recover this response; a write may already have committed. "
    + (uri ? "Read the linked native result with resources/read; large results return an authority-bound pagination manifest."
      : `No downloadable MCP result reference is available for this response.${runId ? ` Function run ID: ${runId}.` : ""}`
        + (details.recoverWith ? ` The authorized native run reader ${details.recoverWith.tool} can inspect the existing run with the exact recoverWith arguments below. That reader is subject to its own output budget; complete result retrieval is not guaranteed.`
          : " An authorized native Function run reader may inspect the existing run if available; complete result retrieval is not guaranteed."));
  return { isError: true, content: [{ type: "text", text: message },
    ...(uri ? [{ type: "resource_link" as const, uri, name: "Completed native operation result", mimeType: "application/json" }] : [])],
    structuredContent: { ok: false, error: message, delivery: { code: "MCP_RESULT_DELIVERY_LIMIT", executionStatus: status,
      retryExecution: false, downloadAvailable: Boolean(uri), ...(runId ? { runId } : {}), ...(details.recoverWith ? { recoverWith: details.recoverWith } : {}) },
      ...(uri ? { resultRef: { resultId: details.resultId, uri } } : {}) } };
}

function objectParams(value: unknown): Record<string, unknown> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw protocolError(-32602, "tools/call arguments must be an object");
  }
  return value as Record<string, unknown>;
}

function recordField(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 100) : fallback;
}

function protocolError(code: number, message: string, data?: unknown): Error & { code: number; data?: unknown } {
  const error = new Error(message) as Error & { code: number; data?: unknown };
  error.code = code;
  if (data !== undefined) error.data = data;
  return error;
}
