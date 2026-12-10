import {readCadSourceDiameterValue,readCadSourceLinearValue,reviewSourceDimensionAnnotations} from '../cad_source_area_annotations.js';
import {readCadSourceBlockAlias} from '../cad_source_block_alias.js';
import {cadScheduleRowAppliesToLayout,foundationScheduleDimensions} from '../cad_source_schedule_tables.js';
import {cadBuswayAccessoryTerms,cadBuswayTerms,cadElectricalProtectionTerms,cadSprinklerTypeTerms} from '../cad_source_terms.js';
import {readModelSourceSchedules,readVisibleSourceLayers} from './building_quantity_source_schedules.js';
import {CenterlineReviewBudgetError,readBuswayRunInventory} from './building_quantity_service_routes.js';
import {isCadPipeNominalBlockVariant,readCadEquipmentScheduleMark} from "#shared/agents";
import {cadColumnAttributeTerms,cadElectricalPowerEquipmentTerms,cadElectricalSymbolTerms,cadFireAlarmSymbolTerms,cadFireSymbolTerms,cadFoundationAttributeTerms,cadHvacAirTerminalTerms,cadHvacDamperTerms,cadHvacTerminalUnitTerms,cadOpeningAttributeTerms,cadPileAttributeTerms,cadPlumbingEquipmentTerms,cadPlumbingSymbolTerms,cadPlumbingValveTerms,cadSectionConstructionTerms,cadSectionProfileTerms,cadSectionShapeTerms,cadStructuralSymbolTerms,foldCadSourceIdentifier,indexCadSourceTerms} from '../cad_source_terms.js';
import {bilingualCadSourceIdentifierParts,cadFirePumpTerms,cadHvacEquipmentLayerTerms,cadHvacEquipmentTerms,cadLowVoltageSymbolTerms,cadPlumbingFittingTerms,readCadSourceIdentifierConcept} from "../cad_source_terms.js";
import {buildingQuantityField} from './building_quantity_catalog.js';
import {calculateBuildingQuantity,normalizedBuildingLength,type QuantityFact} from './building_quantity_engine.js';
import {nativePrimitiveVisibility} from './native_quantity_visibility.js';

/** A bounded ledger of source INSERT references; no block expansion or physical count. */
type Row=Readonly<Record<string,string>>;
type Page={offset:number;returnedRows:number;totalRows:number;nextOffset:number|null;snapshotId:string;sourceSha256?:string};
type ReadPage={rows:Array<Record<string,string>>;page:Page};
export type BuildingInsertNativeQuery={table:"entities"|"inserts"|"drawings"|"texts"|"layers"|"quantity_primitives";offset:number;limit:number;expectedSnapshotId?:string;filters?:Record<string,string|string[]>;fieldNames?:string[]};
const entityFields=["drawingId","entityId","handle","ownerHandle","containerType","containerName","entityType","layer","geometryType","geometryJson"];
const insertFields=["drawingId","entityId","handle","containerName","layer","blockName","insertX","insertY","insertZ","scaleX","scaleY","scaleZ","rotation","rowCount","columnCount","attributesJson","attributeEvidenceJson","sourceGroupsJson"];
const globalFields=["drawingId","entityId","handle","containerName"];
const unitFields=["drawingId","sha256","unitsCode","nativeInsUnits","unitSource","inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason"];
const invalid=(reason:string):never=>{throw Error("Invalid native INSERT reference evidence: "+reason);};
function parsed(value:string|undefined):unknown{
  if(typeof value!=="string"||Buffer.byteLength(value)>32768)return invalid("source cell exceeds the CAD table budget");
  try{return JSON.parse(value);}catch{return invalid("malformed source JSON");}
}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))return invalid("source JSON object required");return value as Record<string,unknown>;}
function array(value:unknown):unknown[]{if(!Array.isArray(value))return invalid("source JSON array required");return value;}
function finite(value:unknown):value is number{return typeof value==="number"&&Number.isFinite(value);}
function scalar(value:unknown):value is string{return typeof value==="string"&&value.length<=128&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value));}
function count(value:unknown):bigint{
  if(typeof value!=="string"||!/^\d{1,10}$/u.test(value))return invalid("invalid declared array count");
  const result=BigInt(value);if(result<1n||result>4294967295n)return invalid("invalid declared array count");return result;
}
function identity(row:Row,sha:string){
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId||"")
    ||!/^[a-f0-9]{1,32}$/iu.test(row.handle||"")||typeof row.containerName!=="string"||!row.containerName||row.containerName.length>4096)
    return invalid("mixed or absent source identity");
}
/** Verify the native single-member relation independently of any quantity evidence. */
function referencedDefinition(geometry:Record<string,unknown>,entity:Row,sourceName:string,sha:string){
  if(!Object.hasOwn(geometry,"sourceReferencedDefinitionEvidence"))return;
  const proof=object(geometry.sourceReferencedDefinitionEvidence),parent=object(proof.parent),member=object(proof.member);
  const keys=(value:Record<string,unknown>,expected:string[])=>Object.keys(value).length===expected.length&&expected.every(key=>Object.hasOwn(value,key));
  const handle=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{1,32}$/iu.test(value);
  const sameHandle=(a:unknown,b:unknown)=>handle(a)&&handle(b)&&a.toUpperCase()===b.toUpperCase();
  const name=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&value.length<=4096;
  if(!keys(proof,["schemaVersion","status","sourceSha256","drawingId","parent","member","directSourceMemberCount","targetDirectInsertCount","relationshipMeaning","methodVersion","dimensionsInferredFromName","physicalObjectIdentityConfirmed","quantityEligible"])
    ||!keys(parent,["entityId","handle","ownerBlockRecordHandle","containerType","containerName","blockName","blockRecordHandle"])
    ||!keys(member,["entityId","handle","ownerBlockRecordHandle","containerType","containerName","layer","blockName","blockRecordHandle"])
    ||proof.schemaVersion!=="cad-source-referenced-definition.v1"||proof.status!=="resolved"||proof.sourceSha256!==sha||proof.drawingId!==entity.drawingId
    ||proof.directSourceMemberCount!=="1"||proof.targetDirectInsertCount!=="0"||proof.relationshipMeaning!=="literal_single_direct_source_INSERT_member"
    ||proof.methodVersion!=="source-single-child-insert-reference-v1"||proof.dimensionsInferredFromName!==false||proof.physicalObjectIdentityConfirmed!==false||proof.quantityEligible!==false
    ||parent.entityId!==entity.entityId||!sameHandle(parent.handle,entity.handle)||!sameHandle(parent.ownerBlockRecordHandle,entity.ownerHandle)
    ||parent.containerType!=="layout"||parent.containerName!==entity.containerName||parent.blockName!==sourceName||!name(parent.blockName)||!handle(parent.blockRecordHandle)
    ||typeof member.entityId!=="string"||!/^cad-entity:[a-f0-9]{32}$/u.test(member.entityId)||member.entityId===parent.entityId
    ||!handle(member.handle)||sameHandle(member.handle,parent.handle)||!sameHandle(member.ownerBlockRecordHandle,parent.blockRecordHandle)
    ||member.containerType!=="block"||member.containerName!==sourceName||typeof member.layer!=="string"||member.layer.length>4096||!name(member.blockName)
    ||!handle(member.blockRecordHandle)||sameHandle(member.blockRecordHandle,parent.blockRecordHandle)||member.blockName===parent.blockName)
    return invalid("source referenced definition disagrees with its parent or single-member contract");
  return {entityId:member.entityId,handle:member.handle,layer:member.layer,blockName:member.blockName,containerName:sourceName};
}
function units(row:Row,sha:string,snapshotId:string){
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||row.sha256!==sha||!snapshotId||!["insunits","project_source_override","project_default","unknown"].includes(row.unitSource||"")
    ||!["true","false"].includes(row.unitConflictDetected||"")||![row.unitsCode,row.nativeInsUnits].every(value=>scalar(value)&&Number.isSafeInteger(Number(value))&&Number(value)>=0)
    ||[row.inferredScaleToMeters,row.declaredScaleToMeters].some(value=>value!==""&&(!scalar(value)||Number(value)<0))
    ||row.unitSource!=="unknown"&&(!scalar(row.inferredScaleToMeters)||Number(row.inferredScaleToMeters)<=0))return invalid("invalid source unit metadata");
  return{metadataTable:"drawings" as const,metadataSnapshotId:snapshotId,unitsCode:row.unitsCode!,nativeInsUnits:row.nativeInsUnits!,unitSource:row.unitSource!,
    inferredScaleToMeters:row.inferredScaleToMeters!,declaredScaleToMeters:row.declaredScaleToMeters!,unitConflictDetected:row.unitConflictDetected==="true",unitConflictReason:row.unitConflictReason||""};
}

function readOwnedAttributes(insert:{entityId?:string;handle?:string},attributes:Record<string,unknown>,evidence:Record<string,unknown>[]){
  const named=Object.entries(attributes).map(([tag,value])=>({tag,value,term:foldCadSourceIdentifier(tag)}));
  const attribute=(terms:readonly string[])=>{
    const matches=named.filter(entry=>terms.includes(entry.term));
    if(matches.length!==1)return;
    const {tag,value}=matches[0]!;
    const proofs=evidence.filter(entry=>entry.tag===tag);
    if(proofs.length!==1)return;
    const proof=proofs[0]!;
    if(typeof value!=="string"||proof.value!==value||typeof proof.rawText!=="string"||
      typeof proof.attributeEntityId!=="string"||!/^cad-entity:[a-f0-9]{32}$/u.test(proof.attributeEntityId)||
      typeof proof.attributeHandle!=="string"||!/^\p{ASCII_Hex_Digit}{1,32}$/u.test(proof.attributeHandle)||
      proof.duplicateDecodedTag!==false||proof.tagEncodingAmbiguous!==false||proof.ownershipResolved===false)return;
    const handle=proof.attributeHandle.toUpperCase();
    if(proof.attributeEntityId===insert.entityId||handle===insert.handle!.toUpperCase()||
      evidence.some(entry=>entry!==proof&&(entry.attributeEntityId===proof.attributeEntityId||
        typeof entry.attributeHandle==="string"&&entry.attributeHandle.toUpperCase()===handle)))return;
    return {tag,value,rawText:proof.rawText,attributeEntityId:proof.attributeEntityId,attributeHandle:proof.attributeHandle};
  };
  return {attribute,hasMark:(terms:readonly string[])=>named.some(entry=>terms.includes(entry.term))};
}

function openingAttributes(insert:Row,attributes:Record<string,unknown>,evidence:Record<string,unknown>[]){
  const {attribute,hasMark}=readOwnedAttributes({entityId:insert.entityId,handle:insert.handle},attributes,evidence);
  const door=hasMark(cadOpeningAttributeTerms.door),window=hasMark(cadOpeningAttributeTerms.window);
  if(door===window)return;
  const family=door?"door":"window";
  const mark=attribute(cadOpeningAttributeTerms[family]);
  if(!mark||!/^[A-Z]{1,6}-?[0-9]{1,6}[A-Z]?$/iu.test(mark.value))return;
  const dimensions=(["width","height"] as const).flatMap(axis=>{
    const source=attribute(cadOpeningAttributeTerms[axis]);
    const value=source&&readCadSourceLinearValue(source.value);
    return source&&value?[{axis,...value,source}]:[];
  });
  return {schemaVersion:"cad-source-opening-insert-attributes.v1" as const,family,mark:mark.value.toUpperCase(),markSource:mark,dimensions,
    associationStatus:"authored_attribute_attached_to_insert" as const,physicalOpeningIdentityConfirmed:false as const,quantityEligible:false as const};
}

