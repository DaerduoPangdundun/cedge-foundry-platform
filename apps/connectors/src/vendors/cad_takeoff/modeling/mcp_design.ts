import {CAD_ASSEMBLY_COMPONENT_LIMIT,cadModelPartComponents} from "#shared/cad-model-preview";
import {createHash} from "node:crypto";
import {z} from "zod";
import {buildingModelLoftComponent,buildingModelRevolutionComponent,buildingModelSweepComponent,buildingModelSchema,BuildingModelError,BUILDING_MODEL_INPUT_LIMIT} from "./contract.js";
import {buildingModelSourceInputSchema,type BuildingModelSourceRequest} from "./source.js";
import {CadMcpInputError} from "./mcp_errors.js";

const sha=z.string().regex(/^[a-f0-9]{64}$/u),token=z.string().uuid();
const component=buildingModelSchema.shape.components.element;
const identifier=component.options[0].shape.id;
const nonempty=(value:Record<string,unknown>)=>Object.values(value).some(item=>item!==undefined);
const changes=z.union([
 component.options[0].omit({id:true,kind:true}).partial().strict(),
 component.options[1].omit({id:true,kind:true}).partial().strict(),
 component.options[2].omit({id:true,kind:true}).partial().strict(),
 z.object({size:component.options[3].shape.size,radius:component.options[3].shape.radius,radius2:component.options[3].shape.radius2,
  depth:component.options[3].shape.depth,minorRadius:component.options[3].shape.minorRadius,transform:component.options[3].shape.transform,
  colorRgb:component.options[3].shape.colorRgb}).strict(),
 buildingModelRevolutionComponent.omit({id:true,kind:true}).partial().strict(),
 buildingModelSweepComponent.omit({id:true,kind:true}).partial().strict(),
 buildingModelLoftComponent.omit({id:true,kind:true}).partial().strict()
]).refine(nonempty,"Supply at least one editable parameter.");
export const cadModelInspectInputSchema=z.object({modelToken:token,expectedParametersSha256:sha.optional(),
 offset:z.number().int().min(0).max(CAD_ASSEMBLY_COMPONENT_LIMIT).optional(),limit:z.number().int().min(1).max(100).optional()}).strict();
const revisionBase=z.object({modelToken:token,expectedParametersSha256:sha,replaceOriginal:z.boolean().optional()}).strict();
const commands=z.array(z.discriminatedUnion("op",[
 z.object({op:z.literal("update"),componentId:identifier,changes}).strict(),
 z.object({op:z.literal("add"),component}).strict(),
 z.object({op:z.literal("remove"),componentId:identifier}).strict()
])).min(1).max(100);
const sourceChanges=buildingModelSourceInputSchema.pick({height:true,thickness:true}).extend({baseOffset:buildingModelSourceInputSchema.shape.base})
 .partial().strict().refine(nonempty,"Supply height, thickness or baseOffset.");
export const cadModelReviseInputSchema=z.union([
 revisionBase.extend({commands}).strict(),revisionBase.extend({changes:sourceChanges}).strict()
]);
export type CadModelInspectInput=z.infer<typeof cadModelInspectInputSchema>;
export type CadModelReviseInput=z.infer<typeof cadModelReviseInputSchema>;
export type CadModelParameters=z.infer<typeof buildingModelSchema>;
export type CadModelDesignInput={origin:"manual";input:CadModelParameters}|{origin:"source";input:BuildingModelSourceRequest};
export type CadRetainedModelDesign=CadModelDesignInput&{parameters:CadModelParameters;parametersSha256:string};
const fail=(code:string,message:string,status=400):never=>{throw new BuildingModelError(code,message,status);};

