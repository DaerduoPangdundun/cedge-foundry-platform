import {readCadPolylineEdge} from "../cad_polyline_edge.js";
import {cadRaftFoundationTerms,cadStripFootingTerms,foldCadSourceIdentifier,foldCadSourceTerm,indexCadSourceTerms,
  readCadSourceIdentifierConcept,type CadOutlineFoundationFamily} from "../cad_source_terms.js";
import {straightRegionsShareArea,type OutlinePoint,type OutlineRing} from "./cad_straight_polygon_overlap.js";
import {readFoundationHatchExtent,type FoundationBounds,type HatchExtent} from "./building_quantity_hatch_extent.js";

type Query={table:"layers"|"spaces"|"entities";offset:number;limit:number;expectedSnapshotId?:string;
  filters?:Record<string,string|string[]>;fieldNames:string[]};
type Read=(query:Query)=>Promise<{rows:Record<string,string>[];page:{snapshotId:string;totalRows:number;nextOffset:number|null}}>;
type XY=readonly [number,number];
type HatchRingSource="polyline"|"line_edges";
type Outline=FoundationBounds&{rings:OutlineRing[];vertexCount:number;
  kind:"closed_polyline"|"straight_hatch";holeCount:number;hatchRingSources?:HatchRingSource[]};
const comparisonWorkLimit=1_000_000;
const names=indexCadSourceTerms({strip_footing:cadStripFootingTerms,raft_foundation:cadRaftFoundationTerms},foldCadSourceIdentifier);
const foundationLayer=/^(?:S|STR|STRUCTURAL|结构)[ ._-]+(.+?)(?:[ ._-]+(UNIFORM(?:[ ._-]+THICKNESS)?|CONSTANT[ ._-]+THICKNESS|等厚))?[ ._-]+(?:ID|MARK|编号)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)(?:[ ._-]+(?:BOUNDARY|边界))?$/u;

function readFoundationLayer(raw:string){
  const match=foundationLayer.exec(foldCadSourceTerm(raw));
  if(!match)return;
  const family=readCadSourceIdentifierConcept(names,foldCadSourceIdentifier(match[1]!));
  if(family)return {family,uniform:!!match[2],mark:match[3]!};
}

export function foundationBoundaryMark(layer:string,family:CadOutlineFoundationFamily){
  const source=readFoundationLayer(layer);
  return source?.uniform&&source.family===family?source.mark:undefined;
}

function straightRing(geometry:Record<string,unknown>){
  if(geometry.closed!==true||geometry.extrusion!==undefined||
    !Array.isArray(geometry.points)||geometry.points.length>128||
    readCadPolylineEdge(geometry)?.closedOutlineBasis()!=="simple_closed_straight_polyline")return;
  const points=(geometry.points as OutlinePoint[]).map(({x,y})=>({x,y}));
  if(points[0]!.x===points.at(-1)!.x&&points[0]!.y===points.at(-1)!.y)points.pop();
  return points;
}

function outline(rings:OutlineRing[],z:number,kind:Outline["kind"]):Outline{
  const points=rings.flat();
  const xs=points.map(point=>point.x),ys=points.map(point=>point.y);
  return {minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys),z,rings,
    vertexCount:points.length,kind,holeCount:rings.length-1};
}

const xy=(point:unknown):point is XY=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite);
const xyKey=(point:XY)=>JSON.stringify(point);

function readLineRing(path:Record<string,unknown>){
  const edges=path.sourceEdges;
  if(path.source!=="edges"||path.sourceEdgeGeometryVersion!=="cad.hatch-source-edges.v1"||
    !Array.isArray(edges)||edges.length<3||edges.length>128||edges.length!==path.sourceEdgeCount||
    path.declaredEdgeCount!=null&&path.declaredEdgeCount!==edges.length)return;
  const vertices=new Map<string,{point:XY;neighbors:string[]}>();
  for(const [index,edge] of edges.entries()){
    if(edge?.edgeType!==1||edge.sourceEdgeIndex!==index||edge.endpointBasis!=="source_line_parameters"||
      !xy(edge.startOcs)||!xy(edge.endOcs))return;
    const start=xyKey(edge.startOcs),end=xyKey(edge.endOcs);
    if(start===end)return;
    for(const [key,point,neighbor] of [[start,edge.startOcs,end],[end,edge.endOcs,start]] as const){
      const vertex:{point:XY;neighbors:string[]}=vertices.get(key)??{point,neighbors:[]};
      if(vertex.neighbors.length===2||vertex.neighbors.includes(neighbor))return;
      vertex.neighbors.push(neighbor);
      vertices.set(key,vertex);
    }
  }
  if(vertices.size!==edges.length||[...vertices.values()].some(vertex=>vertex.neighbors.length!==2))return;
  const origin=xyKey(edges[0]!.startOcs as XY),visited=new Set<string>(),points:XY[]=[];
  let next=origin,previous:string|undefined;
  while(!visited.has(next)){
    const {point,neighbors}=vertices.get(next)!;
    visited.add(next);
    points.push(point);
    const continuation=neighbors[0]===previous?neighbors[1]!:neighbors[0]!;
    previous=next;
    next=continuation;
  }
  if(next===origin&&points.length===edges.length)return points;
}

