import {reviewSourceDimensionAnnotations} from "../cad_source_area_annotations.js";
import {foldCadSourceTerm,type CadOutlineFoundationFamily} from "../cad_source_terms.js";
import type {BuildingQuantityAreaReview} from "./building_quantity_areas.js";
import {buildingQuantityField} from "./building_quantity_catalog.js";
import {calculateBuildingQuantity,normalizedBuildingLength,type BuildingQuantityObject} from "./building_quantity_engine.js";
import {readFoundationBoundaryInventory,foundationBoundaryMark} from "./building_quantity_foundation_boundaries.js";
import {readModelSourceSchedules,readVisibleSourceLayers,reviewFoundationScheduleThickness} from "./building_quantity_source_schedules.js";
import {measuredMixedHatchAreas} from "./building_quantity_mixed_hatch_area.js";

type VolumeBoundary={objectId:string;sourceLayer:string;scope:BuildingQuantityObject["scope"];areaReview?:BuildingQuantityAreaReview};
type Query={table:"layers"|"spaces"|"texts"|"entities";offset:number;limit:number;expectedSnapshotId?:string;
  filters?:Record<string,string|string[]>;fieldNames:string[]};
type Read=(query:Query)=>Promise<{rows:Record<string,string>[];page:{snapshotId:string;totalRows:number;nextOffset:number|null}}>;
const slabLayer=/^(?:S|STR|STRUCTURAL|结构)[ ._-]+(?:SLAB|FLOOR[ ._-]+SLAB|楼板)[ ._-]+(?:UNIFORM|等厚)[ ._-]+(?:ID|MARK|编号)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)(?:[ ._-]+(?:BOUNDARY|边界))?$/u;

