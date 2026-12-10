import {cadScheduleRowAppliesToLayout,reviewCadSourceScheduleTables} from "../cad_source_schedule_tables.js";
import {cadSectionProfileTerms,foldCadSourceIdentifier,type CadOutlineFoundationFamily} from "../cad_source_terms.js";

type SourceScheduleQuery={table:"entities"|"layers";offset:number;limit:number;
  filters:Record<string,string|string[]>;fieldNames:string[]};
type ReadSources=(query:SourceScheduleQuery)=>Promise<{rows:Record<string,string>[];
  page:{snapshotId:string;nextOffset:number|null}}>;

export async function readVisibleSourceLayers(names:readonly string[],sha:string,query:ReadSources){
  const visible=new Map<string,string>();
  for(let start=0;start<names.length;start+=16){
    const batch=names.slice(start,start+16);
    const layers=await query({table:"layers",offset:0,limit:batch.length,filters:{name:batch},fieldNames:["drawingId","name","isOff","isFrozen"]});
    if(layers.page.nextOffset!==null||new Set(layers.rows.map(row=>row.name)).size!==layers.rows.length||
      layers.rows.some(row=>row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!batch.includes(row.name!)))
      throw Error("Unexpected native source layer rows");
    for(const layer of layers.rows)
      if(layer.isOff==="false"&&layer.isFrozen==="false")visible.set(layer.name!,layers.page.snapshotId);
  }
  return visible;
}

export async function readModelSourceSchedules(sha:string,query:ReadSources){
  const page=await query({table:"entities",offset:0,limit:200,
    filters:{entityType:"ACAD_TABLE",containerType:"layout"},
    fieldNames:["drawingId","entityId","handle","containerType","containerName","entityType","layer","geometryJson"]});
  const snapshotId=page.page.snapshotId;
  if(page.page.nextOffset!==null)return {snapshotId,complete:false,literalCellsUnavailable:0,tables:[]};
  const seen=new Set<string>();
  for(const row of page.rows){
    if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId||"")||
      !/^[a-f0-9]{1,32}$/iu.test(row.handle||"")||!row.containerName||row.containerName.length>4096||
      row.containerType!=="layout"||row.entityType!=="ACAD_TABLE"||seen.has(row.entityId!))
      throw Error("Unexpected native schedule source rows");
    seen.add(row.entityId!);
  }
  const reviewed=reviewCadSourceScheduleTables(page.rows,page.rows.map(row=>row.geometryJson),sha,snapshotId).items;
  const tables=reviewed.flatMap(item=>item.status==="literal_cells_available"&&item.schedule?[{...item,schedule:item.schedule}]:[]);
  const visible=await readVisibleSourceLayers([...new Set(tables.map(item=>item.layer))],sha,query);
  return {snapshotId,complete:true,literalCellsUnavailable:reviewed.filter(item=>item.status==="literal_cells_unavailable").length,
    tables:tables.flatMap(table=>{
      const layerSnapshotId=visible.get(table.layer);
      return layerSnapshotId?[{...table,layerSnapshotId}]:[];
    })};
}

const uniformProfiles=new Set(["Uniform Thickness","等厚",...cadSectionProfileTerms.uniform,...cadSectionProfileTerms.rectangularUniformThickness]
  .map(foldCadSourceIdentifier));

