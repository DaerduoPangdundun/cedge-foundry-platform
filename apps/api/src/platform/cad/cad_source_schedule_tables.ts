import {z} from "zod";
import {readCadEquipmentScheduleMark} from "#shared/agents";
import {readCadSourceLinearValue} from "./cad_source_area_annotations.js";
import {cadDimensionAxisTerms,cadFoundationAttributeTerms,cadRaftFoundationTerms,cadStripFootingTerms,cadStructuralSymbolTerms,foldCadSourceTerm,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {readCadBendSchedule} from "./cad_bend_schedule_review.js";
import {readCadBuswayRatedCurrent} from "./cad_busway_annotations.js";
import type {readCadSheetMetalBendAnnotations} from "./cad_sheet_metal_bend_review.js";
import {readCompleteCadModelPage,type CadModelGeometryRead} from "./cad_source_model_geometry.js";

const titles=indexCadSourceTerms({
  busway:["Busway Schedule","Busbar Trunking Schedule","Bus Duct Schedule","母线槽明细表","母线槽表","母線槽明細表"],
  door:["Door Schedule","Door Opening Schedule","Door Rough Opening Schedule","门窗表-门","门表"],
  window:["Window Schedule","Window Opening Schedule","Window Rough Opening Schedule","门窗表-窗","窗表"],
  door_window:["Door and Window Schedule","Door & Window Schedule","Door and Window Schedules","Door and Window Opening Schedule","门窗表","门窗明细表"],
  equipment:["Equipment Schedule","设备表","设备明细表"],
  hvacSymbolReview:["Mechanical Equipment Schedule","HVAC Equipment Schedule","暖通设备表","暖通设备明细表"],
  electricalSymbolReview:["Electrical Equipment Schedule","电气设备表","电气设备明细表"],
  plumbingSymbolReview:["Plumbing Equipment Schedule","给排水设备表","给排水设备明细表"],
  fireSymbolReview:["Fire Protection Equipment Schedule","消防设备表"],
  fireAlarmEquipment:["Fire Alarm Equipment Schedule","消防报警设备表"],
  firePumpEquipment:["Fire Pump Schedule","Fire Pump Equipment Schedule","消防泵设备表","消防水泵表"],
  isolated_footing:["Isolated Footing Schedule","Pad Footing Schedule","Isolated Spread Footing Schedule","独立基础表","独立基础明细表"],
  pile_cap:["Pile Cap Schedule","Pile Cap Table","承台表","桩承台表","承台明细表"],
  strip_footing:["Strip Footing Schedule","Continuous Footing Schedule","Wall Footing Schedule","条形基础表","条基表","条形基础明细表"],
  raft_foundation:["Raft Foundation Schedule","Mat Foundation Schedule","Mat Footing Schedule","Foundation Mat Schedule","筏板基础表","筏板明细表","筏基表"],
  foundation_mix:["Foundation Schedule","Foundation Table","Footing Schedule","Footing Table","基础表","基础明细表","基础总表"],
});
const headings=indexCadSourceTerms({
  mark:["Mark","Door Mark","Window Mark","Equipment Tag","Tag","编号","门编号","窗编号","设备编号"],
  model:["Model","Model No.","型号","设备型号"],
  width:["Width","Opening Width","宽","宽度","洞口宽度"],
  height:["Height","Opening Height","高","高度","洞口高度"],
  count:["Quantity","Qty","Qty.","Count","数量"],
  openingFamily:["Type","Opening Type","Component Type","类型","洞口类型","构件类别","门窗类型"],
  targetLayout:["Target Layout","Applicable Layout","目标布局","适用布局"],
});
const equipmentHeadings=new Map([...headings,...indexCadSourceTerms({
  mark:["Equipment ID","Equipment Number","Equipment No.","Unit Tag","设备位号"],
  model:["Equipment Model","Manufacturer Model","Model Number"],
  count:["No. of Units","Number of Units","Unit Qty"],
})]);
const openingHeadings=new Map([...headings,...indexCadSourceTerms({
  mark:["Door No.","Door Number","Door ID","Window No.","Window Number","Window ID","Opening Mark"],
  width:["Rough Opening Width","R.O. Width","RO Width"],
  height:["Rough Opening Height","R.O. Height","RO Height"],
})]);
const openingFamilies=indexCadSourceTerms({door:["Door","Door Opening","门","门洞"],window:["Window","Window Opening","窗","窗洞"]});
const buswayHeadings=indexCadSourceTerms({
  mark:["Mark","Tag","Busway Mark","Busway ID","Bus Duct Mark","Run ID","编号","母线槽编号","母線槽編號"],
  ratedCurrent:["Rated Current","Rated Ampacity","额定电流","額定電流"],
  model:["Model","Model No.","型号","型號"],
  targetLayout:["Target Layout","Applicable Layout","目标布局","适用布局"],
});
export const foundationScheduleDimensions=["planLength","planWidth","thickness"] as const;
const foundationScheduleFamilies=["isolated_footing","pile_cap","foundation_mix","strip_footing","raft_foundation"] as const;
const foundationHeadings=Object.fromEntries(foundationScheduleFamilies.map(family=>{
  const terms=(field:keyof typeof cadFoundationAttributeTerms.common)=>[
    ...cadFoundationAttributeTerms.common[field],
    ...(family==="isolated_footing"||family==="pile_cap"?cadFoundationAttributeTerms[family][field]:[]),
  ];
  return [family,indexCadSourceTerms({
    mark:["Mark","Tag","Footing No.","Foundation ID","编号",...terms("mark"),
      ...(family==="foundation_mix"||family==="strip_footing"?["Footing Mark","基础代号"]:[]),
      ...(family==="strip_footing"?["Strip Footing Mark","Continuous Footing Mark","条形基础编号","条基编号"]:[]),
      ...(family==="raft_foundation"?["Raft Mark","Mat Mark","Raft Foundation Mark","Mat Foundation Mark","筏板编号","筏基编号"]:[])],
    planLength:["Length","Plan Length","长度",...terms("planLength")],
    planWidth:["Width","Plan Width","宽度",...terms("planWidth")],
    thickness:["Thickness","THK","THK.","厚度",...terms("thickness"),
      ...(family==="strip_footing"?["Strip Footing Thickness","Continuous Footing Thickness","条形基础厚度","条基厚度"]:[]),
      ...(family==="raft_foundation"?["Raft Thickness","Mat Thickness","Raft Foundation Thickness","Mat Foundation Thickness","筏板厚度","筏基厚度"]:[])],
    profile:["Profile","截面形式",...terms("profile")],
    targetLayout:["Target Layout","Applicable Layout","目标布局","适用布局"],
    foundationFamily:family==="foundation_mix"?["Type","Foundation Type","Footing Type","基础类型","基础形式","类型"]:[],
  })];
})) as Record<typeof foundationScheduleFamilies[number],ReadonlyMap<string,string>>;
const foundationFamilies=indexCadSourceTerms({
  isolated_footing:cadStructuralSymbolTerms.isolated_footing,
  pile_cap:cadStructuralSymbolTerms.pile_cap,
  strip_footing:cadStripFootingTerms,
  combined_footing:["Combined Footing","联合基础"],
  raft_foundation:cadRaftFoundationTerms,
  foundation_pile:cadStructuralSymbolTerms.foundation_pile,
});
const linearFields=new Set<string>(["width","height",...foundationScheduleDimensions]);
const sizeHeadings=indexCadSourceTerms({openingSize:["Size","Opening Size","Dimensions","Rough Opening","Rough Opening Size","R.O. Size","尺寸","洞口尺寸"]});
const openingAxes=indexCadSourceTerms({width:cadDimensionAxisTerms.width,height:cadDimensionAxisTerms.height});
const planSizeHeadings=indexCadSourceTerms({planSize:["Plan Size","Plan Dimensions","Footing Size","Foundation Plan Size","平面尺寸","基础平面尺寸"]});
const planAxes=indexCadSourceTerms({
  planLength:["Length","Plan Length","L","长","长度"],planWidth:["Width","Plan Width","Breadth","W","B","宽","宽度"],
});
const headingQualifier=/\s*(?:\(([^()]+)\)|\[([^\[\]]+)\])\s*$/u;
type ScheduleAxis="width"|"height"|"planLength"|"planWidth";
type ScheduleColumn={field:string;column:number;rawHeading:string;explicitUnit:string|null;axes?:readonly [ScheduleAxis,ScheduleAxis]};
const nativeCells=z.strictObject({
  schemaVersion:z.literal("cad-source-table-literal-cells.v1"),sourceSha256:z.string(),
  entityId:z.string().regex(/^cad-entity:[a-f0-9]{32}$/u),handle:z.string().regex(/^[a-f0-9]{1,32}$/iu),
  rowCount:z.number().int().min(1).max(256),columnCount:z.number().int().min(1).max(256),
  cells:z.array(z.string().max(512).nullable()).max(512),quantityEligible:z.literal(false),
});
type NativeCells=z.infer<typeof nativeCells>;
type SourceCellFact={column:number;rawText:string;declaredValue:string;explicitTextUnit?:string;canonicalUnit?:string;
  normalizedAmperes?:string;declaredUnit?:string;unitSource?:"cell_or_text"|"heading";
  valuePart?:{index:0|1;rawText:string;unitSharedFromSecond:boolean}};

function readSizeHeading(key:string,headings:ReadonlyMap<string,string>,axisNames:ReadonlyMap<string,ScheduleAxis>):ScheduleColumn["axes"]{
  const qualifier=headingQualifier.exec(key);
  if(qualifier&&!readCadSourceIdentifierConcept(headings,key.slice(0,qualifier.index).trim()))return;
  const declaredAxes=qualifier?(qualifier[1]??qualifier[2]!):key;
  const axes=declaredAxes.split(/\s*[X×]\s*/u);
  if(axes.length!==2)return;
  const first=axisNames.get(axes[0]!),second=axisNames.get(axes[1]!);
  if(first&&second&&first!==second)return [first,second];
}

function readScheduleDimension(text:string,unit:string|null){
  const value=readCadSourceLinearValue(text)??(unit?readCadSourceLinearValue(text+" "+unit):undefined);
  return value&&(!unit||value.canonicalUnit===readCadSourceLinearValue("1 "+unit)?.canonicalUnit)?value:undefined;
}

function readScheduleSize(text:string,unit:string|null,axes:readonly [ScheduleAxis,ScheduleAxis],source:{column:number;rawText:string}){
  const parts=text.split(/\s*[x×]\s*/iu);
  if(parts.length!==2)return [];
  const second=readScheduleDimension(parts[1]!,unit);
  const first=readScheduleDimension(parts[0]!,unit);
  const sharedUnit=!unit&&!first&&second&&second.sourceNotation!=="architectural_feet_inches"?second.explicitTextUnit:null;
  const firstValue=first??(sharedUnit?readScheduleDimension(parts[0]!,sharedUnit):undefined);
  if(!firstValue||!second)return [];
  return [
    [axes[0],{...source,...firstValue,valuePart:{index:0,rawText:parts[0]!,unitSharedFromSecond:!!sharedUnit}}],
    [axes[1],{...source,...second,valuePart:{index:1,rawText:parts[1]!,unitSharedFromSecond:false}}],
  ] satisfies Array<readonly [string,SourceCellFact]>;
}

function readSchedule({cells,rowCount,columnCount}:NativeCells){
  if(rowCount<3||cells.slice(1,columnCount).some(cell=>cell))return;
  const title=cells[0];
  const titleConcept=title&&readCadSourceIdentifierConcept(titles,foldCadSourceTerm(title));
  if(!titleConcept)return;
  const opening=titleConcept==="door"||titleConcept==="window"||titleConcept==="door_window";
  const busway=titleConcept==="busway";
  const foundation=titleConcept==="isolated_footing"||titleConcept==="pile_cap"||titleConcept==="foundation_mix"||
    titleConcept==="strip_footing"||titleConcept==="raft_foundation";
  const family=opening||foundation||busway?titleConcept:"equipment" as const;
  const equipmentDiscipline=opening||foundation||busway||titleConcept==="equipment"?undefined:titleConcept;
  const recognizedHeadings=foundation?foundationHeadings[titleConcept]:opening?openingHeadings:busway?buswayHeadings:equipmentHeadings;
  const columns=cells.slice(columnCount,2*columnCount).flatMap<ScheduleColumn>((rawHeading,index)=>{
    if(!rawHeading)return [];
    const heading=rawHeading.normalize("NFKC");
    const qualifier=headingQualifier.exec(heading);
    const candidateUnit=(qualifier?.[1]??qualifier?.[2]??"").trim();
    if(busway&&qualifier&&candidateUnit&&
      readCadSourceIdentifierConcept(buswayHeadings,foldCadSourceTerm(heading.slice(0,qualifier.index)))==="ratedCurrent")
      return [{field:"ratedCurrent",column:index+1,rawHeading,explicitUnit:candidateUnit}];
    const unit=candidateUnit&&readCadSourceLinearValue("1 "+candidateUnit)?.explicitTextUnit===candidateUnit?candidateUnit:null;
    const key=foldCadSourceTerm(unit?heading.slice(0,qualifier!.index):heading);
    const axes=opening?readSizeHeading(key,sizeHeadings,openingAxes):foundation?readSizeHeading(key,planSizeHeadings,planAxes):undefined;
    if(axes)return [{field:opening?"openingSize":"planSize",column:index+1,rawHeading,explicitUnit:unit,axes}];
    const field=readCadSourceIdentifierConcept(recognizedHeadings,key);
    if(!field||field==="openingFamily"&&family!=="door_window"||unit&&!linearFields.has(field))return [];
    return [{field,column:index+1,rawHeading,explicitUnit:unit}];
  });
  const fields=new Set(columns.map(column=>column.field));
  const paired=fields.has("openingSize");
  const pairedFoundation=fields.has("planSize");
  const validPlanAxes=pairedFoundation?!fields.has("planLength")&&!fields.has("planWidth"):fields.has("planLength")&&fields.has("planWidth");
  if(fields.size!==columns.length||!fields.has("mark")||family==="door_window"&&!fields.has("openingFamily")||
    family==="foundation_mix"&&!fields.has("foundationFamily")||
    (family==="equipment"?!fields.has("model"):busway?!fields.has("ratedCurrent")&&!fields.has("model"):foundation?!fields.has("thickness")||
      family!=="strip_footing"&&family!=="raft_foundation"&&!validPlanAxes:
    paired?fields.has("width")||fields.has("height"):!fields.has("width")||!fields.has("height")))return;
  const rows=[];
  for(let index=2;index<rowCount;index++){
    const rowCells=cells.slice(index*columnCount,(index+1)*columnCount);
    if(!rowCells.some(cell=>cell))continue;
    const fields=Object.fromEntries(columns.flatMap<readonly [string,SourceCellFact]>(({field,column,explicitUnit,axes})=>{
      const rawText=rowCells[column-1];
      if(!rawText)return [];
      const text=rawText.trim(),source={column,rawText};
      if(field==="ratedCurrent"){
        const current=readCadBuswayRatedCurrent(text,explicitUnit);
        return current?[[field,{...source,...current,canonicalUnit:"A"}]]:[];
      }
      if(axes)return readScheduleSize(text,explicitUnit,axes,source);
      if(linearFields.has(field)){
        const dimension=readScheduleDimension(text,explicitUnit);
        return dimension?[[field,{...source,...dimension}]]:[];
      }
      if(field==="count"&&!/^[1-9]\d{0,6}$/u.test(text))return [];
      if(field==="mark"&&!(family==="equipment"?readCadEquipmentScheduleMark(text):/^[A-Z]{1,8}-?\d{1,6}[A-Z]?$/iu.test(text)))return [];
      return [[field,{...source,declaredValue:text}]];
    }));
    if(!fields.mark)continue;
    if(family==="door_window"){
      const source=fields.openingFamily;
      const openingFamily=source&&readCadSourceIdentifierConcept(openingFamilies,foldCadSourceTerm(source.declaredValue));
      if(openingFamily)rows.push({row:index+1,fields,openingFamily:{family:openingFamily,column:source.column,rawText:source.rawText}});
    }else if(family==="foundation_mix"){
      const source=fields.foundationFamily;
      const concept=source&&readCadSourceIdentifierConcept(foundationFamilies,foldCadSourceTerm(source.declaredValue));
      rows.push({row:index+1,fields,foundationFamily:{family:concept??null,column:columns.find(column=>column.field==="foundationFamily")!.column,
        rawText:source?.rawText??null}});
    }else rows.push({row:index+1,fields});
  }
  return {family,title,titleCell:{row:1,column:1},headerRow:2,columns,rows,
    ...(equipmentDiscipline?{equipmentDiscipline}:{}),quantityEligible:false as const};
}

export function cadScheduleRowAppliesToLayout(
  schedule:NonNullable<ReturnType<typeof readSchedule>>,row:NonNullable<ReturnType<typeof readSchedule>>["rows"][number],
  sourceLayout:string,targetLayout:string,
){
  return schedule.columns.some(column=>column.field==="targetLayout")
    ? row.fields.targetLayout?.declaredValue===targetLayout
    : sourceLayout===targetLayout;
}

export function reviewCadSourceScheduleTables(
  records:readonly Record<string,string>[],geometryValues:readonly (string|undefined)[],
  sourceSha256:string,sourceSnapshotId:string,
){
  const items=records.map((record,index)=>{
    const source={sourceSha256,sourceSnapshotId,sourceTable:"entities" as const,entityId:record.entityId,
      handle:record.handle,layer:record.layer,containerName:record.containerName};
    const geometry=geometryValues[index];
    if(record.entityType!=="ACAD_TABLE"||record.containerType!=="layout"||
      record.drawingId!=="cad-drawing:"+sourceSha256.slice(0,32)||!geometry||Buffer.byteLength(geometry)>60000)
      return {...source,status:"literal_cells_unavailable" as const};
    const candidate=nativeCells.safeParse(JSON.parse(geometry).sourceTableLiteralCells);
    if(!candidate.success)return {...source,status:"literal_cells_unavailable" as const};
    const {data}=candidate;
    if(data.entityId!==record.entityId||data.handle!==record.handle||data.sourceSha256!==sourceSha256||
      data.rowCount*data.columnCount!==data.cells.length)throw Error("CAD schedule cells do not match their source table");
    const schedule=readSchedule(data);
    const bendSchedule=readCadBendSchedule(data);
    return {...source,status:"literal_cells_available" as const,rowCount:data.rowCount,columnCount:data.columnCount,
      cells:data.cells,...(schedule?{schedule}:{}),...(bendSchedule?{bendSchedule}:{}),quantityEligible:false as const};
  });
  return {schemaVersion:"cad-source-schedule-table-review.v1" as const,items,quantityEligible:false as const};
}

const comparableBendFields=["direction","bendAngleDegrees","insideRadiusMm","thicknessMm","kFactor",
  "bendAllowanceWrittenMm","bendDeductionWrittenMm"] as const;

export async function reviewCadBendScheduleLinks(
  notes:NonNullable<ReturnType<typeof readCadSheetMetalBendAnnotations>>["items"],
  sha:string,read:CadModelGeometryRead,
){
  const labeledNotes=notes.filter(note=>note.bendMark&&note.entityId&&note.containerName);
  if(!labeledNotes.length)return;
  const handles=[...new Set(labeledNotes.map(note=>note.handle))];
  const owners=await readCompleteCadModelPage(read,sha,{table:"entities",
    filters:{handle:handles},fieldNames:["drawingId","entityId","handle","containerName","containerType"],
  });
  if(!owners)return {status:"source_owners_unavailable" as const,quantityEligible:false as const};
  const ownerById=new Map(owners.rows.map(owner=>[owner.entityId,owner]));
  const layoutNotes=labeledNotes.filter(note=>{
    const owner=ownerById.get(note.entityId!);
    return owner?.containerType==="layout"&&owner.containerName===note.containerName&&owner.handle===note.handle;
  });
  const layouts=[...new Set(layoutNotes.map(note=>note.containerName!))];
  if(!layouts.length)return;
  const page=await readCompleteCadModelPage(read,sha,{table:"entities",
    filters:{entityType:"ACAD_TABLE",containerType:"layout",containerName:layouts},
    fieldNames:["drawingId","entityId","handle","layer","containerName","containerType","entityType","geometryJson"],
  });
  if(!page)return {status:"source_tables_unavailable" as const,quantityEligible:false as const};
  const {items:tables}=reviewCadSourceScheduleTables(page.rows,page.rows.map(row=>row.geometryJson),sha,page.snapshotId);
  const items=layoutNotes.map(note=>{
    const sameLayout=tables.filter(table=>table.containerName===note.containerName);
    const candidates=sameLayout.flatMap(table=>table.status==="literal_cells_available"
      ?(table.bendSchedule?.rows??[]).flatMap(row=>row.mark.toUpperCase()===note.bendMark!.toUpperCase()
        ?[{row,tableHandle:table.handle,tableEntityId:table.entityId}]:[])
      :[]);
    const identity={annotationHandle:note.handle,mark:note.bendMark,containerName:note.containerName};
    const evidence=candidates.map(({row,tableHandle,tableEntityId})=>({row:row.row,tableHandle,tableEntityId}));
    if(candidates.length>1)return {...identity,status:"ambiguous" as const,evidence};
    if(sameLayout.some(table=>table.status==="literal_cells_unavailable"))
      return {...identity,status:"source_tables_unavailable" as const,evidence};
    const candidate=candidates[0];
    if(!candidate)return {...identity,status:"no_matching_row" as const,evidence};
    const values=candidate.row.values;
    const fields=values?comparableBendFields.flatMap(field=>{
      const fromNote=note[field],fromTable=values[field];
      if(fromNote==null||fromTable==null)return [];
      const agrees=typeof fromNote==="number"&&typeof fromTable==="number"
        ?Math.abs(fromNote-fromTable)<=1e-9:fromNote===fromTable;
      return [{field,fromNote,fromTable,agrees}];
    }):[];
    return {...identity,status:"matched" as const,evidence,fields};
  });
  return {sourceSha256:sha,sourceSnapshotId:page.snapshotId,items,quantityEligible:false as const};
}
