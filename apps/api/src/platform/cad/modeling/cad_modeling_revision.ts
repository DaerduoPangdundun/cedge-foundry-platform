import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {cadDigest} from "../cad_source.js";
import {cadModelingPreviewSchema,cadModelingFromSourceSchema,type CadModelingPreviewRequest,type CadModelingFromSourceRequest,
  type CadModelingManualRevision,type CadModelingSourceRevision} from "./cad_modeling_contract.js";

export const CAD_MODELING_INSPECTION_BYTES=32*1024;
const editable={wall:["start","end","base","height","thickness","openings","transform"],slab:["x","y","base","width","depth","height","cuts","transform"],
  profile_extrusion:["points","base","height","cuts","transform"],profile_revolution:["profile","axis","angleDegrees","cuts","transform"],
  profile_sweep:["profile","path","cuts","transform"],profile_loft:["sections","transition","cuts","transform"],
  primitive:["size","radius","radius2","depth","minorRadius","transform"]} as const;
function editableFields(component:CadModelingPreviewRequest["components"][number]):readonly string[]{
  if(component.kind!=="primitive")return editable[component.kind];
  const fields={cube:["size"],sphere:["radius"],cylinder:["radius","depth"],cone:["radius","radius2","depth"],torus:["radius","minorRadius"]};
  return [...fields[component.primitive],"transform"];
}
const fail=(message:string,status=400):never=>{throw new PlatformOperationError("cad_modeling_revision_invalid",message,status);};

/** Parameter commands only. The independent worker remains the geometry authority. */
export function reviseManualModel(parameters:CadModelingPreviewRequest,revision:CadModelingManualRevision):CadModelingPreviewRequest{
  let components=structuredClone(parameters.components);
  let features=parameters.features;
  const touched=new Set<string>();
  for(const command of revision.commands){
    const id=command.op==="add"?command.component.id:command.componentId;
    if(touched.has(id))return fail("Use at most one revision command for each component ID.");touched.add(id);
    const index=components.findIndex(component=>component.id===id);
    if(command.op==="add"){
      if(index!==-1)return fail("An added component ID already exists.",409);components.push(structuredClone(command.component));
    }else{
      if(index===-1)return fail("The selected component ID is absent from the parent model.",409);
      if(command.op==="remove")components.splice(index,1);
      else{
        const previous=components[index]!,allowed=editableFields(previous);
        if(Object.keys(command.changes).some(key=>!allowed.includes(key)&&!(key==="colorRgb"&&parameters.composition==="assembly")))
          return fail("A changed field does not belong to this component kind.");
        components[index]={...previous,...structuredClone(command.changes)} as typeof previous;
      }
    }
  }
  if(revision.features!==undefined){
    if(parameters.composition!=="assembly")return fail("Assembly features require an assembly parent.");
    const stillUsed=new Set(revision.features.flatMap(feature=>[feature.target,...feature.tools]));
    const orphaned=new Set(features?.flatMap(feature=>feature.tools.filter(tool=>!stillUsed.has(tool))));
    if(revision.commands.some(command=>command.op==="update"&&orphaned.has(command.componentId)))
      return fail("A changed feature tool must remain referenced by the revised program.");
    // Removing a feature discards its unused construction tools from the recipe.
    components=components.filter(component=>!orphaned.has(component.id));
    features=revision.features.length?revision.features:undefined;
  }
  const {features:_previousFeatures,...parent}=parameters;
  const parsed=cadModelingPreviewSchema.safeParse({...parent,components,...(features?{features}:{})});
  if(!parsed.success)return fail("The revised model violates the supported explicit parameter schema.");
  return parsed.data;
}

export function sourceComponentDimensions(parameters:CadModelingPreviewRequest,source:CadModelingFromSourceRequest){
  const prefix={wall:"source-wall-",profile_extrusion:"source-profile-",circle_extrusion:"source-circle-"}[source.kind];
  // The native source builder emits one named component per selected entity in order.
  if(parameters.components.length!==source.selections.length||parameters.components.some((component,index)=>
    component.id!==prefix+(index+1)||(source.kind==="circle_extrusion"
      ?component.kind!=="primitive"||component.primitive!=="cylinder":component.kind!==source.kind)))return undefined;
  return source.selections.map(({dimensions,handle},index)=>({
    componentId:parameters.components[index]!.id,handle,
    height:dimensions?.height??source.height,baseOffset:dimensions?.baseOffset??source.base,
    ...(source.kind==="wall"?{thickness:dimensions?.thickness??source.thickness}:{})
  }));
}