export function reviewBuswaySchedule(inventory:Awaited<ReturnType<typeof readModelSourceSchedules>>,mark:string,layout:string){
  const rows=inventory.tables.flatMap(table=>{
    const {schedule,containerName,entityId,handle,layer,layerSnapshotId,columnCount,cells}=table;
    if(schedule.family!=="busway")return [];
    const heading=schedule.columns.find(column=>column.field==="ratedCurrent");
    return schedule.rows.flatMap(entry=>{
      if(entry.fields.mark?.declaredValue.toUpperCase()!==mark||!cadScheduleRowAppliesToLayout(schedule,entry,containerName,layout))return [];
      const {row,fields}=entry,rating=fields.ratedCurrent;
      const cellIndex=heading?(row-1)*columnCount+heading.column-1:null;
      return [{entityId,handle,layer,layerSnapshotId,sourceLayout:containerName,title:schedule.title,row,mark:fields.mark,
        ...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),...(fields.model?{model:fields.model}:{}),
        rating:heading&&cellIndex!==null?{column:heading.column,cellIndex,heading:heading.rawHeading,
          rawText:cells[cellIndex]??null,headerUnit:heading.explicitUnit,value:rating?.declaredValue??null,
          unit:rating?.declaredUnit??null,unitSource:rating?.unitSource??null,amperes:rating?.normalizedAmperes??null}:null}];
    });
  });
  const row=rows.length===1?rows[0]:undefined;
  const status=!inventory.complete?"schedule_search_incomplete":rows.length>1?"ambiguous_schedule_rows":
    !row?"no_matching_row":row.rating?.rawText?.trim()&&!row.rating.amperes?"schedule_rating_unverified":
    row.rating?.amperes||row.model?"matched_schedule_row":"schedule_values_missing";
  return {status,matchCount:rows.length,rows:rows.slice(0,6),sourceEntitySnapshotId:inventory.snapshotId,
    literalCellsUnavailable:inventory.literalCellsUnavailable,...(status==="matched_schedule_row"&&row?{
      ...(row.rating?.amperes?{ratedCurrentAmperes:row.rating.amperes}:{}),...(row.model?{declaredModel:row.model.declaredValue}:{}),
    }:{})};
}

export function reviewFoundationScheduleThickness(
  inventory:Awaited<ReturnType<typeof readModelSourceSchedules>>,family:CadOutlineFoundationFamily,mark:string,layout:string,sourceSha256:string,
){
  const rows=inventory.tables.flatMap(table=>{
    const {schedule,containerName,entityId,handle,layer,layerSnapshotId,columnCount,cells}=table;
    const mixed=schedule.family==="foundation_mix";
    if(!mixed&&schedule.family!==family)return [];
    const heading=schedule.columns.find(column=>column.field==="thickness")!;
    return schedule.rows.flatMap(entry=>{
      if(entry.fields.mark?.declaredValue.toUpperCase()!==mark||
        !cadScheduleRowAppliesToLayout(schedule,entry,containerName,layout)||
        mixed&&entry.foundationFamily?.family!=null&&entry.foundationFamily.family!==family)return [];
      const {row,fields}=entry,cellIndex=(row-1)*columnCount+heading.column-1;
      const profileVerified=!fields.profile||uniformProfiles.has(foldCadSourceIdentifier(fields.profile.declaredValue));
      const familyVerified=!mixed||entry.foundationFamily?.family===family;
      return [{entityId,handle,layer,layerSnapshotId,sourceLayout:containerName,row,title:schedule.title,mark:fields.mark,
        ...(mixed?{foundationFamily:entry.foundationFamily??null}:{}),...(fields.profile?{profile:fields.profile}:{}),
        ...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),profileVerified,familyVerified,
        thickness:{column:heading.column,rawHeading:heading.rawHeading,headerUnit:heading.explicitUnit,cellIndex,
          rawText:cells[cellIndex]??null,declaredValue:fields.thickness?.declaredValue??null,canonicalUnit:fields.thickness?.canonicalUnit??null}}];
    });
  });
  const candidate=rows[0],source=candidate?.thickness;
  const status=!inventory.complete?"schedule_search_incomplete":rows.length>1?"ambiguous_schedule_rows":!candidate?"no_matching_row":
    !candidate.familyVerified||!candidate.profileVerified||!source?.declaredValue||!source.canonicalUnit?"schedule_thickness_unverified":"matched_schedule_row";
  const witness=candidate&&source&&status==="matched_schedule_row"?{
    sourceSha256,snapshotId:inventory.snapshotId,table:"entities",rowId:candidate.entityId,
    field:`sourceTableLiteralCells.cells[${source.cellIndex}]`,kind:"source_annotation" as const,
  }:undefined;
  return {review:{status,matchCount:rows.length,rows:rows.slice(0,4),sourceEntitySnapshotId:inventory.snapshotId,
    literalCellsUnavailable:inventory.literalCellsUnavailable},
    declaration:witness&&source?.declaredValue&&source.canonicalUnit?{value:source.declaredValue,unit:source.canonicalUnit,witness}:undefined};
}
