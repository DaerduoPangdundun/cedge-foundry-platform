import {createHash} from "node:crypto";
import {buildingQuantityCatalog,buildingQuantityField,buildingQuantityObjectType,buildingQuantityRequiredFields} from "./building_quantity_catalog.js";
import {calculateBuildingQuantity,type BuildingQuantityObject,type QuantityFact} from "./building_quantity_engine.js";
import {nativeSpecificationScope,reviewBuildingQuantityIntervals} from "./building_quantity_intervals.js";
import {reviewBuildingQuantityNetworks} from "./building_quantity_networks.js";
import {reviewBuildingQuantityArea} from "./building_quantity_areas.js";
import {projectBuildingSourceFrame,reviewBuildingQuantityScope} from "./building_quantity_scopes.js";
import {projectBuildingWall,readBuildingWallUnits,reviewWallStationPage,type BuildingWallUnits} from "./building_quantity_walls.js";
import {buildingQuantityAnnotationReview} from "./building_quantity_annotation_review.js";
import {queryBuildingInsertReferences} from "./building_quantity_inserts.js";
import {projectBuildingOpening} from "./building_quantity_openings.js";
import {queryBuildingServiceRoutes} from "./building_quantity_service_routes.js";
import {readDeclaredBoundaryVolumes} from "./building_quantity_slab_declarations.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import {projectBuildingSpecificationPage} from "./building_quantity_annotations.js";
import {validateBuildingQuantityFilters} from "./building_quantity_filters.js";
import {readPrimitiveUnitBinding,nestedPrimitiveUnitSource,assertPrimitiveLengthNormalization,type PrimitiveUnitBinding} from "./building_quantity_primitive_units.js";

import {buildingAreaAssemblyReview,areaAssemblyReviewFingerprint} from "./building_quantity_area_coverage.js";
import {projectNativeWallInventoryWitness} from "../cad_quantity_coverage_projection.js";

