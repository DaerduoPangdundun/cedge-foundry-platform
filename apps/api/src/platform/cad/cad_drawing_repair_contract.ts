import {z} from "zod";
import {CAD_DWG_REPAIR_MAX_BYTES,CAD_DXF_REPAIR_MAX_BYTES} from "#shared/cad-drawing-repair-limits";

export const CAD_DRAWING_REPAIR_PROTOCOL="cad-drawing-repair.v1";
const dwgFormat=z.enum(["dwg-r2004","dwg-r2007","dwg-r2010","dwg-r2013","dwg-r2018"]);
const dwgVersion=z.enum(["AC1018","AC1021","AC1024","AC1027","AC1032"]);
const formatForSignature:Record<z.infer<typeof dwgVersion>,z.infer<typeof dwgFormat>>={
  AC1018:"dwg-r2004",AC1021:"dwg-r2007",AC1024:"dwg-r2010",AC1027:"dwg-r2013",AC1032:"dwg-r2018",
};
export const cadDrawingRepairFormat=z.enum(["ascii-dxf",...dwgFormat.options]);
export type CadDrawingRepairFormat=z.infer<typeof cadDrawingRepairFormat>;
export type CadDrawingFileKind="dxf"|"dwg";
export function drawingFileKindForName(name:string):CadDrawingFileKind|undefined {
  if(/\.dxf$/iu.test(name))return "dxf";
  if(/\.dwg$/iu.test(name))return "dwg";
  return undefined;
}
export function drawingRepairDwgFormat(acadVersion:string):z.infer<typeof dwgFormat>|undefined {
  const version=dwgVersion.safeParse(acadVersion);
  return version.success?formatForSignature[version.data]:undefined;
}
export const drawingSha=z.string().regex(/^[a-f0-9]{64}$/u);
export const drawingHandle=z.string().regex(/^[a-fA-F0-9]{1,16}$/u);
const coordinate=z.number().min(-1e12).max(1e12);
const point=z.tuple([coordinate,coordinate]);
const target={handle:drawingHandle,fingerprint:drawingSha};
const annotationValue=z.string().max(8192).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/u);
const annotationText=annotationValue.min(1);
const attributeValue=z.string().max(8192).regex(/^[^\u0000-\u001f\u007f]*$/u);
const vertexMove=z.strictObject({vertexIndex:z.number().int().nonnegative().max(16383),deltaDrawingUnits:point});
const radius=z.number().positive().max(1e12);
const angle=z.number().min(-360).max(360);
const curveParameters={radiusDrawingUnits:radius,startAngleDegrees:angle.optional(),endAngleDegrees:angle.optional()};
const scaleFactor=coordinate.refine(value=>value!==0);
const blockScale=z.tuple([scaleFactor,scaleFactor,scaleFactor]);
export const drawingRepairCommands=z.array(z.discriminatedUnion("operation",[
  z.strictObject({...target,operation:z.literal("move"),deltaDrawingUnits:point}),
  z.strictObject({...target,operation:z.literal("move-vertex"),deltaDrawingUnits:point,vertexIndex:z.number().int().nonnegative().max(16383)}),
  z.strictObject({...target,operation:z.literal("move-vertices"),vertices:z.array(vertexMove).min(1).max(256)}),
  z.strictObject({...target,operation:z.literal("set-layer"),layerHandle:drawingHandle}),
  z.strictObject({...target,operation:z.literal("set-text"),text:annotationText,textFormat:z.literal("plain").optional()}),
  z.strictObject({...target,operation:z.literal("replace-text"),fromText:annotationText.describe("A unique fragment of the inspected plainText."),text:annotationValue}),
  z.strictObject({...target,operation:z.literal("set-attribute"),value:attributeValue}),
  z.strictObject({...target,operation:z.literal("set-curve"),...curveParameters}),
  z.strictObject({...target,operation:z.literal("set-block-transform"),scale:blockScale.optional(),rotationDegrees:angle.optional()}),
  z.strictObject({...target,operation:z.literal("erase")}),
])).min(1).max(40);
export const drawingDraftEntities=z.array(z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("line"),start:point,end:point,layerHandle:drawingHandle.optional()}),
  z.strictObject({kind:z.literal("polyline"),points:z.array(point).min(2).max(256),closed:z.boolean(),layerHandle:drawingHandle.optional()}),
  z.strictObject({kind:z.literal("circle"),center:point,radiusDrawingUnits:radius,layerHandle:drawingHandle.optional()}),
  z.strictObject({kind:z.literal("arc"),center:point,radiusDrawingUnits:radius,startAngleDegrees:angle,endAngleDegrees:angle,layerHandle:drawingHandle.optional()}),
  z.strictObject({kind:z.literal("text"),position:point,heightDrawingUnits:radius,text:attributeValue.min(1),layerHandle:drawingHandle.optional()}),
])).min(1).max(40);
export const drawingRepairRegion=z.tuple([coordinate,coordinate,coordinate,coordinate]).refine(([left,bottom,right,top])=>left<=right&&bottom<=top);
const pageIndex=z.number().int().nonnegative().max(4_000_000);
export const drawingQueryProps={region:drawingRepairRegion.optional(),handle:drawingHandle.optional(),
  textQuery:z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f]+$/u).optional()
    .describe("Find editable DXF or DWG annotations containing these words, such as a room name. For DWG, includes editable block attributes. Combine with region to distinguish repeated labels."),
  offset:pageIndex.optional(),limit:z.number().int().min(1).max(100).optional()};
