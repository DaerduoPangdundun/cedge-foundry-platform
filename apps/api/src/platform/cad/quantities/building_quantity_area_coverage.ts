import {reviewNativeSourceMembershipCoverage} from '#shared/agents';
import {createHash} from "node:crypto";

type ObjectValue=Record<string,unknown>;
const object=(value:unknown):ObjectValue=>{if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid native area assembly metadata");return value as ObjectValue;};
const integer=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const sha=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const countKeys=["sourceLineRecordCount","sourceSegmentsAvailable","sourceSegmentsUsed","sourceSegmentLimit","splitPieceCount","splitPieceLimit","directedGraphEdgesAvailable","directedGraphEdgesVisited","faceWalkCount","faceWalkEdgeLimit","faceWalkEdgeLimitHitCount","incompleteFaceWalkCount","assembledOutlineCount","syntheticClosureEdgeCount","syntheticClosureLimit"];
const booleanKeys=["sourceInputComplete","faceTraversalComplete","faceOutputLimitApplied","syntheticClosureLimitReached","outlineInventoryCompleteWithinDeclaredPolicy"];
const boundaryWorkKeys=["boundaryValidationWorkChecks","boundaryValidationWorkLimit","boundaryValidationWorkLimitHitCount"];
const optionalCounts=["assemblyWorkChecks","assemblyWorkLimit","pendingCutLimit","boundaryVertexLimit","boundaryVertexLimitHitCount",...boundaryWorkKeys];
const optionalBooleans=["assemblyWorkLimitReached","pendingCutLimitReached","splitPieceLimitReached"];
function metadata(value:unknown,sourceSha256:string,snapshotId:string,table:string){
  if(value===undefined)return null;
  const m=object(value),allowed=["schemaVersion","sourceSha256","kernelSha256","snapshotId","table","spaceAssemblyCoverage"];
  if(Object.keys(m).some(key=>!allowed.includes(key))||m.schemaVersion!=="cad-native-preview-metadata.v1"||m.sourceSha256!==sourceSha256||!sha(m.kernelSha256)||m.snapshotId!==snapshotId||m.table!==table)
    throw Error("Native area assembly metadata source or snapshot mismatch");
  if(table!=="spaces"&&m.spaceAssemblyCoverage!==undefined)throw Error("Native area assembly metadata belongs to another table");
  return m;
}
function coverage(value:unknown,sourceSha256:string){
  // The existing CAD HTTP table transport already has this 16 MiB ceiling.
  const incoming=object(value);
  if(Object.hasOwn(incoming,'sourceMembershipProjection'))reviewNativeSourceMembershipCoverage(incoming.sourceMembershipProjection);
  const bytes=JSON.stringify(value);if(typeof bytes!=="string"||Buffer.byteLength(bytes)>16*1024*1024)throw Error("Native area assembly metadata exceeds the CAD table budget");
  const c=object(JSON.parse(bytes)),keys=["version","sourceSha256","scope","sourceGraphCompleteMeaning","faceTraversalCompletenessConservative","outlineInventoryCompleteWithinDeclaredPolicy","scopeCount","nonBlockLineRecordCount","excludedNonHorizontalLineRecordCount","scopes","roomInventoryComplete","professionalRoomAcceptance"];
  if(Object.keys(c).length!==keys.length+(Object.hasOwn(c,'sourceMembershipProjection')?1:0)||keys.some(key=>!Object.hasOwn(c,key))||c.version!=="native-LINE-assembly-coverage-v1"||c.sourceSha256!==sourceSha256||c.scope!=="non_block_horizontal_LINE_assembly_with_declared_geometry_policy"||c.sourceGraphCompleteMeaning!=="source_segment_input_only"||c.faceTraversalCompletenessConservative!==true||typeof c.outlineInventoryCompleteWithinDeclaredPolicy!=="boolean"||c.roomInventoryComplete!==false||c.professionalRoomAcceptance!==false||!Array.isArray(c.scopes)||!integer(c.scopeCount)||c.scopeCount!==c.scopes.length||!integer(c.nonBlockLineRecordCount)||!integer(c.excludedNonHorizontalLineRecordCount))throw Error("Invalid native area assembly coverage");
  const scopes=c.scopes.map(value=>{
    const s=object(value),allowed=["containerName","planeElevationRaw",...countKeys,...booleanKeys,...optionalCounts,...optionalBooleans];
    if(Object.keys(s).some(key=>!allowed.includes(key))||typeof s.containerName!=="string"||!s.containerName||typeof s.planeElevationRaw!=="number"||!Number.isFinite(s.planeElevationRaw)||countKeys.some(key=>!integer(s[key]))||booleanKeys.some(key=>typeof s[key]!=="boolean")||optionalCounts.some(key=>s[key]!==undefined&&!integer(s[key]))||optionalBooleans.some(key=>s[key]!==undefined&&typeof s[key]!=="boolean"))throw Error("Invalid native area assembly scope");
    if((s.syntheticClosureEdgeCount as number)>(s.syntheticClosureLimit as number)||(s.sourceSegmentsUsed as number)>(s.sourceSegmentsAvailable as number)||s.outlineInventoryCompleteWithinDeclaredPolicy===true&&(s.sourceInputComplete!==true||s.faceTraversalComplete!==true||s.faceOutputLimitApplied===true||s.syntheticClosureLimitReached===true||optionalBooleans.some(key=>s[key]===true)))throw Error("Contradictory native area assembly scope");
    if(["assemblyWorkChecks","assemblyWorkLimit","assemblyWorkLimitReached"].some(key=>s[key]!==undefined)&&["assemblyWorkChecks","assemblyWorkLimit","assemblyWorkLimitReached"].some(key=>s[key]===undefined))throw Error("Incomplete native area assembly work budget");
    if((s.pendingCutLimit===undefined)!==(s.pendingCutLimitReached===undefined))throw Error("Incomplete native area assembly cut budget");
    if((s.boundaryVertexLimit===undefined)!==(s.boundaryVertexLimitHitCount===undefined)||s.boundaryVertexLimit!==undefined&&(s.boundaryVertexLimit===0||Number(s.boundaryVertexLimitHitCount)>Number(s.faceWalkCount)||Number(s.boundaryVertexLimitHitCount)>0&&s.outlineInventoryCompleteWithinDeclaredPolicy===true))throw Error("Invalid native area boundary vertex budget");
    if(boundaryWorkKeys.some(key=>s[key]!==undefined)&&(boundaryWorkKeys.some(key=>s[key]===undefined)||s.boundaryValidationWorkLimit===0||Number(s.boundaryValidationWorkChecks)>Number(s.boundaryValidationWorkLimit)||Number(s.boundaryValidationWorkLimitHitCount)>Number(s.faceWalkCount)||Number(s.boundaryValidationWorkLimitHitCount)>0&&(s.boundaryValidationWorkChecks!==s.boundaryValidationWorkLimit||s.outlineInventoryCompleteWithinDeclaredPolicy===true)))throw Error("Invalid native area boundary validation budget");
    return s;
  });
  const names=scopes.map(s=>JSON.stringify([s.containerName,s.planeElevationRaw]));
  if(new Set(names).size!==names.length||c.outlineInventoryCompleteWithinDeclaredPolicy!==scopes.every(s=>s.outlineInventoryCompleteWithinDeclaredPolicy===true)||scopes.reduce((n,s)=>n+(s.sourceLineRecordCount as number),0)+(c.excludedNonHorizontalLineRecordCount as number)!==c.nonBlockLineRecordCount)throw Error("Native area assembly inventory mismatch");
  const reasons=new Set<string>();
  if(!c.outlineInventoryCompleteWithinDeclaredPolicy)reasons.add("native_outline_inventory_incomplete");
  for(const s of scopes){
    if(!s.sourceInputComplete)reasons.add("source_segment_limit_reached");
    for(const [key,reason]of [["assemblyWorkLimitReached","assembly_work_limit_reached"],["pendingCutLimitReached","pending_cut_limit_reached"],["splitPieceLimitReached","split_piece_limit_reached"],["faceOutputLimitApplied","face_output_limit_applied"],["syntheticClosureLimitReached","synthetic_closure_limit_reached"]])if(s[key!]===true)reasons.add(reason!);
    if(!s.faceTraversalComplete)reasons.add("face_traversal_incomplete");
    if((s.faceWalkEdgeLimitHitCount as number)>0)reasons.add("face_walk_limit_reached");
    if(Number(s.boundaryVertexLimitHitCount)>0)reasons.add("boundary_vertex_limit_reached");
    if(Number(s.boundaryValidationWorkLimitHitCount)>0)reasons.add("boundary_validation_work_limit_reached");
  }
  return {nativeCoverage:c,reasonCodes:[...reasons].sort(),outlineInventoryCompleteWithinDeclaredPolicy:c.outlineInventoryCompleteWithinDeclaredPolicy as boolean};
}
/** Native policy coverage is independent of returned face rows and engineering acceptance. */
export function buildingAreaAssemblyReview(input:{sourceSha256:string;nativeSnapshotId:string;unitMetadataSnapshotId:string;nativeMetadata:unknown;unitMetadata:unknown}){
  const m=metadata(input.nativeMetadata,input.sourceSha256,input.nativeSnapshotId,"spaces"),u=metadata(input.unitMetadata,input.sourceSha256,input.unitMetadataSnapshotId,"drawings");
  if(m&&u&&m.kernelSha256!==u.kernelSha256)throw Error("Native area assembly unit metadata runtime changed");
  const bound={schemaVersion:"cad-building-area-assembly-review.v1" as const,sourceSha256:input.sourceSha256,nativeSnapshotId:input.nativeSnapshotId,unitMetadataSnapshotId:input.unitMetadataSnapshotId,scope:"whole_source_non_block_horizontal_LINE_assembly" as const,roomInventoryComplete:false as const,professionalRoomAcceptance:false as const,quantityEligible:false as const};
  if(m?.spaceAssemblyCoverage===undefined)return {...bound,status:"unavailable" as const,outlineInventoryCompleteWithinDeclaredPolicy:null,nativeCoverage:null,reasonCodes:["native_assembly_coverage_not_provided"]};
  if(!u)throw Error("Native area assembly unit metadata binding missing");
  return {...bound,status:"available" as const,...coverage(m.spaceAssemblyCoverage,input.sourceSha256)};
}
export function areaAssemblyReviewFingerprint(value:ReturnType<typeof buildingAreaAssemblyReview>){
  const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])):v;
  return createHash("sha256").update(JSON.stringify(ordered(value))).digest("hex");
}
