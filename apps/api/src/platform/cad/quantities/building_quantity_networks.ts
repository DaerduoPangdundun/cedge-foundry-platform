import type {QuantityFact} from "./building_quantity_engine.js";
import {quantityDecimal} from "./quantity_decimal.js";

type NativeRow=Readonly<Record<string,string>>;
type NetworkInput={sourceSha256:string;snapshotId:string;offset:number;totalRows:number;rows:readonly NativeRow[];
  quantityCoverage?:{snapshotId:string;rows:readonly NativeRow[]}};
const entityId=/^cad-entity:[a-f0-9]{32}$/u,networkId=/^cad-spec-network:[a-f0-9]{32}$/u;
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
function evidence(value:string|undefined){
  if(!value||value.length>512*1024)throw Error("Invalid native network evidence");
  const parsed:unknown=JSON.parse(value);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error("Invalid native network evidence");
  return parsed as Record<string,unknown>;
}
function count(value:unknown):number{
  if(typeof value!=="string"&&typeof value!=="number"||value===""||!Number.isSafeInteger(Number(value))||Number(value)<0)throw Error("Invalid native network count");
  return Number(value);
}
const optionalCount=(value:unknown)=>value===undefined||value===""?null:count(value);
function measurement(value:string){const parsed=quantityDecimal(value);if(parsed.n<0n)throw Error("Invalid native network length");return value;}
function ids(value:unknown):string[]{
  if(!Array.isArray(value)||value.length>100||value.some(id=>typeof id!=="string"||!entityId.test(id)))throw Error("Invalid native network member identities");
  return value as string[];
}
function boolean(value:string){if(value!=="true"&&value!=="false")throw Error("Invalid native network review flag");return value==="true";}
function assertSource(witness:Record<string,unknown>,sha:string){
  for(const value of [witness.sourceDrawingSha256,witness.drawingSourceSha256,object(witness.projectUnitPolicy).sourceDrawingSha256])
    if(value!==undefined&&value!==sha)throw Error("Mixed native network source witness");
}
function coverage(input:NetworkInput){
  if(!input.quantityCoverage)return null;
  const {rows,snapshotId}=input.quantityCoverage;
  if(!snapshotId||snapshotId.length>256||rows.length!==1)throw Error("Invalid native quantity coverage selection");
  const row=rows[0]!;
  if(row.drawingSourceSha256!==input.sourceSha256||row.drawingId!==`cad-drawing:${input.sourceSha256.slice(0,32)}`)throw Error("Mixed native quantity coverage source");
  const witness=evidence(row.evidenceJson);assertSource(witness,input.sourceSha256);
  return {sourceSnapshotId:snapshotId,sourceRowId:row.coverageId!,scope:row.scope||null,methodVersion:row.methodVersion||null,
    quantityExpansionComplete:boolean(row.quantityExpansionComplete!),quantityExpansionStatus:row.quantityExpansionStatus||null,
    insertInstanceCount:optionalCount(row.insertInstanceCount),nestedInsertExpansionApplied:boolean(row.nestedInsertExpansionApplied!),
    professionalClassificationApplied:false as const,establishesNetworkMembership:false as const,
    unitPolicyRevision:typeof object(witness.projectUnitPolicy).revision==="string"?String(object(witness.projectUnitPolicy).revision):null};
}

/** Review ONE verified native spec_networks page. No coordinate-based joins,
 * physical connectivity decisions, length deduplication or cross-row totals.
 * A caller must verify the full page source SHA and native snapshot first;
 * the current native network row only contains the shortened drawing ID.
 */