export function reviseSourceModel(original:CadModelingFromSourceRequest,revision:CadModelingSourceRevision,parameters:CadModelingPreviewRequest):CadModelingFromSourceRequest{
  const changes=revision.changes;
  let revised=structuredClone(original);
  if(revision.componentId){
    const index=sourceComponentDimensions(parameters,original)?.findIndex(part=>part.componentId===revision.componentId);
    if(index===undefined||index<0)return fail("The selected component is not bound to an entity in this source model.",409);
    const selection=revised.selections[index]!;
    selection.dimensions={...selection.dimensions,...changes};
  }else{
    const {baseOffset,...dimensions}=changes;
    revised={...revised,...dimensions,...(baseOffset!==undefined?{base:baseOffset}:{})};
    for(const selection of revised.selections){
      if(!selection.dimensions)continue;
      const remaining=Object.fromEntries(Object.entries(selection.dimensions).filter(([field])=>!Object.hasOwn(changes,field)));
      if(Object.keys(remaining).length)selection.dimensions=remaining;
      else delete selection.dimensions;
    }
  }
  const parsed=cadModelingFromSourceSchema.safeParse(revised);
  if(!parsed.success)return fail("The source revision violates the supported explicit dimension schema.");
  return parsed.data;
}

export function inspectModelParameters(input:{modelId:string;requestDigest:string;parent?:{modelId:string;requestDigest:string};expiresAt:string;
  parameters:CadModelingPreviewRequest;sourceParameters?:CadModelingFromSourceRequest;links?:{inspect:Record<string,unknown>;revise:Record<string,unknown>}},
  offset=0,limit=20,selection:{componentId?:string;partId?:string}={}){
  const {parameters,sourceParameters}=input;
  const {componentId,partId}=selection;
  const componentIndices=new Map(parameters.components.map((component,index)=>[component.id,index]));
  const toolFeatures=new Map(parameters.features?.flatMap((feature,index)=>
    feature.tools.map((tool,toolIndex)=>[tool,{index,toolIndex,op:feature.op,target:feature.target}] as const)));
  let indices=parameters.components.map((_,index)=>index);
  if(componentId){
    const index=componentIndices.get(componentId);
    if(index===undefined)return fail("The selected component is absent from this model.",404);
    indices=[index];
  }else if(partId){
    const index=componentIndices.get(partId);
    if(index===undefined||toolFeatures.has(partId))return fail("The selected part has no independent solid in this model.",404);
    const tools=parameters.features?.filter(feature=>feature.target===partId).flatMap(feature=>feature.tools)??[];
    indices=[index,...tools.map(tool=>componentIndices.get(tool)!)];
  }
  const total=indices.length;
  if(!Number.isSafeInteger(offset)||offset<0||offset>total||!Number.isSafeInteger(limit)||limit<1||limit>50)return fail("Invalid component inspection window.");
  const page={offset,returnedComponents:0,totalComponents:total,nextOffset:offset<total?offset:null},components:Array<Record<string,unknown>>=[];
  const sourceComponents=sourceParameters&&sourceComponentDimensions(parameters,sourceParameters);
  const sourceFields=sourceParameters?.kind==="wall"?["height","thickness","baseOffset"]:["height","baseOffset"];
  const result={kind:"cad_modeling_inspection",modelId:input.modelId,requestDigest:input.requestDigest,...(input.parent?{parentRequestDigest:input.parent.requestDigest,parent:input.parent}:{}),
    parametersSha256:cadDigest(parameters),origin:sourceParameters?"source":"manual",units:"m",expiresAt:input.expiresAt,...input.links,
    ...(componentId?{componentId}:{}),...(partId?{partId}:{}),
    editableFields:sourceParameters?sourceFields:["commands.update","commands.add","commands.remove",...(parameters.composition==="assembly"?["features"]:[])],
    ...(sourceParameters?{source:{fileId:sourceParameters.fileId,sourceSha256:sourceParameters.sourceSha256,confirmedScaleToMeters:sourceParameters.confirmedScaleToMeters,
      selectionCount:sourceParameters.selections.length,kind:sourceParameters.kind,height:sourceParameters.height,thickness:sourceParameters.thickness,baseOffset:sourceParameters.base,
      baseSemantics:"baseOffset is added to scaled source Z; component base is absolute metres."}}:{}),components,page};
  for(let index=offset;index<Math.min(total,offset+limit);index++){
    const actualIndex=indices[index]!,component=parameters.components[actualIndex]!;
    const sourceComponent=sourceComponents?.[actualIndex],sourceSelection=sourceComponent&&sourceParameters?.selections[actualIndex];
    const feature=toolFeatures.get(component.id);
    components.push({componentId:component.id,kind:component.kind,parameters:structuredClone(component),
      editableFields:sourceParameters?(sourceSelection?sourceFields:[]):[...editableFields(component),...(parameters.composition==="assembly"?["colorRgb"]:[])],
      ...(feature?{assemblyFeature:feature}:{}),
      ...(sourceSelection&&sourceComponent?{sourceEntity:{entityId:sourceSelection.entityId,handle:sourceSelection.handle,fingerprint:sourceSelection.fingerprint},
        sourceDimensions:{height:sourceComponent.height,baseOffset:sourceComponent.baseOffset,...(sourceComponent.thickness!==undefined?{thickness:sourceComponent.thickness}:{})}}:{})});
    page.returnedComponents=components.length;page.nextOffset=index+1<total?index+1:null;
    if(Buffer.byteLength(JSON.stringify(result))>CAD_MODELING_INSPECTION_BYTES){
      components.pop();page.returnedComponents=components.length;page.nextOffset=offset+components.length;
      if(!components.length)return fail("A component exceeds the bounded inspection response budget.",413);break;
    }
  }
  return result;
}
