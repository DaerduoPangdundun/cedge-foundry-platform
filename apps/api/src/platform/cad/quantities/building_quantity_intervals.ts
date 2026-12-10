import {quantityAdd,quantityDecimal,quantityFormat,quantitySubtract,type QuantityDecimal} from "./quantity_decimal.js";

type NativeRow=Readonly<Record<string,string>>;
type Specification={kind:"diameter_nominal"|"diameter_external"|"section_size";primary:string;secondary:string|null;unit:string};
type Interval={index:number;rowId:string;start:QuantityDecimal;end:QuantityDecimal;length:QuantityDecimal;claimed:QuantityDecimal;
  runIndex:number;runCount:number;specification:Specification;specificationKey:string;annotationEntityIds:string[]};
const zero=quantityDecimal("0"),maximumRows=2000,maximumSpanWitnesses=65536;
const compare=(a:QuantityDecimal,b:QuantityDecimal)=>{const difference=a.n*b.d-b.n*a.d;return difference<0n?-1:difference>0n?1:0;};
// All inputs are bounded terminating decimals. Forty-eight places preserves the
// parser's entire accepted decimal range; no unit conversion or rounding occurs.
const exact=(value:QuantityDecimal)=>quantityFormat(value,48);
const total=(values:QuantityDecimal[])=>values.reduce(quantityAdd,zero);
function positive(value:string){const parsed=quantityDecimal(value);if(compare(parsed,zero)<=0)throw Error("Invalid native interval measurement");return parsed;}
function integer(value:string){if(!/^[1-9]\d{0,5}$/u.test(value))throw Error("Invalid native interval run");return Number(value);}
function identifiers(value:string|undefined){
  if(value===undefined)return [];
  const parsed:unknown=JSON.parse(value);
  if(!Array.isArray(parsed)||parsed.length>2000||parsed.some(id=>typeof id!=="string"||!/^cad-entity:[a-f0-9]{32}$/u.test(id)))throw Error("Invalid native interval annotation identity");
  return [...new Set(parsed as string[])];
}
function specification(row:NativeRow):Specification{
  if(row.specKind!=="diameter_nominal"&&row.specKind!=="diameter_external"&&row.specKind!=="section_size"||!row.unit)throw Error("Invalid native interval specification");
  return {kind:row.specKind,primary:exact(positive(row.valuePrimary!)),secondary:row.specKind==="section_size"?exact(positive(row.valueSecondary!)):null,unit:row.unit};
}

/** Native layout facts may live in evidence instead of table columns. Missing
 * frame, floor and placed-instance identities are never inferred from a layer. */
export function nativeSpecificationScope(row:NativeRow,sourceSha256:string,evidence:Record<string,unknown>){
  const raw=evidence.sourceScope;
  let native:Record<string,unknown>|null=null;
  if(raw!==undefined){
    if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid native specification scope");
    native=raw as Record<string,unknown>;
    if(native.sourceDrawingSha256!==sourceSha256||native.targetEntityId!==row.targetEntityId
      ||[native.containerType,native.containerName].some(value=>typeof value!=="string"||!value||value.length>256))throw Error("Mixed native specification scope");
  }
  const value=(key:"containerType"|"containerName")=>{
    if(row[key]&&native&&row[key]!==native[key])throw Error("Conflicting native interval instance witness");
    return row[key]||(native?.[key] as string|undefined)||null;
  };
  return {containerType:value("containerType"),containerName:value("containerName"),quantityScope:row.quantityScope||null};
}

/** Review a bounded selection from ONE verified native spec_segments snapshot.
 * targetEntityId is the source-bound native record identity, not a physical
 * pipe/duct identity. Never join by handle, layer, coordinates or specification.
 * A missing drawing/view scope stays missing; mathematical unions are raw
 * station coverage only and cannot authorize cross-view or installed totals.
 */