function project(entity:Row,insert:Row,sha:string,sourceSnapshots:{entitiesSnapshotId:string;insertsSnapshotId:string;unitSnapshotId:string},unitEvidence:ReturnType<typeof units>){
  identity(entity,sha);identity(insert,sha);
  if(entity.entityType!=="INSERT"||entity.geometryType!=="INSERT"||entity.containerType!=="layout")return invalid("reference is not a top-level layout INSERT");
  if(["drawingId","entityId","handle","containerName","layer"].some(key=>entity[key]!==insert[key]))return invalid("INSERT join identity changed");
  if(typeof insert.blockName!=="string"||insert.blockName.length>4096||typeof entity.layer!=="string"||entity.layer.length>4096)return invalid("invalid source name or layer");
  const geometry=object(parsed(entity.geometryJson)),attributes=object(parsed(insert.attributesJson));
  referencedDefinition(geometry,entity,insert.blockName,sha);
  if(Object.values(attributes).some(value=>typeof value!=="string"))return invalid("attributes must retain source text");
  const attributeEvidence=array(parsed(insert.attributeEvidenceJson)),sourceGroups=array(parsed(insert.sourceGroupsJson));
  if(attributeEvidence.some(value=>!value||typeof value!=="object"||Array.isArray(value))||sourceGroups.some(value=>!value||typeof value!=="object"||Array.isArray(value)))return invalid("invalid attribute or source-group evidence");
  if(sourceGroups.some(value=>(value as Record<string,unknown>).sourceSha256!==sha))return invalid("mixed source-group identity");
  const rawTransform=Object.fromEntries(["insertX","insertY","insertZ","scaleX","scaleY","scaleZ","rotation","rowCount","columnCount"].map(key=>[key,insert[key]!]));
  if(["insertX","insertY","insertZ","scaleX","scaleY","scaleZ","rotation"].some(key=>!scalar(insert[key])))return invalid("invalid raw INSERT transform");
  const rowCount=count(insert.rowCount),columnCount=count(insert.columnCount);
  const vector=(value:unknown):value is number[]=>Array.isArray(value)&&value.length===3&&value.every(finite);
  if(geometry.type!=="INSERT"||geometry.name!==insert.blockName||geometry.insertCoordinateSpace!=="source_ocs"||!vector(geometry.insert)||!vector(geometry.scale)||!vector(geometry.extrusion)
    ||geometry.extrusion.every(value=>value===0)||!finite(geometry.rotation)||!finite(geometry.rowSpacing)||!finite(geometry.columnSpacing)
    ||geometry.rowCount!==Number(rowCount)||geometry.columnCount!==Number(columnCount)
    ||["insertX","insertY","insertZ"].some((key,index)=>Number(insert[key])!==(geometry.insert as number[])[index])
    ||["scaleX","scaleY","scaleZ"].some((key,index)=>Number(insert[key])!==(geometry.scale as number[])[index])||Number(insert.rotation)!==geometry.rotation)return invalid("source INSERT geometry disagrees with its joined row");
  const sourceName=insert.blockName,nameStatus=sourceName===""?"unnamed_unresolved":sourceName.startsWith("*")?"anonymous_unresolved":"source_named";
  const declaredOpeningAttributes=openingAttributes(insert,attributes,attributeEvidence as Record<string,unknown>[]);
  const review={schemaVersion:"cad-source-insert-reference-review.v1" as const,sourceSha256:sha,sourceTable:"inserts" as const,sourceRowId:entity.entityId!,sourceSnapshotId:sourceSnapshots.insertsSnapshotId,
    identity:{drawingId:entity.drawingId!,entityId:entity.entityId!,handle:entity.handle!,ownerHandle:entity.ownerHandle||"",containerType:"layout" as const,containerName:entity.containerName!,layer:entity.layer!},
    sourceName,nameStatus,attributes,attributeEvidence,sourceGroups,sourceGeometryJson:entity.geometryJson!,rawTransform,unitEvidence,sourceSnapshots,
    ...(declaredOpeningAttributes?{declaredOpeningAttributes}:{}),
    quantityMeaning:"source_reference_ledger" as const,dimensionsInferredFromName:false,nestedDefinitionsExpanded:false,declaredArraysExpanded:false,
    physicalObjectIdentityConfirmed:false,professionalObjectIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false};
  if(Buffer.byteLength(JSON.stringify(review))>32768)return invalid("sourceInstanceReview exceeds the CAD table budget");
  return{objectId:entity.entityId!,objectType:"source_insert_reference",sourceSha256:sha,sourceTable:"inserts",sourceRowId:entity.entityId!,sourceSnapshotId:sourceSnapshots.insertsSnapshotId,
    sourceLayer:entity.layer!,sourceHandles:[entity.handle!],label:sourceName||`INSERT · ${entity.handle}`,
    scope:{containerType:"layout",containerName:entity.containerName!,quantityScope:"top_level_source_insert_reference"},sourceInstanceReview:review,
    rawMeasurement:{sourceReferenceCount:"1",declaredArrayCount:(rowCount*columnCount).toString(),unitSource:unitEvidence.unitSource},specification:null,
    classificationStatus:nameStatus==="source_named"?"source_named_reference":"unresolved_source_reference",calculationStatus:"needs_review",
    unresolvedReason:nameStatus==="source_named"?"physical_object_identity_not_confirmed":nameStatus,calculations:[],approvedQuantity:null,installationQuantity:null,
    quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
}

type OpeningAreaBasis={fields:Record<string,QuantityFact>;shape:NonNullable<ReturnType<ReturnType<typeof readOwnedAttributes>["attribute"]>>};

const openingAxes=["width","height"] as const;
type ScheduleOpeningCell={declaredValue:string;canonicalUnit:string;rawText:string;column:number;rawHeading:string;cellIndex:number;
  valuePart?:{index:0|1;rawText:string;unitSharedFromSecond:boolean}};
type ScheduleOpeningRow={family:"door"|"window";mark:string;rawMark:string;markColumn:number;row:number;columnCount:number;title:string;
  entityId:string;handle:string;layer:string;layerSnapshotId:string;sourceLayout:string;targetLayout?:{rawText:string;column:number;declaredValue:string};
  familySource?:{family:"door"|"window";column:number;rawText:string};
  dimensions:Partial<Record<typeof openingAxes[number],ScheduleOpeningCell>>};

type LoadModelSchedules=()=>ReturnType<typeof readModelSourceSchedules>;
async function readModelOpeningSchedules(targets:ReadonlySet<string>,loadSchedules:LoadModelSchedules){
  if(!targets.size)return;
  const {snapshotId,complete,tables}=await loadSchedules(),byMark=new Map<string,ScheduleOpeningRow[]>();
  for(const {schedule,entityId,handle,layer,columnCount,layerSnapshotId,containerName} of tables){
    if(schedule.family!=="door"&&schedule.family!=="window"&&schedule.family!=="door_window")continue;
    for(const entry of schedule.rows){
      if(!cadScheduleRowAppliesToLayout(schedule,entry,containerName,"Model"))continue;
      const {row,fields,openingFamily}=entry;
      const family=schedule.family==="door_window"?openingFamily?.family:schedule.family;
      if(!family)continue;
      const markCell=fields.mark!,mark=markCell.declaredValue.toUpperCase();
      const key=family+":"+mark;
      if(!targets.has(key))continue;
      const dimensions:ScheduleOpeningRow["dimensions"]={};
      for(const axis of openingAxes){
        const cell=fields[axis],header=cell&&schedule.columns.find(column=>column.column===cell.column);
        if(cell?.canonicalUnit&&header)dimensions[axis]={column:cell.column,rawText:cell.rawText,declaredValue:cell.declaredValue,
          canonicalUnit:cell.canonicalUnit,rawHeading:header.rawHeading,cellIndex:(row-1)*columnCount+cell.column-1,
          ...(cell.valuePart?{valuePart:cell.valuePart}:{})};
      }
      const fact={family,mark,rawMark:markCell.rawText,markColumn:markCell.column,row,columnCount,title:schedule.title,
        entityId,handle,layer,layerSnapshotId,sourceLayout:containerName,...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),
        ...(openingFamily?{familySource:openingFamily}:{}),dimensions};
      const matched=byMark.get(key);
      if(matched)matched.push(fact);else byMark.set(key,[fact]);
    }
  }
  return {snapshotId,complete,byMark};
}

async function reviewOpeningNotes(records:ReturnType<typeof project>[],sha:string,query:(query:BuildingInsertNativeQuery)=>Promise<ReadPage>,
  loadSchedules:LoadModelSchedules){
  const marked=records.flatMap(record=>{
    const attributes=record.sourceInstanceReview.declaredOpeningAttributes;
    return attributes?[{record,attributes}]:[];
  });
  const marks=[...new Set(marked.map(({attributes})=>attributes.mark))];
  const reviews=new Map<string,object>();
  const scheduleReviews=new Map<string,object>();
  const schedules=await readModelOpeningSchedules(new Set(marked.flatMap(({record,attributes})=>
    record.scope.containerName==="Model"?[attributes.family+":"+attributes.mark]:[])),loadSchedules);
  const areaBases=new Map<string,OpeningAreaBasis>();
  for(let start=0;start<marks.length;start+=20){
    const selected=marks.slice(start,start+20),matching=marked.filter(({attributes})=>selected.includes(attributes.mark));
    const containers=[...new Set(matching.map(({record})=>record.scope.containerName))];
    const selection=await query({table:"texts",offset:0,limit:200,
      filters:{textContains:selected,...(containers.length<=20?{containerName:containers}:{})},
      fieldNames:["drawingId","entityId","handle","entityType","containerName","layer","text","plainText"]});
    const complete=selection.page.nextOffset===null;
    const notes=reviewSourceDimensionAnnotations(complete?selection.rows:[],sha,selection.page.snapshotId).items.flatMap(item=>{
      const mark=item.declaredComponentMark;
      if(!mark||item.declarationConcept!==mark.family+"_opening_size"||!('declaredValues' in item)||!item.declaredValues||
        !matching.some(({record,attributes})=>record.scope.containerName===item.containerName&&attributes.family===mark.family&&attributes.mark===mark.mark))return [];
      const sourceDimensions="sourceDimensions" in item&&Array.isArray(item.sourceDimensions)?item.sourceDimensions:undefined;
      const units=sourceDimensions?.map(dimension=>dimension.canonicalUnit)??[item.canonicalUnit,item.canonicalUnit];
      if(units.length!==2||!units.every((unit):unit is string=>typeof unit==="string"))return [];
      return [{item,mark,values:item.declaredValues,axes:item.declaredAxes??null,units,sourceDimensions}];
    });
    const ids=[...new Set(notes.map(({item})=>item.entityId))];
    if(ids.length!==notes.length)return invalid("duplicate matching opening note");
    const byId=new Map<string,Record<string,string>>(),layoutSnapshots:string[]=[];
    for(let index=0;index<ids.length;index+=16){
      const batch=ids.slice(index,index+16);
      const layouts=await query({table:"entities",offset:0,limit:batch.length,filters:{entityId:batch},
        fieldNames:["drawingId","entityId","handle","containerName","containerType","entityType"]});
      if(layouts.rows.length!==batch.length||layouts.page.nextOffset!==null||
        layouts.rows.some(row=>!batch.includes(row.entityId!)||byId.has(row.entityId!)))
        return invalid("opening annotation source scope could not be checked");
      for(const row of layouts.rows)byId.set(row.entityId!,row);
      layoutSnapshots.push(layouts.page.snapshotId);
    }
    const verified=notes.filter(({item})=>{
      const scope=byId.get(item.entityId);
      if(!scope||scope.drawingId!==`cad-drawing:${sha.slice(0,32)}`||scope.handle!==item.handle||scope.containerName!==item.containerName||
        !["TEXT","MTEXT"].includes(scope.entityType??""))return invalid("opening annotation scope changed");
      return scope.containerType==="layout";
    });
    for(const {record,attributes} of matching){
      const matched=verified.filter(({item,mark})=>item.containerName===record.scope.containerName&&mark.family===attributes.family&&mark.mark===attributes.mark);
      const scheduleScope=record.scope.containerName==="Model"?schedules:undefined;
      const scheduleRows=scheduleScope?.byMark.get(attributes.family+":"+attributes.mark)??[];
      const scheduleIncomplete=scheduleRows.some(({dimensions})=>!dimensions.width||!dimensions.height);
      const insertSource=record.sourceInstanceReview,evidence=insertSource.attributeEvidence as Record<string,unknown>[];
      const reader=readOwnedAttributes(insertSource.identity,insertSource.attributes,evidence);
      const shape=reader.attribute(cadOpeningAttributeTerms.shape);
      const fields:Record<string,QuantityFact>={};
      const noteConflictingAxes:typeof openingAxes[number][]=[];
      const axes=openingAxes.flatMap(axis=>{
        const fromInsert=attributes.dimensions.filter(dimension=>dimension.axis===axis);
        const fromNotes=matched.flatMap(({item,values,axes,units,sourceDimensions})=>axes?.flatMap((role,index)=>role===axis?
          [{declaredValue:values[index]!,canonicalUnit:units[index]!,item,index,sourceDimensions}]:[])??[]);
        const fromTables=scheduleRows.flatMap(row=>row.dimensions[axis]?[{row,cell:row.dimensions[axis]}]:[]);
        const normalizedNotes=[...fromInsert,...fromNotes].map(value=>normalizedBuildingLength(value.declaredValue,value.canonicalUnit));
        const normalizedTables=fromTables.map(({cell})=>normalizedBuildingLength(cell.declaredValue,cell.canonicalUnit));
        const first=normalizedNotes[0]??normalizedTables[0];
        const differs=(value:typeof first)=>first!==undefined&&value!==undefined&&value.n*first.d!==first.n*value.d;
        const noteConflict=normalizedNotes.some(differs);
        if(noteConflict)noteConflictingAxes.push(axis);
        if(noteConflict||normalizedTables.some(differs))return [axis];
        const own=fromInsert[0],note=fromNotes[0],table=fromTables[0];
        const field=axis==="width"?"openingWidth":"openingHeight";
        if(own){
          const index=evidence.findIndex(entry=>entry.attributeEntityId===own.source.attributeEntityId);
          fields[field]={value:own.declaredValue,unit:own.canonicalUnit,basis:buildingQuantityField(field).basis,
            witness:{sourceSha256:sha,snapshotId:record.sourceSnapshotId,table:"inserts",rowId:record.objectId,
              field:`attributeEvidenceJson[${index}].value`,kind:"source_annotation"}};
        }else if(note&&!reader.hasMark(cadOpeningAttributeTerms[axis])){
          fields[field]={value:note.declaredValue,unit:note.canonicalUnit,basis:buildingQuantityField(field).basis,
            witness:{sourceSha256:sha,snapshotId:selection.page.snapshotId,table:"texts",rowId:note.item.entityId,
              field:note.sourceDimensions?`sourceDimensions[${note.index}].declaredValue`:`declaredValues[${note.index}]`,kind:"source_annotation"}};
        }else if(table&&scheduleScope&&!reader.hasMark(cadOpeningAttributeTerms[axis])){
          fields[field]={value:table.cell.declaredValue,unit:table.cell.canonicalUnit,basis:buildingQuantityField(field).basis,
            witness:{sourceSha256:sha,snapshotId:scheduleScope.snapshotId,table:"entities",rowId:table.row.entityId,
              field:`sourceTableLiteralCells.cells[${table.cell.cellIndex}]`,kind:"source_annotation"}};
        }
        return [];
      });
      if(complete&&scheduleScope?.complete!==false&&!scheduleIncomplete&&!axes.length&&shape&&sectionShapes.get(foldCadSourceIdentifier(shape.value))==="rectangular"&&
        fields.openingWidth&&fields.openingHeight&&matched.every(note=>note.axes!==null))areaBases.set(record.objectId,{fields,shape});
      if(scheduleScope&&(scheduleRows.length||!scheduleScope.complete))scheduleReviews.set(record.objectId,{
        schemaVersion:"cad-opening-mark-schedule-review.v1",sourceSha256:sha,sourceEntitySnapshotId:scheduleScope.snapshotId,
        status:!scheduleScope.complete?"search_incomplete":axes.length?"conflicting_dimensions":scheduleIncomplete?"incomplete_dimensions":"matched_schedule_candidates",
        matchCount:scheduleRows.length,conflictingAxes:axes,rows:scheduleRows.slice(0,6),
        associationBasis:scheduleRows.some(row=>row.sourceLayout!=="Model")?"explicit_target_layout_family_and_declared_mark":
          "same_layout_family_and_declared_mark",physicalOpeningIdentityConfirmed:false,quantityEligible:false,
      });
      reviews.set(record.objectId,{schemaVersion:"cad-opening-mark-note-review.v1",sourceSha256:sha,
        sourceTextSnapshotId:selection.page.snapshotId,sourceEntitySnapshotId:layoutSnapshots.length===1?layoutSnapshots[0]:null,
        ...(layoutSnapshots.length>1?{sourceEntitySnapshotIds:layoutSnapshots}:{}),
         status:!complete?"search_incomplete":noteConflictingAxes.length?"conflicting_dimensions":matched.length?"matched_text_candidates":"no_matching_declaration",
         matchCount:matched.length,conflictingAxes:noteConflictingAxes,
        notes:matched.slice(0,6).map(({item,values,axes,sourceDimensions})=>({handle:item.handle,entityId:item.entityId,layer:item.layer,
          rawText:item.rawText,declaredValues:values,declaredAxes:axes,explicitTextUnit:item.explicitTextUnit,canonicalUnit:item.canonicalUnit,
          ...(sourceDimensions?{sourceDimensions}:{})})),
        associationBasis:"same_layout_family_and_declared_mark",physicalOpeningIdentityConfirmed:false,quantityEligible:false});
    }
  }
  const reviewed=records.map(record=>{
    const openingNoteReview=reviews.get(record.objectId);
    if(!openingNoteReview)return record;
    const openingScheduleReview=scheduleReviews.get(record.objectId);
    const sourceInstanceReview={...record.sourceInstanceReview,openingNoteReview,...(openingScheduleReview?{openingScheduleReview}:{})};
    if(Buffer.byteLength(JSON.stringify(sourceInstanceReview))<=32768)return {...record,sourceInstanceReview};
    areaBases.delete(record.objectId);
    return record;
  });
  return {records:reviewed,areaBases};
}

