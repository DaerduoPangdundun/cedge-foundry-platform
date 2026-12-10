import {z} from 'zod';
import {modelingJsonSchema} from '../modeling/cad_modeling_public_schema.js';

export const CAD_DRAFTING_CREATE='platform.cad.drafting.create.v1';
export const CAD_DRAFTING_AUTHORITY='platform.cad.drafting.authority.v1';
export const CAD_DRAFTING_LIMITS={entities:64,layers:16,vertices:64,artifactBytes:65536,inputBytes:32768,textLength:4096,nativeEntities:192,sceneBytes:1048576} as const;
const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/u);
const coordinate=z.number().finite().min(-10000).max(10000);
const point=z.array(coordinate).length(2);
const radius=z.number().finite().min(.000001).max(10000);
const angle=z.number().finite().min(0).lt(360);
const base={id,layer:id};
const finitePoint=z.array(z.number().finite()).length(2);
const textEntity=z.strictObject({
  ...base,kind:z.literal('text'),text:z.string().min(1).max(CAD_DRAFTING_LIMITS.textLength),
  anchor:point,height:z.number().finite().positive(),
  xAxis:finitePoint.optional(),yAxis:finitePoint.optional(),
  widthFactor:z.number().finite().positive().optional(),
  horizontalAlign:z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(4)]).optional(),
  verticalAlign:z.number().int().min(0).max(3).optional(),
  referenceWidth:z.number().finite().nonnegative().optional(),
  attachmentPoint:z.number().int().min(1).max(9).optional()
});
export const cadDraftingCreateSchema=z.strictObject({
  units:z.literal('m'),layers:z.array(id).min(1).max(CAD_DRAFTING_LIMITS.layers),
  entities:z.array(z.discriminatedUnion('kind',[
    z.strictObject({...base,kind:z.literal('line'),start:point,end:point}),
    z.strictObject({...base,kind:z.literal('polyline'),points:z.array(point).min(2).max(CAD_DRAFTING_LIMITS.vertices),closed:z.boolean()}),
    z.strictObject({...base,kind:z.literal('arc'),center:point,radius,startAngleDegrees:angle,endAngleDegrees:angle}),
    z.strictObject({...base,kind:z.literal('circle'),center:point,radius}),
    z.strictObject({...base,kind:z.literal('spline'),degree:z.number().int().min(1).max(16),
      controlPoints:z.array(point).min(2).max(CAD_DRAFTING_LIMITS.vertices),
      knots:z.array(z.number().finite()).min(4).max(CAD_DRAFTING_LIMITS.vertices+17),
      weights:z.array(z.number().finite().positive()).max(CAD_DRAFTING_LIMITS.vertices).optional(),
      closed:z.boolean(),periodic:z.boolean()}),
    textEntity
  ])).min(1).max(CAD_DRAFTING_LIMITS.entities),
  expectedEngineRevision:z.string().regex(/^[a-f0-9]{64}$/u).optional()
});
export type CadDraftingCreateInput=z.infer<typeof cadDraftingCreateSchema>;
export type CadDraftingEntity=CadDraftingCreateInput['entities'][number];
export const cadDraftingInputSchema=modelingJsonSchema(cadDraftingCreateSchema);
export const cadDraftingOutputSchema={type:'object',additionalProperties:false,required:['kind','units','persisted','quantityEligible','requestSha256','artifact','nativeValidation'],properties:{
  kind:{const:'cad_drafting_creation_receipt'},units:{const:'m'},persisted:{const:false},quantityEligible:{const:false},requestSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},
  artifact:{type:'object',additionalProperties:false,required:['fileName','mediaType','encoding','content','sha256','sizeBytes'],properties:{fileName:{const:'cedge-drawing.dxf'},mediaType:{const:'application/dxf'},encoding:{const:'utf8'},content:{type:'string',maxLength:CAD_DRAFTING_LIMITS.artifactBytes},sha256:{type:'string',pattern:'^[a-f0-9]{64}$'},sizeBytes:{type:'integer',minimum:1,maximum:CAD_DRAFTING_LIMITS.artifactBytes}}},
  nativeValidation:{type:'object',additionalProperties:false,required:['status','sourceSha256','engine','entityCount','unitsCode','entities'],properties:{status:{const:'validated'},sourceSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},engine:{type:'object',additionalProperties:false,required:['provider','revision'],properties:{provider:{type:'string',minLength:1},revision:{type:'string',pattern:'^[a-f0-9]{64}$'}}},entityCount:{type:'integer',minimum:1,maximum:CAD_DRAFTING_LIMITS.entities},unitsCode:{const:6},physicalEntityCount:{type:'integer',minimum:1,maximum:CAD_DRAFTING_LIMITS.nativeEntities},entities:{type:'array',minItems:1,maxItems:CAD_DRAFTING_LIMITS.entities,items:{type:'object',additionalProperties:false,required:['id','handle','entityType','layer','length','area'],properties:{id:{type:'string'},handle:{type:'string'},rootHandle:{type:'string'},entityType:{enum:['LINE','LWPOLYLINE','ARC','CIRCLE','SPLINE','TEXT','MTEXT']},layer:{type:'string'},length:{type:'number'},area:{type:['number','null']},areaMethod:{type:'string',maxLength:128},areaReason:{type:'string',maxLength:128}}}}}}
}} as const;
