import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";
import {isElectricalReviewSchema,electricalReviewModelPacket,electricalReviewRowForModel} from "./platform_agent_electrical_review_model_packet.js";
import {sourceBomModelPacket} from "./platform_agent_source_bom_model_packet.js";
import {sourceBomRowForModel} from "./platform_agent_bom_evidence_contract.js";

/** Called only after the existing tenant, actor, binding and sealed-byte checks. */
export function historicalElectricalFacts(result:Record<string,unknown>):Record<string,unknown>|null{
 const nested=result.operation==="inspect"?recordValue(recordValue(result.sourceElectricalReview).status==="read"?result.sourceElectricalReview:result.sourcePartsList):result;
 const table=["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"].includes(String(nested.schema));
 if(result.ok!==true||result.kind!=="agent_cad"||(!table&&!isElectricalReviewSchema(nested.schema))||nested.sourceTableReadComplete!==true)return null;
 const sha=nested.sourceSha256,page=recordValue(nested.page),blockedPage=recordValue(nested.blockedPage),snapshot=page.snapshotId;
 if(typeof sha!=="string"||!/^[a-f0-9]{64}$/u.test(sha)||typeof snapshot!=="string"||!snapshot||snapshot.length>2048
  ||result.operation==="inspect"&&recordValue(result.drawing).sourceSha256!==sha)return null;
 if(!Array.isArray(nested.lines)||nested.lines.length>200||!Array.isArray(nested.blocked)||nested.blocked.length>200)return null;
 for(const [rows,p]of [[nested.lines,page],[nested.blocked,blockedPage]] as const){
  if(![p.offset,p.returnedRows,p.totalRows].every(v=>Number.isSafeInteger(v)&&Number(v)>=0)
   ||p.returnedRows!==rows.length||Number(p.offset)+rows.length>Number(p.totalRows)
   ||p.nextOffset!==(Number(p.offset)+rows.length<Number(p.totalRows)?Number(p.offset)+rows.length:null))return null;
  if(rows.some(v=>recordValue(v).sourceSha256!==undefined&&recordValue(v).sourceSha256!==sha))return null;
 }
 const compact={...nested,lines:nested.lines.map((v,i)=>table?sourceBomRowForModel(recordValue(v),"lines",i):electricalReviewRowForModel(recordValue(v),"lines",i)),
  blocked:nested.blocked.map((v,i)=>table?sourceBomRowForModel(recordValue(v),"blocked",i):electricalReviewRowForModel(recordValue(v),"blocked",i)),drawing:{name:recordValue(result.drawing).name}};
 return {schema:"cad-historical-electrical-facts-v1",source:{sha256:sha,snapshotId:snapshot,drawingName:recordValue(result.drawing).name},
  evidence:table?sourceBomModelPacket(compact,nested):electricalReviewModelPacket(compact,nested),
  reviewBoundary:{historicalOnly:true,freshRead:false,currentSourceRevalidated:false,sourceAclRevalidated:false,
   physicalQuantityApproved:false,procurementApproved:false,automaticPromotionAllowed:false}};
}