export type CadDrawingRepairAction=
  | ({operation:"inspect";sourceSha256:string}&z.infer<z.ZodObject<typeof drawingQueryProps>>)
  | {operation:"repair";sourceSha256:string;commands:z.infer<typeof drawingRepairCommands>}
  | {operation:"draw";sourceSha256:string;entities:z.infer<typeof drawingDraftEntities>;anchorHandle?:string};
export type CadDrawingMutation=Exclude<CadDrawingRepairAction,{operation:"inspect"}>;
const proof={protocol:z.literal(CAD_DRAWING_REPAIR_PROTOCOL),format:z.literal("ascii-dxf"),coordinateSpace:z.literal("drawing_xy"),
  sourceSha256:drawingSha,acadVersion:z.string().max(16),insUnits:z.number().int().nullable(),entityCount:z.number().int().nonnegative()};
const drawingEntity=z.strictObject({handle:drawingHandle,fingerprint:drawingSha,type:z.string().max(32),
  bounds:z.tuple([z.number(),z.number(),z.number(),z.number()]),vertexCount:z.number().int().min(1).max(16384),closed:z.boolean(),vertices:z.array(point).max(256)});
const annotation={canEditText:z.literal(true).optional(),text:z.string().max(8192).optional(),plainText:z.string().max(8192).optional()};
const dxfDrawingEntity=drawingEntity.extend({...annotation,layerName:z.string().min(1).max(255).optional(),canErase:z.literal(true).optional()});
const attributeTag=z.string().min(1).max(1024).optional();
const dwgDrawingEntity=drawingEntity.extend({...annotation,layerHandle:drawingHandle.optional(),canMove:z.literal(true).optional(),canErase:z.literal(true).optional(),
  curve:z.strictObject({center:point,...curveParameters}).optional(),
  block:z.strictObject({insertion:point,scale:blockScale,rotationDegrees:angle,definitionHandle:drawingHandle,
    definitionName:z.string().max(1024).optional(),hasAttributes:z.literal(true).optional(),canMove:z.literal(false).optional(),
    canTransform:z.literal(true).optional(),
    attributes:z.array(z.strictObject({handle:drawingHandle,tag:attributeTag})).optional()}).optional(),
  attribute:z.strictObject({blockHandle:drawingHandle,tag:attributeTag}).optional()});
const drawingLayer=z.strictObject({handle:drawingHandle,name:z.string().min(1)});
const inspection=z.strictObject({...proof,kind:z.literal("cad_dxf_editable_entities"),
  entities:z.array(dxfDrawingEntity).max(100),matchedCount:z.number().int().nonnegative(),nextOffset:pageIndex.nullable(),canDraw:z.literal(true).optional()});
const entitiesEdited=z.array(drawingEntity.pick({handle:true,type:true,fingerprint:true})).max(40);
const repair=z.strictObject({...proof,kind:z.literal("cad_dxf_repair"),artifactSha256:drawingSha,unmodifiedBytesSha256:drawingSha,
  fileBytes:z.number().int().min(1).max(CAD_DXF_REPAIR_MAX_BYTES),changed:entitiesEdited.min(1)});
const dwgProof={format:dwgFormat,acadVersion:dwgVersion};
const dwgRepair=repair.extend({...dwgProof,fileBytes:z.number().int().min(1).max(CAD_DWG_REPAIR_MAX_BYTES)});
export const nativeDrawingReceipt=z.discriminatedUnion("kind",[inspection,
  repair.extend({changed:entitiesEdited,removed:entitiesEdited.min(1).optional()}),
  repair.extend({kind:z.literal("cad_dxf_draw")}),
  inspection.extend({...dwgProof,kind:z.literal("cad_dwg_editable_entities"),
    entities:z.array(dwgDrawingEntity).max(100),layers:z.array(drawingLayer).optional()}),
  dwgRepair.extend({kind:z.literal("cad_dwg_repair"),changed:entitiesEdited,removed:entitiesEdited.min(1).optional(),
    relocatedRecords:z.literal(true).optional(),
    dimensionUpdates:z.array(z.strictObject({handle:drawingHandle,beforeDrawingUnits:z.number().positive(),
      afterDrawingUnits:z.number().positive(),geometryHandles:z.array(drawingHandle).min(1).max(2)})).min(1).max(512).optional(),
    attributeMoves:z.array(z.strictObject({blockHandle:drawingHandle,attributeHandles:z.array(drawingHandle).min(1).max(16384)})).min(1).max(40).optional()}),
  dwgRepair.extend({kind:z.literal("cad_dwg_draw")}),
]).refine(receipt=>receipt.format==="ascii-dxf"||drawingRepairDwgFormat(receipt.acadVersion)===receipt.format)
  .refine(receipt=>(receipt.kind!=="cad_dxf_repair"&&receipt.kind!=="cad_dwg_repair")||
    receipt.changed.length+(receipt.removed?.length??0)>0)
  .refine(receipt=>receipt.kind!=="cad_dwg_repair"||(!receipt.removed&&!receipt.dimensionUpdates)||receipt.relocatedRecords===true);
export type NativeDrawingReceipt=z.infer<typeof nativeDrawingReceipt>;
export type NativeDrawingInspection=Extract<NativeDrawingReceipt,{kind:"cad_dxf_editable_entities"|"cad_dwg_editable_entities"}>;
export type NativeDrawingEdit=Extract<NativeDrawingReceipt,{kind:"cad_dxf_repair"|"cad_dxf_draw"|"cad_dwg_repair"|"cad_dwg_draw"}>;
