import type {McpCallToolResult,McpToolDefinition} from "#shared/mcp-protocol";
import {z} from "zod";
import {CAD_DRAFTING_LIMITS,cadDraftingCreateSchema,type CadDraftingCreateInput,type CadDraftingEntity} from "../cad/drafting/cad_drafting_contract.js";
import {modelingJsonSchema} from "../cad/modeling/cad_modeling_public_schema.js";
import {CAD_DELIVERY_URI,parseCadDelivery,type CadDeliveryAccess} from "./platform_mcp_cad_delivery.js";

export const CAD_DRAFT_INSPECT_TOOL="cedge_inspect_cad_draft";
export const CAD_DRAFT_REVISE_TOOL="cedge_revise_cad_draft";
export const CAD_DRAFT_REVISION_META="cedge/cadDraftRevision";
export const CAD_DRAFT_PREVIEW_TOOL="cedge_preview_cad_draft";

const uri=z.string().max(8192).regex(/^foundry:\/\/cad-downloads\/v1\//u);
const entity=cadDraftingCreateSchema.shape.entities.element;
const entityId=cadDraftingCreateSchema.shape.layers.element;
const inspectArgs=z.strictObject({uri,entityIds:z.array(entityId).min(1).max(CAD_DRAFTING_LIMITS.entities).optional()});
const previewArgs=z.strictObject({uri});
const moveOffset=z.tuple([z.number().finite().min(-20000).max(20000),z.number().finite().min(-20000).max(20000)])
  .refine(([x,y])=>x!==0||y!==0,"A move requires a nonzero offset.");
const reviseArgs=z.strictObject({uri,addLayers:cadDraftingCreateSchema.shape.layers.optional(),
  commands:z.array(z.discriminatedUnion("op",[
    z.strictObject({op:z.literal("add"),entity}),
    z.strictObject({op:z.literal("replace"),entity}),
    z.strictObject({op:z.literal("move"),entityId,offset:moveOffset}),
    z.strictObject({op:z.literal("remove"),entityId}),
  ])).min(1).max(CAD_DRAFTING_LIMITS.entities),
});

const inspectDefinition:McpToolDefinition={name:CAD_DRAFT_INSPECT_TOOL,title:"Inspect editable DXF draft",
  description:"Read stable entity IDs, layers and exact geometry from a Cedge-authored DXF revision. Pass its CAD download URI and optionally select entity IDs. Use this before revising a draft.",
  inputSchema:modelingJsonSchema(inspectArgs),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
const reviseDefinition:McpToolDefinition={name:CAD_DRAFT_REVISE_TOOL,title:"Revise editable DXF draft",
  description:"Apply edits to the exact Cedge-authored DXF revision. Honor entity IDs selected in the drawing card. Inspect the draft when entity details are unknown. Move takes an entity ID and an XY offset in metres. Replace keeps the original entity ID. AddLayers supplies layers for new or replaced entities. The result opens the updated native-validated CAD preview.",
  inputSchema:modelingJsonSchema(reviseArgs),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};
const previewDefinition:McpToolDefinition={name:CAD_DRAFT_PREVIEW_TOOL,title:"Show a DXF draft",
  description:"Show a native drawing preview for the exact Cedge-authored DXF revision. Uses the CAD download URI from the draft. The preview is available before saving.",
  inputSchema:modelingJsonSchema(previewArgs),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  _meta:{ui:{visibility:["model","app"]},"openai/widgetAccessible":true}};

export function cadDraftRevisionTools(apps:boolean,preview:boolean) {
  return [inspectDefinition,apps?{...reviseDefinition,_meta:{ui:{resourceUri:CAD_DELIVERY_URI},"openai/outputTemplate":CAD_DELIVERY_URI}}:reviseDefinition,
    ...(preview?[previewDefinition]:[])];
}

export function cadDraftRevision(uri:string) {
  const args={uri};
  return {uri,inspect:{operation:CAD_DRAFT_INSPECT_TOOL,arguments:args},revise:{operation:CAD_DRAFT_REVISE_TOOL,arguments:args}};
}

const failed=(text:string):McpCallToolResult=>({isError:true,content:[{type:"text",text}],
  structuredContent:{kind:"foundry_cad_draft_revision_failed",ok:false}});

export async function previewCadDraft(value:unknown,access:CadDeliveryAccess,signal?:AbortSignal):Promise<McpCallToolResult> {
  const args=previewArgs.safeParse(value);
  if (!args.success || !access.draftPreview) return failed("请选择可预览的 DXF 草稿版本。");
  const draftUri=args.data.uri;
  try {
    const reference=parseCadDelivery(draftUri);
    if (reference.kind!=="draft-export") return failed("请选择由 Cedge 绘制的 DXF 草稿版本。");
    const {image,frame,sceneSha256,selection}=await access.draftPreview(reference,signal);
    signal?.throwIfAborted();
    return {content:[{type:"image",mimeType:image.mimeType,data:image.data}],structuredContent:{kind:"foundry_cad_drawing_preview",
      ok:true,phase:"ready",draftUri,sourceSha256:reference.sha256,complete:true,frame,sceneSha256,imageSha256:image.sha256,
      ...(selection?{selection}:{})}};
  } catch {
    signal?.throwIfAborted();
    return failed("暂时无法读取这个图纸版本。请重试或重新生成草稿。");
  }
}

function moveDraftEntity(entity:CadDraftingEntity,[dx,dy]:[number,number]):CadDraftingEntity{
  const shift=(point:number[])=>[point[0]!+dx,point[1]!+dy];
  switch(entity.kind){
    case "line":return {...entity,start:shift(entity.start),end:shift(entity.end)};
    case "polyline":return {...entity,points:entity.points.map(shift)};
    case "spline":return {...entity,controlPoints:entity.controlPoints.map(shift)};
    case "text":return {...entity,anchor:shift(entity.anchor)};
    case "arc":
    case "circle":return {...entity,center:shift(entity.center)};
  }
}

export async function callCadDraftRevision(
  name:string,value:unknown,access:CadDeliveryAccess,
  create:(scope:{projectId:string},input:CadDraftingCreateInput)=>Promise<McpCallToolResult>,signal?:AbortSignal,
):Promise<McpCallToolResult> {
  const args=(name===CAD_DRAFT_INSPECT_TOOL?inspectArgs:reviseArgs).safeParse(value);
  if (!args.success) return failed("请选择图纸版本，并提供有效的实体编号或修改指令。");
  if (!access.draftRecipe) return failed("此连接无法读取图纸的编辑记录。");
  let reference,recipe;
  try {
    reference=parseCadDelivery(args.data.uri);
    if (reference.kind!=="draft-export") return failed("请选择由 Cedge 绘制的 DXF 草稿版本。");
    recipe=await access.draftRecipe(reference,signal);
  } catch {
    signal?.throwIfAborted();
    return failed("此图纸版本已过期或当前没有编辑权限。");
  }
  if (!("commands" in args.data)) {
    const ids=args.data.entityIds;
    const entities=ids?recipe.entities.filter(item=>ids.includes(item.id)):recipe.entities;
    if (ids?.some(id=>!entities.some(item=>item.id===id))) return failed("选中的实体不在此图纸版本中。请重新读取实体编号。");
    return {content:[{type:"text",text:`读到 ${entities.length} 个实体。`}],structuredContent:{kind:"foundry_cad_draft_entities",ok:true,
      scope:reference.scope,sourceSha256:reference.sha256,...cadDraftRevision(args.data.uri),...recipe,entities}};
  }

  const edited=new Map(recipe.entities.map(item=>[item.id,item]));
  const touched=new Set<string>();
  for (const command of args.data.commands) {
    const id="entityId" in command?command.entityId:command.entity.id;
    if (touched.has(id) || edited.has(id)===(command.op==="add")) return failed(`无法对实体 ${id} 应用此修改。请核对该版本中的实体编号。`);
    touched.add(id);
    if (command.op==="remove") edited.delete(id);
    else if(command.op==="move")edited.set(id,moveDraftEntity(edited.get(id)!,command.offset));
    else edited.set(id,command.entity);
  }
  const layers=[...recipe.layers,...(args.data.addLayers??[])];
  const entities=[...edited.values()];
  if (new Set(layers).size!==layers.length || entities.some(item=>!layers.includes(item.layer))) return failed("请检查图层名称。新图层须使用唯一名称，并在修改中明确添加。");
  const revised=cadDraftingCreateSchema.safeParse({...recipe,layers,entities});
  if (!revised.success || Buffer.byteLength(JSON.stringify(revised.data),"utf8")>CAD_DRAFTING_LIMITS.inputBytes) {
    return failed("修订后的图纸超出绘图范围。请减少实体或分批修改。");
  }
  signal?.throwIfAborted();
  const result=await create(reference.scope,revised.data),child=result._meta?.[CAD_DRAFT_REVISION_META];
  if(result.isError||!child||typeof child!=="object")return result;
  return {...result,_meta:{...result._meta,[CAD_DRAFT_REVISION_META]:{...child,
    parent:{uri:args.data.uri,sourceSha256:reference.sha256}}}};
}