function hatchRing(path:Record<string,unknown>,z:number){
  if(path.closed!==true||path.sourceEdgesComplete!==true)return;
  const polyline=path.source==="polyline";
  let points:readonly XY[]|undefined;
  if(polyline){
    const {sourcePoints,sourceBulges}=path;
    if(path.sourceClosed!==true||!Array.isArray(sourcePoints)||sourcePoints.length>128||!sourcePoints.every(xy)||
      !Array.isArray(sourceBulges)||sourceBulges.length!==sourcePoints.length||sourceBulges.some(value=>value!==0))return;
    points=sourcePoints;
  }else points=readLineRing(path);
  if(!points)return;
  const ring=straightRing({type:"LWPOLYLINE",closed:true,elevation:z,widthsValid:true,
    points:points.map(([x,y])=>({x,y,bulge:0,startWidth:0,endWidth:0}))});
  if(ring)return {ring,source:polyline?"polyline" as const:"line_edges" as const};
}

function straightHatch(geometry:Record<string,unknown>):Outline|undefined{
  const {boundaryPaths,boundaryPathCount,elevationOcs,extrusion}=geometry;
  if(geometry.type!=="HATCH"||(geometry.solidFill!==0&&geometry.solidFill!==1)||geometry.hatchStyle!==0||geometry.boundaryPathsComplete!==true||
    !Array.isArray(extrusion)||extrusion.length!==3||extrusion[0]!==0||extrusion[1]!==0||extrusion[2]!==1||
    !Array.isArray(elevationOcs)||elevationOcs.length!==3||!Number.isFinite(elevationOcs[2])||
    !Array.isArray(boundaryPaths)||boundaryPaths.length!==boundaryPathCount||!boundaryPaths.length||boundaryPaths.length>16)return;
  const z=elevationOcs[2] as number,rings:OutlineRing[]=[],hatchRingSources:HatchRingSource[]=[];
  let outerCount=0,vertexCount=0;
  for(const path of boundaryPaths){
    if(!path||path.areaNestingDepth!==path.nestingDepth||(path.nestingDepth!==0&&path.nestingDepth!==1))return;
    const parsed=hatchRing(path,z);
    if(!parsed)return;
    vertexCount+=parsed.ring.length;
    if(vertexCount>128)return;
    if(path.nestingDepth===0)outerCount++;
    rings.push(parsed.ring);
    hatchRingSources.push(parsed.source);
  }
  if(outerCount===1)return {...outline(rings,z,"straight_hatch"),hatchRingSources};
}

function readOutline(row:Record<string,string>){
  const geometry=JSON.parse(row.geometryJson||"null");
  if(!geometry)return;
  if(row.entityType==="HATCH")return straightHatch(geometry)??readFoundationHatchExtent(geometry,(path,z)=>hatchRing(path,z)?.ring);
  if(row.entityType!=="LWPOLYLINE")return;
  const ring=straightRing(geometry);
  if(ring)return outline([ring],geometry.elevation,"closed_polyline");
}

