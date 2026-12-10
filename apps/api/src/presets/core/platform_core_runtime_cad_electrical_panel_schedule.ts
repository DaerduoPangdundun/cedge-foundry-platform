import {createHash} from "node:crypto";
import {electricalSourceCellText} from "./platform_core_runtime_cad_electrical_text_bom.js";

type Row=Record<string,unknown>;
type Cell={id:string;handle:string;field:string;raw:string;value:string;x:number;y:number;height:number;rotation:number};
const schema="cad-electrical-panel-schedule-review-v1";
const string=(value:unknown)=>typeof value==="string"?value:"";
const number=(value:unknown)=>typeof value==="number"?value:typeof value==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(value.trim())?Number(value):NaN;
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const witness=(cell:Cell)=>({rawValue:cell.raw,sourceEntityId:cell.id,sourceHandle:cell.handle,sourceTextField:cell.field,insertX:cell.x,insertY:cell.y});
const median=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]!;};

/** Mirrored English circuit schedules with explicit headers and regular source
 * rows. Circuit numbers, breaker text and load cells never establish BOM counts. */
export function aggregateCadElectricalPanelSchedule(texts:Row[],snapshot:string,sha:string){
  if(!/^[a-f0-9]{64}$/u.test(sha)||!snapshot)throw Error("Invalid electrical panel schedule source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>(),cells:Cell[]=[];
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical panel schedule drawing identity");
    const id=string(row.entityId),handle=string(row.handle);
    if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical panel schedule source identity");seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(string(row.entityType)))continue;
    const x=number(row.insertX),y=number(row.insertY),height=number(row.height),rotation=number(row.rotation);
    const field=typeof row.text==="string"?"text":"plainText",raw=string(row[field]);
    const value=electricalSourceCellText(raw).replace(/%%[uUoO]/gu,"").trim();
    if(value&&[x,y,height,rotation].every(Number.isFinite)&&height>0)cells.push({id,handle,field,raw,value,x,y,height,rotation});
  }
  const lines:Row[]=[],blocked:Row[]=[],declarations:Row[]=[];
  let sourcePanelSchedule:Row|undefined;
  const result=()=>({schema,profile:"mirrored-ckt-description-breaker-watts-schedule-v1",sourceSha256:sha,sourceTable:"texts" as const,
    sourceTables:["texts"],sourceSnapshots:{texts:snapshot},snapshotId:"cad-electrical-panel-schedule:"+hash([schema,sha,snapshot]),
    sourceRowsRead:texts.length,sourceTableReadComplete:true,selectedSourceRowCount:lines.length+blocked.length,lines,blocked,
    ...(sourcePanelSchedule?{sourcePanelSchedule}:{}),sourcePanelDeclarations:declarations,
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"source_circuit_schedule_review_not_device_or_bom_count"});
  const titles=cells.filter(cell=>cell.rotation===0&&/^(?:\d+(?:\/\d+)?V\s+)?DISTRIBUTION\s+PANEL$/iu.test(cell.value));
  const ckts=cells.filter(cell=>cell.value.toUpperCase()==="CKT"&&[0,90].includes(cell.rotation)).sort((a,b)=>a.x-b.x);
  if(!titles.length||!ckts.length)return result();
  const reject=(reason:string,source:Cell[])=>{blocked.push({sourceTable:"texts",reason,sourceCells:source.map(witness),
    candidateQuantity:null,approvedQuantity:null});return result();};
  if(titles.length!==1||ckts.length!==2)return reject("panel_schedule_title_or_header_not_unique",[...titles,...ckts]);
  const height=ckts[0]!.height,headerY=ckts[0]!.y;
  if(Math.abs(ckts[1]!.y-headerY)>height*.2||Math.abs(ckts[1]!.height-height)>height*.1)
    return reject("panel_schedule_header_alignment_unresolved",ckts);
  const band=cells.filter(cell=>cell.y>headerY-height*2&&cell.y<headerY+height*3);
  const headers=(name:string)=>band.filter(cell=>cell.value.toUpperCase()===name&&[0,90].includes(cell.rotation)).sort((a,b)=>a.x-b.x);
  const desc=headers("DESCRIPTION"),bkr=headers("BKR"),watts=headers("WATTS"),lt=headers("LT."),rec=headers("REC"),mis=headers("MIS");
  const selected=[...ckts,...desc,...bkr,...watts,...lt,...rec,...mis];
  if([desc,bkr,watts,lt,rec,mis].some(group=>group.length!==2))return reject("panel_schedule_required_columns_unresolved",selected);
  const center=(bkr[0]!.x+bkr[1]!.x)/2;
  const phases=band.filter(cell=>cell.rotation===0&&/^(?:A|B|C|L1|L2)$/u.test(cell.value));
  const phaseGroups=[phases.filter(cell=>cell.x>bkr[0]!.x&&cell.x<center).sort((a,b)=>a.x-b.x),
    phases.filter(cell=>cell.x>center&&cell.x<bkr[1]!.x).sort((a,b)=>a.x-b.x)];
  const phaseNames=phaseGroups[0]!.map(cell=>cell.value);
  if(!["A,B,C","L1,L2"].includes(phaseNames.join(","))||phaseGroups[1]!.map(cell=>cell.value).join(",")!==phaseNames.join(","))
    return reject("panel_schedule_load_columns_unresolved",[...selected,...phases]);
  const ordered=(group:Cell[])=>group.every((cell,i)=>i===0||cell.x>group[i-1]!.x);
  if(!ordered([ckts[0]!,desc[0]!,lt[0]!,rec[0]!,mis[0]!,bkr[0]!,...phaseGroups[0]!])
    ||!ordered([...phaseGroups[1]!,bkr[1]!,lt[1]!,rec[1]!,mis[1]!,desc[1]!,ckts[1]!])
    ||watts.some((cell,i)=>cell.x<phaseGroups[i]![0]!.x||cell.x>phaseGroups[i]!.at(-1)!.x))
    return reject("panel_schedule_column_order_unresolved",[...selected,...phases]);
  const panelHeading=cells.filter(cell=>cell.value==="PANEL"&&cell.rotation===0&&cell.x>ckts[0]!.x&&cell.x<ckts[1]!.x
    &&cell.y>headerY+height*8&&cell.y<headerY+height*20);
  if(panelHeading.length!==1)return reject("panel_schedule_panel_heading_unresolved",selected);
  const circuitColumns=ckts.map(ckt=>cells.filter(cell=>cell.rotation===0&&/^\d{1,4}$/u.test(cell.value)
    &&Math.abs(cell.x-ckt.x)<height*2&&cell.y<headerY-height*2&&cell.height>height*.5&&cell.height<height*1.5).sort((a,b)=>b.y-a.y));
  if(circuitColumns[0]!.length<3||circuitColumns[0]!.length!==circuitColumns[1]!.length)
    return reject("panel_schedule_circuit_grid_unresolved",selected);
  const steps=circuitColumns.flatMap(group=>group.slice(1).map((cell,i)=>group[i]!.y-cell.y));
  const step=median(steps),numbers=circuitColumns.flatMap(group=>group.map(cell=>Number(cell.value)));
  if(step<height*2.5||step>height*6||steps.some(value=>Math.abs(value-step)>step*.1)
    ||new Set(numbers).size!==numbers.length||circuitColumns[0]!.some((cell,i)=>Math.abs(cell.y-circuitColumns[1]![i]!.y)>height*.2))
    return reject("panel_schedule_circuit_spacing_or_identifiers_unresolved",circuitColumns.flat());
  const labeledValues:Row={},labeledEvidence:Row={};
  const labeled=(name:string,key:string,upper:string|undefined,pattern:RegExp)=>{
    const labels=cells.filter(cell=>cell.value===name&&cell.rotation===0&&cell.y>headerY+height*4&&cell.y<panelHeading[0]!.y);
    if(labels.length!==1)return;
    const label=labels[0]!,bounds=upper?cells.filter(cell=>cell.value===upper&&Math.abs(cell.y-label.y)<height):[];
    const end=bounds.length===1?bounds[0]!.x:ckts[1]!.x+height*3;
    const values=cells.filter(cell=>cell.rotation===0&&cell.x>label.x+height*3&&cell.x<end&&Math.abs(cell.y-label.y)<height*.5&&pattern.test(cell.value));
    if(values.length===1){labeledValues[key]=values[0]!.value;labeledEvidence[key]={label:witness(label),value:witness(values[0]!)};}
  };
  labeled("VOLTS","volts","PHASE",/^\d+(?:\/\d+)?$/u);
  labeled("PHASE","phase",undefined,/^\d+$/u);
  labeled("WIRE","wire","GROUND",/^\d+$/u);
  labeled("MIN KAIC","minKaic","RMS SYM",/^\d+(?:\.\d+)?$/u);
  declarations.push({sourceTitle:titles[0]!.value,titleEvidence:witness(titles[0]!),headerEvidence:[...selected,...phases].map(witness),
    labeledEvidence,bindingStatus:"source_schedule_labels_not_confirmed_equipment_or_configuration"});
  const scheduleId="electrical-panel-schedule:"+hash([sha,...ckts.map(cell=>cell.id)]).slice(0,32);
  const rowCount=circuitColumns[0]!.length;
  for(let index=0;index<rowCount;index++)for(const side of [0,1]){
    const circuit=circuitColumns[side]![index]!,phaseColumns=phaseGroups[side]!;
    const row=cells.filter(cell=>cell.rotation===0&&Math.abs(cell.y-circuit.y)<step/2&&cell.height>height*.5&&cell.height<height*1.7);
    const descriptions=row.filter(cell=>side===0?cell.x>ckts[0]!.x+height*1.5&&cell.x<lt[0]!.x-height*1.5
      :cell.x>mis[1]!.x+height*3&&cell.x<ckts[1]!.x-height*2);
    const breakerLow=side===0?(mis[0]!.x+bkr[0]!.x)/2:(phaseColumns.at(-1)!.x+bkr[1]!.x)/2;
    const breakerHigh=side===0?(bkr[0]!.x+phaseColumns[0]!.x)/2:(bkr[1]!.x+lt[1]!.x)/2;
    const breakers=row.filter(cell=>cell.x>breakerLow&&cell.x<breakerHigh).sort((a,b)=>b.y-a.y);
    const loads=phaseColumns.map((column,i)=>row.filter(cell=>cell.x>(i?(phaseColumns[i-1]!.x+column.x)/2:side===0?breakerHigh:center)
      &&cell.x<(i<phaseColumns.length-1?(column.x+phaseColumns[i+1]!.x)/2:side===0?center:breakerLow)));
    const source=[circuit,...descriptions,...breakers,...loads.flat()];
    if(descriptions.length>1||breakers.length>2||loads.some(group=>group.length>1)){
      blocked.push({sourceTable:"texts",sourceEntityId:circuit.id,sourceHandle:circuit.handle,sourceCircuitNumberText:circuit.value,
        sourceCells:source.map(witness),reason:"panel_schedule_cell_alignment_ambiguous",candidateQuantity:null,approvedQuantity:null});continue;
    }
    const description=descriptions[0]?.value??null;
    lines.push({lineId:"electrical-panel-circuit:"+hash([sha,circuit.id]).slice(0,32),sourceTable:"texts",sourceSha256:sha,
      sourceEntityId:circuit.id,sourceHandle:circuit.handle,sourceScheduleId:scheduleId,sourceScheduleSide:side===0?"left":"right",
      sourceCircuitNumberText:circuit.value,sourceCircuitNumberRole:"schedule_identifier_not_device_count",sourceDescription:description,
      sourceDescriptionStatus:description===null?"not_established":/^X+$/iu.test(description)?"placeholder":"source_text",
      sourceBreakerTexts:breakers.map(cell=>cell.value),sourceLoadTexts:Object.fromEntries(phaseColumns.map((column,i)=>[column.value,loads[i]![0]?.value??null])),
      sourcePosition:{x:circuit.x,y:circuit.y,coordinateSystem:"native_model_coordinates",unit:"source_drawing_units"},
      sourceCells:source.map(witness),deviceTag:null,manufacturer:null,catalogNumber:null,candidateQuantity:null,approvedQuantity:null,installationQuantity:null,
      quantityUnit:"panel_circuit_schedule_review",unit:"panel_circuit_schedule_review",quantityStatus:"circuit_identifier_not_equipment_quantity",
      physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,automaticPromotionAllowed:false,crossScopeQuantitiesAdditive:false,
      unresolvedFields:["physical_quantity","device_identity","breaker_rating_and_poles","selected_configuration","manufacturer","catalogNumber"],
      scope:"source_schedule_circuit_slot_not_installed_equipment"});
  }
  sourcePanelSchedule={sourceTitle:titles[0]!.value,labeledValues,phaseColumnLabels:phaseNames,circuitSlotCount:rowCount*2,
    parsedCircuitRows:lines.length,unresolvedCircuitRows:blocked.length,descriptionPlaceholders:lines.filter(row=>row.sourceDescriptionStatus==="placeholder").length,
    countMeaning:"source_schedule_positions_not_installed_devices"};
  return result();
}
