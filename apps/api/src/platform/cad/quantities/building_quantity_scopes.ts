import {createHash} from "node:crypto";
type Row=Record<string,string>;
const frameId=/^cad-source-frame:[a-f0-9]{32}$/u,entityId=/^cad-entity:[a-f0-9]{32}$/u;
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid native source frame evidence");return value as Record<string,unknown>;};
function parsed(value:string){if(Buffer.byteLength(value)>32768)throw Error("Native source frame evidence exceeds business budget");return object(JSON.parse(value));}

/** Validate native whole-geometry membership; no geometry is recomputed here. */
export function reviewBuildingQuantityScope(row:Row,sha:string,table:string,rowId:string):(Record<string,unknown>&{sourceFrameId:string|null})|null{
  const keys=["sourceFrameId","scopeStatus","scopeReviewJson"];
  if(keys.every(key=>row[key]===undefined))return null; // Prior native schema is readable.
  if(keys.some(key=>typeof row[key]!=="string"))throw Error("Incomplete native source frame scope");
  const value=parsed(row.scopeReviewJson!);
  const ids=value.frameIds;
  if(value.schemaVersion!=="cad-source-frame-scope.v1"||value.sourceSha256!==sha||value.drawingId!==`cad-drawing:${sha.slice(0,32)}`
    ||value.sourceTable!==table||value.sourceRowId!==rowId||value.targetEntityId!==(table==="spec_segments"?row.targetEntityId:null)
    ||value.methodVersion!=="source-role-outline-insert-scope-v1"||value.status!==row.scopeStatus
    ||!["unique_inside","multiple_inside","not_proven_inside","unresolved_geometry"].includes(String(value.status))
    ||!Array.isArray(ids)||ids.length>256||ids.some(id=>typeof id!=="string"||!frameId.test(id))||new Set(ids).size!==ids.length
    ||["authoritative","fullGeometryEstablished","recognizedFrameProjectionComplete"].some(key=>typeof value[key]!=="boolean")
    ||typeof value.reason!=="string"||typeof value.containmentBasis!=="string"||typeof value.sourceFrameRolePolicy!=="string"
    ||value.roomIdentityEstablished!==false||value.scopeAdditive!==false||value.quantityEligible!==false||value.installationMultiplier!==null)
    throw Error("Native source frame scope binding changed");
  const unique=value.status==="unique_inside";
  if(unique&&(!value.authoritative||!value.fullGeometryEstablished||!value.recognizedFrameProjectionComplete||ids.length!==1)
    ||value.authoritative!==unique||value.status==="multiple_inside"&&ids.length<2
    ||!["unique_inside","multiple_inside"].includes(String(value.status))&&ids.length!==0
    ||row.sourceFrameId!==(unique?ids[0]:""))throw Error("Native source frame scope authority changed");
  return {...value,sourceFrameId:row.sourceFrameId||null};
}

/** Source frame occurrences remain source evidence, not a room or a quantity. */
export function projectBuildingSourceFrame(row:Row,sha:string,snapshotId:string){
  const plane=parsed(row.planeEvidenceJson!),role=parsed(row.roleEvidenceJson!);
  const path:unknown=JSON.parse(row.insertPathJson!),corners:unknown=JSON.parse(row.cornersWcsJson!);
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!frameId.test(row.frameId!)||!entityId.test(row.sourceOutlineEntityId!)
    ||!/^\d+$/u.test(row.sourceOutlineOrdinal!)||!row.sourceContainerName||!row.layoutName||!["layout","block"].includes(row.sourceContainerType!)
    ||row.methodVersion!=="source-role-outline-insert-scope-v1"||!["supported","nonfinite","degenerate","non_horizontal","non_convex"].includes(row.status!)
    ||!Array.isArray(path)||path.length>32||!Array.isArray(corners)||corners.length!==4||corners.some(p=>!Array.isArray(p)||p.length!==3||p.some(n=>typeof n!=="number"||!Number.isFinite(n)))
    ||plane.coordinateContract!=="published_native_ocs_insert_transform_v2"||plane.sourceClosedFourStraightVertices!==true||plane.bboxSubstitutionUsed!==false
    ||plane.horizontalEstablished!==(row.status==="supported")||typeof plane.planeZ!=="number"||!Number.isFinite(plane.planeZ)||typeof plane.toleranceRaw!=="number"||!Number.isFinite(plane.toleranceRaw)||plane.toleranceRaw<0
    ||!["source_outline_layer_role_title_block","source_INSERT_layer_role_title_block","source_yichutu_yct_INSERT_role"].includes(String(role.basis))
    ||!entityId.test(String(role.roleSourceEntityId))||role.genericRectanglePromoted!==false||role.roomIdentityEstablished!==false||role.quantityEligible!==false)
    throw Error("Native source frame occurrence binding changed");
  const identityPath=path.map(value=>{const step=object(value);if(!entityId.test(String(step.entityId))||![step.row,step.column].every(n=>Number.isSafeInteger(n)&&Number(n)>=0)||typeof step.handle!=="string")throw Error("Invalid native frame INSERT occurrence");
    return {column:step.column,entityId:step.entityId,row:step.row};});
  const expected="cad-source-frame:"+createHash("sha256").update(JSON.stringify([sha,row.sourceOutlineEntityId,row.layoutName,identityPath])).digest("hex").slice(0,32);
  if(row.frameId!==expected)throw Error("Native source frame occurrence identity changed");
  return {objectId:row.frameId,objectType:"source_frame",label:row.layoutName,sourceSha256:sha,sourceTable:"source_frames",sourceRowId:row.frameId,sourceSnapshotId:snapshotId,
    sourceLayer:row.sourceLayer||"",sourceHandles:[row.sourceOutlineHandle].filter(Boolean),scope:{containerType:"layout",containerName:row.layoutName,quantityScope:"source_frame_occurrence"},
    frameReview:{sourceOutlineEntityId:row.sourceOutlineEntityId,sourceOutlineOrdinal:row.sourceOutlineOrdinal,sourceContainerType:row.sourceContainerType,sourceContainerName:row.sourceContainerName,
      layoutName:row.layoutName,insertPath:path,cornersWcs:corners,plane,role,methodVersion:row.methodVersion,status:row.status},
    calculations:[],classificationStatus:"source_frame_evidence",calculationStatus:"needs_review",approvedQuantity:null,installationQuantity:null,
    quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
}
