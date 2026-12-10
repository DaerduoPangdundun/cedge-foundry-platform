import {BUILDING_QUANTITY_TABLES,buildingQuantityBusinessProjection,queryBuildingQuantityTable,type NativeQuantityPage} from "../../platform/cad/quantities/building_quantity_native.js";

type Preview=(table:string,limit:number,filters?:Record<string,string|string[]>,fieldNames?:string[],paging?:{offset:number;expectedSnapshotId?:string})=>Promise<NativeQuantityPage>;
/** Compatibility facade only; the CAD owner and free application share one quantity implementation. */
export async function cadBuildingQuantityEvidence(record:Record<string,unknown>,preview:Preview,signal?:AbortSignal){
  const table=String(record.table);
  if(!BUILDING_QUANTITY_TABLES.has(table))throw Error("Unknown building quantity business table");
  const limit=record.limit??50,offset=record.offset??0;
  if(typeof limit!=="number"||!Number.isSafeInteger(limit)||limit<1||limit>200||typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0)
    throw Error("Invalid building quantity row window");
  if(record.fieldNames!==undefined&&(!Array.isArray(record.fieldNames)||record.fieldNames.length))throw Error("Building quantity tables publish their complete bounded business fields");
  const unsupported=["entityIds","textContains","annotationHandle","annotationEntityId","definitionName","metricKind","normalizedUnit","specKind","fileName"].filter(key=>record[key]!==undefined);
  if(unsupported.length)throw Error("Unsupported building quantity filters: "+unsupported.join(", "));
  signal?.throwIfAborted();
  const metadata=await preview("drawings",1,undefined,["sha256","drawingId"],{offset:0});
  const sourceSha256=metadata.page?.sourceSha256,shaIndex=metadata.fields.findIndex(field=>field.name==="sha256");
  if(metadata.ok!==true||!sourceSha256||!/^[a-f0-9]{64}$/u.test(sourceSha256)||metadata.rows.length!==1||shaIndex<0||metadata.rows[0]?.[shaIndex]!==sourceSha256
    ||record.expectedSourceSha256!==undefined&&record.expectedSourceSha256!==sourceSha256)throw Error("Building quantity source does not match the authorized drawing");
  const filters:Record<string,string|string[]>={};
  for(const key of ["quantitySource","sourceFrameId","targetEntityId","layer","containerType","containerName","entityType","handle"]){
    const value=record[key];if(value===undefined)continue;if(typeof value!=="string"||!value||value.length>256)throw Error("Invalid building quantity source filter");filters[key]=value;
  }
  const result=await queryBuildingQuantityTable({sourceSha256,table,limit,offset,
    expectedSnapshotId:typeof record.expectedSnapshotId==="string"?record.expectedSnapshotId:undefined,filters,
    query:async query=>{signal?.throwIfAborted();const value=await preview(query.table,query.limit,query.filters,query.fieldNames,{offset:query.offset,expectedSnapshotId:query.expectedSnapshotId});
      signal?.throwIfAborted();return {...value,sourceSha256:value.page?.sourceSha256};}});
  signal?.throwIfAborted();const {records,...projected}=buildingQuantityBusinessProjection(result);
  return {...projected,rows:records,sourceTable:table,requiresHumanReview:true,interpretationStatus:"source_bound_building_quantity_candidates"};
}
