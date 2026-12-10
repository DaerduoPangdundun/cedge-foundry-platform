import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {CAD_WALL_EDGE_MAX_DISPLAY_RANGES,cadMergeWallEdgeRanges,cadWallOverlapRangesForEdge,isCadWallOpeningSpanProjection,isCadWallSourceSegment,type AgentCadWallInventoryReason,type CadWallEdgeRange,type CadWallSourceSegmentEndpoints,type CadWallStationUse} from "#shared/agents";
import type {CadJobCheckpoint} from "./cad_job_model.js";
import {BUILDING_WALL_TABLE} from "./quantities/building_quantity_native.js";
import {readCapturedWallStationEvidence} from "./quantities/building_quantity_walls.js";
import {readCadWallInventoryWitness} from "./cad_quantity_coverage_projection.js";
import {CAD_WALL_OPENING_SAMPLE_LIMIT,type projectCadWallOpeningReview} from "./cad_wall_opening_review.js";

const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
const invalid=()=>Error("Invalid CAD wall review snapshot");
const sourceHandle=/^[a-f0-9]{1,16}$/iu;

function readWallSnapshot(job:CadJobCheckpoint,bytes:Uint8Array){
  if(job.action!=="table_snapshot"||job.table!==BUILDING_WALL_TABLE||job.status!=="completed"||
    job.phase!=="terminal"||job.result?.mediaType!=="application/json"||bytes.length!==job.result.sizeBytes||
    hash(bytes)!==job.result.sha256||job.source.organizationId!==job.organizationId||job.source.spaceId!==job.spaceId||
    job.source.projectId!==job.projectId||job.source.resourceId!==job.resourceId)throw invalid();
  const snapshot=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(snapshot?.kind!=="cad_job_evidence"||snapshot.table!==BUILDING_WALL_TABLE||
    !isDeepStrictEqual(snapshot.source,job.source)||snapshot.complete!==true||snapshot.quantityEligible!==false||
    snapshot.candidateOnly!==true||typeof snapshot.snapshotId!=="string"||!/^cad-building-quantities:[a-f0-9]{64}$/u.test(snapshot.snapshotId)||
    !Array.isArray(snapshot.records)||snapshot.records.length>10_000)throw invalid();
  return {snapshot,resultSha256:job.result.sha256};
}

function projectWallInventory(job:CadJobCheckpoint,snapshot:ReturnType<typeof readWallSnapshot>["snapshot"]){
  const candidateCount=snapshot.records.length;
  const witness=readCadWallInventoryWitness(snapshot.wallInventoryWitness,job.source.sourceSha256);
  const coverage:"unknown"|"complete_within_policy"|"partial"=
    !witness||witness.returnedRowCount!==candidateCount?"unknown":witness.completeWithinPolicy?"complete_within_policy":"partial";
  const reasons:AgentCadWallInventoryReason[]=[];
  if(coverage==='unknown')reasons.push('coverage_unverified');
  else if(witness){
    if(!witness.unitsEstablished)reasons.push('units_unresolved');
    if(witness.segmentLimitReached)reasons.push('segment_limit');
    if(witness.pairBudgetExhausted)reasons.push('pair_limit');
    if(witness.rowLimitReached)reasons.push('row_limit');
  }
  return {coverage,candidateCount,reasons};
}

/** The sealed worker result already binds the native witness to this scan. */
export function projectCadWallInventory(job:CadJobCheckpoint,bytes:Uint8Array){
  const {snapshot}=readWallSnapshot(job,bytes);
  return {inventory:projectWallInventory(job,snapshot),sourceSha256:job.source.sourceSha256};
}

/** Locate where the most distinct candidates share a positive-length interval on one source edge. */
export function projectWallEdgeConcurrency(uses:readonly CadWallStationUse[]) {
  const length=uses.reduce((longest,use)=>Math.max(longest,use.length),0);
  const tolerance=Math.max(1,length)*1e-9;
  const events=uses.flatMap(({candidateKey,start,end})=>end<=start+tolerance?[]:[
    {candidateKey,station:start+tolerance,change:1},
    {candidateKey,station:end,change:-1}
  ]).sort((a,b)=>a.station-b.station||a.change-b.change);
  const active=new Map<string,number>();
  const ranges:CadWallEdgeRange[]=[];
  let peak=0;
  for(const [index,{candidateKey,station,change}] of events.entries()){
    const count=(active.get(candidateKey)??0)+change;
    if(count===0)active.delete(candidateKey);
    else active.set(candidateKey,count);
    const next=events[index+1];
    if(!next||next.station===station||active.size<peak)continue;
    if(active.size>peak){
      peak=active.size;
      ranges.length=0;
    }
    // Every active candidate started at least one tolerance before this station
    // and covers up to the next event. Convert that common interval to edge fractions.
    if(peak>=2)ranges.push([Math.max(0,(station-tolerance)/length),Math.min(1,next.station/length)]);
  }
  return {peak,ranges:cadMergeWallEdgeRanges(ranges)};
}