const symbolTerms=(families:Readonly<Record<string,readonly string[]>>)=>
  indexCadSourceTerms(families,foldCadSourceIdentifier);
const sectionShapes=indexCadSourceTerms(cadSectionShapeTerms,foldCadSourceIdentifier);
const sectionProfiles=indexCadSourceTerms(cadSectionProfileTerms,foldCadSourceIdentifier);
const sectionConstructions=indexCadSourceTerms(cadSectionConstructionTerms,foldCadSourceIdentifier);
const fireSymbols=symbolTerms({...cadFireSymbolTerms,...cadFireAlarmSymbolTerms,...cadFirePumpTerms});
const firePumpFamilies=new Set(Object.keys(cadFirePumpTerms));
const fireAlarmSymbols=symbolTerms(cadFireAlarmSymbolTerms);
type SprinklerType=keyof typeof cadSprinklerTypeTerms;
const sprinklerBlockTypes=indexCadSourceTerms(cadSprinklerTypeTerms,foldCadSourceIdentifier);
const sprinklerLayerTypes=new Map(sprinklerBlockTypes);
for(const [term,type] of sprinklerBlockTypes)sprinklerLayerTypes.set(/^[A-Z]/u.test(term)?term+"S":term+"布置",type);
const fireLayer=/^(?:FP|FIRE PROTECTION|FIRE FIGHTING|FIREFIGHTING|FIRE|消防) (.+)$/u;
const fireEquipmentLayers=symbolTerms({
  sprinkler_head:["SPRINKLERS","SPRINKLER HEADS","喷头布置","喷淋喷头布置",...sprinklerLayerTypes.keys()],
  portable_fire_extinguisher:["FE","FIRE EXTINGUISHERS","PORTABLE FIRE EXTINGUISHERS","灭火器布置"],
  fire_extinguisher_cabinet:["FEC","FIRE EXTINGUISHER CABINETS","灭火器箱布置"],
  fire_hose_reel:["FHR","FIRE HOSE REELS","HOSE REELS","消防软管卷盘布置"],
  outdoor_fire_hydrant:["OUTDOOR FIRE HYDRANTS","YARD HYDRANTS","室外消火栓布置"],
  fire_department_connection:["FDC","FIRE DEPARTMENT CONNECTIONS","FIRE BRIGADE INLETS","消防水泵接合器布置"],
  fire_landing_valve:["FIRE LANDING VALVES","LANDING VALVES","消防立管阀布置"],
  fire_pump:["FIRE PUMPS","FIRE WATER PUMPS","消防泵布置"],
  jockey_pump:["JOCKEY PUMPS","FIRE JOCKEY PUMPS","PRESSURE MAINTENANCE PUMPS","消防稳压泵布置"],
  fire_pump_controller:["FIRE PUMP CONTROLLERS","FIRE PUMP CONTROL PANELS","消防泵控制柜布置"],
  sprinkler_alarm_valve:["SPRINKLER ALARM VALVES","WET ALARM VALVES"],
  sprinkler_test_and_drain_valve:["TEST AND DRAIN VALVES","SPRINKLER TEST AND DRAIN VALVES","试验排水阀布置"],
  inspector_test_connection:["INSPECTOR TEST CONNECTIONS","INSPECTOR'S TEST CONNECTIONS","末端试水装置布置"],
  sprinkler_dry_pipe_valve:["DRY PIPE VALVES","DRY SPRINKLER ALARM VALVES","干式报警阀布置"],
  sprinkler_deluge_valve:["DELUGE VALVES","SPRINKLER DELUGE VALVES","雨淋阀布置"],
});
const lowVoltageTerms={...cadLowVoltageSymbolTerms,data_outlet:cadElectricalSymbolTerms.data_outlet};
const electricalSymbols=symbolTerms({...cadElectricalSymbolTerms,...cadElectricalPowerEquipmentTerms,...cadLowVoltageSymbolTerms,
  ...cadBuswayAccessoryTerms});
const buswayAccessoryFamilies=new Set<string>(Object.keys(cadBuswayAccessoryTerms));
const electricalLayerSymbols=[...electricalSymbols].filter(([alias,family])=>
  !buswayAccessoryFamilies.has(family)||/BUSWAY|BUSBAR|BUS DUCT|母线|母線/u.test(alias));
const buswayAccessoryLayers=symbolTerms({
  busway_tap_off_box:["BUSWAY TAP OFF BOXES","BUSWAY TAP OFF UNITS","母线槽插接箱布置"],
  busway_end_feed:["BUSWAY END FEEDS","BUSWAY END FEED BOXES","母线槽始端箱布置"],
  busway_center_feed:["BUSWAY CENTER FEEDS","BUSWAY CENTRE FEEDS","母线槽中间进线箱布置"],
  busway_end_cap:["BUSWAY END CAPS","BUSWAY END COVERS","BUSWAY END CLOSURES","母线槽终端封盖布置"],
  busway_elbow:["BUSWAY ELBOWS","BUS DUCT ELBOWS","母线槽弯头布置"],
  busway_tee:["BUSWAY TEES","BUS DUCT TEES","母线槽三通布置"],
  busway_expansion_joint:["BUSWAY EXPANSION JOINTS","母线槽伸缩节布置"],
});
const buswayLayerGroups=new Map([...cadBuswayTerms,"BUSWAY ACCESSORIES","BUSWAY FITTINGS","BUSBAR TRUNKING ACCESSORIES",
  "BUS DUCT ACCESSORIES","BUS DUCT FITTINGS","母线槽配件","母线槽附件","母線槽配件"]
  .map(label=>[foldCadSourceIdentifier(label),buswayAccessoryFamilies] as const));
const powerEquipmentFamilies=new Set(Object.keys(cadElectricalPowerEquipmentTerms));
const electricalProtectionFamilies=new Set(Object.keys(cadElectricalProtectionTerms));
const electricalProtectionAbbreviations={
  miniature_circuit_breaker:["MCB"],
  molded_case_circuit_breaker:["MCCB"],
  air_circuit_breaker:["ACB"],
  vacuum_circuit_breaker:["VCB"],
  residual_current_device:["RCD"],
  residual_current_breaker_without_overcurrent:["RCCB"],
  residual_current_breaker_with_overcurrent:["RCBO"],
  surge_protective_device:["SPD"],
} as const;
const electricalProtectionShortNames=symbolTerms(electricalProtectionAbbreviations);
const breakerFamilies=new Set(["circuit_breaker","miniature_circuit_breaker","molded_case_circuit_breaker",
  "air_circuit_breaker","vacuum_circuit_breaker","residual_current_breaker_without_overcurrent","residual_current_breaker_with_overcurrent"]);