/** Canonical JSON only: this module never transforms or derives geometry. */
export function cadModelCanonicalJson(value:unknown):string {
 if(Array.isArray(value))return `[${value.map(cadModelCanonicalJson).join(",")}]`;
 if(value!==null&&typeof value==="object")return `{${Object.entries(value).filter(([,item])=>item!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0)
  .map(([key,item])=>`${JSON.stringify(key)}:${cadModelCanonicalJson(item)}`).join(",")}}`;
 return value===undefined?"null":JSON.stringify(value);
}
function parameters(value:unknown,fromNative=false):CadModelParameters {
 const checked=buildingModelSchema.safeParse(value);
 if(!checked.success){if(fromNative)return fail("cad_model_parameters_mismatch","Native parameters do not satisfy the model contract.",502);throw new CadMcpInputError(checked.error);}
 if(new Set(checked.data.components.map(item=>item.id)).size!==checked.data.components.length)
  return fail(fromNative?"cad_model_parameters_mismatch":"cad_model_component_duplicate","Component IDs must be unique.",fromNative?502:400);
 if(Buffer.byteLength(JSON.stringify(checked.data))>BUILDING_MODEL_INPUT_LIMIT)
  return fail("cad_model_budget","Model parameters exceed their byte budget.",413);
 return checked.data;
}
export function retainCadModelDesign(value:Record<string,unknown>,design:CadModelDesignInput):CadRetainedModelDesign {
 const actual=parameters(value.parameters,true),serialized=cadModelCanonicalJson(actual);
 const parts=cadModelPartComponents(actual);
 if(!Array.isArray(value.components)||value.components.length!==parts.length||value.components.some((entry,index)=>{
  const result=entry as Record<string,unknown>|null,expected=parts[index];return !result||result.id!==expected?.id||result.kind!==expected.kind;
 }))return fail("cad_model_parameters_mismatch","Native component identities do not match the accepted parameters.",502);
 let accepted:CadModelDesignInput;
 if(design.origin==="manual"){
  const input=parameters(design.input);
  if(cadModelCanonicalJson(input)!==serialized)return fail("cad_model_parameters_mismatch","Native parameters differ from the manual request.",502);
  accepted={origin:"manual",input};
 }else{
  const input=buildingModelSourceInputSchema.parse(design.input),source=value.source as Record<string,unknown>|undefined;
  if(source?.sourceSha256!==input.sourceSha256||actual.components.length!==input.selections.length)
   return fail("cad_model_parameters_mismatch","Native parameters differ from the trusted source request.",502);
  accepted={origin:"source",input};
 }
 return {...accepted,parameters:actual,parametersSha256:createHash("sha256").update(serialized).digest("hex")};
}
export function reviseCadModelInput(parent:CadRetainedModelDesign,revision:CadModelReviseInput):CadModelDesignInput {
 if(parent.origin==="source"){
  if(!("changes" in revision))return fail("cad_model_revision_scope","Source models permit only height, thickness and baseOffset changes.",422);
  const {baseOffset,...dimensions}=revision.changes;
  if(parent.input.kind!=='wall'&&dimensions.thickness!==undefined)return fail('cad_model_revision_scope','Source profiles use height and baseOffset only.',422);
  return {origin:"source",input:buildingModelSourceInputSchema.parse({...parent.input,...dimensions,...(baseOffset===undefined?{}:{base:baseOffset})})};
 }
 if(!("commands" in revision))return fail("cad_model_revision_scope","Manual models require component update, add or remove commands.",422);
 const updated=structuredClone(parent.input),targeted=new Set<string>();
 for(const command of revision.commands){
  const id=command.op==="add"?command.component.id:command.componentId;
  if(targeted.has(id))return fail("cad_model_revision_ambiguous","Use one revision command per component ID.");targeted.add(id);
  const index=updated.components.findIndex(item=>item.id===id);
  if(command.op==="add"){
   if(index!==-1)return fail("cad_model_component_duplicate","An added component ID already exists.");
   updated.components.push(command.component);
  }else{
   if(index===-1)return fail("cad_model_component_unknown","A revised component ID does not exist.",404);
   if(command.op==="remove")updated.components.splice(index,1);
   else updated.components[index]={...updated.components[index],...command.changes} as CadModelParameters["components"][number];
  }
 }
 return {origin:"manual",input:parameters(updated)};
}
export const CAD_MODEL_EDITABLE_FIELDS={
 manual:{byKind:{wall:["start","end","base","height","thickness","openings"],slab:["x","y","base","width","depth","height","cuts"],
  profile_extrusion:["points","base","height","cuts"],profile_revolution:["profile","axis","angleDegrees","cuts","transform"],
  profile_sweep:["profile","path","cuts","transform"],profile_loft:["sections","transition","cuts","transform"]},add:true,remove:true},
 source:{fields:["height","thickness","baseOffset"],add:false,remove:false,sourceGeometry:false,baseOffsetSemantics:"metre_offset_added_to_scaled_source_Z"}
};
export function inspectCadModelDesign(modelToken:string,design:CadRetainedModelDesign,input:CadModelInspectInput,pageBytes:number):Record<string,unknown> {
 if(input.expectedParametersSha256!==undefined&&input.expectedParametersSha256!==design.parametersSha256)
  return fail("cad_model_parameters_changed","Parameters SHA does not match this immutable model.",409);
 const offset=input.offset??0,limit=input.limit??20,total=design.parameters.components.length;
 if(offset>total)return fail("cad_model_inspect_window","Component offset is outside this model.");
 const selected=design.parameters.components.slice(offset,offset+limit);
 const response=()=>({ok:true,modelToken,origin:design.origin,units:design.parameters.units,parametersSha256:design.parametersSha256,
  hashContract:"sha256_canonical_json_sorted_object_keys_array_order_preserved",
  editableFields:design.origin==='source'&&design.input.kind!=='wall'?{...CAD_MODEL_EDITABLE_FIELDS.source,fields:['height','baseOffset']}
    :design.origin==="manual"&&design.input.composition==="assembly"?{...CAD_MODEL_EDITABLE_FIELDS.manual,common:["colorRgb"]}:CAD_MODEL_EDITABLE_FIELDS[design.origin],
  components:selected,page:{offset,limit,returnedComponents:selected.length,totalComponents:total,nextOffset:offset+selected.length<total?offset+selected.length:null},
  ...(design.origin==="source"?{source:{sourceSha256:design.input.sourceSha256,confirmedScaleToMeters:design.input.confirmedScaleToMeters,
   kind:design.input.kind,height:design.input.height,thickness:design.input.thickness,baseOffset:design.input.base,
   baseOffsetSemantics:"metre_offset_added_to_scaled_source_Z",selections:design.input.selections.slice(offset,offset+selected.length).map((item,index)=>({componentId:selected[index]!.id,...item}))}}:{}),
  engineeringValidated:false});
 while(Buffer.byteLength(JSON.stringify(response()))>pageBytes){if(selected.length<=1)return fail("cad_model_inspect_budget","This component exceeds the inspect page budget.",413);selected.pop();}
 return response();
}