export function reviewBuildingQuantityNetworks(input:NetworkInput){
  const {sourceSha256:sha,snapshotId,offset,totalRows,rows}=input;
  if(!/^[a-f0-9]{64}$/u.test(sha)||!snapshotId||snapshotId.length>256||!Number.isSafeInteger(offset)||offset<0
    ||!Number.isSafeInteger(totalRows)||totalRows<offset+rows.length||rows.length>200)throw Error("Invalid native network selection");
  const quantityCoverage=coverage(input),rowWitnesses=new Map<string,string>();
  const records=rows.map(row=>{
    if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!networkId.test(row.specNetworkId??""))throw Error("Mixed or missing native network identity");
    const witness=evidence(row.evidenceJson);assertSource(witness,sha);
    if(witness.crossLayerConnectionsAllowed!==false||witness.visualIntersectionsMergeNetwork!==false
      ||typeof witness.boundary!=="string"||!witness.boundary||row.methodVersion!==witness.methodVersion)throw Error("Unsupported native network connectivity witness");
    const policyRevision=object(witness.projectUnitPolicy).revision;
    if(quantityCoverage?.unitPolicyRevision&&policyRevision!==quantityCoverage.unitPolicyRevision)throw Error("Mixed native network unit-policy snapshots");
    const literal=JSON.stringify(Object.entries(row).sort(([a],[b])=>a<b?-1:a>b?1:0)),previous=rowWitnesses.get(row.specNetworkId!);
    if(previous!==undefined&&previous!==literal)throw Error("Conflicting native network row identity");
    rowWitnesses.set(row.specNetworkId!,literal);
    const members=ids(witness.entityIds),measured=ids(witness.measuredEntityIds),selectedMemberIds=[...new Set(members)];
    const nativeMemberCount=count(row.entityCount),measuredMemberCount=count(row.measuredEntityCount);
    if(measuredMemberCount>nativeMemberCount||members.length>nativeMemberCount||measured.length>measuredMemberCount
      ||typeof witness.entityIdsTruncated!=="boolean")throw Error("Conflicting native network member counts");
    const unitSource=witness.unitSource===undefined?"unknown":witness.unitSource;
    if(typeof unitSource!=="string"||!["insunits","project_default","project_source_override","unknown"].includes(unitSource))throw Error("Invalid native network unit source");
    // The current producer always emits a boolean. An older profile without
    // this witness remains readable, but absence cannot establish no conflict.
    let unitConflictDetected:boolean|null;
    if(!Object.hasOwn(witness,"unitConflictDetected")&&row.methodVersion==="conservative-spec-network-v4")unitConflictDetected=null;
    else if(typeof witness.unitConflictDetected!=="boolean")throw Error("Invalid native network unit conflict witness");
    else unitConflictDetected=witness.unitConflictDetected;
    const normalizedLengthM=row.lengthSumNormalizedM?.trim()?measurement(row.lengthSumNormalizedM):null;
    if(normalizedLengthM&&(unitSource==="unknown"||row.normalizationStatus!=="complete"))throw Error("Unconfirmed native network units contain a metric value");
    const pathLength=measurement(row.lengthSumRaw!),quantityInputs:Record<string,QuantityFact>={};
    if(normalizedLengthM&&unitConflictDetected===false)quantityInputs.pathLength={value:normalizedLengthM,unit:"m",basis:"geometry_path_length",
      witness:{sourceSha256:sha,snapshotId,table:"spec_networks",rowId:row.specNetworkId!,field:"lengthSumNormalizedM",kind:"native_geometry"}};
    const plane=witness.networkPlaneZRaw;
    if(plane!==undefined&&plane!==null&&(typeof plane!=="number"||!Number.isFinite(plane)))throw Error("Invalid native network plane witness");
    const measuredMemberIndexes=measured.flatMap(id=>{const index=selectedMemberIds.indexOf(id);return index<0?[]:[index];});
    const unlistedMeasuredMemberIds=measured.filter(id=>!selectedMemberIds.includes(id));
    const memberListComplete=!witness.entityIdsTruncated&&members.length===nativeMemberCount&&selectedMemberIds.length===nativeMemberCount;
    return {objectId:row.specNetworkId!,sourceSha256:sha,sourceTable:"spec_networks" as const,sourceRowId:row.specNetworkId!,sourceSnapshotId:snapshotId,
      sourceLayer:row.layer||"",sourceHandles:[] as string[],nativeScope:{containerType:null,containerName:row.containerName||null,quantityScope:null},
      specification:{kind:row.specKind||null,primary:row.valuePrimary||null,secondary:row.valueSecondary||null,unit:row.unit||null,source:row.specSource||null,status:row.specStatus||null},
      rawMeasurement:{pathLength,normalizedLengthM,unitSource},quantityInputs,
      networkReview:{schemaVersion:"cad-building-network-row-review.v1" as const,nativeMemberCount,measuredMemberCount,selectedMemberIds,
        measuredMemberIndexes,unlistedMeasuredMemberIds,memberIdsTruncated:witness.entityIdsTruncated,memberListComplete,
        scopeEstablished:false as const,missingScopeFields:["containerType","placedInstanceIdentity","viewIdentity"],networkPlaneZRaw:plane??null,
        nodeCount:count(row.endpointNodeCount),openEndpointCount:count(row.openEndpointCount),branchNodeCount:count(row.junctionNodeCount),
        endpointToSegmentContactCount:count(row.endpointToSegmentContactCount),interiorIntersectionCandidateCount:optionalCount(witness.interiorIntersectionCandidateCount),
        curveIntersectionCandidateCount:optionalCount(witness.curveIntersectionCandidateCount),connectionToleranceRaw:row.connectionTolerance||null,
        closedLoop:null,closedLoopEvidenceAvailable:false as const,directlyAnnotatedMemberCount:count(row.directlyAnnotatedEntityCount),
        propagatedMemberCount:count(row.propagatedEntityCount),nativeReviewRequired:boolean(row.reviewRequired!),unitConflictDetected,
        duplicateSourceRow:false,repeatedMemberIndexes:selectedMemberIds.flatMap((id,index)=>members.indexOf(id)!==members.lastIndexOf(id)?[index]:[]),conflictingMemberScopeIndexes:[] as number[],
        geometryOnly:true as const,physicalConnectionsConfirmed:false as const,alongRunSpecificationCoverageEstablished:false as const,
        nativeLengthBasis:"sum_of_native_member_geometry_lengths_not_union" as const,
        connectivityBoundary:witness.boundary,methodVersion:row.methodVersion!,spatialConnectivityReviewRequired:witness.spatialConnectivityReviewRequired===true,
        status:unitConflictDetected===null?"unit_conflict_unreported":row.specStatus==="conflict"?"specification_conflict":!memberListComplete?"member_list_incomplete":"geometric_component_review"},
      approvedQuantity:null,installationQuantity:null,quantityEligible:false as const,scopeAdditive:false as const,professionalObjectIdentityConfirmed:false as const};
  });
  const occurrences=new Map<string,Array<{recordIndex:number;memberIndex:number;scope:string}>>(),rowCounts=new Map<string,number>();
  records.forEach((record,recordIndex)=>{
    rowCounts.set(record.sourceRowId,(rowCounts.get(record.sourceRowId)??0)+1);
    const scope=JSON.stringify([record.nativeScope.containerName,record.sourceLayer,record.networkReview.networkPlaneZRaw]);
    record.networkReview.selectedMemberIds.forEach((id,memberIndex)=>{const found=occurrences.get(id)??[];found.push({recordIndex,memberIndex,scope});occurrences.set(id,found);});
  });
  for(const found of occurrences.values())if(found.length>1)for(const item of found){
    const review=records[item.recordIndex]!.networkReview;
    if(found.some(other=>other.recordIndex!==item.recordIndex&&other.scope===item.scope))review.repeatedMemberIndexes.push(item.memberIndex);
    if(found.some(other=>other.scope!==item.scope))review.conflictingMemberScopeIndexes.push(item.memberIndex);
  }
  for(const record of records){
    const review=record.networkReview;review.duplicateSourceRow=rowCounts.get(record.sourceRowId)!>1;
    review.repeatedMemberIndexes=[...new Set(review.repeatedMemberIndexes)];
    if(review.duplicateSourceRow||review.repeatedMemberIndexes.length||review.conflictingMemberScopeIndexes.length)review.status="source_member_identity_review";
  }
  return {schemaVersion:"cad-building-quantity-network-review.v1" as const,records,
    coverage:{sourceSha256:sha,sourceSnapshotId:snapshotId,selection:{offset,returnedRows:rows.length,totalRows,complete:offset===0&&rows.length===totalRows},
      sourceMemberIdentityCheckScope:"selected_explicit_native_member_ids_only" as const,allSelectedMemberListsComplete:records.every(row=>row.networkReview.memberListComplete),
      physicalOverlapCheckComplete:false as const,physicalConnectionCheckComplete:false as const,quantityCoverage,
      scopeAdditive:false as const,drawingBoqComplete:false as const,approvedQuantity:null}};
}

export type BuildingQuantityNetworkReview=ReturnType<typeof reviewBuildingQuantityNetworks>;