const residualCurrentFamilies=new Set(["residual_current_device","residual_current_breaker_without_overcurrent","residual_current_breaker_with_overcurrent"]);
const genericElectricalProtectionFamilies=new Map([["circuit_breaker",breakerFamilies],["residual_current_device",residualCurrentFamilies]]);
const electricalProtectionLayerGroups=new Map([
  ...["CIRCUIT BREAKER","CIRCUIT BREAKERS","断路器","断路器布置"].map(name=>[name,breakerFamilies] as const),
  ...["RCD","RESIDUAL CURRENT DEVICE","RESIDUAL CURRENT DEVICES","剩余电流保护器","漏电保护器","剩余电流保护器布置"]
    .map(name=>[name,residualCurrentFamilies] as const),
]);
const lowVoltageFamilies=new Set(Object.keys(lowVoltageTerms));
const lowVoltageSymbols=symbolTerms(lowVoltageTerms);
const lowVoltageLayers=new Map([...lowVoltageSymbols,...symbolTerms({
  cctv_camera:["CCTV","CCTV CAMERAS","VIDEO SURVEILLANCE CAMERAS","监控摄像机布置"],
  wireless_access_point:["WAP","WIRELESS ACCESS POINTS","WI FI ACCESS POINTS","无线接入点布置"],
  access_control_reader:["ACCESS CONTROL READERS","ACCESS CONTROL CARD READERS","门禁读卡器布置"],
  door_intercom_station:["DOOR INTERCOM STATIONS","VIDEO DOOR STATIONS","门口对讲机布置"],
  public_address_speaker:["PUBLIC ADDRESS SPEAKERS","PA SPEAKERS","PUBLIC ADDRESS LOUDSPEAKERS","公共广播扬声器布置"],
  electric_door_strike:["ELECTRIC DOOR STRIKES","ELECTRIC STRIKES","电锁扣布置"],
  electromagnetic_door_lock:["ELECTROMAGNETIC DOOR LOCKS","MAGNETIC DOOR LOCKS","电磁门锁布置"],
  data_outlet:["DATA OUTLETS","NETWORK OUTLETS","信息点"],
})]);
const lowVoltageQualified=symbolTerms({cctv_camera:["CCTV"],wireless_access_point:["WAP"]});
const lowVoltageGroups=new Map([
  ["ELV DEVICES",lowVoltageFamilies],["LOW VOLTAGE DEVICES",lowVoltageFamilies],["弱电设备",lowVoltageFamilies],
  ["ACCESS CONTROL",new Set(["access_control_reader","electric_door_strike","electromagnetic_door_lock"])],
  ["DOOR ENTRY",new Set(["door_intercom_station","access_control_reader"])],
]);
const switchgearFamilies=new Set(["low_voltage_switchgear","medium_voltage_switchgear"]);
const hvacTerms={...cadHvacAirTerminalTerms,...cadHvacDamperTerms,...cadHvacTerminalUnitTerms,...cadHvacEquipmentTerms};
const hvacSymbols=symbolTerms(hvacTerms);
const hvacTerminals=new Set(Object.keys(cadHvacAirTerminalTerms));
const hvacDampers=new Set(Object.keys(cadHvacDamperTerms));
const hvacEquipment=new Set(Object.keys({...cadHvacEquipmentTerms,...cadHvacTerminalUnitTerms}));
const fireAlarmLayers=new Map([...fireAlarmSymbols,...symbolTerms({
  smoke_detector:["SMOKE DETECTORS","OPTICAL SMOKE DETECTORS","感烟探测器布置"],
  heat_detector:["HEAT DETECTORS","RATE OF RISE HEAT DETECTORS","感温探测器布置"],
  manual_fire_alarm_call_point:["MANUAL CALL POINTS","FIRE ALARM PULL STATIONS","BREAK GLASS CALL POINTS","手动报警按钮布置"],
  fire_alarm_control_panel:["FIRE ALARM CONTROL PANELS","FIRE ALARM CONTROL UNITS","FACU"],
  fire_alarm_sounder:["FIRE ALARM SOUNDERS","FIRE ALARM HORNS"],
  fire_alarm_horn_strobe:["FIRE ALARM HORN STROBES","FIRE ALARM SOUNDER BEACONS","声光警报器布置"],
})]);
const plumbingSymbols=symbolTerms({...cadPlumbingSymbolTerms,...cadPlumbingValveTerms,...cadPlumbingEquipmentTerms,...cadPlumbingFittingTerms});
const plumbingFixtures=new Set(Object.keys(cadPlumbingSymbolTerms));
const plumbingValves=new Set(Object.keys(cadPlumbingValveTerms));
const plumbingFittings=new Set(Object.keys(cadPlumbingFittingTerms));
const architecturalFixtureTerms={
  water_closet:[...cadPlumbingSymbolTerms.water_closet,"WC"],
  lavatory_basin:[...cadPlumbingSymbolTerms.lavatory_basin,"LAVABO"],
  kitchen_sink:cadPlumbingSymbolTerms.kitchen_sink,
  bidet:cadPlumbingSymbolTerms.bidet,
  bathtub:cadPlumbingSymbolTerms.bathtub,
  shower_fixture:[...cadPlumbingSymbolTerms.shower_fixture,"DOCCIA"],
  shower_tray:cadPlumbingSymbolTerms.shower_tray,
  washing_machine:[...cadPlumbingSymbolTerms.washing_machine,"LAVATRICE"],
};
const architecturalFixtureLayers=["FLOR FIXT","FLOOR FIXTURES","PLUMBING FIXTURES","SANITARY FIXTURES","卫生器具"];
const architecturalFixtureFamilies=new Set(Object.keys(architecturalFixtureTerms));
const fixtureSizeVariantFamilies=new Set(["shower_fixture","shower_tray","bathtub"]);
const structuralSymbols=symbolTerms(cadStructuralSymbolTerms);
const structuralColumns=new Set(["rectangular_column","circular_column"]);
const structuralFoundations=new Set(["isolated_footing","pile_cap","foundation_pile"]);
const plumbingQualifiedTerms=new Map([
  ["WC","water_closet"],["LAV","lavatory_basin"],["FD","floor_drain"],["RD","roof_drain"],["CO","pipe_cleanout"],
  ["TMV","thermostatic_mixing_valve"],["ARV","air_release_valve"],
  ["FLANGE","pipe_flange"],["UNION","pipe_union"],["COUPLING","pipe_coupling"],["CAP","pipe_end_cap"],["CROSS","pipe_cross"],
]);
const plumbingContextualTerms=new Map([["PRV",new Set(["pressure_reducing_valve","pressure_relief_valve"])]]);
const symbolDisciplines=[
  {field:"fireSymbolReview",basis:"explicit_block_name_and_fire_layer",layer:fireLayer,
    terms:fireSymbols,layerFamilies:new Map([...fireSymbols,...fireAlarmLayers,...fireEquipmentLayers]),
    layerGroups:new Map([["FIRE PUMP EQUIPMENT",firePumpFamilies],["FIRE PUMP ROOM EQUIPMENT",firePumpFamilies],["消防泵房设备",firePumpFamilies]]),
    qualifiedTerms:symbolTerms({portable_fire_extinguisher:["FE"],fire_extinguisher_cabinet:["FEC"],
      fire_hose_reel:["FHR"],fire_department_connection:["FDC"]})},
  {field:"fireSymbolReview",basis:"explicit_block_name_and_fire_alarm_layer",layer:/^(?:FA|FIRE ALARM|火灾自动报警|火灾报警|消防报警) (.+)$/u,
    terms:fireAlarmSymbols,layerFamilies:fireAlarmLayers,
    qualifiedTerms:new Map([["SD","smoke_detector"],["HD","heat_detector"],["MCP","manual_fire_alarm_call_point"],["FACP","fire_alarm_control_panel"],["FACU","fire_alarm_control_panel"]])},
  {field:"electricalSymbolReview",basis:"explicit_block_name_and_electrical_layer",layer:/^(?:E|ELEC|ELECTRICAL|电气) (.+)$/u,
    terms:electricalSymbols,layerFamilies:new Map([...electricalLayerSymbols,...lowVoltageLayers,...buswayAccessoryLayers,...symbolTerms({
      lighting_fixture:["LIGHTING","LIGHTS","照明"],
      power_receptacle:["RECEPTACLES","POWER OUTLETS","电源插座布置"],
      distribution_panel:["PANELBOARDS","DISTRIBUTION BOARDS","配电箱布置"],
      emergency_luminaire:["EMERGENCY LIGHTING","EMERGENCY LUMINAIRES","应急照明"],
      lighting_switch:["LIGHT SWITCHES","LIGHTING SWITCHES","照明开关布置"],
      occupancy_sensor:["OCCUPANCY SENSORS","人体感应开关布置"],
      electricity_meter:["ELECTRICITY METERS","ENERGY METERS","电能表布置"],
      disconnect_switch:["DISCONNECT SWITCHES","ISOLATING SWITCHES","隔离开关布置"],
      circuit_breaker:["CIRCUIT BREAKERS","断路器布置"],
      power_transformer:["POWER TRANSFORMERS","DISTRIBUTION TRANSFORMERS","变压器布置"],
      automatic_transfer_switch:["ATS","AUTOMATIC TRANSFER SWITCHES","自动转换开关布置"],
      manual_transfer_switch:["MTS","MANUAL TRANSFER SWITCHES","手动转换开关布置"],
      uninterruptible_power_supply:["UPS","UNINTERRUPTIBLE POWER SUPPLIES","不间断电源布置"],
      low_voltage_switchgear:["LOW VOLTAGE SWITCHGEAR EQUIPMENT","低压开关柜布置"],
      medium_voltage_switchgear:["MEDIUM VOLTAGE SWITCHGEAR EQUIPMENT","中压开关柜布置"],
      motor_control_center:["MCC","MOTOR CONTROL CENTERS","MOTOR CONTROL CENTRES","电动机控制中心布置"],
      variable_frequency_drive:["VFD","VARIABLE FREQUENCY DRIVES","变频器布置"],
      standby_generator:["STANDBY GENERATORS","STANDBY GENERATOR SETS","备用发电机组布置"],
      miniature_circuit_breaker:["MINIATURE CIRCUIT BREAKERS","小型断路器布置"],
      molded_case_circuit_breaker:["MOLDED CASE CIRCUIT BREAKERS","MOULDED CASE CIRCUIT BREAKERS","塑壳断路器布置"],
      air_circuit_breaker:["AIR CIRCUIT BREAKERS","空气断路器布置","框架式断路器布置"],
      vacuum_circuit_breaker:["VACUUM CIRCUIT BREAKERS","真空断路器布置"],
      residual_current_device:["RESIDUAL CURRENT DEVICES","剩余电流保护器布置"],
      surge_protective_device:["SURGE PROTECTIVE DEVICES","SURGE PROTECTION DEVICES","电涌保护器布置"],
    }),...electricalProtectionShortNames]),specificLayerFamilies:new Set([...powerEquipmentFamilies,...Object.keys(cadLowVoltageSymbolTerms),...buswayAccessoryFamilies]),
    qualifiedTerms:new Map([...lowVoltageQualified,...symbolTerms(cadElectricalProtectionTerms),...electricalProtectionShortNames,
      ...symbolTerms({automatic_transfer_switch:["ATS"],manual_transfer_switch:["MTS"],uninterruptible_power_supply:["UPS"],
      motor_control_center:["MCC"],variable_frequency_drive:["VFD"]})]),
    numericTagFamilies:electricalProtectionFamilies,qualifiedLayerGroups:electricalProtectionLayerGroups,
    layerGroups:new Map([...lowVoltageGroups,...buswayLayerGroups,...electricalProtectionLayerGroups,["POWER EQUIPMENT",powerEquipmentFamilies],["配电设备",powerEquipmentFamilies],
      ["SWITCHGEAR",switchgearFamilies],["开关柜",switchgearFamilies]])},
  {field:"electricalSymbolReview",basis:"explicit_block_name_and_electrical_layer",layer:/^(?:ELV|ICT|TELECOM|SECURITY|弱电|安防) (.+)$/u,
    terms:lowVoltageSymbols,layerFamilies:lowVoltageLayers,qualifiedTerms:lowVoltageQualified,layerGroups:lowVoltageGroups},
  {field:"hvacSymbolReview",basis:"explicit_block_name_and_hvac_layer",layer:/^(?:M|MECH|MECHANICAL|HVAC|暖通|通风空调) (.+)$/u,
    terms:hvacSymbols,layerFamilies:new Map([...hvacSymbols,...symbolTerms({
      supply_diffuser:["SUPPLY DIFFUSERS","SUPPLY AIR DIFFUSERS","送风散流器布置"],
      return_grille:["RETURN GRILLES","RETURN AIR GRILLES","回风格栅布置"],
      exhaust_grille:["EXHAUST GRILLES","EXHAUST AIR GRILLES","EXTRACT AIR GRILLES","排风格栅布置"],
      transfer_grille:["TRANSFER GRILLES","TRANSFER AIR GRILLES","过流风口布置"],
      outside_air_intake_louver:["OUTSIDE AIR INTAKE LOUVERS","OUTSIDE AIR INTAKE LOUVRES","FRESH AIR INTAKE LOUVERS","FRESH AIR INTAKE LOUVRES","新风进风百叶布置"],
      exhaust_air_louver:["EXHAUST AIR LOUVERS","EXHAUST AIR LOUVRES","EXTRACT AIR LOUVERS","EXTRACT AIR LOUVRES","排风百叶窗布置"],
      fire_damper:["FIRE DAMPERS","防火阀布置"],
      smoke_damper:["SMOKE DAMPERS"],
      fire_smoke_damper:["FIRE SMOKE DAMPERS","COMBINATION FIRE SMOKE DAMPERS","FIRE AND SMOKE DAMPERS"],
      smoke_exhaust_fire_damper:["SMOKE EXHAUST FIRE DAMPERS","排烟防火阀布置"],
      volume_damper:["VOLUME CONTROL DAMPERS","BALANCING DAMPERS","风量调节阀布置"],
      backdraft_damper:["BACKDRAFT DAMPERS","BACK DRAFT DAMPERS","NON RETURN DAMPERS","BDD","止回风阀布置"],
      ...cadHvacEquipmentLayerTerms,
    })]),specificLayerFamilies:new Set(Object.keys(hvacTerms)),
    qualifiedTerms:new Map([["FD","fire_damper"],["SD","smoke_damper"],["FSD","fire_smoke_damper"],["VCD","volume_damper"],["BDD","backdraft_damper"],["VAV","vav_box"],
      ["AHU","air_handling_unit"],["FCU","fan_coil_unit"],["RTU","rooftop_unit"],["CAV","cav_box"],
      ["ERV","energy_recovery_ventilator"],["HRV","heat_recovery_ventilator"]]),
    layerGroups:new Map([
      ...["AIR TERMINALS","AIR OUTLETS","风口"].map(layer=>[layer,hvacTerminals] as const),
      ...["DAMPERS","风阀"].map(layer=>[layer,hvacDampers] as const),
      ...["EQUIPMENT","EQUIP","设备"].map(layer=>[layer,hvacEquipment] as const),
    ])},
  {field:"plumbingSymbolReview",basis:"explicit_block_name_and_plumbing_layer",layer:/^(?:P|PLBG|PLUMBING|给排水) (.+)$/u,
    terms:plumbingSymbols,layerFamilies:new Map([...plumbingSymbols,...symbolTerms({
      water_closet:["WATER CLOSETS"],
      lavatory_basin:["LAVATORIES","洗面盆布置"],
      kitchen_sink:["KITCHEN SINKS"],
      bidet:["BIDETS","净身盆布置"],
      bathtub:["BATHTUBS","浴缸布置"],
      shower_fixture:["SHOWER FIXTURES","淋浴器布置"],
      shower_tray:["SHOWER TRAYS","SHOWER BASES","淋浴底盘布置"],
      washing_machine:["WASHING MACHINES","洗衣机布置"],
      floor_drain:["FLOOR DRAINS","地漏布置"],
      roof_drain:["ROOF DRAINS","雨水斗布置"],
      pipe_cleanout:["CLEANOUTS","清扫口布置"],
      water_meter:["WATER METERS","水表布置"],
      ball_valve:["BALL VALVES","球阀布置"],
      gate_valve:["GATE VALVES","闸阀布置"],
      check_valve:["CHECK VALVES","NON RETURN VALVES","止回阀布置"],
      butterfly_valve:["BUTTERFLY VALVES","蝶阀布置"],
      pressure_reducing_valve:["PRESSURE REDUCING VALVES","减压阀布置"],
      pressure_relief_valve:["PRESSURE RELIEF VALVES","WATER PRESSURE RELIEF VALVES","泄压阀布置"],
      air_release_valve:["AIR RELEASE VALVES","AUTOMATIC AIR VENT VALVES","排气阀布置"],
      thermostatic_mixing_valve:["TMV","THERMOSTATIC MIXING VALVES","恒温混水阀布置"],
      balancing_valve:["BALANCING VALVES","平衡阀布置"],
      backflow_preventer:["BACKFLOW PREVENTERS","倒流防止器布置"],
      domestic_hot_water_recirc_pump:["DHW RECIRCULATION PUMPS","生活热水循环泵布置"],
      domestic_water_booster_set:["DOMESTIC WATER BOOSTER SETS","DOMESTIC WATER BOOSTER PUMP SETS","生活给水增压泵组布置"],
      domestic_water_heater:["DOMESTIC WATER HEATERS","生活热水器布置"],
      sewage_ejector_pump:["SEWAGE EJECTOR PUMPS","SEWAGE LIFT PUMPS","污水提升泵布置"],
      sump_pump:["SUMP PUMPS","集水坑排水泵布置"],
      wye_strainer:["WYE STRAINERS","Y STRAINERS","Y型过滤器布置"],
      sanitary_wye:["SANITARY WYES","排水斜三通布置"],
      pipe_elbow:["PIPE ELBOWS","弯头布置"],
      pipe_tee:["PIPE TEES","三通布置"],
      pipe_reducer:["PIPE REDUCERS","异径管布置"],
      pipe_flange:["FLANGES","PIPE FLANGES","管道法兰布置"],
      pipe_union:["UNIONS","PIPE UNIONS","活接头布置"],
      pipe_coupling:["COUPLINGS","PIPE COUPLINGS","管箍布置"],
      pipe_end_cap:["PIPE CAPS","PIPE END CAPS","管帽布置"],
      pipe_cross:["PIPE CROSSES","管道四通布置"],
    })]),qualifiedTerms:plumbingQualifiedTerms,contextualTerms:plumbingContextualTerms,
    sizeVariantFamilies:fixtureSizeVariantFamilies,nominalSizeFamilies:plumbingFittings,
    specificLayerFamilies:new Set([...plumbingFittings,"pressure_relief_valve","air_release_valve"]),layerGroups:new Map([
      ...["FIXTURE","FIXTURES","卫生器具","给排水器具"].map(layer=>[layer,plumbingFixtures] as const),
      ...["VALVE","VALVES","DCW VALVES","DOMESTIC WATER VALVES","阀门","给水阀门","生活给水阀门"].map(layer=>[layer,plumbingValves] as const),
      ...["FITTING","FITTINGS","PIPE FITTINGS","管件","给排水管件"].map(layer=>[layer,plumbingFittings] as const),
    ])},
  {field:"plumbingSymbolReview",basis:"explicit_block_name_and_architectural_fixture_layer",layer:/^(?:A|ARCH|ARCHITECTURAL|建筑) (.+)$/u,
    terms:symbolTerms(architecturalFixtureTerms),layerFamilies:new Map<string,string>(),
    specificLayerFamilies:architecturalFixtureFamilies,sizeVariantFamilies:fixtureSizeVariantFamilies,
    layerGroups:new Map(architecturalFixtureLayers.map(layer=>[layer,architecturalFixtureFamilies]))},
  {field:"structuralSymbolReview",basis:"explicit_block_name_and_structural_layer",layer:/^(?:S|STR|STRUCTURAL|结构) (.+)$/u,
    terms:structuralSymbols,layerFamilies:new Map([...structuralSymbols,...symbolTerms({
      rectangular_column:["RECTANGULAR COLUMNS","RECTANGULAR RC COLUMNS","RECTANGULAR CONCRETE COLUMNS"],
      circular_column:["CIRCULAR COLUMNS","ROUND COLUMNS","CIRCULAR CONCRETE COLUMNS","ROUND CONCRETE COLUMNS","CIRCULAR RC COLUMNS"],
      isolated_footing:["ISOLATED FOOTINGS","PAD FOOTINGS","ISOLATED SPREAD FOOTINGS","独立基础布置"],
      pile_cap:["PILE CAPS","承台","承台布置"],
      foundation_pile:["PILES","FOUNDATION PILES","BORED PILES","DRIVEN PILES","BORED CAST IN PLACE PILES","DRILLED SHAFTS","桩位","桩基布置"],
    })]),qualifiedTerms:symbolTerms({pile_cap:["承台"],foundation_pile:["PILE","桩"]}),
    layerGroups:new Map([
      ["COLUMNS",structuralColumns],
      ["柱",structuralColumns],
      ["FOUNDATIONS",structuralFoundations],
      ["基础",structuralFoundations],
    ])},
] as const;
const symbolLayers=symbolTerms({
  device:["DEVICE","DEVICES","器具"],
  symbol:["SYMBOL","SYMBOLS","图块"],
  equipment:["EQUIPMENT","设备"],
});