/** Compare the authored strip and raft outlines, including outside the selected page. */
export async function readFoundationBoundaryInventory(sha:string,read:Read){
  const drawingId="cad-drawing:"+sha.slice(0,32),layers=new Set<string>(),seenLayers=new Set<string>();
  let expectedSnapshotId:string|undefined,totalLayers:number|undefined;
  for(let offset=0;;){
    const {rows,page}=await read({table:"layers",offset,limit:200,fieldNames:["drawingId","name","isOff","isFrozen"],
      ...(expectedSnapshotId?{expectedSnapshotId}:{})});
    const end=offset+rows.length;
    if(page.totalRows>2000||totalLayers!==undefined&&page.totalRows!==totalLayers||
      expectedSnapshotId&&page.snapshotId!==expectedSnapshotId||
      (page.nextOffset===null?end!==page.totalRows:page.nextOffset!==end||end<=offset))return;
    for(const row of rows){
      const name=row.name;
      if(row.drawingId!==drawingId||!name||seenLayers.has(name))return;
      seenLayers.add(name);
      if(row.isOff==="false"&&row.isFrozen==="false"&&readFoundationLayer(name))layers.add(name);
    }
    if(page.nextOffset===null)break;
    expectedSnapshotId=page.snapshotId;
    totalLayers=page.totalRows;
    offset=page.nextOffset;
  }
  const outlines=new Map<string,{outline:Outline|HatchExtent;layer:string;snapshotId:string;entityId?:string}>();
  const layerNames=[...layers];
  for(let index=0;index<layerNames.length;index+=20){
    const selected=layerNames.slice(index,index+20);
    const {rows,page}=await read({table:"entities",offset:0,limit:200,
      filters:{containerType:"layout",containerName:"Model",layer:selected,
        entityType:["LWPOLYLINE","POLYLINE","HATCH","ELLIPSE","CIRCLE","SPLINE","REGION","LINE","ARC"]},
      fieldNames:["drawingId","entityId","handle","entityType","containerType","containerName","layer","geometryJson"]});
    if(page.nextOffset!==null||page.totalRows!==rows.length||outlines.size+rows.length>512)return;
    for(const row of rows){
      if(row.drawingId!==drawingId||row.containerType!=="layout"||row.containerName!=="Model"||
        !row.layer||!selected.includes(row.layer)||!row.handle||outlines.has(row.handle))return;
      const outline=readOutline(row);
      if(!outline)return;
      outlines.set(row.handle,{outline,layer:row.layer,snapshotId:page.snapshotId,
        ...(/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??"")?{entityId:row.entityId}: {})});
    }
  }
  const checkedPairs=new Map<string,boolean>();
  return (handle:string,layer:string,plane:number)=>{
    const item=outlines.get(handle);
    if(!item||item.layer!==layer||item.outline.z!==plane)return;
    const a=item.outline;
    const candidates=[...outlines].filter(([other,{outline:b}])=>other!==handle&&a.z===b.z&&
      a.minX<b.maxX&&b.minX<a.maxX&&a.minY<b.maxY&&b.minY<a.maxY);
    const exact="rings" in a?a:undefined;
    const comparable=exact?candidates.flatMap(([other,{outline:b}])=>"rings" in b?[[other,b] as const]:[]):[];
    const unverified=candidates.flatMap(([other,{outline:b}])=>!exact||!("rings" in b)?[other]:[]);
    const work=exact?comparable.reduce((sum,[,b])=>sum+(exact.vertexCount+b.vertexCount)**2,0):0;
    const proof={sourceOutlineSnapshotId:item.snapshotId,...(item.entityId?{sourceOutlineEntityId:item.entityId}:{}),
      overlapCheck:unverified.length||!exact?
      "same_plane_source_enclosures_and_straight_polygons":"same_plane_straight_polygon_positive_area",
      candidateCount:candidates.length,comparisonWorkRequested:work,comparisonWorkLimit,boundaryKind:a.kind,holeCount:a.holeCount,
      unverifiedOverlapCount:unverified.length,unverifiedOverlapHandles:unverified.slice(0,12),
      ...(exact?.hatchRingSources?{hatchRingSources:exact.hatchRingSources}:{}),
      ...(!("rings" in a)&&a.conicPaths?{conicPaths:a.conicPaths}:{}),
      ...(!("rings" in a)&&a.mixedPaths?{mixedPaths:a.mixedPaths}:{})};
    if(work>comparisonWorkLimit)return {...proof,comparisonComplete:false,conflictCount:null,conflictingHandles:[]};
    const conflicts=exact?comparable.flatMap(([other,b])=>{
      const pair=JSON.stringify(handle<other?[handle,other]:[other,handle]);
      let overlaps=checkedPairs.get(pair);
      if(overlaps===undefined){
        overlaps=straightRegionsShareArea(exact.rings,b.rings);
        checkedPairs.set(pair,overlaps);
      }
      return overlaps?[other]:[];
    }):[];
    return {...proof,comparisonComplete:true,conflictCount:conflicts.length,conflictingHandles:conflicts.slice(0,12)};
  };
}