export async function readDeclaredBoundaryVolumes(boundaries:VolumeBoundary[],sha:string,read:Read,family:"slab"|CadOutlineFoundationFamily){
  const foundation=family!=="slab";
  const prefix=family==="strip_footing"?"strip":"raft";
  const hatchAllowed=family!=="strip_footing";
  const candidates=boundaries.flatMap(boundary=>{
    if(boundary.scope.containerType!=="layout"||boundary.scope.containerName!=="Model")return [];
    const mark=foundation?foundationBoundaryMark(boundary.sourceLayer,family):slabLayer.exec(foldCadSourceTerm(boundary.sourceLayer))?.[1];
    return mark?[{boundary,mark}]:[];
  });
  const result=new Map<string,{review:object;calculation?:ReturnType<typeof calculateBuildingQuantity>}>();
  const inventory=foundation&&candidates.length?await readFoundationBoundaryInventory(sha,read):undefined;
  const outlines=new Map<string,NonNullable<ReturnType<NonNullable<typeof inventory>>>>();
  const mixedHatchAreas=new Map<string,NonNullable<ReturnType<typeof measuredMixedHatchAreas>>>();
  let schedules:ReturnType<typeof readModelSourceSchedules>|undefined;
  const drawingId="cad-drawing:"+sha.slice(0,32);
  const layerNames=[...new Set(candidates.map(({boundary})=>boundary.sourceLayer))];
  for(let start=0;start<layerNames.length;start+=20){
    const names=layerNames.slice(start,start+20);
    const selected=candidates.filter(({boundary})=>names.includes(boundary.sourceLayer));
    const layers=await read({table:"layers",offset:0,limit:names.length,filters:{name:names},fieldNames:["drawingId","name","isOff","isFrozen"]});
    const siblings=await read({table:"spaces",offset:0,limit:200,filters:{layer:names,containerName:"Model",containerType:"layout"},
      fieldNames:["drawingId","spaceId","layer","containerName","containerType"]});
    if(layers.page.nextOffset!==null||layers.rows.some(row=>row.drawingId!==drawingId||!names.includes(row.name!))||
      siblings.rows.some(row=>row.drawingId!==drawingId||!names.includes(row.layer!)||row.containerName!=="Model"||row.containerType!=="layout"))
      throw Error("Slab boundary layer selection changed");
    const unique=selected.filter(({boundary,mark})=>{
      const layer=layers.rows.filter(row=>row.name===boundary.sourceLayer);
      const sameLayer=siblings.rows.filter(row=>row.layer===boundary.sourceLayer);
      const area=boundary.areaReview;
      const supported=area?.status==="source_boundary"&&area.sourceHandle&&!area.requiresBoundaryReview&&
        area.unitVerification?.normalizationStatus==="available"&&area.unitVerification.unitConflictDetected===false&&
        (hatchAllowed&&area.boundaryStatus==="source_hatch_path_nesting"||
          area.boundaryStatus==="source_closed_polygon"&&area.containedCandidateCount===0);
      const outline=foundation&&area?.sourceHandle?inventory?.(area.sourceHandle,boundary.sourceLayer,area.planeElevationRaw):undefined;
      const nativeConic=family==="raft_foundation"?area?.fullConicAreaReview:null;
      const mixed=family==="raft_foundation"&&area?.boundaryStatus==="source_hatch_path_nesting"&&outline?.boundaryKind==="mixed_conic_hatch";
      const exactArea=mixed&&outline.mixedPaths&&outline.sourceOutlineEntityId&&area?.unitVerification?.scaleToMeters?
        measuredMixedHatchAreas(outline.mixedPaths,area.unitVerification.scaleToMeters):undefined;
      const expectedKind=nativeConic?"full_conic_hatch":mixed?"mixed_conic_hatch":
        area?.boundaryStatus==="source_hatch_path_nesting"?"straight_hatch":"closed_polyline";
      const matchingConics=!nativeConic||nativeConic.paths.length===outline?.conicPaths?.length&&nativeConic.paths.every(path=>
        outline.conicPaths!.some(source=>source.sourcePathIndex===path.sourcePathIndex&&source.role===path.role&&source.edgeType===path.edgeType&&
          source.centerRaw[0]===path.centerRaw[0]&&source.centerRaw[1]===path.centerRaw[1]&&
          source.majorAxisRaw[0]===path.majorAxisRaw[0]&&source.majorAxisRaw[1]===path.majorAxisRaw[1]&&source.ratio===path.ratio&&
          source.rawStart===path.rawStart&&source.rawEnd===path.rawEnd&&source.rawAngleUnits===path.rawAngleUnits&&
          source.counterClockwise===path.counterClockwise));
      const status=layer.length!==1||layer[0]!.isOff!=="false"||layer[0]!.isFrozen!=="false"?"source_layer_unverified":
        siblings.page.nextOffset!==null||(!foundation&&sameLayer.length!==1)||
          sameLayer.filter(row=>row.spaceId===boundary.objectId).length!==1?`${family}_boundary_ambiguous`:
        !supported?`${family}_area_unverified`:
        foundation&&(outline?.boundaryKind==="unverified_hatch_extent"||mixed&&!exactArea)?`${prefix}_outline_curve_area_unverified`:
        foundation&&(!outline||outline.boundaryKind!==expectedKind||outline.holeCount!==area.holeCount||!matchingConics)?`${prefix}_outline_inventory_unverified`:
        outline?.comparisonComplete===false?`${prefix}_outline_overlap_search_incomplete`:
        outline?.conflictCount?`${prefix}_outline_overlap`:
        outline?.unverifiedOverlapCount?`${prefix}_outline_overlap_unverified`:null;
      if(status)result.set(boundary.objectId,{review:{mark,status,...(outline?{outline}:{}),...(exactArea?{analyticMixedArea:exactArea}:{})}});
      if(outline)outlines.set(boundary.objectId,outline);
      if(exactArea)mixedHatchAreas.set(boundary.objectId,exactArea);
      return status===null;
    });
    if(!unique.length)continue;
    const marks=[...new Set(unique.map(({mark})=>mark))];
    const texts=await read({table:"texts",offset:0,limit:200,filters:{containerName:"Model",textContains:marks},
      fieldNames:["drawingId","entityId","handle","entityType","containerName","layer","text","plainText"]});
    const annotations=reviewSourceDimensionAnnotations(texts.page.nextOffset===null?texts.rows:[],sha,texts.page.snapshotId).items.flatMap(item=>{
      const mark=item.declaredComponentMark?.mark;
      return item.containerName==="Model"&&item.declaredComponentMark?.family===family&&
        item.declarationConcept===`${family}_thickness`&&mark&&marks.includes(mark)&&
        "declaredValue" in item&&typeof item.declaredValue==="string"&&typeof item.canonicalUnit==="string"?
        [{item,mark,value:item.declaredValue,unit:item.canonicalUnit}]:[];
    });
    const ids=annotations.map(({item})=>item.entityId);
    if(new Set(ids).size!==ids.length)throw Error("Duplicated slab thickness source text");
    const byId=new Map<string,Record<string,string>>();
    for(let index=0;index<ids.length;index+=16){
      const batch=ids.slice(index,index+16);
      const entities=await read({table:"entities",offset:0,limit:batch.length,filters:{entityId:batch},
        fieldNames:["drawingId","entityId","handle","containerName","containerType","entityType",...(foundation?["layer"]:[])]});
      if(entities.rows.length!==batch.length||entities.page.nextOffset!==null||
        entities.rows.some(row=>!batch.includes(row.entityId!)||byId.has(row.entityId!)))
        throw Error("Slab thickness text ownership is incomplete");
      for(const row of entities.rows)byId.set(row.entityId!,row);
    }
    const verified=annotations.filter(({item})=>{
      const row=byId.get(item.entityId);
      if(!row||row.drawingId!==drawingId||row.handle!==item.handle||row.containerName!=="Model"||
        foundation&&row.layer!==item.layer||!["TEXT","MTEXT"].includes(row.entityType??""))throw Error("Boundary thickness source text changed");
      return row.containerType==="layout";
    });
    const visibleTextLayers=foundation?await readVisibleSourceLayers([...new Set(verified.map(({item})=>item.layer))],sha,read):undefined;
    const sourceTables=foundation?await (schedules??=readModelSourceSchedules(sha,read)):undefined;
    for(const {boundary,mark} of unique){
      const matches=verified.filter(entry=>entry.mark===mark&&(!visibleTextLayers||visibleTextLayers.has(entry.item.layer))),first=matches[0];
      const schedule=sourceTables&&foundation?reviewFoundationScheduleThickness(sourceTables,family,mark,boundary.scope.containerName,sha):undefined;
      const fromTable=schedule?.declaration;
      const measures=[...matches,...(fromTable?[fromTable]:[])].map(({value,unit})=>normalizedBuildingLength(value,unit));
      const conflicts=measures.some(value=>value.n*measures[0]!.d!==measures[0]!.n*value.d);
      const scheduleStatus=schedule?.review.status;
      const declared=first?{value:first.value,unit:first.unit,witness:{
        sourceSha256:sha,snapshotId:texts.page.snapshotId,table:"texts",rowId:first.item.entityId,
        field:"declaredValue",kind:"source_annotation" as const}}:fromTable;
      const status=texts.page.nextOffset!==null?"thickness_search_incomplete":
        scheduleStatus&&scheduleStatus!=="no_matching_row"&&scheduleStatus!=="matched_schedule_row"?scheduleStatus:
        conflicts?"conflicting_thickness":!declared?"thickness_missing":"matched_thickness";
      const exactArea=mixedHatchAreas.get(boundary.objectId);
      const review={mark,status,annotations:matches.slice(0,6).map(({item})=>item),
        layerSnapshotId:layers.page.snapshotId,boundarySnapshotId:siblings.page.snapshotId,
        ...(exactArea?{analyticMixedArea:exactArea}:{}),
        ...(foundation?{outline:outlines.get(boundary.objectId)!,
          ...(first?{thicknessLayerSnapshotId:visibleTextLayers!.get(first.item.layer)!}:{}),
          ...(schedule?{scheduleReview:schedule.review}:{})}:{})};
      if(!declared||status!=="matched_thickness"){result.set(boundary.objectId,{review});continue;}
      const area=boundary.areaReview!;
      const outline=outlines.get(boundary.objectId);
      const exactFields=exactArea&&outline?Object.fromEntries((["grossArea","straightVoidArea","curvedVoidAreaFactor"] as const).map(field=>[field,{
        value:exactArea[field],unit:"m2",basis:buildingQuantityField(field).basis,
        witness:{sourceSha256:sha,snapshotId:outline.sourceOutlineSnapshotId,table:"entities",rowId:outline.sourceOutlineEntityId!,
          field:"geometryJson.boundaryPaths",kind:"native_geometry" as const},
      }])):undefined;
      const calculation=calculateBuildingQuantity({objectId:boundary.objectId,objectType:foundation?"foundation":"slab",sourceSha256:sha,
        scope:{...boundary.scope,quantityScope:`source_declared_uniform_${family}_boundary`},fields:{
          ...(exactFields??{netArea:{value:area.normalizedM2!,unit:"m2",basis:buildingQuantityField("netArea").basis,
            witness:{sourceSha256:sha,snapshotId:area.sourceSnapshotId,table:"spaces",rowId:area.sourceRowId,field:"areaNormalizedM2",kind:"native_geometry" as const}}}),
          thickness:{...declared,basis:buildingQuantityField("thickness").basis},
        }},exactFields?"foundation.raft_mixed_boundary_volume":foundation?`foundation.${family}_volume`:"slab.volume");
      result.set(boundary.objectId,{review,calculation});
    }
  }
  return result;
}