function readVolumeAttributes(record:Pick<ReturnType<typeof project>,"sourceSnapshotId"|"objectId">,sha:string,
  read:ReturnType<typeof readOwnedAttributes>,evidence:Record<string,unknown>[],declarations:Record<string,readonly string[]>){
  const fields:Record<string,QuantityFact>={},missingFields:string[]=[];
  for(const [field,terms] of Object.entries(declarations)){
    const origin=read.attribute(terms);
    const dimension=origin&&(field==="outerDiameter"||field==="innerDiameter"?
      readCadSourceDiameterValue(origin.value):readCadSourceLinearValue(origin.value));
    if(!origin||!dimension){missingFields.push(field);continue;}
    const index=evidence.findIndex(entry=>entry.attributeEntityId===origin.attributeEntityId);
    fields[field]={value:dimension.declaredValue,unit:dimension.canonicalUnit,basis:buildingQuantityField(field).basis,
      witness:{sourceSha256:sha,snapshotId:record.sourceSnapshotId,table:"inserts",rowId:record.objectId,
        field:`attributeEvidenceJson[${index}].value`,kind:"source_annotation"}};
  }
  return {fields,missingFields};
}

function declaredColumnVolume(record:ReturnType<typeof project>,sha:string,family:"rectangular_column"|"circular_column"){
  const source=record.sourceInstanceReview;
  const evidence=source.attributeEvidence as Record<string,unknown>[];
  const read=readOwnedAttributes(source.identity,source.attributes,evidence);
  const {attribute,hasMark}=read;
  const profile=attribute(cadColumnAttributeTerms.profile);
  if(!profile||sectionProfiles.get(foldCadSourceIdentifier(profile.value))!=="uniform")
    return {review:{status:"section_profile_unverified"}};
  const rectangular=family==="rectangular_column";
  const construction=rectangular?undefined:attribute(cadColumnAttributeTerms.construction);
  const constructionValue=construction&&sectionConstructions.get(foldCadSourceIdentifier(construction.value));
  const solid=constructionValue==="solid",hollow=constructionValue==="hollow";
  if(!rectangular&&!solid&&!hollow)return {review:{status:"section_construction_unverified",profile}};
  if(solid&&hasMark(cadColumnAttributeTerms.innerDiameter))
    return {review:{status:"conflicting_section_construction",profile,construction}};
  const basis={profile,...(construction?{construction}:{})};
  const declarations:Record<string,readonly string[]>=rectangular?{
    width:cadColumnAttributeTerms.width,sectionDepth:cadColumnAttributeTerms.sectionDepth,rise:cadColumnAttributeTerms.rise,
  }:{
    outerDiameter:solid?[...cadColumnAttributeTerms.outerDiameter,...cadColumnAttributeTerms.diameter]:cadColumnAttributeTerms.outerDiameter,
    ...(hollow?{innerDiameter:cadColumnAttributeTerms.innerDiameter}:{}),rise:cadColumnAttributeTerms.rise,
  };
  const {fields,missingFields}=readVolumeAttributes(record,sha,read,evidence,declarations);
  if(missingFields.length)return {review:{status:"declared_dimensions_unverified",...basis,missingFields}};
  const rule=rectangular?"column.rectangular_volume":solid?"column.circular_solid_volume":"column.circular_hollow_volume";
  const calculation=calculateBuildingQuantity({objectId:record.objectId,objectType:"column",sourceSha256:sha,
    scope:{...record.scope,quantityScope:`source_declared_${family}_dimensions`},fields},rule);
  return {review:{status:calculation.status,...basis},calculation};
}

function declaredFoundationVolume(record:ReturnType<typeof project>,sha:string,family:"isolated_footing"|"pile_cap"){
  const source=record.sourceInstanceReview;
  const evidence=source.attributeEvidence as Record<string,unknown>[];
  const read=readOwnedAttributes(source.identity,source.attributes,evidence);
  const terms=(field:keyof typeof cadFoundationAttributeTerms.common)=>
    [...cadFoundationAttributeTerms.common[field],...cadFoundationAttributeTerms[family][field]];
  const profile=read.attribute(terms("profile"));
  if(!profile||sectionProfiles.get(foldCadSourceIdentifier(profile.value))!=="rectangularUniformThickness")
    return {review:{status:"foundation_profile_unverified"}};
  const {fields,missingFields}=readVolumeAttributes(record,sha,read,evidence,{
    planLength:terms("planLength"),planWidth:terms("planWidth"),thickness:terms("thickness"),
  });
  if(missingFields.length)return {review:{status:"declared_dimensions_unverified",profile,missingFields}};
  const calculation=calculateBuildingQuantity({objectId:record.objectId,objectType:"foundation",sourceSha256:sha,
    scope:{...record.scope,quantityScope:`source_declared_${family}_dimensions`},fields},"foundation.rectangular_volume");
  return {review:{status:calculation.status,profile},calculation};
}

function declaredPileVolume(record:ReturnType<typeof project>,sha:string){
  const source=record.sourceInstanceReview;
  const evidence=source.attributeEvidence as Record<string,unknown>[];
  const read=readOwnedAttributes(source.identity,source.attributes,evidence);
  const terms=cadPileAttributeTerms;
  const profile=read.attribute(terms.profile);
  if(!profile||sectionProfiles.get(foldCadSourceIdentifier(profile.value))!=="uniform")
    return {review:{status:"section_profile_unverified"}};
  const shape=read.attribute(terms.shape),construction=read.attribute(terms.construction);
  const shapeValue=shape&&sectionShapes.get(foldCadSourceIdentifier(shape.value));
  if(!shapeValue)return {review:{status:"pile_section_shape_unverified",profile}};
  const square=shapeValue==="square",rectangular=shapeValue==="rectangular",circular=shapeValue==="circular";
  const constructionValue=construction&&sectionConstructions.get(foldCadSourceIdentifier(construction.value));
  const solid=constructionValue==="solid",hollow=constructionValue==="hollow";
  const basis={profile,shape,...(construction?{construction}:{})};
  if(!solid&&(!circular||!hollow))return {review:{status:"section_construction_unverified",...basis}};
  if(solid&&read.hasMark(terms.innerDiameter))return {review:{status:"conflicting_section_construction",...basis}};
  const declarations:Record<string,readonly string[]>={centerlineLength:terms.centerlineLength};
  if(circular){
    declarations.outerDiameter=solid?[...terms.outerDiameter,...terms.diameter]:terms.outerDiameter;
    if(hollow)declarations.innerDiameter=terms.innerDiameter;
  }else{
    declarations.width=terms.width;
    if(rectangular||read.hasMark(terms.sectionDepth))declarations.sectionDepth=terms.sectionDepth;
  }
  const {fields,missingFields}=readVolumeAttributes(record,sha,read,evidence,declarations);
  if(missingFields.length)return {review:{status:"declared_dimensions_unverified",...basis,missingFields}};
  if(square&&fields.sectionDepth){
    const width=normalizedBuildingLength(fields.width!.value,fields.width!.unit);
    const depth=normalizedBuildingLength(fields.sectionDepth.value,fields.sectionDepth.unit);
    if(width.n*depth.d!==depth.n*width.d)return {review:{status:"square_section_dimensions_conflict",...basis}};
  }
  const rule=rectangular?"pile.rectangular_solid_volume":square?"pile.square_solid_volume":
    hollow?"pile.circular_hollow_volume":"pile.circular_solid_volume";
  const calculation=calculateBuildingQuantity({objectId:record.objectId,objectType:"pile",sourceSha256:sha,
    scope:{...record.scope,quantityScope:"source_declared_pile_dimensions"},fields},rule);
  return {review:{status:calculation.status,...basis},calculation};
}

