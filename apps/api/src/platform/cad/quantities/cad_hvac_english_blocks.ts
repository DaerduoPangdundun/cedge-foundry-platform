import {z} from "zod";
import {readCadSourceBlockAlias} from "../cad_source_block_alias.js";
import {cadHvacAirTerminalTerms,cadHvacDamperTerms,cadHvacEquipmentTerms,cadHvacTerminalUnitTerms,
  foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "../cad_source_terms.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

const equipmentKinds={
  ahu:["AHU",...cadHvacEquipmentTerms.air_handling_unit],
  fcu:["FCU",...cadHvacEquipmentTerms.fan_coil_unit],
  rtu:["RTU",...cadHvacEquipmentTerms.rooftop_unit],
  erv:cadHvacEquipmentTerms.energy_recovery_ventilator,
  hrv:cadHvacEquipmentTerms.heat_recovery_ventilator,
  vav:["VAV",...cadHvacTerminalUnitTerms.vav_box],
  cav:["CAV",...cadHvacTerminalUnitTerms.cav_box],
} as const;
const outletKinds={
  diffuser:["DIFFUSER",...cadHvacAirTerminalTerms.supply_diffuser],
  grille:["GRILLE",...cadHvacAirTerminalTerms.return_grille,...cadHvacAirTerminalTerms.exhaust_grille],
  register:["REGISTER","SUPPLY REGISTER"],
  transfer_grille:cadHvacAirTerminalTerms.transfer_grille,
  outside_air_intake_louver:cadHvacAirTerminalTerms.outside_air_intake_louver,
  exhaust_air_louver:cadHvacAirTerminalTerms.exhaust_air_louver,
} as const;
const damperKinds={
  fire_damper:["FD",...cadHvacDamperTerms.fire_damper],
  smoke_damper:["SD",...cadHvacDamperTerms.smoke_damper],
  fire_smoke_damper:["FSD",...cadHvacDamperTerms.fire_smoke_damper],
  volume_damper:["VCD",...cadHvacDamperTerms.volume_damper],
  backdraft_damper:cadHvacDamperTerms.backdraft_damper,
} as const;
export const englishBlockNames={ahu:"空气处理机组",fcu:"风机盘管",rtu:"屋顶式空调机组",vav:"变风量箱",cav:"定风量箱",
  erv:"全热回收通风机",hrv:"热回收通风机",
  diffuser:"散流器",grille:"格栅风口",register:"带调节阀风口",fire_damper:"防火阀",smoke_damper:"排烟防火系统烟阀",
  fire_smoke_damper:"防火排烟组合阀",volume_damper:"风量调节阀",transfer_grille:"过流风口",
  outside_air_intake_louver:"新风进风百叶",exhaust_air_louver:"排风百叶窗",backdraft_damper:"止回风阀"};
type Kind=keyof typeof equipmentKinds|keyof typeof outletKinds|keyof typeof damperKinds;
const categories=Object.keys({...equipmentKinds,...outletKinds,...damperKinds}) as Kind[];
export const cadHvacBlockKindCount=categories.length;
const layerTerms={
  equipment:indexCadSourceTerms(equipmentKinds,foldCadSourceIdentifier),
  outlet:indexCadSourceTerms(outletKinds,foldCadSourceIdentifier),
  damper:indexCadSourceTerms(damperKinds,foldCadSourceIdentifier),
};
const kindSchema=z.enum(categories);
const handle=z.string().regex(/^[0-9A-F]{1,24}$/u);
const snapshot=z.string().min(1).max(512);
const aliasSchema=z.strictObject({name:z.string().min(1).max(160),authoredRecord:handle,effectiveRecord:handle,
  insertion:handle,snapshotId:snapshot});
export {isCadSourceAnonymousBlock as isCadHvacAnonymousBlock} from "../cad_source_block_alias.js";
const symbol={kind:kindSchema,layer:z.string().min(1).max(160),name:z.string().min(1).max(160),insert:handle,definition:handle,
  alias:aliasSchema.optional()};
type BlockAlias=z.infer<typeof aliasSchema>;

export function readCadHvacBlockAliases(sourceSha256:string,entities:HvacSourceSelection){
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  const unique=uniqueDuctSourceRows(entities.rows,row=>row.entityId);
  const aliases=new Map<string,BlockAlias>();
  for(const row of entities.rows){
    if(!row.entityId||row.drawingId!==drawingId||row.entityType!=="INSERT"||unique.get(row.entityId)!==row)continue;
    const geometry=JSON.parse(row.geometryJson??"null");
    if(!geometry)continue;
    const authored=readCadSourceBlockAlias(geometry,sourceSha256,geometry.name);
    if(!authored)continue;
    const alias=aliasSchema.safeParse({...authored,insertion:row.handle,snapshotId:entities.snapshotId});
    if(alias.success)aliases.set(row.entityId,alias.data);
  }
  return aliases;
}
const quantityId=z.string().regex(/^cad-quantity:[a-f0-9]{32}$/u);
export const cadHvacBlockCountSchema=z.strictObject({kind:kindSchema,positions:z.number().int().positive().max(600)});
export const cadHvacEnglishBlocksSchema=z.strictObject({
  insertsSnapshotId:snapshot,countsSnapshotId:snapshot,definitionsSnapshotId:snapshot,membersSnapshotId:snapshot,
  nested:z.strictObject({rootsSnapshotId:snapshot,countsSnapshotId:snapshot,definitionsSnapshotId:snapshot,rollupsSnapshotId:snapshot}).optional(),
  symbols:z.array(z.union([z.strictObject({...symbol,member:handle}),z.strictObject({...symbol,
    nesting:z.strictObject({root:handle,count:quantityId,rollup:quantityId,depth:z.number().int().nonnegative()})})])).min(1).max(600)
});

export function cadHvacEnglishBlockKind(name:string,layerType:"equipment"|"outlet"|"damper"){
  const normalized=foldCadSourceIdentifier(name).replace(/ [A-Z]{0,3}\d{1,5}[A-Z]?$/u,"");
  return readCadSourceIdentifierConcept<Kind>(layerTerms[layerType],normalized);
}

export function projectCadHvacNestedEnglishBlocks(input:{
  sourceSha256:string;layers:ReadonlyMap<string,"equipment"|"outlet"|"damper">;visibleLayers:ReadonlySet<string>;
  roots:HvacSourceSelection;counts:HvacSourceSelection;definitions:HvacSourceSelection;rollups:HvacSourceSelection;
  aliases?:ReadonlyMap<string,BlockAlias>;
}):z.infer<typeof cadHvacEnglishBlocksSchema>|undefined{
  const {sourceSha256,layers,visibleLayers,roots,counts,definitions,rollups}=input;
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  const byName=uniqueDuctSourceRows(definitions.rows,row=>row.name);
  const byRoot=uniqueDuctSourceRows(roots.rows,row=>row.entityId);
  const byCount=uniqueDuctSourceRows(counts.rows,row=>row.quantityId);
  const local=(name:string)=>{
    const block=byName.get(name);
    return block?.drawingId===drawingId&&block.isLayout==="false"&&block.isXref==="false"&&handle.safeParse(block.handle).success?block:undefined;
  };
  const blockedRoots=new Set(counts.rows.filter(row=>!visibleLayers.has(row.layer!)||!local(row.definitionName!))
    .map(row=>row.sourceInstanceEntityId));
  const witnesses=new Map<string,string>();
  for(const row of rollups.rows){
    if(row.drawingId!==drawingId||row.containerType!=="layout"||row.containerName!=="Model"||
      row.quantityScope!=="nested_insert_definition_rollup"||!quantityId.safeParse(row.quantityId).success||
      !visibleLayers.has(row.layer!))continue;
    const visibility=nativePrimitiveVisibility(row,sourceSha256);
    if(visibility?.status==="source_visible"&&Number(visibility.sourceVisible?.sourceValue)>0)
      witnesses.set(JSON.stringify([row.sourceInstanceEntityId,row.definitionName]),row.quantityId!);
  }
  const symbols=counts.rows.flatMap(row=>{
    const name=row.definitionName,layer=row.layer,id=row.sourceInstanceEntityId,root=byRoot.get(id!);
    const evidence=JSON.parse(row.evidenceJson??"null");
    const alias=input.aliases?.get(evidence?.definitionEntityId);
    const layerType=layers.get(layer!),kind=name&&layerType?cadHvacEnglishBlockKind(alias?.name??name,layerType):undefined;
    const block=name?local(name):undefined,rollup=witnesses.get(JSON.stringify([id,name]));
    if(alias&&(alias.insertion!==row.handle||alias.effectiveRecord!==block?.handle||local(alias.name)?.handle!==alias.authoredRecord))return [];
    if(!kind||!block||!rollup||!root||root.drawingId!==drawingId||root.containerName!=="Model"||
      !local(root.blockName!)||!visibleLayers.has(root.layer!)||root.rowCount!=="1"||root.columnCount!=="1"||
      !handle.safeParse(root.handle).success||blockedRoots.has(id)||row.drawingId!==drawingId||
      row.containerName!=="Model"||row.containerType!=="layout"||row.entityType!=="INSERT"||row.quantityKind!=="count"||
      row.quantityScope!=="nested_insert_instance"||row.normalizedUnit!=="count"||
      !handle.safeParse(row.handle).success||!quantityId.safeParse(row.quantityId).success||byCount.get(row.quantityId!)!==row)return [];
    const geometry=JSON.parse(evidence?.geometryJson??"null");
    if(evidence?.sourceInstanceEntityId!==id||evidence.definitionName!==name||evidence.definitionHandle!==row.handle||
      evidence.definitionContainerType!=="block"||!local(evidence.definitionContainerName)||
      !Number.isSafeInteger(evidence.nestingDepth)||evidence.nestingDepth<0||
      geometry?.type!=="INSERT"||geometry.name!==name||geometry.rowCount!==1||geometry.columnCount!==1)return [];
    const visible=nativePrimitiveVisibility(row,sourceSha256,evidence);
    if(visible?.status!=="source_visible"||visible.arrayMultiplicity!=="1"||
      visible.visibleSourcePrimitiveContributions!=="1"||Number(visible.sourceVisible?.normalizedValue)!==1)return [];
    return [{kind,name:name!,layer:layer!,insert:row.handle!,definition:block.handle!,...(alias?{alias}:{}),
      nesting:{root:root.handle!,count:row.quantityId!,rollup,depth:evidence.nestingDepth+1}}];
  });
  if(symbols.length&&symbols.length<=600)return cadHvacEnglishBlocksSchema.parse({
    insertsSnapshotId:roots.snapshotId,countsSnapshotId:counts.snapshotId,definitionsSnapshotId:definitions.snapshotId,
    membersSnapshotId:rollups.snapshotId,nested:{rootsSnapshotId:roots.snapshotId,countsSnapshotId:counts.snapshotId,
      definitionsSnapshotId:definitions.snapshotId,rollupsSnapshotId:rollups.snapshotId},symbols
  });
}

export function projectCadHvacEnglishBlocks(input:{
  sourceSha256:string;layers:ReadonlyMap<string,"equipment"|"outlet"|"damper">;
  inserts:HvacSourceSelection;counts:HvacSourceSelection;definitions:HvacSourceSelection;members:HvacSourceSelection;
  aliases?:ReadonlyMap<string,BlockAlias>;
}):z.infer<typeof cadHvacEnglishBlocksSchema>|undefined{
  const {sourceSha256,layers,inserts,counts,definitions,members}=input;
  if(inserts.rows.length>600||counts.rows.length>600)return;
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  const byName=uniqueDuctSourceRows(definitions.rows,row=>row.name);
  const byEntity=uniqueDuctSourceRows(counts.rows,row=>row.entityId);
  const unique=uniqueDuctSourceRows(inserts.rows,row=>row.entityId);
  const handles=uniqueDuctSourceRows(inserts.rows,row=>row.handle);
  const visibleMembers=new Map<string,Map<string,string>>();
  for(const row of members.rows){
    if(row.drawingId!==drawingId||row.containerName!=="Model"||row.containerType!=="layout"||
      row.quantityScope!=="inserted_block_definition_geometry"||!handle.safeParse(row.handle).success)continue;
    const evidence=JSON.parse(row.evidenceJson??"null");
    if(evidence?.definitionHandle!==row.handle||evidence.nestingDepth!==0||typeof evidence.definitionName!=="string"||
      typeof evidence.sourceInstanceEntityId!=="string")continue;
    const visible=nativePrimitiveVisibility(row,sourceSha256,evidence);
    if(visible?.status!=="source_visible"||!(Number(visible.sourceVisible?.sourceValue)>0))continue;
    const definitions=visibleMembers.get(evidence.sourceInstanceEntityId)??new Map<string,string>();
    definitions.set(evidence.definitionName,row.handle!);
    visibleMembers.set(evidence.sourceInstanceEntityId,definitions);
  }
  const symbols=inserts.rows.flatMap(insert=>{
    const name=insert.blockName,layer=insert.layer,id=insert.entityId,key=insert.handle;
    const layerType=layer&&layers.get(layer);
    if(!name||name.length>160||!layer||!layerType||!id||!handle.safeParse(key).success||
      insert.drawingId!==drawingId||insert.containerName!=="Model"||insert.rowCount!=="1"||insert.columnCount!=="1"||
      unique.get(id)!==insert||handles.get(key!)!==insert)return [];
    const alias=input.aliases?.get(id);
    const kind=cadHvacEnglishBlockKind(alias?.name??name,layerType),definition=byName.get(name),count=byEntity.get(id);
    if(alias){
      const authored=byName.get(alias.name);
      if(alias.insertion!==key||alias.effectiveRecord!==definition?.handle||authored?.handle!==alias.authoredRecord||
        authored.drawingId!==drawingId||authored.isLayout!=="false"||authored.isXref!=="false")return [];
    }
    const member=visibleMembers.get(id)?.get(name);
    if(!kind||definition?.drawingId!==drawingId||definition.isXref!=="false"||definition.isLayout!=="false"||
      !handle.safeParse(definition.handle).success||!member||
      count?.drawingId!==drawingId||count.handle!==key||count.layer!==layer||count.containerName!=="Model"||
      count.containerType!=="layout"||count.entityType!=="INSERT"||count.quantityKind!=="count"||
      count.quantityScope!=="placed_entity"||count.normalizedUnit!=="count")return [];
    const visibility=nativePrimitiveVisibility(count,sourceSha256);
    if(visibility?.status!=="source_visible"||visibility.arrayMultiplicity!=="1"||
      Number(visibility.sourceVisible?.normalizedValue)!==1||visibility.visibleSourcePrimitiveContributions!=="1")return [];
    return [{kind,layer,name,insert:key!,definition:definition.handle!,member,...(alias?{alias}:{})}];
  });
  if(symbols.length)return cadHvacEnglishBlocksSchema.parse({insertsSnapshotId:inserts.snapshotId,countsSnapshotId:counts.snapshotId,
    definitionsSnapshotId:definitions.snapshotId,membersSnapshotId:members.snapshotId,symbols});
}