type Row=Record<string,string>;
export type BuildingQuantitySourceTable="spec_segments"|"spaces"|"quantity_primitives"|"spec_networks"|"source_frames"|"walls"|"inserts"|"openings"|"annotation_specs";
export type NativeQuantityPage={cadNativeMetadata?:unknown;fields:Array<{name:string}>;rows:string[][];page?:{offset:number;returnedRows:number;totalRows:number;nextOffset:number|null;snapshotId:string;sourceSha256?:string};sourceSha256?:string;ok?:boolean};
type Query={table:BuildingQuantitySourceTable|"drawings"|"entities"|"texts"|"layers";offset:number;limit:number;expectedSnapshotId?:string;filters?:Record<string,string|string[]>;fieldNames?:string[]};
export const BUILDING_AREA_TABLE="building_area_objects";
export const BUILDING_WALL_TABLE="building_wall_objects";
export const BUILDING_QUANTITY_TABLES=new Set(["building_quantity_rules","building_quantity_objects",BUILDING_AREA_TABLE,BUILDING_WALL_TABLE]);
/** A supported native metric can still be outside this length-only business projection. */
export class BuildingQuantitySelectionError extends Error {
  readonly code="cad_invalid_request";
  readonly status=400;
  constructor(){super("building_quantity_objects with quantitySource=quantity_primitives requires length primitives; raw area/count evidence remains available in quantity_primitives.");this.name="BuildingQuantitySelectionError";}
}
const projectionVersion="cad-building-native-projection-v13";
const wallStationProjectionVersion="cad-building-native-projection-v13-wall-stations-v2";
const plumbingProjectionVersion="cad-building-native-projection-v13-plumbing-v12";
const insertProjectionVersion="cad-building-native-projection-v13-inserts-v49";
const slabProjectionVersion="cad-building-native-projection-v13-slab-v5";
const dimensionRouteProjectionVersion="cad-building-native-projection-v13-dimension-routes-v16";
const electricalRouteProjectionVersion="cad-building-native-projection-electrical-routes-busway-v3";
function json(value:string):Record<string,unknown>{const result:unknown=JSON.parse(value);if(!result||typeof result!=="object"||Array.isArray(result))throw Error("Invalid native quantity evidence");return result as Record<string,unknown>;}
function readPage(value:NativeQuantityPage,sourceSha256:string,offset:number,limit:number){
  const page=value.page;
  if(value.ok!==true||value.sourceSha256!==sourceSha256||!page||!page.snapshotId||page.sourceSha256!==sourceSha256||page.offset!==offset
    ||page.returnedRows!==value.rows.length||value.rows.length>limit||!Number.isSafeInteger(page.totalRows)||page.totalRows<offset+value.rows.length
    ||page.nextOffset!==(offset+value.rows.length<page.totalRows?offset+value.rows.length:null)||!value.rows.length&&page.nextOffset!==null
    ||value.fields.length>256||new Set(value.fields.map(field=>field.name)).size!==value.fields.length||value.rows.some(row=>row.length!==value.fields.length||row.some(cell=>typeof cell!=="string")))throw Error("Invalid native building quantity page");
  return {rows:value.rows.map(row=>Object.fromEntries(value.fields.map((field,index)=>[field.name,row[index]!]))),page,cadNativeMetadata:value.cadNativeMetadata};
}
function projectObject(table:BuildingQuantitySourceTable,row:Row,sha:string,snapshotId:string,sourceUnits?:BuildingWallUnits,primitiveUnits?:PrimitiveUnitBinding){
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`)throw Error("Mixed native building drawing identity");
  const rowId=row.segmentId||row.spaceId||row.quantityId;if(!rowId)throw Error("Missing native building object identity");
  const evidence=json(table==="spaces"?row.identityEvidenceJson!:row.evidenceJson!);
  if((table==="spaces"?evidence.sourceSha256:evidence.sourceDrawingSha256)!==sha)throw Error("Mixed native building quantity witness");
  const quantityVisibility=table==="quantity_primitives"?nativePrimitiveVisibility(row,sha,evidence):undefined;
  const primitiveUnitSource=table==="quantity_primitives"&&row.quantityScope==="nested_insert_definition_rollup"?nestedPrimitiveUnitSource(row,evidence,primitiveUnits):null;
  const unitSource=row.unitSource||evidence.unitSource||primitiveUnitSource;
  const unitsUnconfirmed=row.unitSource==="unknown"||evidence.unitSource==="unknown"||unitSource==="unknown"||!unitSource;
  const nativeScope=table==="spec_segments"?nativeSpecificationScope(row,sha,evidence):null;
  const areaReview=table==="spaces"?reviewBuildingQuantityArea({row,sourceSha256:sha,snapshotId,sourceUnits}):null;
  const scopeReview=table==="spaces"||table==="spec_segments"?reviewBuildingQuantityScope(row,sha,table,rowId):null;
  const object:BuildingQuantityObject={objectId:rowId,sourceSha256:sha,objectType:table==="spaces"?"closed_region":table==="spec_segments"&&row.specKind==="section_size"?"rectangular_path":table==="spec_segments"&&row.specKind==="diameter_external"?"circular_path":"geometry_path",
    scope:{containerType:nativeScope?.containerType||row.containerType||"native_target",containerName:nativeScope?.containerName||row.containerName||"not_established",quantityScope:row.quantityScope||(table==="spaces"?"closed_boundary_candidate":"source_specification_path")},fields:{}};
  const add=(id:string,field:string,unit:string)=>{if(row[field]?.trim())object.fields[id]={value:row[field]!,unit,basis:buildingQuantityField(id).basis,
    witness:{sourceSha256:sha,snapshotId,table,rowId,field,kind:table==="spec_segments"&&["width","height","outerDiameter"].includes(id)?"source_annotation":"native_geometry"}} satisfies QuantityFact;};
  let reason:string|null=null;
  if(table==="spaces"){
    add("netArea","areaNormalizedM2","m2");
    const boundary=evidence.boundaryEvidence as Record<string,unknown>|undefined;
    if(!boundary||!Array.isArray(boundary.holePoints)||boundary.coordinatePlane!=="horizontal_XY_candidate")throw Error("Native boundary area has no hole or coordinate-plane evidence");
    if(unitsUnconfirmed&&row.areaNormalizedM2?.trim())throw Error("Unresolved native area unit has a normalized value");
  }else if(table==="spec_segments"){
    if(row.rowKind==="candidate_segment"){
      if(!["section_size","diameter_nominal","diameter_external"].includes(row.specKind!))throw Error("Unknown native specification kind");
      if(unitsUnconfirmed&&row.candidateLengthNormalizedM?.trim())throw Error("Unresolved native path unit has a normalized value");
      add("pathLength","candidateLengthNormalizedM","m");
      if(row.specKind==="section_size"){add("width","valuePrimary",row.unit!);add("height","valueSecondary",row.unit!);}
      if(row.specKind==="diameter_external")add("outerDiameter","valuePrimary",row.unit!);
    }else if(row.rowKind==="blocked_target")reason=row.disposition||"native_target_unresolved";
    else throw Error("Unknown native building segment kind");
  }else{
    if(row.quantityKind!=="length")throw Error("Native quantity path selection returned another metric");
    const selected=quantityVisibility?quantityVisibility.sourceVisible?.normalizedValue??null:row.normalizedValue||null;
    if(unitsUnconfirmed&&selected!==null)throw Error("Unresolved native path unit has a normalized value");
    assertPrimitiveLengthNormalization(row,evidence,primitiveUnits,quantityVisibility);
    if(quantityVisibility){
      if(quantityVisibility.status==="not_evaluated")reason="source_visibility_not_evaluated";
      else if(selected===null&&!unitsUnconfirmed)reason="native_normalization_unavailable";
      else if(selected!==null)object.fields.pathLength={value:selected,unit:row.normalizedUnit!,basis:buildingQuantityField("pathLength").basis,
        witness:{sourceSha256:sha,snapshotId,table,rowId,field:"evidenceJson.sourceVisibility",kind:"native_geometry"}};
    }else add("pathLength","normalizedValue",row.normalizedUnit!);
  }
  const rules=table==="spaces"?["surface.native_net_area"]:buildingQuantityObjectType(object.objectType).rules;
  const calculations=rules.map(rule=>calculateBuildingQuantity(object,rule));
  const unresolvedReason=reason||(unitsUnconfirmed?"drawing_units_unconfirmed":null);
  const siteBoundary=areaReview?.siteBoundaryReview;
  const sourceHandles=[...new Set([row.handle,row.targetHandle,typeof evidence.targetHandle==="string"?evidence.targetHandle:"",
    typeof evidence.sourceHandle==="string"?evidence.sourceHandle:"",...(siteBoundary?.equivalentBoundaryHandles??[])].filter((value):value is string=>Boolean(value)))];
  return {objectId:object.objectId,objectType:object.objectType,sourceSha256:sha,sourceTable:table,sourceRowId:rowId,sourceSnapshotId:snapshotId,
    sourceLayer:row.targetLayer||row.layer||"",sourceHandles,scope:object.scope,
    ...(table==="spec_segments"?{targetEntityId:row.targetEntityId!,targetHandle:row.targetHandle||(typeof evidence.targetHandle==="string"?evidence.targetHandle:null),
      nativeScope,
      nativeInterval:{startStationRaw:row.startStationRaw||null,endStationRaw:row.endStationRaw||null,targetLengthRaw:row.targetLengthRaw!,
        runIndex:row.runIndex||null,runCount:row.runCount||null,rowKind:row.rowKind!,disposition:row.disposition||null}}:{}),
    label:table==="spaces"?(row.primaryLabel||"闭合区域候选"):row.specKind==="diameter_nominal"?`DN${row.valuePrimary} 标注路径`:
      row.specKind==="diameter_external"?`De${row.valuePrimary} 外径标注路径`:
      row.specKind==="section_size"?`${row.valuePrimary} × ${row.valueSecondary} ${row.unit} 标注路径`:"几何路径",
    scopeReview,sourceFrameId:scopeReview?.sourceFrameId??null,
    rawMeasurement:{pathLength:quantityVisibility?quantityVisibility.sourceVisible?.sourceValue??null:row.candidateLengthRaw||row.sourceValue||null,area:row.areaRaw||null,unitSource,
      ...(table==="spec_segments"?{annotationReview:buildingQuantityAnnotationReview(row,evidence,snapshotId)}:{}),
      ...(primitiveUnitSource!==null?{unitVerification:{method:"same_source_drawings_metadata_for_compact_nested_rollup",metadataSnapshotId:primitiveUnits!.units.snapshotId,sourceUnitCode:primitiveUnits!.sourceUnitCode,scaleToMeters:primitiveUnits!.units.scaleToMeters,engineeringScaleVerified:false}}:{}),
      ...(quantityVisibility?{valueBasis:"source_visible",allSourcePathLength:row.sourceValue,sourceVisibility:quantityVisibility}:{})},
    specification:table==="spec_segments"?{kind:row.specKind||null,primary:row.valuePrimary||null,secondary:row.valueSecondary||null,unit:row.unit||null}:null,
    classificationStatus:siteBoundary?`source_site_${siteBoundary.role}_candidate`:"native_geometry_candidate",calculationStatus:reason||areaReview?.requiresBoundaryReview||calculations.some(value=>value.status==="needs_review")?"needs_review":calculations.every(value=>value.status==="calculated")?"calculated":"needs_input",
    unresolvedReason,calculations,...(areaReview?{areaReview}:{}),approvedQuantity:null,installationQuantity:null,
    quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
}
function projectNetworkPage(rows:Row[],sha:string,snapshotId:string,offset:number,totalRows:number){
  const reviewed=reviewBuildingQuantityNetworks({sourceSha256:sha,snapshotId,offset,totalRows,rows});
  const records=reviewed.records.map(row=>{
    const {quantityInputs,...source}=row;
    const scope={containerType:row.nativeScope.containerType||"native_network",containerName:row.nativeScope.containerName||"not_established",quantityScope:"native_member_geometry_sum"};
    const calculations=[calculateBuildingQuantity({objectId:row.objectId,objectType:"geometry_path",sourceSha256:sha,scope,fields:quantityInputs},"geometry.path_length")];
    const needsReview=row.networkReview.nativeReviewRequired||row.networkReview.unitConflictDetected!==false||row.networkReview.duplicateSourceRow||row.networkReview.repeatedMemberIndexes.length>0||row.networkReview.conflictingMemberScopeIndexes.length>0;
    return {...source,objectType:"geometry_path",label:row.sourceLayer,scope,calculations,
      classificationStatus:"native_geometry_candidate",calculationStatus:needsReview?"needs_review":calculations[0]!.status,
      unresolvedReason:row.networkReview.unitConflictDetected===null?"native_unit_conflict_unreported":row.networkReview.unitConflictDetected?"native_unit_conflict":calculations[0]!.missingFields.length?"drawing_units_unconfirmed":null,approvedQuantity:null,installationQuantity:null};
  });
  return {records,coverage:reviewed.coverage};
}
function projectSpecificationPage(rows:Row[],sha:string,snapshotId:string,offset:number,totalRows:number){
  const reviewed=reviewBuildingQuantityIntervals({sourceSha256:sha,snapshotId,offset,totalRows,rows,includeSourceRows:false});
  const targets=new Map(reviewed.targets.map(target=>[target.targetEntityId,target])),occurrences=new Map<string,number>();
  for(const row of rows)occurrences.set(row.segmentId!,(occurrences.get(row.segmentId!)??0)+1);
  const observations=rows.map(()=>({repeatedSameSpecification:false,conflictingSpecifications:false,nativeDecimalDifference:false,nativeMinusEndpointRaw:null as string|null}));
  for(const target of reviewed.targets){
    for(const span of target.spans){
      if(span.relation!=="repeated_same_specification"&&span.relation!=="conflicting_specifications")continue;
      for(const index of span.inputIndexes){
        if(span.relation==="repeated_same_specification")observations[index]!.repeatedSameSpecification=true;
        else observations[index]!.conflictingSpecifications=true;
      }
    }
    for(const difference of target.rowLengthDeltas){
      observations[difference.inputIndex]!.nativeDecimalDifference=true;
      observations[difference.inputIndex]!.nativeMinusEndpointRaw=difference.nativeMinusEndpointRaw;
    }
  }
  const records=rows.map((row,index)=>{
    const object=projectObject("spec_segments",row,sha,snapshotId),target=targets.get(row.targetEntityId!)!,observation=observations[index]!;
    const duplicateSourceRow=occurrences.get(row.segmentId!)!>1;
    const status=row.rowKind==="blocked_target"?"blocked_target":observation.conflictingSpecifications?"conflicting_specifications":
      observation.repeatedSameSpecification||duplicateSourceRow?"repeated_same_specification":observation.nativeDecimalDifference?"native_decimal_difference":"selection_only";
    return {...object,
      // A decimal difference is a source-format diagnostic, not an engineering
      // tolerance failure. It neither changes units nor blocks the calculator.
      calculationStatus:observation.conflictingSpecifications||observation.repeatedSameSpecification||duplicateSourceRow?"needs_review":object.calculationStatus,
      intervalReview:{status,duplicateSourceRow,...observation,targetRunSelectionComplete:target.targetRunSelectionComplete,
        targetIntervalCoverageComplete:target.targetIntervalCoverageComplete}};
  });
  return {records,coverage:{schemaVersion:"cad-building-quantity-interval-page.v1" as const,scope:"selected_native_page" as const,unit:"raw" as const,
    selection:reviewed.selection,targetCount:reviewed.targets.length,targets:reviewed.targets.map(target=>({targetEntityId:target.targetEntityId,
      selectedRows:target.sourceRowIds.length,targetRunSelectionComplete:target.targetRunSelectionComplete,
      targetIntervalCoverageComplete:target.targetIntervalCoverageComplete,rawLengths:target.rawLengths})),scopeAdditive:false}};
}
/** Bounded native pages, no whole-drawing materialization and no Agent/model dependency. */
export async function queryBuildingQuantityTable(input:{sourceSha256:string;table:string;limit:number;offset:number;expectedSnapshotId?:string;nativeSnapshotHint?:string;filters?:Record<string,string|string[]>;
  includeWallInventoryWitness?:true;
  independentQueryResponses?:boolean;
  queryBatch?:(queries:readonly [Query,Query])=>Promise<[NativeQuantityPage,NativeQuantityPage]>;
  query:(input:Query)=>Promise<NativeQuantityPage>}){
  const catalog=buildingQuantityCatalog(),{sourceSha256:sha,limit,offset}=input;
  if(!/^[a-f0-9]{64}$/u.test(sha)||!BUILDING_QUANTITY_TABLES.has(input.table)||!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isSafeInteger(offset)||offset<0||offset>1000000
    ||offset>0&&!input.expectedSnapshotId)throw Error("Invalid building quantity selection");
  const filters={...input.filters};
  if(input.table===BUILDING_AREA_TABLE&&filters.quantitySource!==undefined&&filters.quantitySource!=="spaces")throw Error("Area objects require the spaces source");
  if(input.table===BUILDING_WALL_TABLE&&filters.quantitySource!==undefined&&filters.quantitySource!=="walls")throw Error("Wall objects require the walls source");
  const sourceTable=input.table===BUILDING_AREA_TABLE?"spaces":input.table===BUILDING_WALL_TABLE?"walls":filters.quantitySource??"spec_segments";delete filters.quantitySource;
  const slabVolumes=sourceTable==="slab_volumes";
  const stripVolumes=sourceTable==="strip_footing_volumes";
  const raftVolumes=sourceTable==="raft_foundation_volumes";
  const boundaryVolumeFamily=stripVolumes?"strip_footing":raftVolumes?"raft_foundation":slabVolumes?"slab":null;
  const nativeSource=boundaryVolumeFamily?"spaces":sourceTable;
  if(input.nativeSnapshotHint!==undefined&&(!["spaces","walls"].includes(String(sourceTable))||offset===0||!input.expectedSnapshotId
    ||typeof input.nativeSnapshotHint!=="string"||!/^[A-Za-z0-9_.:-]{1,512}$/u.test(input.nativeSnapshotHint)))throw Error("Invalid native quantity snapshot hint");
  const serviceRoutes=sourceTable==="electrical_routes"||sourceTable==="plumbing_routes"||sourceTable==="structural_routes"||sourceTable==="wall_routes";
  if(input.table==="building_quantity_rules"&&Object.keys(input.filters??{}).length||!serviceRoutes&&!["spec_segments","spaces","quantity_primitives","spec_networks","source_frames","walls","inserts","openings","annotation_specs"].includes(String(nativeSource)))throw Error("Unsupported building quantity source selection");
  if(serviceRoutes&&filters.layer!==undefined&&(typeof filters.layer!=="string"||!filters.layer))throw Error("Centerline routes require an exact layer selection");
  if(sourceTable==="openings"&&Object.entries(filters).some(([key,value])=>!["containerName","layer","handle"].includes(key)||typeof value!=="string"||!value||value.length>256))throw Error("Unsupported opening source selection");
  // The INSERT join owns its stricter entities-based selector and error contract.
  if(sourceTable!=="inserts")validateBuildingQuantityFilters(nativeSource,filters);
  if(filters.sourceFrameId!==undefined&&(!["spec_segments","spaces"].includes(String(nativeSource))||typeof filters.sourceFrameId!=="string"||!/^cad-source-frame:[a-f0-9]{32}$/u.test(filters.sourceFrameId)))throw Error("Invalid building quantity frame selection");
  if(sourceTable==="quantity_primitives"){
    if(filters.quantityKind!==undefined&&filters.quantityKind!=="length")throw new BuildingQuantitySelectionError();
    filters.quantityKind="length";
  }
  let nativeSnapshotId:string|null=null,selectedFrameSnapshotId:string|null=null,nativeTotalRows=0,all:unknown[],next:number|null;
  let intervalReview:ReturnType<typeof projectSpecificationPage>["coverage"]|null=null;
  let networkReview:ReturnType<typeof projectNetworkPage>["coverage"]|null=null;
  let insertReview:Awaited<ReturnType<typeof queryBuildingInsertReferences>>["coverage"]|null=null;
  let serviceRouteReview:Awaited<ReturnType<typeof queryBuildingServiceRoutes>>["coverage"]|null=null;
  let insertSnapshotBinding:Awaited<ReturnType<typeof queryBuildingInsertReferences>>["snapshotBinding"]|null=null;
  let sourceUnits:BuildingWallUnits|null=null;
  let primitiveUnits:PrimitiveUnitBinding|undefined;
  let unitNativeMetadata:unknown,areaAssemblyReview:ReturnType<typeof buildingAreaAssemblyReview>|null=null;
  let sourceUnitReview:Record<string,unknown>|null=null;
  let specificationReview:ReturnType<typeof projectBuildingSpecificationPage>["coverage"]|null=null;
  let wallStationReview:ReturnType<typeof reviewWallStationPage>|null=null;
  let wallInventoryWitness:ReturnType<typeof projectNativeWallInventoryWitness>;
  const pinnedWindow=input.nativeSnapshotHint!==undefined;
  const firstOffset=pinnedWindow?offset:0,firstLimit=pinnedWindow?limit:offset?1:limit;
  let prefetchedPage:ReturnType<typeof readPage>|undefined;
  if(input.table!=="building_quantity_rules"&&["walls","spaces","annotation_specs"].includes(String(nativeSource))){
    const unitsQuery:Query={table:"drawings",offset:0,limit:1,fieldNames:["drawingId","sha256","unitsCode","nativeInsUnits","unitSource","inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason"]};
    const readUnits=async()=>readPage(await input.query(unitsQuery),sha,0,1);
    let metadata:ReturnType<typeof readPage>;
    const independentArea=nativeSource==="spaces"&&filters.sourceFrameId===undefined&&input.independentQueryResponses===true;
    const batchedWalls=sourceTable==="walls"&&input.independentQueryResponses===true&&input.queryBatch!==undefined;
    if(independentArea||batchedWalls){
      const rowQuery:Query={table:independentArea?"spaces":"walls",limit:firstLimit,offset:firstOffset,
        ...(pinnedWindow?{expectedSnapshotId:input.nativeSnapshotHint}:{}),...(Object.keys(filters).length?{filters:{...filters}}:{})};
      if(input.queryBatch){
        const pair=await input.queryBatch([unitsQuery,rowQuery]);
        if(!Array.isArray(pair)||pair.length!==2)throw Error("Invalid native quantity query batch");
        metadata=readPage(pair[0],sha,0,1);prefetchedPage=readPage(pair[1],sha,firstOffset,firstLimit);
      }else{
      // Independent authorized reads of the same source. Settle both before
      // leaving the caller's bounded source-buffer lease, including on failure.
      const [units,rows]=await Promise.allSettled([Promise.resolve().then(readUnits),Promise.resolve().then(async()=>readPage(await input.query(rowQuery),sha,firstOffset,firstLimit))]);
      if(units.status==="rejected")throw units.reason;
      if(rows.status==="rejected")throw rows.reason;
      metadata=units.value;prefetchedPage=rows.value;
      }
    }else metadata=await readUnits();
    if(metadata.page.totalRows!==1||metadata.rows.length!==1)throw Error("Building quantity unit metadata changed");
    sourceUnits=readBuildingWallUnits(metadata.rows[0]!,sha,metadata.page.snapshotId);unitNativeMetadata=metadata.cadNativeMetadata===undefined?undefined:structuredClone(metadata.cadNativeMetadata);
    sourceUnitReview={unitsCode:metadata.rows[0]!.unitsCode||null,nativeInsUnits:metadata.rows[0]!.nativeInsUnits||null,unitSource:sourceUnits.unitSource,scaleToMeters:sourceUnits.scaleToMeters,unitConflictDetected:sourceUnits.unitConflictDetected,engineeringScaleVerified:false,metadataSnapshotId:metadata.page.snapshotId};
  }
  if(input.table==="building_quantity_rules"){
    all=catalog.rules.slice(offset,offset+limit).map(rule=>({...rule,requiredFields:buildingQuantityRequiredFields(rule.expression).map(buildingQuantityField),
      objectTypes:catalog.objectTypes.filter(type=>type.rules.includes(rule.id)).map(type=>type.id),ruleVersion:catalog.version,ruleCatalogSha256:catalog.sha256}));
    nativeTotalRows=catalog.rules.length;if(offset>nativeTotalRows)throw Error("Quantity rule offset exceeds total");next=offset+all.length<nativeTotalRows?offset+all.length:null;
  }else if(serviceRoutes){
    const result=await queryBuildingServiceRoutes({source:sourceTable,sourceSha256:sha,offset,limit,layer:typeof filters.layer==="string"?filters.layer:undefined,
      query:async query=>readPage(await input.query(query),sha,query.offset,query.limit)});
    all=result.records;nativeSnapshotId=result.snapshotId;nativeTotalRows=result.totalRows;next=result.nextOffset;
    serviceRouteReview=result.coverage;
  }else if(sourceTable==="inserts"){
    const projected=await queryBuildingInsertReferences({sourceSha256:sha,offset,limit,filters,
      query:async query=>readPage(await input.query(query),sha,query.offset,query.limit)});
    all=projected.records;nativeSnapshotId=projected.page.snapshotId;nativeTotalRows=projected.page.totalRows;next=projected.page.nextOffset;
    insertReview=projected.coverage;insertSnapshotBinding=projected.snapshotBinding;
  }else{
    const table=nativeSource as BuildingQuantitySourceTable;
    if(typeof filters.sourceFrameId==="string"){
      const catalogPage=readPage(await input.query({table:"source_frames",offset:0,limit:1,filters:{frameId:filters.sourceFrameId}}),sha,0,1);
      if(catalogPage.page.totalRows!==1||catalogPage.rows.length!==1||catalogPage.rows[0]!.status!=="supported")throw Error("Selected source frame is absent or unsupported");
      const selectedFrame=projectBuildingSourceFrame(catalogPage.rows[0]!,sha,catalogPage.page.snapshotId);
      if(selectedFrame.objectId!==filters.sourceFrameId)throw Error("Selected source frame binding changed");
      selectedFrameSnapshotId=catalogPage.page.snapshotId;
    }
    const nativeFilters={...filters};if(typeof filters.sourceFrameId==="string"){delete nativeFilters.sourceFrameId;nativeFilters.enclosingFrameId=filters.sourceFrameId;}
    // A verified prior native identifier avoids recomputing the head. The native
    // provider still checks that identifier against current bytes and policy;
    // the complete public snapshot is independently recomputed below.
    const first=prefetchedPage??readPage(await input.query({table,limit:firstLimit,offset:firstOffset,...(pinnedWindow?{expectedSnapshotId:input.nativeSnapshotHint}:{}),...(Object.keys(nativeFilters).length?{filters:nativeFilters}:{})}),sha,firstOffset,firstLimit);
    if(pinnedWindow&&first.page.snapshotId!==input.nativeSnapshotHint)throw Error("Native quantity snapshot hint changed");
    nativeSnapshotId=first.page.snapshotId;nativeTotalRows=first.page.totalRows;
    if(offset>nativeTotalRows)throw Error("Quantity source offset exceeds total");
    const review=(metadata:unknown)=>buildingAreaAssemblyReview({sourceSha256:sha,nativeSnapshotId:nativeSnapshotId!,unitMetadataSnapshotId:sourceUnits!.snapshotId,nativeMetadata:metadata,unitMetadata:unitNativeMetadata});
    if(table==="spaces")areaAssemblyReview=review(first.cadNativeMetadata);
    const page=offset&&!pinnedWindow?readPage(await input.query({table,limit,offset,expectedSnapshotId:nativeSnapshotId,...(Object.keys(nativeFilters).length?{filters:nativeFilters}:{})}),sha,offset,limit):first;
    if(page.page.snapshotId!==nativeSnapshotId||page.page.totalRows!==nativeTotalRows)throw Error("Native building quantity snapshot changed");
    if(table==="spec_segments"&&typeof filters.targetEntityId==="string"
      &&[...first.rows,...page.rows].some(row=>row.targetEntityId!==filters.targetEntityId))throw Error("Native building quantity target selection changed");
    if(table==="quantity_primitives"&&first.cadNativeMetadata!==undefined){
      // Real native pages always bind unit metadata, including when the first
      // page contains only direct rows and a later page needs rollup fallback.
      const metadata=readPage(await input.query({table:"drawings",offset:0,limit:1,fieldNames:["drawingId","sha256","unitsCode","nativeInsUnits","unitSource","inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason","scaleInferenceEvidenceJson"]}),sha,0,1);
      if(metadata.page.totalRows!==1||metadata.rows.length!==1)throw Error("Building primitive unit metadata changed");
      primitiveUnits=readPrimitiveUnitBinding({sourceSha256:sha,row:metadata.rows[0]!,unitSnapshotId:metadata.page.snapshotId,unitMetadata:metadata.cadNativeMetadata,nativeSnapshotId,nativeMetadata:page.cadNativeMetadata});
      if(readPrimitiveUnitBinding({sourceSha256:sha,row:metadata.rows[0]!,unitSnapshotId:metadata.page.snapshotId,unitMetadata:metadata.cadNativeMetadata,nativeSnapshotId,nativeMetadata:first.cadNativeMetadata}).kernelSha256!==primitiveUnits.kernelSha256)throw Error("Native primitive runtime changed between head and page");
      sourceUnits=primitiveUnits.units;
      sourceUnitReview={unitSource:sourceUnits.unitSource,scaleToMeters:sourceUnits.scaleToMeters,unitConflictDetected:sourceUnits.unitConflictDetected,sourceUnitCode:primitiveUnits.sourceUnitCode,metadataSnapshotId:sourceUnits.snapshotId,engineeringScaleVerified:false};
    }
    if(table==="spaces"){
      if(areaAssemblyReviewFingerprint(areaAssemblyReview!)!==areaAssemblyReviewFingerprint(review(page.cadNativeMetadata)))throw Error("Native area assembly coverage changed between head and page");
      if(typeof filters.spaceId==="string"&&(nativeTotalRows>1||[...first.rows,...page.rows].some(row=>row.spaceId!==filters.spaceId)))throw Error("Native building area selection changed");
    }
    if(table==="annotation_specs"){
      const scope=Object.entries(nativeFilters);
      if(page.rows.some(row=>scope.some(([field,value])=>Array.isArray(value)?!value.includes(row[field]??""):row[field]!==value)))
        throw Error("Native specification annotation selection changed");
      const projected=projectBuildingSpecificationPage(page.rows,sha,nativeSnapshotId);all=projected.records;specificationReview=projected.coverage;
    }else if(table==="spec_segments"){
      const projected=projectSpecificationPage(page.rows,sha,nativeSnapshotId,offset,nativeTotalRows);
      all=projected.records;intervalReview=projected.coverage;
    }else if(table==="spec_networks"){
      const projected=projectNetworkPage(page.rows,sha,nativeSnapshotId,offset,nativeTotalRows);all=projected.records;networkReview=projected.coverage;
    }else if(table==="source_frames")all=page.rows.map(row=>projectBuildingSourceFrame(row,sha,nativeSnapshotId!));
    else if(table==="openings"){
      if(new Set(page.rows.map(row=>row.openingId)).size!==page.rows.length)throw Error("Duplicated native opening candidate");
      all=page.rows.map(row=>projectBuildingOpening(row,sha,nativeSnapshotId!));
    }
    else if(table==="walls"){
      if(new Set(page.rows.map(row=>row.wallId)).size!==page.rows.length)throw Error("Duplicated native wall candidate");
      const projected=page.rows.map(row=>projectBuildingWall(row,sha,nativeSnapshotId!,sourceUnits!));
      wallStationReview=reviewWallStationPage(projected);
      all=projected;
      if(input.includeWallInventoryWitness&&Object.keys(filters).length===0){
        const metadata=page.cadNativeMetadata as Record<string,unknown>|undefined;
        if(metadata?.schemaVersion==="cad-native-preview-metadata.v1"&&metadata.table==="walls"&&
          metadata.sourceSha256===sha&&metadata.snapshotId===nativeSnapshotId&&
          typeof metadata.kernelSha256==="string"&&/^[a-f0-9]{64}$/u.test(metadata.kernelSha256)){
          const witness=projectNativeWallInventoryWitness(metadata.wallCandidateCoverage,sha);
          if(witness?.returnedRowCount===nativeTotalRows)wallInventoryWitness=witness;
        }
      }
    }
    else{
      const records=page.rows.map(row=>projectObject(table,row,sha,nativeSnapshotId!,sourceUnits??undefined,primitiveUnits));
      if(boundaryVolumeFamily){
        const volumes=await readDeclaredBoundaryVolumes(records,sha,async query=>readPage(await input.query(query),sha,query.offset,query.limit),
          boundaryVolumeFamily);
        all=records.map(record=>{
          const volume=volumes.get(record.objectId);
          if(!volume)return record;
          return {...record,objectType:slabVolumes?"slab":"foundation",
            specification:stripVolumes?{stripFootingVolumeReview:volume.review}:
              raftVolumes?{raftFoundationVolumeReview:volume.review}:{slabVolumeReview:volume.review},
            calculationStatus:volume.calculation?.status??"needs_review",
            ...(volume.calculation?{calculations:[...record.calculations,volume.calculation]}:{})};
        });
      }else all=records;
    }
    if(typeof filters.sourceFrameId==="string"&&all.some(item=>{const scope=(item as {scopeReview?:Record<string,unknown>}).scopeReview;return !scope||scope.fullGeometryEstablished!==true||scope.recognizedFrameProjectionComplete!==true||!Array.isArray(scope.frameIds)||!scope.frameIds.includes(filters.sourceFrameId);} ))throw Error("Native quantity frame filter returned another scope");
    next=page.page.nextOffset;
  }
  const selectedProjectionVersion=input.table==="building_quantity_rules"?projectionVersion:
    sourceTable==="walls"?wallStationProjectionVersion:sourceTable==="plumbing_routes"?plumbingProjectionVersion:
    sourceTable==="electrical_routes"?electricalRouteProjectionVersion:
    sourceTable==="inserts"?insertProjectionVersion:stripVolumes?"cad-building-native-projection-strip-footing-v7":
    raftVolumes?"cad-building-native-projection-raft-foundation-v4":slabVolumes?slabProjectionVersion:
    serviceRoutes?dimensionRouteProjectionVersion:projectionVersion;
  const snapshotId="cad-building-quantities:"+createHash("sha256").update(JSON.stringify([selectedProjectionVersion,input.table,sha,catalog.sha256,nativeSnapshotId,selectedFrameSnapshotId,sourceTable,Object.entries(filters).sort(([a],[b])=>a.localeCompare(b)),...(sourceUnits?[sourceUnits]:[]),...(primitiveUnits?[primitiveUnits.sourceUnitCode,primitiveUnits.kernelSha256,primitiveUnits.policySha256]:[]),...(insertSnapshotBinding?[insertSnapshotBinding]:[]),...(areaAssemblyReview?[areaAssemblyReviewFingerprint(areaAssemblyReview)]:[])])).digest("hex");
  if(input.expectedSnapshotId&&input.expectedSnapshotId!==snapshotId)throw Error("Building quantity snapshot changed; restart at zero");
  const routeCoverage:Partial<Record<"electricalRouteReview"|"plumbingRouteReview"|"wallRouteReview"|"structuralRouteReview",
    NonNullable<typeof serviceRouteReview>>>={};
  if(serviceRouteReview){
    const key=sourceTable==="electrical_routes"?"electricalRouteReview":sourceTable==="plumbing_routes"?
      "plumbingRouteReview":sourceTable==="wall_routes"?"wallRouteReview":"structuralRouteReview";
    routeCoverage[key]=serviceRouteReview;
  }
  return {schema:"cad-building-quantity-table-v1",projectionVersion:selectedProjectionVersion,sourceSha256:sha,table:input.table,records:all,
    page:{snapshotId,sourceSha256:sha,offset,returnedRows:all.length,totalRows:nativeTotalRows,nextOffset:next},
    ruleVersion:catalog.version,ruleCatalogSha256:catalog.sha256,candidateOnly:true,quantityEligible:false,
    coverage:{complete:offset===0&&next===null,nativeSnapshotId,sourceTable:input.table==="building_quantity_rules"?null:sourceTable,
      ...(wallInventoryWitness?{wallInventoryWitness}:{}),
      selectedSourceFrameId:typeof filters.sourceFrameId==="string"?filters.sourceFrameId:null,
      rowMeaning:"one_selected_native_source_row",scopeAdditive:false,drawingBoqComplete:false,
      ...(areaAssemblyReview?{areaAssemblyReview}:{}),
      ...(intervalReview?{intervalReview}:{}),
      ...(networkReview?{networkReview}:{}),
      ...(insertReview?{sourceInstanceReview:insertReview}:{}),
      ...routeCoverage,
      ...(specificationReview?{sourceSpecificationReview:specificationReview}:{}),...(sourceUnitReview?{sourceUnitReview}:{}),
      ...(sourceUnits&&sourceTable==="walls"?{wallReview:{scope:"selected_native_page",unitSnapshotId:sourceUnits.snapshotId,unitSource:sourceUnits.unitSource,scaleToMeters:sourceUnits.scaleToMeters,unitConflictDetected:sourceUnits.unitConflictDetected,
        physicalWallIdentityConfirmed:false,scopeAdditive:false,quantityEligible:false,inventoryComplete:false,stationReview:wallStationReview,
        limitations:["native_parallel_line_pairs_not_physical_walls","overlapping_pairs_and_views_not_additive","native_caps_in_quantity_coverage"]}}:{}),
      ...(sourceUnits&&sourceTable==="spaces"?{areaUnitReview:{unitSnapshotId:sourceUnits.snapshotId,unitSource:sourceUnits.unitSource,scaleToMeters:sourceUnits.scaleToMeters,unitConflictDetected:sourceUnits.unitConflictDetected,quantityEligible:false}}:{}),
      limitations:["source_units_require_verification","engineering_object_roles_require_review","no_cross_scope_or_cross_view_totals"]}};
}

/** Keep the existing CAD table/job wire contract: typed fields and bounded string cells. */
export function buildingQuantityBusinessProjection(value:Awaited<ReturnType<typeof queryBuildingQuantityTable>>){
  const columns=value.table==="building_quantity_rules"
    ?["id","label","unit","dimension","formula","expression","limitations","requiredFields","objectTypes","ruleVersion","ruleCatalogSha256"]
    :["objectId","objectType","label","sourceSha256","sourceTable","sourceRowId","sourceSnapshotId","sourceLayer","sourceHandles","scope","targetEntityId","targetHandle","nativeScope","nativeInterval","intervalReview","rawMeasurement","specification",
      "areaReview","networkReview","scopeReview","sourceInstanceReview","sourceSpecificationReview","sourceFrameId","frameReview","classificationStatus","calculationStatus","unresolvedReason","calculations","approvedQuantity","installationQuantity","quantityEligible","scopeAdditive","professionalObjectIdentityConfirmed"];
  const jsonFields=new Set(["expression","limitations","requiredFields","objectTypes","sourceHandles","scope","nativeScope","nativeInterval","intervalReview","rawMeasurement","specification","calculations","areaReview","networkReview","scopeReview","sourceInstanceReview","sourceSpecificationReview","frameReview"]);
  const fields=columns.map(key=>({name:jsonFields.has(key)?key+"Json":key,type:jsonFields.has(key)?"json":"string"}));
  const records=value.records.map(item=>{
    if(!item||typeof item!=="object"||Array.isArray(item))throw Error("Invalid building quantity business row");
    const row=item as Record<string,unknown>;
    return Object.fromEntries(columns.map((key,index)=>{const cell=jsonFields.has(key)?JSON.stringify(row[key]??null):row[key]===null||row[key]===undefined?"":String(row[key]);
      if(Buffer.byteLength(cell)>32768)throw Error("Building quantity cell exceeds the CAD table budget");return [fields[index]!.name,cell];}));
  });
  return {...value,fields,records};
}