const openingAreaSymbol={field:"openingAreaReview",basis:"visible_opening_with_authored_rectangular_shape"} as const;
const openingLayer=/^(?:A|ARCH|ARCHITECTURAL|建筑) (.+)$/u;
const commonOpeningLayers=new Set(["OPENING","OPENINGS","DOORS WINDOWS","门窗","洞口"]);
const openingLayers:Readonly<Record<string,ReadonlySet<string>>>={door:new Set(["DOOR","DOORS","门","门洞"]),
  window:new Set(["WINDOW","WINDOWS","窗","窗洞"])};

const symbolBlockSuffix=/^(.+?)[ ._-]+(?:(MARK[ ._-]+|ID[ ._-]+|编号[ ._-]*|#[ \t]*))?([A-Z]{1,6}[-_]?[0-9]{1,6}[A-Z]?|[0-9]{1,6})$/iu;
const fixtureSizeSuffix=/^(.+?)[ ._-]+([1-9]\d{0,5}(?:[X×][1-9]\d{0,5}){0,2})$/iu;
const pipeNominalSizeSuffix=/^(.+?)[ ._-]+((?:DN|NPS)[ -]?\d{1,6}(?:\.\d{1,6})?)$/iu;
const sprinklerOrientations:Readonly<Record<SprinklerType,"pendent"|"upright"|"sidewall"|null>>={
  sprinkler_pendent:"pendent",sprinkler_upright:"upright",sprinkler_sidewall:"sidewall",
  sprinkler_concealed:null,sprinkler_concealed_pendent:"pendent",sprinkler_concealed_sidewall:"sidewall",
};
function reviewSprinklerType(blockName:string,layerName:string,hasBlockTag:boolean){
  const blockStem=hasBlockTag?symbolBlockSuffix.exec(blockName.normalize("NFKC").trim())?.[1]:undefined;
  const sourceNames=[
    {source:"block_name",rawText:blockName,name:foldCadSourceIdentifier(blockStem??blockName),types:sprinklerBlockTypes},
    {source:"layer_name",rawText:layerName,name:fireLayer.exec(foldCadSourceIdentifier(layerName))?.[1]??"",types:sprinklerLayerTypes},
  ];
  const evidence=sourceNames.flatMap(({source,rawText,name,types})=>{
    const parts=bilingualCadSourceIdentifierParts(name);
    return (parts.length?parts:[name]).flatMap(term=>{
      const type=types.get(term);
      return type?[{source,rawText,term,type}]:[];
    });
  });
  const orientations=new Set(evidence.flatMap(({type})=>{
    const orientation=sprinklerOrientations[type];
    return orientation?[orientation]:[];
  }));
  const concealed=evidence.some(({type})=>type.startsWith("sprinkler_concealed"));
  const orientation=orientations.size===1?[...orientations][0]!:null;
  const conflict=orientations.size>1||concealed&&orientation==="upright";
  const drawingFamily=conflict?"sprinkler_head":concealed?
    orientation==="pendent"?"sprinkler_concealed_pendent":orientation==="sidewall"?"sprinkler_concealed_sidewall":"sprinkler_concealed":
    orientation?`sprinkler_${orientation}`:"sprinkler_head";
  return {status:conflict?"conflicting_declarations":evidence.length?"declared":"type_unspecified",
    drawingFamily,orientation:conflict?null:orientation,concealment:concealed?"concealed":null,evidence};
}

function placedSymbolFamilies(rawName:string,sourceLayer:string){
  const normalized=rawName.normalize("NFKC").trim(),name=foldCadSourceIdentifier(rawName);
  const numbered=symbolBlockSuffix.exec(normalized),sized=fixtureSizeSuffix.exec(normalized);
  const nominal=pipeNominalSizeSuffix.exec(normalized);
  const stem=numbered?foldCadSourceIdentifier(numbered[1]!):undefined;
  const tag=numbered?.[3]?.toUpperCase();
  const bareNumber=!!tag&&!numbered?.[2]&&/^\d+$/u.test(tag);
  const eligibleTag=!!tag&&(!!numbered?.[2]||/[-_]/u.test(tag));
  const layerName=foldCadSourceIdentifier(sourceLayer);
  return symbolDisciplines.flatMap(discipline=>{
    const layer=discipline.layer.exec(layerName)?.[1];
    if(!layer)return [];
    const layerFamily=readCadSourceIdentifierConcept(discipline.layerFamilies,layer);
    const exact=readCadSourceIdentifierConcept(discipline.terms,name);
    const sizedFamily=sized&&readCadSourceIdentifierConcept(discipline.terms,foldCadSourceIdentifier(sized[1]!));
    const fixtureVariant=sizedFamily&&"sizeVariantFamilies" in discipline&&discipline.sizeVariantFamilies.has(sizedFamily)?sizedFamily:undefined;
    const nominalFamily=nominal&&"nominalSizeFamilies" in discipline?readCadSourceIdentifierConcept(discipline.terms,foldCadSourceIdentifier(nominal[1]!)):undefined;
    const nominalFitting=nominalFamily&&"nominalSizeFamilies" in discipline&&discipline.nominalSizeFamilies.has(nominalFamily)?nominalFamily:undefined;
    const nominalVariant=nominalFitting&&isCadPipeNominalBlockVariant(nominal![2]!.toUpperCase())?nominalFitting:undefined;
    const variantFamily=!exact?(nominalVariant??fixtureVariant):undefined;
    const numberedFamily=!exact&&!variantFamily&&!nominalFitting&&stem?readCadSourceIdentifierConcept(discipline.terms,stem):undefined;
    const family=exact??variantFamily??numberedFamily;
    const genericLayer=readCadSourceIdentifierConcept(symbolLayers,layer)!==undefined&&
      !("specificLayerFamilies" in discipline&&family&&discipline.specificLayerFamilies.has(family));
    const layerGroup="layerGroups" in discipline?readCadSourceIdentifierConcept<ReadonlySet<string>>(discipline.layerGroups,layer):undefined;
    if(family&&(layerFamily===family||genericLayer||layerGroup?.has(family))&&
      (!numberedFamily||eligibleTag||bareNumber&&family==="vav_box"&&layerFamily===family))
      return [{family,discipline,...(numberedFamily&&tag?{sourceBlockTag:tag}:{}),
        ...(variantFamily?{sourceBlockVariant:(nominalVariant?nominal!:sized!)[2]!.toUpperCase()}:{})}];
    if(!("qualifiedTerms" in discipline))return [];
    const qualifiedKind=(term:string)=>readCadSourceIdentifierConcept(discipline.qualifiedTerms,term)??
      (layerFamily&&"contextualTerms" in discipline&&discipline.contextualTerms.get(term)?.has(layerFamily)?layerFamily:undefined);
    const qualified=qualifiedKind(name);
    const qualifiedStem=!qualified&&stem?qualifiedKind(stem):undefined;
    const numberedQualified=qualifiedStem&&(eligibleTag||bareNumber&&"numericTagFamilies" in discipline&&
      discipline.numericTagFamilies.has(qualifiedStem))?qualifiedStem:undefined;
    const qualifiedFamily=qualified??numberedQualified;
    const qualifiedLayerGroup="qualifiedLayerGroups" in discipline?readCadSourceIdentifierConcept(discipline.qualifiedLayerGroups,layer):undefined;
    return qualifiedFamily&&(qualifiedFamily===layerFamily||qualifiedLayerGroup?.has(qualifiedFamily))?
      [{family:qualifiedFamily,discipline,...(numberedQualified&&tag?{sourceBlockTag:tag}:{})}]:[];
  });
}

async function reviewPlacedSymbols(records:ReturnType<typeof project>[],sha:string,query:(query:BuildingInsertNativeQuery)=>Promise<ReadPage>,
  openingAreas:ReadonlyMap<string,OpeningAreaBasis>){
  const candidates=records.flatMap<{record:ReturnType<typeof project>;family:string;
    discipline:Pick<(typeof symbolDisciplines)[number],"field"|"basis">|typeof openingAreaSymbol;authoredBlockName?:string;
    sourceBlockTag?:string;sourceBlockVariant?:string;
    member?:NonNullable<ReturnType<typeof referencedDefinition>>;effectiveLayer:string}>(record=>{
    const source=record.sourceInstanceReview;
    if(record.scope.containerName!=="Model")return [];
    const geometry=object(parsed(source.sourceGeometryJson));
    const placements=Number(record.rawMeasurement.declaredArrayCount);
    if(!Number.isSafeInteger(placements))return [];
    if(placements>1){
      if(Number(source.rawTransform.rowCount)>1&&geometry.rowSpacing===0||
        Number(source.rawTransform.columnCount)>1&&geometry.columnSpacing===0)return [];
    }
    const layerName=foldCadSourceIdentifier(record.sourceLayer);
    const opening=source.declaredOpeningAttributes,openingLayerName=openingLayer.exec(layerName)?.[1];
    if(placements===1&&opening&&openingLayerName&&openingAreas.has(record.objectId)&&
      (commonOpeningLayers.has(openingLayerName)||openingLayers[opening.family]?.has(openingLayerName)))
      return [{record,family:opening.family,discipline:openingAreaSymbol,effectiveLayer:record.sourceLayer}];
    const alias=source.nameStatus==="anonymous_unresolved"?
      readCadSourceBlockAlias(geometry,sha,source.sourceName):undefined;
    const rawName=alias?.name??source.sourceName,name=foldCadSourceIdentifier(rawName);
    const authored=alias?{authoredBlockName:alias.name}:{};
    const direct=placedSymbolFamilies(rawName,record.sourceLayer);
    const member=referencedDefinition(geometry,source.identity,source.sourceName,sha);
    const effectiveLayer=member&&member.layer!=="0"?member.layer:record.sourceLayer;
    const nested=member?placedSymbolFamilies(member.blockName,effectiveLayer):[];
    if(direct.length){
      if(nested.length&&direct.some(match=>!nested.some(child=>child.discipline.field===match.discipline.field&&
        (child.family===match.family||match.discipline.field==="electricalSymbolReview"&&
          (genericElectricalProtectionFamilies.get(match.family)?.has(child.family)||
            genericElectricalProtectionFamilies.get(child.family)?.has(match.family))))))return [];
      return direct.map(match=>({...match,record,effectiveLayer:record.sourceLayer,...authored}));
    }
    const normalizedName=rawName.normalize("NFKC").trim();
    const taggedStem=symbolBlockSuffix.exec(normalizedName)?.[1];
    const nominalStem=pipeNominalSizeSuffix.exec(normalizedName)?.[1];
    const directNames=[name,...[taggedStem,nominalStem].flatMap(stem=>stem?[foldCadSourceIdentifier(stem)]:[])];
    if(opening||directNames.some(key=>[key,...bilingualCadSourceIdentifierParts(key)].some(term=>
      electricalProtectionShortNames.has(term)||symbolDisciplines.some(discipline=>discipline.terms.has(term)))))return [];
    if(!member)return [];
    return nested.map(match=>({...match,record,member,effectiveLayer}));
  });
  const reviews=new Map<string,{field:(typeof symbolDisciplines)[number]["field"]|typeof openingAreaSymbol.field;family:string;evidence:object;nested:boolean;
    sprinklerTypeReview?:ReturnType<typeof reviewSprinklerType>}>();
  const layerNames=[...new Set(candidates.flatMap(({record,effectiveLayer})=>[record.sourceLayer,effectiveLayer]))];
  const visibleLayers=await readVisibleSourceLayers(layerNames,sha,query);
  for(const nested of [false,true]){
    const active=candidates.filter(({record,member,effectiveLayer})=>Boolean(member)===nested&&
      visibleLayers.has(record.sourceLayer)&&visibleLayers.has(effectiveLayer));
    const key=nested?"sourceInstanceEntityId":"entityId";
    const quantityScope=nested?"nested_insert_instance":"placed_entity";
    for(let start=0;start<active.length;start+=16){
      const selected=active.slice(start,start+16),ids=selected.map(({record})=>record.objectId);
      const page=await query({table:"quantity_primitives",offset:0,limit:ids.length,
        filters:{[key]:ids,containerName:"Model",containerType:"layout",entityType:"INSERT",quantityKind:"count",quantityScope},
        fieldNames:["drawingId","entityId","sourceInstanceEntityId","definitionName","handle","layer","containerName","containerType","entityType","quantityId","quantityKind","quantityScope",
          "sourceValue","normalizedValue","normalizedUnit","calculation","evidenceJson"]});
      const byId=new Map(page.rows.map(row=>[row[key],row]));
      if(page.page.nextOffset!==null||byId.size!==page.rows.length||
        page.rows.some(row=>!ids.includes(row[key]!)))return invalid("unexpected equipment symbol count source rows");
      for(const {record,family,discipline,authoredBlockName,sourceBlockTag,sourceBlockVariant,member,effectiveLayer} of selected){
        const row=byId.get(record.objectId);
        if(!row)continue;
        if(row.drawingId!==record.sourceInstanceReview.identity.drawingId||row.handle!==(member?.handle??record.sourceHandles[0])||row.layer!==effectiveLayer||
          row.containerName!=="Model"||row.containerType!=="layout"||row.entityType!=="INSERT"||
          row.quantityKind!=="count"||row.quantityScope!==quantityScope||row.normalizedUnit!=="count"||!row.quantityId)
          return invalid("equipment symbol count row does not match the INSERT");
        const evidence=object(parsed(row.evidenceJson));
        if(member){
          if(typeof evidence.geometryJson!=="string")continue;
          const geometry=object(parsed(evidence.geometryJson));
          // The native walker uses zero for an immediate member of the root block.
          if(row.definitionName!==member.blockName||evidence.sourceInstanceEntityId!==record.objectId||
            evidence.definitionEntityId!==member.entityId||evidence.definitionHandle!==member.handle||evidence.definitionLayer!==member.layer||
            evidence.definitionContainerType!=="block"||evidence.definitionContainerName!==member.containerName||evidence.definitionEntityType!=="INSERT"||
            evidence.nestingDepth!==0||evidence.resolvedLayer!==effectiveLayer||row.calculation!=="nested_insert_instance_count"||
            geometry.type!=="INSERT"||geometry.name!==member.blockName||geometry.rowCount!==1||geometry.columnCount!==1)continue;
        }
        const visible=nativePrimitiveVisibility(row,sha,evidence);
        const placementCount=record.rawMeasurement.declaredArrayCount,placements=Number(placementCount);
        if(visible?.status!=="source_visible"||visible.arrayMultiplicity!==placementCount||visible.visibleSourcePrimitiveContributions!=="1"||
          Number(visible.sourceVisible?.normalizedValue)!==placements||Number(visible.sourceVisible?.sourceValue)!==placements||
          !member&&placements>1&&row.calculation!=="insert_array_item_count")continue;
        const sprinklerTypeReview=family==="sprinkler_head"?reviewSprinklerType(
          member?.blockName??authoredBlockName??record.sourceInstanceReview.sourceName,effectiveLayer,Boolean(sourceBlockTag)):undefined;
        reviews.set(record.objectId,{field:discipline.field,family,nested,sprinklerTypeReview,evidence:{family,sourceSymbolCount:placementCount,basis:discipline.basis,
          ...(placements>1?{sourceCountBasis:"verified_array_placements"}:{}),
          ...(authoredBlockName?{authoredBlockName}:{}),
          ...(sourceBlockTag?{sourceBlockTag}:{}),
          ...(sourceBlockVariant?{sourceBlockVariant}:{}),
          ...(member?{nestedSource:{memberEntityId:member.entityId,memberHandle:member.handle,effectiveLayer,
            rootLayerSnapshotId:visibleLayers.get(record.sourceLayer)!}}:{}),
          sourceTable:"quantity_primitives",sourceRowId:row.quantityId,sourceSnapshotId:page.page.snapshotId,
          layerSnapshotId:visibleLayers.get(effectiveLayer)!,
          physicalObjectIdentityConfirmed:false,quantityEligible:false}});
      }
    }
  }
  return records.map(record=>{
    const review=reviews.get(record.objectId);
    if(!review)return record;
    if(review.field===openingAreaSymbol.field){
      const {fields,shape}=openingAreas.get(record.objectId)!;
      const calculation=calculateBuildingQuantity({objectId:record.objectId,objectType:"opening",sourceSha256:sha,
        scope:{...record.scope,quantityScope:"source_declared_rectangular_opening"},fields},"opening.rectangular_area");
      const sourceInstanceReview={...record.sourceInstanceReview,openingAreaReview:{...review.evidence,shape,status:calculation.status,
        hostWallOwnershipConfirmed:false}};
      if(Buffer.byteLength(JSON.stringify(sourceInstanceReview))>32768)return record;
      return {...record,sourceInstanceReview,calculations:[calculation],calculationStatus:calculation.status};
    }
    const singleton=!review.nested&&record.rawMeasurement.declaredArrayCount==="1";
    const column=singleton&&(review.family==="rectangular_column"||review.family==="circular_column")?declaredColumnVolume(record,sha,review.family):undefined;
    const foundation=singleton&&(review.family==="isolated_footing"||review.family==="pile_cap")?declaredFoundationVolume(record,sha,review.family):undefined;
    const pile=singleton&&review.family==="foundation_pile"?declaredPileVolume(record,sha):undefined;
    const volume=column??foundation??pile;
    const symbolReview={...review.evidence,
      ...(column?{columnVolumeReview:column.review}:{}),...(foundation?{foundationVolumeReview:foundation.review}:{}),
      ...(pile?{pileVolumeReview:pile.review}:{})};
    const sourceInstanceReview={...record.sourceInstanceReview,[review.field]:symbolReview};
    if(Buffer.byteLength(JSON.stringify(sourceInstanceReview))>32768)return record;
    if(review.sprinklerTypeReview){
      const typedReview={...sourceInstanceReview,[review.field]:{...symbolReview,sprinklerTypeReview:review.sprinklerTypeReview}};
      if(Buffer.byteLength(JSON.stringify(typedReview))<=32768)return {...record,sourceInstanceReview:typedReview};
    }
    return {...record,sourceInstanceReview,...(volume?.calculation?{calculations:[volume.calculation],
      calculationStatus:volume.calculation.status,unresolvedReason:volume.calculation.status==="calculated"?"physical_object_identity_not_confirmed":
        pile?"pile_volume_requires_review":foundation?"foundation_volume_requires_review":"column_volume_requires_review"}:{})};
  });
}

const scheduledEquipmentFamilies=new Set([...powerEquipmentFamilies,...hvacEquipment,...Object.keys(cadPlumbingEquipmentTerms),...firePumpFamilies,
  "distribution_panel","fire_alarm_control_panel","water_meter"]);
const equipmentMarkTerms=["EQUIPMENT TAG","EQUIPMENT ID","EQUIPMENT NUMBER","EQUIPMENT NO","UNIT TAG","TAG","设备编号","设备位号"];
const equipmentModelTerms=["MODEL","MODEL NO","MODEL NUMBER","EQUIPMENT MODEL","MANUFACTURER MODEL","型号","设备型号"];

async function reviewEquipmentSchedules(records:Awaited<ReturnType<typeof reviewPlacedSymbols>>,sha:string,loadSchedules:LoadModelSchedules){
  const tagged=records.flatMap(record=>{
    if(record.scope.containerName!=="Model"||record.rawMeasurement.declaredArrayCount!=="1")return [];
    const review=record.sourceInstanceReview;
    const verified=symbolDisciplines.flatMap(({field,basis})=>{
      const evidence=(review as Record<string,unknown>)[field];
      if(!evidence)return [];
      const value=object(evidence);
      return value.basis===basis&&typeof value.family==="string"&&scheduledEquipmentFamilies.has(value.family)&&!value.nestedSource?
        [{field,family:value.family}]:[];
    })[0];
    if(!verified)return [];
    const reader=readOwnedAttributes(review.identity,review.attributes,review.attributeEvidence as Record<string,unknown>[]);
    const tag=reader.attribute(equipmentMarkTerms);
    const mark=tag&&readCadEquipmentScheduleMark(tag.value);
    if(!tag||!mark)return [];
    const model=reader.attribute(equipmentModelTerms);
    const fireSchedule=firePumpFamilies.has(verified.family)?"firePumpEquipment":
      verified.family==="fire_alarm_control_panel"?"fireAlarmEquipment":undefined;
    return [{record,tag,mark,discipline:verified.field,fireSchedule,model,modelUnresolved:!model&&reader.hasMark(equipmentModelTerms)}];
  });
  if(!tagged.length)return records;
  const schedules=await loadSchedules(),marked=new Map(tagged.map(entry=>[entry.record.objectId,entry]));
  const visibleEquipmentTables=schedules.tables.filter(table=>table.schedule.family==="equipment");
  return records.map(record=>{
    const target=marked.get(record.objectId);
    if(!target)return record;
    const rows=visibleEquipmentTables.flatMap(({schedule,entityId,handle,layer,layerSnapshotId,columnCount,containerName})=>{
      if(schedule.equipmentDiscipline&&schedule.equipmentDiscipline!==target.discipline&&schedule.equipmentDiscipline!==target.fireSchedule)return [];
      return schedule.rows.filter(entry=>entry.fields.mark?.declaredValue.toUpperCase()===target.mark&&
        cadScheduleRowAppliesToLayout(schedule,entry,containerName,"Model")).map(({row,fields})=>({
        entityId,handle,layer,layerSnapshotId,row,title:schedule.title,columnCount,mark:fields.mark!,sourceLayout:containerName,
        ...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),
        ...(fields.model?{model:fields.model}:{}),...(fields.count?{declaredCount:fields.count}:{}),
      }));
    });
    if(schedules.complete&&!rows.length)return record;
    const modelValues=new Set(rows.flatMap(row=>row.model?[row.model.declaredValue]:[]));
    if(target.model)modelValues.add(target.model.value);
    const countValues=new Set(rows.flatMap(row=>row.declaredCount?[row.declaredCount.declaredValue]:[]));
    const status=!schedules.complete?"search_incomplete":modelValues.size>1||countValues.size>1?"conflicting_declarations":
      target.modelUnresolved||rows.some(row=>!row.model)?"incomplete_declarations":"matched_schedule_candidates";
    const equipmentScheduleReview={
      schemaVersion:"cad-equipment-mark-schedule-review.v1",sourceSha256:sha,sourceEntitySnapshotId:schedules.snapshotId,
      mark:target.mark,markSource:target.tag,...(target.model?{modelSource:target.model}:{}),status,
      rows:rows.slice(0,6),matchCount:rows.length,associationBasis:rows.some(row=>row.sourceLayout!=="Model")?
        "explicit_target_layout_and_owned_equipment_mark":"same_layout_and_owned_equipment_mark",
      physicalEquipmentIdentityConfirmed:false,scheduleCountIncludedInDrawingQuantity:false,quantityEligible:false,
    };
    const sourceInstanceReview={...record.sourceInstanceReview,equipmentScheduleReview};
    return Buffer.byteLength(JSON.stringify(sourceInstanceReview))<=32768?{...record,sourceInstanceReview}:record;
  });
}

async function reviewFoundationSchedules(records:Awaited<ReturnType<typeof reviewPlacedSymbols>>,sha:string,loadSchedules:LoadModelSchedules){
  const tagged=new Map(records.flatMap(record=>{
    const source=record.sourceInstanceReview;
    const structural=(source as Record<string,unknown>).structuralSymbolReview;
    if(!structural||record.scope.containerName!=="Model"||record.rawMeasurement.declaredArrayCount!=="1")return [];
    const verified=object(structural);
    const family=verified.family;
    if(verified.nestedSource||(family!=="isolated_footing"&&family!=="pile_cap"))return [];
    const evidence=source.attributeEvidence as Record<string,unknown>[];
    const reader=readOwnedAttributes(source.identity,source.attributes,evidence);
    const terms=(field:keyof typeof cadFoundationAttributeTerms.common)=>
      [...cadFoundationAttributeTerms.common[field],...cadFoundationAttributeTerms[family][field]];
    const markSource=reader.attribute(terms("mark"));
    if(!markSource||!/^[A-Z]{1,8}-?\d{1,6}[A-Z]?$/iu.test(markSource.value.trim()))return [];
    return [[record.objectId,{family,verified,markSource,mark:markSource.value.trim().toUpperCase(),evidence,reader,terms}]] as const;
  }));
  if(!tagged.size)return records;
  const schedules=await loadSchedules();
  if(!schedules.complete)return records;
  const foundationTables=schedules.tables.filter(table=>["isolated_footing","pile_cap","foundation_mix"].includes(table.schedule.family));
  return records.map(record=>{
    const target=tagged.get(record.objectId);
    if(!target)return record;
    const rows=foundationTables.flatMap(({schedule,entityId,handle,layer,layerSnapshotId,columnCount,containerName})=>{
      const mixed=schedule.family==="foundation_mix";
      if(!mixed&&schedule.family!==target.family)return [];
      return schedule.rows.filter(entry=>entry.fields.mark?.declaredValue.toUpperCase()===target.mark&&
        (!mixed||entry.foundationFamily?.family==null||entry.foundationFamily.family===target.family)&&
        cadScheduleRowAppliesToLayout(schedule,entry,containerName,"Model")).map(({row,fields,foundationFamily})=>({
        entityId,handle,layer,layerSnapshotId,row,title:schedule.title,columnCount,sourceLayout:containerName,mark:fields.mark!,
        ...(mixed?{foundationFamily:foundationFamily??null}:{}),
        ...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),
        ...(fields.profile?{profile:fields.profile}:{}),
        dimensions:Object.fromEntries(foundationScheduleDimensions.flatMap(field=>{
          const cell=fields[field];
          const header=cell&&schedule.columns.find(column=>column.column===cell.column);
          return cell?.canonicalUnit&&header?[[field,{...cell,rawHeading:header.rawHeading,
            cellIndex:(row-1)*columnCount+cell.column-1}]]:[];
        })),
      }));
    });
    if(!rows.length)return record;
    const candidate=rows.length===1?rows[0]:undefined;
    const profile=target.reader.attribute(target.terms("profile"));
    const profileMatches=(value:string)=>sectionProfiles.get(foldCadSourceIdentifier(value))==="rectangularUniformThickness";
    const declared=Object.fromEntries(foundationScheduleDimensions.map(field=>[field,target.terms(field)]));
    const owned=readVolumeAttributes(record,sha,target.reader,target.evidence,declared).fields;
    const conflicts=foundationScheduleDimensions.filter(field=>{
      const fact=owned[field],cell=candidate?.dimensions[field];
      if(!target.reader.hasMark(target.terms(field)))return false;
      if(!fact)return true;
      if(!cell?.canonicalUnit)return false;
      const fromInsert=normalizedBuildingLength(fact.value,fact.unit),fromTable=normalizedBuildingLength(cell.declaredValue,cell.canonicalUnit);
      return fromInsert.n*fromTable.d!==fromTable.n*fromInsert.d;
    });
    const profileConflict=target.reader.hasMark(target.terms("profile"))&&(!profile||!profileMatches(profile.value));
    const status=!candidate?"ambiguous_schedule_rows":conflicts.length||profileConflict?"conflicting_declarations":
      candidate.foundationFamily!==undefined&&candidate.foundationFamily?.family!==target.family?"incomplete_declarations":
      !candidate.profile||!profileMatches(candidate.profile.declaredValue)||
      foundationScheduleDimensions.some(field=>!candidate.dimensions[field]?.canonicalUnit)?"incomplete_declarations":"matched_schedule_row";
    const scheduleReview={schemaVersion:"cad-foundation-mark-schedule-review.v1",sourceSha256:sha,
      sourceEntitySnapshotId:schedules.snapshotId,family:target.family,mark:target.mark,markSource:target.markSource,status,
      matchCount:rows.length,rows:rows.slice(0,4),conflictingFields:[...conflicts,...(profileConflict?["profile"]:[])],quantityEligible:false};
    const fields:Record<string,QuantityFact>={};
    if(candidate&&status==="matched_schedule_row"){
      for(const field of foundationScheduleDimensions){
        const cell=candidate.dimensions[field]!;
        fields[field]={value:cell.declaredValue,unit:cell.canonicalUnit!,basis:buildingQuantityField(field).basis,
          witness:{sourceSha256:sha,snapshotId:schedules.snapshotId,table:"entities",rowId:candidate.entityId,
            field:`sourceTableLiteralCells.cells[${cell.cellIndex}]`,kind:"source_annotation"}};
      }
    }
    const calculation=status==="matched_schedule_row"?calculateBuildingQuantity({objectId:record.objectId,objectType:"foundation",
      sourceSha256:sha,scope:{...record.scope,quantityScope:`source_declared_${target.family}_dimensions`},fields},
      "foundation.rectangular_volume"):undefined;
    const sourceInstanceReview={...record.sourceInstanceReview,structuralSymbolReview:{...target.verified,
      foundationVolumeReview:{status:calculation?.status??"needs_review",scheduleReview}}};
    if(Buffer.byteLength(JSON.stringify(sourceInstanceReview))>32768)return record;
    return {...record,sourceInstanceReview,calculations:calculation?[calculation]:[],calculationStatus:calculation?.status??"needs_review",
      unresolvedReason:calculation?.status==="calculated"?"physical_object_identity_not_confirmed":"foundation_volume_requires_review"};
  });
}

