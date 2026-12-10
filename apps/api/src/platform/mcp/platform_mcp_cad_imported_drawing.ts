import type {McpCallToolResult,McpToolDefinition} from "#shared/mcp-protocol";
import {z} from "zod";
import type {CadDrawingPreview} from "../cad/cad_drawing_image.js";
import type {CadDrawingResumeTarget} from "../cad/cad_saved_revision.js";
import {drawingDraftEntities,drawingHandle,drawingQueryProps,drawingRepairCommands,drawingRepairRegion,drawingFileKindForName,drawingSha,
  type CadDrawingMutation,type NativeDrawingInspection,type NativeDrawingEdit} from "../cad/cad_drawing_repair_contract.js";
import {modelingJsonSchema} from "../cad/modeling/cad_modeling_public_schema.js";
import {CAD_DELIVERY_META,CAD_DELIVERY_URI,CAD_SAVE_META,parseCadDelivery,type CadDeliveryAccess,type CadDeliveryLink} from "./platform_mcp_cad_delivery.js";

export const CAD_IMPORTED_DRAWING_TOOL="cedge_edit_drawing";
const uri=z.string().max(8192).regex(/^foundry:\/\/cad-downloads\/v1\//u);
const presentation=z.literal("app-vector").optional().describe("Set by the interactive drawing card when it can display a compressed vector preview. Omit to receive a PNG image.");
const defer=z.literal(true).optional().describe("Start the drawing edit in the background. Poll edit-status with the returned jobId, original URI and source SHA.");
const viewRegion=drawingRepairRegion.refine(([left,bottom,right,top])=>right-left>=1e-4&&top-bottom>=1e-4)
  .optional().describe("Display a drawing-space window [left,bottom,right,top] from the same verified revision.");
const inputSchema=z.union([
  z.strictObject({operation:z.literal("inspect"),uri,...drawingQueryProps,sourceSha256:drawingSha.optional(),presentation,
    deferPreview:z.literal(true).optional().describe("Return the verified entity selection for a project drawing while the card loads its full preview.")}),
  z.strictObject({operation:z.literal("repair"),uri,sourceSha256:drawingSha,commands:drawingRepairCommands,presentation,defer,
    deferPreview:z.literal(true).optional().describe("Return the verified repair immediately so the drawing card can request the full preview separately.")}),
  z.strictObject({operation:z.literal("draw"),uri,sourceSha256:drawingSha,entities:drawingDraftEntities,presentation,defer,
    anchorHandle:drawingHandle.optional().describe("For DXF, an editable entity on the layer and in the floor plan block that will own the new entities. All coordinates are still drawing-space coordinates."),
    deferPreview:z.literal(true).optional()}),
  z.strictObject({operation:z.literal("preview"),uri,sourceSha256:drawingSha,presentation,retry:z.literal(true).optional(),viewRegion}),
  z.strictObject({operation:z.literal("edit-status"),uri,sourceSha256:drawingSha,jobId:z.uuid(),presentation}),
]);
export type CadImportedDrawingPicture={image:CadDrawingPreview;sceneSha256:string;previewComplete:boolean};
export type CadImportedDrawingReceipt={file:CadDeliveryLink;draft:boolean;selection:NativeDrawingInspection;edit?:NativeDrawingEdit;resumeTargets?:CadDrawingResumeTarget[]}
  & (CadImportedDrawingPicture | {previewPending:true;image?:undefined});
export type CadImportedDrawingPreviewStatus={state:"pending"|"failed"}|{state:"ready";receipt:CadImportedDrawingReceipt&CadImportedDrawingPicture}
  |{state:"ready";picture:CadImportedDrawingPicture};
export type CadImportedDrawingPending={jobId:string;editOperation:CadDrawingMutation["operation"]};

export function importedDrawingToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_DRAWING_TOOL,title:"Preview and repair an imported CAD drawing",
    description:"Open a project DXF or supported DWG and inspect an area or exact handle. Find editable room labels with textQuery and combine it with region for repeated labels. When an annotation has plainText, use replace-text with a unique fromText fragment and the new text to keep its formatting and other lines. Use set-text with textFormat plain to edit the complete plainText. Use erase when canErase is present. Use the drawing SHA and entity fingerprint for edits. In DWG, move-vertices applies several vertex moves to one polyline in one revision. TEXT or MTEXT can be moved when canMove is true. Supported associative linear and aligned dimensions follow LINE and LWPOLYLINE moves and report dimensionUpdates. Use set-layer with a DWG layer handle. For DWG curves, set-curve changes the radius and optionally both arc angles in degrees counterclockwise from +X. Inspect a DWG block to list editable attributes, then inspect the attribute handle and use set-attribute. A block move carries its owned attributes. Use set-block-transform to change rotationDegrees or scale [X,Y,Z]. When a block with attributes reports canTransform, those attributes transform with the block. When canDraw is present, draw lines or polylines and, in DWG, circles, arcs or single-line text. In DXF, supply the anchorHandle on the target floor and layer. Continue from the new revision URI and SHA and save with cedge_save_cad_export.",
    inputSchema:{...modelingJsonSchema(inputSchema),type:"object",required:["operation","uri"]},
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export const importedDrawingAction=(link:CadDeliveryLink)=>({operation:CAD_IMPORTED_DRAWING_TOOL,arguments:{operation:"inspect",uri:link.uri}});

const messages:Record<string,string>={
  cad_drawing_text_match:"请提供在这条标注中只出现一次的原文字。",
  cad_drawing_text_format:"这条标注的格式暂不支持普通文字修改。",
  cad_drawing_selection_stale:"图纸或图元版本已变化，请重新圈选。",
  cad_drawing_dependent_entity:"所选图元带有关联对象或扩展数据，请核对图元和关联关系。",
  cad_drawing_layer_invalid:"请选择图纸中现有的另一图层。",
  cad_drawing_annotation_invalid:"请检查文字内容。单行文字使用一行，多行标注可以换行。",
  cad_drawing_curve_invalid:"请检查圆或圆弧参数。半径须大于零，圆弧的起始角和终止角须同时填写并表示非零圆心角。",
  cad_drawing_block_invalid:"请检查图块的旋转角和缩放比例。缩放比例须为非零数值。",
  cad_drawing_attribute_invalid:"请检查图块及属性的归属，或输入有效的单行属性值。属性值可以清空。",
  cad_drawing_boundary_invalid:"这次移动会让相邻边重合，请调整偏移量。",
  cad_drawing_extent_unsupported:"请将新图元放在当前 DWG 的图面范围内。",
  cad_drawing_budget:"该图纸或修复结果超过当前传输上限。",
  cad_drawing_busy:"图纸修复正忙，请稍后重试。",
  cad_drawing_timeout:"图纸修复处理超时，可以重试当前版本。",
  cad_drawing_unavailable:"图纸编辑服务暂时不可用，请稍后重试。",
  cad_drawing_text_query_unavailable:"当前图纸编辑服务暂不支持这份 DWG 的文字查找，可以按范围或图元编号定位。",
  cad_drawing_format_unsupported:"这份图纸支持预览和下载，当前格式的原位修改不可用。",
  cad_drawing_record_length:"这个位移超出了当前 DWG 记录可保真的范围。请调整偏移量或重选图元。",
  cad_drawing_repair_failed:"请核对图元、顶点和偏移量。此操作需要可验证的模型空间图元。",
};
const failed=(text:string,fallback?:"drawing-preview"):McpCallToolResult=>({isError:true,content:[{type:"text",text}],
  structuredContent:{kind:"foundry_cad_drawing_repair_failed",ok:false,...(fallback?{fallback}:{})}});

function drawingPreviewParts(picture:CadImportedDrawingPicture|undefined) {
  const image=picture?.image;
  const raster=image&&"image" in image?image.image:undefined;
  const png=raster?{type:"image" as const,mimeType:raster.mimeType,data:raster.data}:undefined;
  const vector=image&&"vector" in image?image.vector:undefined;
  const fields=picture?{previewComplete:picture.previewComplete,frame:picture.image.frame,sceneSha256:picture.sceneSha256,
    imageSha256:raster?.sha256??vector?.sha256}:{previewPending:true};
  return {png,fields,meta:png?{"cedge/drawingRepairImage":png}:vector?{"cedge/drawingRepairVector":vector}:{}};
}

function pendingDrawing(selection:string,sourceSha256:string,job:CadImportedDrawingPending):McpCallToolResult {
  return {content:[{type:"text",text:"正在修改图纸。当前版本仍可查看和下载。"}],
    structuredContent:{kind:"foundry_cad_drawing_edit_pending",ok:true,uri:selection,sourceSha256,
      jobId:job.jobId,editOperation:job.editOperation,retryAfterMs:1500}};
}

type CadImportedDrawingAccess = Pick<CadDeliveryAccess,
  "importedDrawing" | "importedDrawingPreview" | "readImportedDrawingJob" | "startImportedDrawingJob">;

export async function callImportedDrawing(value:unknown,access:CadImportedDrawingAccess,signal?:AbortSignal):Promise<McpCallToolResult&{_meta?:Record<string,unknown>}> {
  const parsed=inputSchema.safeParse(value);
  if(!parsed.success||!access.importedDrawing)return failed("请选择图纸和有效的图元或圈选范围。");
  try{
    const {uri:selection,presentation,...input}=parsed.data,reference=parseCadDelivery(selection);
    const fileKind=drawingFileKindForName(reference.name);
    if((reference.kind!=="project-file"&&reference.kind!=="drawing-repair")||!fileKind)return failed("请选择 DXF 或 DWG 图纸。");
    if(input.sourceSha256&&input.sourceSha256!==reference.sha256)return failed(messages.cad_drawing_selection_stale!);
    let result:CadImportedDrawingReceipt;
    if(input.operation==="edit-status"){
      const status=await access.readImportedDrawingJob?.(reference,input.jobId,signal);
      if(!status)return failed("无法继续读取此修改。请从当前版本重新提交。");
      if("jobId" in status)return pendingDrawing(selection,reference.sha256,status);
      result=status;
    }else if(input.operation==="preview"){
      if(!access.importedDrawingPreview)return failed("当前版本的全图预览不可用。");
      const preview=await access.importedDrawingPreview(reference,signal,presentation,input.retry,input.viewRegion);
      const displayedRegion=input.viewRegion?{viewRegion:input.viewRegion}:{};
      if(preview.state!=="ready")return {content:[{type:"text",text:preview.state==="pending"?"正在生成预览。":"预览未能更新，可以重试。"}],
        structuredContent:{kind:"foundry_cad_drawing_preview_status",state:preview.state,uri:selection,sourceSha256:reference.sha256,...displayedRegion}};
      if("picture" in preview){
        const {png,fields,meta}=drawingPreviewParts(preview.picture);
        return {content:[{type:"text",text:"图纸预览已就绪。"},...(png?[png]:[])],
          structuredContent:{kind:"foundry_cad_drawing_repair",ok:true,uri:selection,sourceSha256:reference.sha256,
            format:fileKind==="dwg"?"DWG":"DXF",previewRead:true,...fields,...displayedRegion},
          _meta:meta};
      }
      result=preview.receipt;
    }else if(input.operation==="inspect"){
      const {deferPreview,...action}=input;
      result=await access.importedDrawing(reference,{...action,sourceSha256:reference.sha256},signal,presentation,deferPreview);
    }else{
      const {defer,deferPreview,...action}=input;
      if(defer){
        if(!access.startImportedDrawingJob)return failed("当前连接暂不支持后台修改图纸。");
        return pendingDrawing(selection,reference.sha256,await access.startImportedDrawingJob(reference,action,signal,presentation));
      }
      result=await access.importedDrawing(reference,action,signal,presentation,deferPreview);
    }
    const {file,draft,selection:native,edit}=result;
    const {png,fields,meta}=drawingPreviewParts(result.image?result:undefined);
    const pending="previewPending" in result;
    const format=native.format==="ascii-dxf"?"DXF":"DWG";
    const textQuery=input.operation==="inspect"?input.textQuery:undefined;
    const message=textQuery?`找到 ${native.matchedCount} 处匹配「${textQuery}」的文字。`
      :pending?(edit?`${format} 修改已生成，可继续修改或保存。`:`已读取 ${format} 图元，正在生成预览。`)
      :edit?`${format} 修复预览已生成。`:`已打开 ${format}，可按位置圈选图元。`;
    return {content:[{type:"text",text:message},...(png?[png]:[]),file],
      structuredContent:{kind:"foundry_cad_drawing_repair",ok:true,file,uri:file.uri,sourceSha256:native.sourceSha256,
        insUnits:native.insUnits,entities:native.entities,matchedCount:native.matchedCount,nextOffset:native.nextOffset,
        ...(textQuery?{textQuery}:{}),
        ...("canDraw" in native&&native.canDraw?{canDraw:true}:{}),
        ...("layers" in native&&native.layers?{layers:native.layers}:{}),
        revision:edit?{sourceSha256:edit.sourceSha256,changed:edit.changed,unmodifiedBytesSha256:edit.unmodifiedBytesSha256,
          ...("removed" in edit&&edit.removed?{removed:edit.removed}:{}),
          ...(edit.kind==="cad_dwg_repair"&&edit.dimensionUpdates?{dimensionUpdates:edit.dimensionUpdates}:{}),
          ...(edit.kind==="cad_dwg_repair"&&edit.attributeMoves?{attributeMoves:edit.attributeMoves}:{})}:undefined,
        ...(edit&&result.resumeTargets?{continuation:{parentSourceSha256:edit.sourceSha256,targets:result.resumeTargets}}:{}),
        format,...(input.operation==="preview"?{previewRead:true,...(input.viewRegion?{viewRegion:input.viewRegion}:{})}:{}),
        ...(input.operation==="edit-status"?{jobId:input.jobId}:{}),...fields},
      _meta:{[CAD_DELIVERY_META]:file,...meta,
        ...(draft?{[CAD_SAVE_META]:{tool:"cedge_save_cad_export",uri:file.uri}}:{})}};
  }catch(error){
    signal?.throwIfAborted();
    const code=String((error as {code?:unknown})?.code??"");
    const fallback=parsed.data.operation==="inspect"&&(code==="cad_drawing_format_unsupported"||code==="cad_drawing_budget")?"drawing-preview":undefined;
    return failed(Object.hasOwn(messages,code)?messages[code]!:"暂时无法读取或修复该图纸。请检查当前项目权限后重试。",fallback);
  }
}