export function reviewBuildingQuantityIntervals(input:{sourceSha256:string;snapshotId:string;offset:number;totalRows:number;rows:readonly NativeRow[];includeSourceRows?:boolean}){
  const {sourceSha256,snapshotId,offset,totalRows,rows}=input;
  if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!snapshotId||snapshotId.length>256||!Number.isSafeInteger(offset)||offset<0
    ||!Number.isSafeInteger(totalRows)||totalRows<offset+rows.length||rows.length>maximumRows)throw Error("Invalid native interval selection");
  type Group={targetEntityId:string;targetLength:QuantityDecimal;handle:string|null;containerType:string|null;containerName:string|null;quantityScope:string|null;
    targetEntityType:string|null;targetLayer:string|null;intervals:Interval[];rowIds:string[];sourceRows:Array<{inputIndex:number;row:NativeRow}>;
    blocked:Array<{rowId:string;disposition:string}>;unitSources:Set<string>};
  const groups=new Map<string,Group>(),rowWitnesses=new Map<string,string>();
  for(let index=0;index<rows.length;index++){
    const row=rows[index]!;
    if(row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(row.targetEntityId??"")
      ||!/^cad-spec-segment:[a-f0-9]{32}$/u.test(row.segmentId??""))throw Error("Mixed or missing native interval identity");
    const evidence:unknown=JSON.parse(row.evidenceJson!);
    if(!evidence||typeof evidence!=="object"||Array.isArray(evidence)||(evidence as Record<string,unknown>).sourceDrawingSha256!==sourceSha256)throw Error("Mixed native interval source witness");
    const witness=evidence as Record<string,unknown>,targetLength=positive(row.targetLengthRaw!);
    if(witness.targetHandle!==undefined&&typeof witness.targetHandle!=="string"||row.targetHandle&&witness.targetHandle&&row.targetHandle!==witness.targetHandle)throw Error("Conflicting native interval target handle");
    const handle=row.targetHandle||typeof witness.targetHandle==="string"&&witness.targetHandle||null;
    const {containerType,containerName,quantityScope}=nativeSpecificationScope(row,sourceSha256,witness);
    const targetEntityType=row.targetEntityType||null,targetLayer=row.targetLayer||null;
    let group=groups.get(row.targetEntityId!);
    if(!group){group={targetEntityId:row.targetEntityId!,targetLength,handle,containerType,containerName,quantityScope,targetEntityType,targetLayer,
      intervals:[],rowIds:[],sourceRows:[],blocked:[],unitSources:new Set()};groups.set(row.targetEntityId!,group);}
    if(compare(group.targetLength,targetLength)!==0||group.handle!==handle||group.containerType!==containerType||group.containerName!==containerName
      ||group.quantityScope!==quantityScope||group.targetEntityType!==targetEntityType||group.targetLayer!==targetLayer)throw Error("Conflicting native interval instance witness");
    // Re-reading an identical native row is detectable duplication. The same row
    // ID with changed content is a broken snapshot, never another interval.
    const rowWitness=JSON.stringify(Object.entries(row).sort(([a],[b])=>a<b?-1:a>b?1:0)),previous=rowWitnesses.get(row.segmentId!);
    if(previous!==undefined&&previous!==rowWitness)throw Error("Conflicting native interval row identity");
    rowWitnesses.set(row.segmentId!,rowWitness);group.rowIds.push(row.segmentId!);
    if(input.includeSourceRows!==false)group.sourceRows.push({inputIndex:index,row:{...row}});
    group.unitSources.add(typeof witness.unitSource==="string"?witness.unitSource:"unknown");
    if(row.rowKind==="blocked_target"){group.blocked.push({rowId:row.segmentId!,disposition:row.disposition||"native_target_unresolved"});continue;}
    if(row.rowKind!=="candidate_segment")throw Error("Invalid native interval row kind");
    const start=quantityDecimal(row.startStationRaw!),end=positive(row.endStationRaw!),claimed=positive(row.candidateLengthRaw!);
    if(compare(start,zero)<0||compare(end,start)<=0||compare(end,targetLength)>0)throw Error("Native interval lies outside its target");
    const runIndex=integer(row.runIndex!),runCount=integer(row.runCount!);
    if(runIndex>runCount)throw Error("Invalid native interval run");
    const spec=specification(row);
    group.intervals.push({index,rowId:row.segmentId!,start,end,length:quantitySubtract(end,start),claimed,runIndex,runCount,specification:spec,
      specificationKey:JSON.stringify(spec),annotationEntityIds:identifiers(row.sourceAnnotationEntityIdsJson)});
  }
  let witnessCount=0;
  const targets=[...groups.values()].sort((a,b)=>a.targetEntityId<b.targetEntityId?-1:a.targetEntityId>b.targetEntityId?1:0).map(group=>{
    const events=new Map<string,{station:QuantityDecimal;add:Interval[];remove:Interval[]}>();
    const event=(station:QuantityDecimal)=>{const key=exact(station);let value=events.get(key);if(!value){value={station,add:[],remove:[]};events.set(key,value);}return value;};
    event(zero);event(group.targetLength);
    for(const interval of group.intervals){event(interval.start).add.push(interval);event(interval.end).remove.push(interval);}
    const sorted=[...events.values()].sort((a,b)=>compare(a.station,b.station)),active=new Map<number,Interval>();
    const spans:Array<{startStationRaw:string;endStationRaw:string;lengthRaw:string;relation:"gap"|"single_specification"|"repeated_same_specification"|"conflicting_specifications";
      sourceRowIds:string[];inputIndexes:number[];specifications:Specification[];sourceAnnotationEntityIds:string[]}>=[];
    let covered=zero,sameSpecOverlap=zero,conflictingOverlap=zero,gap=zero;
    for(let index=0;index<sorted.length-1;index++){
      const current=sorted[index]!,next=sorted[index+1]!;
      for(const interval of current.remove)active.delete(interval.index);
      for(const interval of current.add)active.set(interval.index,interval);
      const members=[...active.values()].sort((a,b)=>a.index-b.index),specs=new Map(members.map(value=>[value.specificationKey,value.specification]));
      witnessCount+=members.length;if(witnessCount>maximumSpanWitnesses)throw Error("Native interval review evidence exceeds budget");
      const length=quantitySubtract(next.station,current.station);
      const relation=members.length===0?"gap":specs.size>1?"conflicting_specifications":members.length>1?"repeated_same_specification":"single_specification";
      if(members.length)covered=quantityAdd(covered,length);else gap=quantityAdd(gap,length);
      if(relation==="repeated_same_specification")sameSpecOverlap=quantityAdd(sameSpecOverlap,length);
      if(relation==="conflicting_specifications")conflictingOverlap=quantityAdd(conflictingOverlap,length);
      spans.push({startStationRaw:exact(current.station),endStationRaw:exact(next.station),lengthRaw:exact(length),relation,
        sourceRowIds:[...new Set(members.map(value=>value.rowId))],inputIndexes:members.map(value=>value.index),specifications:[...specs.values()],
        sourceAnnotationEntityIds:[...new Set(members.flatMap(value=>value.annotationEntityIds))]});
    }
    const runCounts=new Set(group.intervals.map(value=>value.runCount)),runIndexes=new Set(group.intervals.map(value=>value.runIndex));
    const targetRunSelectionComplete=group.blocked.length===0&&runCounts.size===1&&runIndexes.size===[...runCounts][0];
    const claimed=total(group.intervals.map(value=>value.claimed)),endpointSum=total(group.intervals.map(value=>value.length));
    const rowLengthDeltas=group.intervals.filter(value=>compare(value.claimed,value.length)!==0).map(value=>({sourceRowId:value.rowId,inputIndex:value.index,
      nativeCandidateLengthRaw:exact(value.claimed),endpointLengthRaw:exact(value.length),nativeMinusEndpointRaw:exact(quantitySubtract(value.claimed,value.length))}));
    return {targetEntityId:group.targetEntityId,targetHandle:group.handle,targetEntityType:group.targetEntityType,targetLayer:group.targetLayer,sourceRowIds:group.rowIds,sourceRows:group.sourceRows,
      scope:{containerType:group.containerType,containerName:group.containerName,quantityScope:group.quantityScope,identityBasis:"source_bound_native_target_entity" as const,physicalInstanceConfirmed:false},
      targetLengthRaw:exact(group.targetLength),unitSources:[...group.unitSources].sort(),spans,blockedRows:group.blocked,rowLengthDeltas,
      rawLengths:{nativeClaimSum:exact(claimed),endpointLengthSum:exact(endpointSum),coveredUnion:exact(covered),overlapExcess:exact(quantitySubtract(endpointSum,covered)),
        repeatedSameSpecificationCoverage:exact(sameSpecOverlap),conflictingSpecificationCoverage:exact(conflictingOverlap),unselectedOrUncovered:exact(gap)},
      targetRunSelectionComplete,targetIntervalCoverageComplete:targetRunSelectionComplete&&compare(gap,zero)===0,
      reviewRequired:true,quantityEligible:false,scopeAdditive:false,approvedQuantity:null,normalizedLengthM:null};
  });
  return {schemaVersion:"cad-building-quantity-interval-review.v1" as const,sourceSha256,snapshotId,
    selection:{offset,returnedRows:rows.length,totalRows,complete:offset===0&&rows.length===totalRows},targets,
    quantityEligible:false,scopeAdditive:false,approvedQuantity:null,
    boundary:"Raw station coverage of individual native targets; no cross-target, cross-view, physical-instance or installed quantity total"};
}