const buswayRunMarkTerms=["BUSWAY MARK","BUSWAY ID","BUSWAY RUN MARK","BUSWAY RUN ID","BUSBAR TRUNKING MARK",
  "母线槽编号","母线干线编号","所属母线槽编号","母線槽編號","所屬母線槽編號"];

async function reviewBuswayAccessoryRuns(records:Awaited<ReturnType<typeof reviewEquipmentSchedules>>,sha:string,
  query:(query:BuildingInsertNativeQuery)=>Promise<ReadPage>){
  const accessories=new Map(records.flatMap(record=>{
    const source=record.sourceInstanceReview;
    const raw=(source as Record<string,unknown>).electricalSymbolReview;
    if(!raw||record.scope.containerName!=="Model")return [];
    const symbol=object(raw);
    if(typeof symbol.family!=="string"||!buswayAccessoryFamilies.has(symbol.family))return [];
    const reader=readOwnedAttributes(source.identity,source.attributes,source.attributeEvidence as Record<string,unknown>[]);
    const attribute=reader.attribute(buswayRunMarkTerms);
    const mark=attribute?.value.trim().toUpperCase();
    const verified=mark&&/^[A-Z]{1,6}-?[0-9]{1,6}[A-Z]?$/u.test(mark)&&!symbol.nestedSource?{mark,markSource:attribute!}:undefined;
    return [[record.objectId,{family:symbol.family,verified,hasMark:reader.hasMark(buswayRunMarkTerms)}]] as const;
  }));
  if(!accessories.size)return records;
  let inventory:Awaited<ReturnType<typeof readBuswayRunInventory>>|undefined;
  if([...accessories.values()].some(entry=>entry.verified)){
    try{inventory=await readBuswayRunInventory(sha,query);}
    catch(error){if(!(error instanceof CenterlineReviewBudgetError))throw error;}
  }
  return records.map(record=>{
    const accessory=accessories.get(record.objectId);
    if(!accessory)return record;
    const verified=accessory.verified;
    const matches=verified?[...(inventory?.runs.get(verified.mark)?.values()??[])]:[];
    const [run]=matches;
    const status=!verified?accessory.hasMark?"run_mark_unverified":"run_mark_missing":!inventory?"run_search_incomplete":
      matches.length>1?"ambiguous_run_mark":!run?"run_not_found":
      run.sourceEntityCount!==run.segments.length||run.segments.some(segment=>segment.geometryStatus!=="measured")?
        "run_geometry_unverified":"matched_run";
    const buswayRunReview={schemaVersion:"cad-busway-accessory-run-review.v1",sourceSha256:sha,family:accessory.family,status,
      associationBasis:"owned_run_mark_matches_same_layout_centerline_mark",...(verified?verified:{}),
      ...(verified&&inventory?{sourceLayerSnapshotId:inventory.layerSnapshotId}:{}),
      matchCount:matches.length,runs:matches.slice(0,4).map(run=>({sourceLayer:run.sourceLayer,sourceEntityCount:run.sourceEntityCount,
        segmentCount:run.segments.length,segments:run.segments.slice(0,8)})),
      physicalRouteAssociationConfirmed:false,quantityEligible:false};
    const sourceInstanceReview={...record.sourceInstanceReview,buswayRunReview};
    return Buffer.byteLength(JSON.stringify(sourceInstanceReview))<=32768?{...record,sourceInstanceReview}:record;
  });
}