export function projectCadWallSituation(job:CadJobCheckpoint,bytes:Uint8Array){
  const {snapshot,resultSha256}=readWallSnapshot(job,bytes);
  const {review,rows,overlapSegmentCount,overlapUses}=readCapturedWallStationEvidence(snapshot.records,job.source.sourceSha256);
  if(!isDeepStrictEqual(review,snapshot.wallStationReview))throw invalid();
  const openingReview:ReturnType<typeof projectCadWallOpeningReview>|undefined=snapshot.wallOpeningReview;
  if(openingReview){
    const {openingTotal,openingRowsSampled,scannedWallCandidates,totalWallCandidates,pairs}=openingReview;
    const validCount=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;
    if(openingReview.geometryOnly!==true||!/^cad-building-quantities:[a-f0-9]{64}$/u.test(openingReview.openingSnapshotId)||
      ![openingTotal,openingRowsSampled,scannedWallCandidates,totalWallCandidates].every(validCount)||
      openingRowsSampled!==Math.min(openingTotal,CAD_WALL_OPENING_SAMPLE_LIMIT)||scannedWallCandidates>rows.length||
      totalWallCandidates!==rows.length||!Array.isArray(pairs)||pairs.length>Math.min(8,openingRowsSampled))throw invalid();
    const byId=new Map(rows.map(row=>[row.objectId,row.rawMeasurement.wallReview]));
    const distance=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
    for(const pair of pairs){
      const wall=byId.get(pair?.wallId);
      if(!wall||!/^cad-opening:[a-f0-9]{32}$/u.test(pair.openingId)||!sourceHandle.test(pair.openingHandle)||
        !isDeepStrictEqual(pair.wallHandles,[...new Set([wall.primaryHandle,wall.secondaryHandle])])||
        !distance(pair.distanceRaw)||(pair.distanceMeters!==null&&!distance(pair.distanceMeters))||
        (pair.projection!==undefined&&!isCadWallOpeningSpanProjection(pair.projection)))throw invalid();
    }
  }
  const {coverage:inventoryCoverage,reasons:inventoryReasons}=projectWallInventory(job,snapshot);
  const sharedEdges=new Map<string,{handle:string;segmentIndex:number;candidates:Set<string>;points:CadWallSourceSegmentEndpoints;uses:CadWallStationUse[]}>();
  for(const use of overlapUses){
    const {segmentKey,candidateKey,modelSpace,handle,segmentIndex,points}=use;
    if(!modelSpace||typeof handle!=="string"||!sourceHandle.test(handle)||!Number.isSafeInteger(segmentIndex)||segmentIndex<0)continue;
    if(!isCadWallSourceSegment(points))continue;
    const edge=sharedEdges.get(segmentKey)??{handle:handle.toUpperCase(),segmentIndex,candidates:new Set<string>(),points,uses:[]};
    edge.candidates.add(candidateKey);edge.uses.push(use);sharedEdges.set(segmentKey,edge);
  }
  const overlapEdgeSamples=[...sharedEdges.values()].filter(edge=>edge.candidates.size>1)
    .map(({handle,segmentIndex,candidates,points,uses})=>{
      const concurrency=projectWallEdgeConcurrency(uses);
      return {handle,segmentIndex,candidateCount:candidates.size,peakConcurrentCandidates:concurrency.peak,
        peakRanges:concurrency.ranges.slice(0,CAD_WALL_EDGE_MAX_DISPLAY_RANGES),peakRangeCount:concurrency.ranges.length,points,uses};
    })
    .filter(edge=>edge.peakConcurrentCandidates>=2)
    .sort((a,b)=>b.peakConcurrentCandidates-a.peakConcurrentCandidates||b.candidateCount-a.candidateCount||
      a.handle.localeCompare(b.handle)||a.segmentIndex-b.segmentIndex)
    .slice(0,8).map(({uses,...edge})=>{
      const ranges=cadWallOverlapRangesForEdge(uses);
      return {...edge,ranges:ranges.slice(0,CAD_WALL_EDGE_MAX_DISPLAY_RANGES),rangeCount:ranges.length};
    });
  const overlapSamples:string[][]=[],seen=new Set<string>();
  const overlapping=new Set(review.overlappingCandidateIds);
  for(const row of rows){
    if(overlapSamples.length>=8)break;
    if(!overlapping.has(row.objectId))continue;
    const wall=row.rawMeasurement.wallReview;
    // The CAD viewport can locate model-space entities by handle. A handle for
    // a paper-space layout cannot be promised a focus target in this view.
    const layout=wall.sourceScope?.containerName;
    if(wall.sourceScope?.containerType!=="layout"||typeof layout!=="string"||layout.toLowerCase()!=="model")continue;
    const handles=[wall.primaryHandle,wall.secondaryHandle];
    if(!handles.every(handle=>typeof handle==="string"&&sourceHandle.test(handle)))continue;
    const target=[...new Set(handles.map(handle=>handle.toUpperCase()))].sort();
    const key=target.join(":");
    if(seen.has(key))continue;
    seen.add(key);overlapSamples.push(target);
  }
  const caseKey=hash(JSON.stringify(["cad-wall-station-review.v1",job.organizationId,job.spaceId,job.projectId,job.resourceId,job.source.fileId]));
  return {kind:"cad-wall-situation-observation.v1" as const,caseKey,
    evidenceDigest:hash(JSON.stringify([caseKey,snapshot.snapshotId,resultSha256])),
    snapshotId:snapshot.snapshotId,sourceSha256:job.source.sourceSha256,
    reviewedCandidateCount:review.reviewedCandidateCount,overlapCount:review.overlappingCandidateIds.length,
    sharedOnlyCount:review.sharedOnlyCandidateIds.length,inventoryCoverage,inventoryReasons,overlapSegmentCount,overlapEdgeSamples,overlapSamples,
    ...(openingReview?{openingReview}:{}),quantityEligible:false as const};
}