/** Identity-filtered source rows are joined in native-supported groups of 16. */
export async function queryBuildingInsertReferences(input:{sourceSha256:string;offset:number;limit:number;filters:Record<string,string|string[]>;
  sourceHandles?:readonly string[];query:(query:BuildingInsertNativeQuery)=>Promise<ReadPage>}){
  const{sourceSha256:sha,offset,limit,query}=input;
  if(!/^[a-f0-9]{64}$/u.test(sha)||!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isSafeInteger(offset)||offset<0)return invalid("invalid bounded source window");
  const filters:Record<string,string|string[]>={entityType:"INSERT",containerType:"layout"};
  for(const[key,value]of Object.entries(input.filters)){
    if(!["entityType","containerType","containerName","layer","handle"].includes(key)||typeof value!=="string"||!value||value.length>256
      ||key==="entityType"&&value!=="INSERT"||key==="containerType"&&value!=="layout")return invalid("unsupported top-level INSERT selection");
    filters[key]=value;
  }
  if(input.sourceHandles){
    const handles=input.sourceHandles;
    if(filters.handle||handles.length<1||handles.length>20||new Set(handles).size!==handles.length||
      handles.some(handle=>!/^[A-F0-9]{1,16}$/u.test(handle)))return invalid("invalid exact INSERT source handle selection");
    filters.handle=[...handles];
  }
  const globalQuery:BuildingInsertNativeQuery={table:"inserts",offset:0,limit:1,fieldNames:globalFields},unitQuery:BuildingInsertNativeQuery={table:"drawings",offset:0,limit:1,fieldNames:unitFields};
  const global=await query(globalQuery),metadata=await query(unitQuery);
  if(metadata.page.totalRows!==1||metadata.rows.length!==1)return invalid("source unit metadata is missing or duplicated");
  const unitEvidence=units(metadata.rows[0]!,sha,metadata.page.snapshotId);
  for(const row of global.rows)identity(row,sha);
  const first=await query({table:"entities",offset:0,limit:offset?1:limit,filters,fieldNames:entityFields});
  if(offset>first.page.totalRows)return invalid("source offset exceeds total");
  const page=offset?await query({table:"entities",offset,limit,filters,fieldNames:entityFields,expectedSnapshotId:first.page.snapshotId}):first;
  if(page.page.snapshotId!==first.page.snapshotId||page.page.totalRows!==first.page.totalRows)return invalid("filtered entities snapshot changed");
  if(global.page.totalRows<first.page.totalRows)return invalid("native INSERT table omits top-level references");
  const sourceSnapshots={entitiesSnapshotId:first.page.snapshotId,insertsSnapshotId:global.page.snapshotId,unitSnapshotId:metadata.page.snapshotId};
  const seen=new Set<string>();
  for(const row of page.rows){identity(row,sha);if(row.containerType!=="layout"||row.entityType!=="INSERT"||seen.has(row.entityId!))return invalid("duplicate or non-layout INSERT entity");seen.add(row.entityId!);}
  const joined=new Map<string,Record<string,string>>(),joinSnapshots:string[]=[];
  for(let index=0;index<page.rows.length;index+=16){
    const ids=page.rows.slice(index,index+16).map(row=>row.entityId!),idSet=new Set(ids);
    const selected=await query({table:"inserts",offset:0,limit:ids.length,filters:{entityId:ids},fieldNames:insertFields});
    if(selected.page.totalRows!==ids.length||selected.rows.length!==ids.length||selected.page.nextOffset!==null)return invalid("INSERT join is missing, duplicated or truncated");
    for(const row of selected.rows){identity(row,sha);if(!idSet.has(row.entityId!)||joined.has(row.entityId!))return invalid("duplicate or mixed INSERT join");joined.set(row.entityId!,row);}
    joinSnapshots.push(selected.page.snapshotId);
  }
  const projected=page.rows.map(row=>{const insert=joined.get(row.entityId!);if(!insert)return invalid("missing source INSERT join");return project(row,insert,sha,sourceSnapshots,unitEvidence);});
  let scheduleInventory:ReturnType<LoadModelSchedules>|undefined;
  const loadSchedules=()=>scheduleInventory??=readModelSourceSchedules(sha,query);
  const opening=await reviewOpeningNotes(projected,sha,query,loadSchedules);
  const placed=await reviewPlacedSymbols(opening.records,sha,query,opening.areaBases);
  const foundations=await reviewFoundationSchedules(placed,sha,loadSchedules);
  const equipment=await reviewEquipmentSchedules(foundations,sha,loadSchedules);
  const records=await reviewBuswayAccessoryRuns(equipment,sha,query);
  const finalGlobal=await query({...globalQuery,expectedSnapshotId:global.page.snapshotId}),finalMetadata=await query({...unitQuery,expectedSnapshotId:metadata.page.snapshotId});
  const finalEntities=await query({table:"entities",offset:0,limit:1,filters,fieldNames:entityFields,expectedSnapshotId:first.page.snapshotId});
  const unchanged=(before:ReadPage,after:ReadPage)=>before.page.snapshotId===after.page.snapshotId&&before.page.totalRows===after.page.totalRows&&JSON.stringify(before.rows.slice(0,1))===JSON.stringify(after.rows);
  if(!unchanged(global,finalGlobal)||!unchanged(metadata,finalMetadata)||!unchanged(first,finalEntities))return invalid("source snapshot changed during INSERT projection");
  return{records,page:page.page,snapshotBinding:{schemaVersion:"cad-source-insert-reference-page.v1",...sourceSnapshots,entityTotalRows:first.page.totalRows,insertTotalRows:global.page.totalRows,unitEvidence},
    coverage:{schemaVersion:"cad-source-insert-reference-page.v1",scope:"selected_native_page",containerPolicy:"top_level_layout_only",...sourceSnapshots,
      entityTotalRows:first.page.totalRows,insertTotalRows:global.page.totalRows,selectedRows:records.length,joinSnapshotIds:joinSnapshots,
      rowMeaning:"one_top_level_source_insert_reference",sourceReferenceCountMeaning:"native_source_reference_not_physical_objects",declaredArraysExpanded:false,
      nestedDefinitionsExpanded:false,physicalObjectIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false}};
}
