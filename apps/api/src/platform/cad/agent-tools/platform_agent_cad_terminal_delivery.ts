import {isDeepStrictEqual} from "node:util";
import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import type {CadDeliveryCheck} from "./platform_agent_cad_delivery_gate.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {requiresCompleteCadDelivery} from "./platform_agent_cad_request_intent.js";

const sha=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const literal=(value:string)=>"`"+value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll("`","&#96;").replace(/[\r\n]/gu," ")+"`";
function fail(chinese:boolean,error:string):CadDeliveryCheck{
  return {applied:true,ok:false,errors:[error],state:"incomplete",scope:"bounded_source_terminal_fields",
    answer:chinese?"当前源证据不足，无法完整核实请求的接点标注；设备身份及数量仍未知，不能将其他列表的设备标签按位置配对。"
      :"The requested terminal labels are not fully verified. Device identity and quantities remain unknown; list positions do not establish ownership."};
}

/** Render a bounded literal-source request, without asking a model to join two
 * independent collections. General BOM and circuit reasoning retain their gates. */
export function checkCadTerminalDelivery(input:string,calls:AgentToolCallPreview[]):CadDeliveryCheck|undefined{
  // Complete/negated sample requests must reach the full-page delivery gate.
  if(requiresCompleteCadDelivery(input))return undefined;
  const chinese=/[\p{Script=Han}]/u.test(input);
  // This view establishes source-record order. The legacy schematic has two
  // independent lists and still requires an explicitly unresolved scope.
  const sourcePointView=calls.some(call=>call.name==="agent.cad"
    &&row(call.resultPreview).schema==="cad-electrical-terminal-fields-review-v1");
  if(!/(?:没有|沒有|无|無)\s*BOM|\b(?:no|without)\s+(?:an?\s+)?BOM\b/iu.test(input)
    ||(!sourcePointView&&!/(?:待核实|待核實|未确认|未確認|未识别|未識別|\bunresolved\b|\bunidentified\b)/iu.test(input))
    ||!/(?:接点标注|接點標註)|\bconnection\s+point\s+(?:labels?|designations?)\b/iu.test(input))return undefined;
  // A conditional or mixed request still needs its BOM branch; do not replace it
  // with a smaller terminal-only result.
  if(/(?:如果|若|假如|\bif\b)[^。.!?\n]{0,48}(?:没有|沒有|无|無|\bno\b)\s*BOM/iu.test(input))return undefined;
  const bound=/(?:前|first)\s*(\d{1,2})\s*(?:条|條|个|個|rows?|records?)?/iu.exec(input);
  if(!bound)return undefined;const wanted=Number(bound[1]);if(wanted<1||wanted>10)return undefined;
  const cad=calls.filter(call=>call.name==="agent.cad");
  if(cad.some(call=>call.ok===false||row(call.resultPreview).ok===false))return fail(chinese,"CAD evidence failed before terminal delivery");
  const selected=cad.map(call=>({call,result:row(call.resultPreview)})).filter(({result})=>
    result.operation==="boq_candidates"&&["cad-electrical-schematic-review-v1","cad-electrical-terminal-fields-review-v1"].includes(String(result.schema)));
  if(!selected.length)return fail(chinese,"No current source-bound terminal evidence was read");
  try{
    const first=selected[0]!.result,identity=row(first.page),pointTable=first.schema==="cad-electrical-terminal-fields-review-v1",
      firstBlocked=row(pointTable?first.page:first.blockedPage),positions=new Map<number,Record<string,unknown>>();
    if(!sha(first.sourceSha256)||identity.sourceSha256!==first.sourceSha256||typeof identity.snapshotId!=="string"||!identity.snapshotId
      ||typeof firstBlocked.snapshotId!=="string"||!firstBlocked.snapshotId)
      throw Error("Missing terminal source SHA or snapshot");
    for(const {call,result}of selected){
      const page=row(result.page),blockedPage=row(pointTable?result.page:result.blockedPage),blocked=pointTable?result.lines:result.blocked;
      if(call.ok!==true||result.ok!==true||!call.resultRef?.resultId||!sha(call.resultRef.sha256)||result.sourceTableReadComplete!==true
        ||result.schema!==first.schema||result.sourceSha256!==first.sourceSha256||page.sourceSha256!==first.sourceSha256||page.snapshotId!==identity.snapshotId
        ||!isDeepStrictEqual(result.drawing,first.drawing)||blockedPage.snapshotId!==firstBlocked.snapshotId
        ||blockedPage.totalRows!==firstBlocked.totalRows||!Array.isArray(blocked)||!count(blockedPage.offset)
        ||!count(blockedPage.totalRows)||blockedPage.totalRows>100_000||blockedPage.returnedRows!==blocked.length
        ||blockedPage.offset+blocked.length>blockedPage.totalRows
        ||blockedPage.nextOffset!==(blockedPage.offset+blocked.length<blockedPage.totalRows?blockedPage.offset+blocked.length:null))
        throw Error("Unsealed, mixed or incomplete terminal source pages");
      for(let i=0;i<blocked.length;i++){
        const position=blockedPage.offset+i,value=row(blocked[i]);
        if(positions.has(position)&&!isDeepStrictEqual(positions.get(position),value))throw Error("Conflicting terminal source rows");
        positions.set(position,value);
      }
    }
    const labels:string[]=[],seen=new Set<string>();
    for(let i=0;i<wanted;i++){
      const value=positions.get(i);if(!value)throw Error("Requested terminal source rows are missing");
      const label=row(value.sourceTerminalProperties).pointWithDisplayedDt,field=row(row(value.fieldEvidence)["17_20036"]);
      if((pointTable?(value.deviceTag!==null||value.physicalIdentityConfirmed!==false||value.procurementEligible!==false):value.reason!=="symbol_device_identity_not_established")
        ||value.candidateQuantity!==null||value.approvedQuantity!==null
        ||typeof value.sourceEntityId!=="string"||!value.sourceEntityId||typeof value.sourceHandle!=="string"||!value.sourceHandle
        ||typeof label!=="string"||!label.trim()||label.length>128||field.rawValue!==label
        ||typeof field.attributeHandle!=="string"||!field.attributeHandle)throw Error("Terminal label or identity boundary is not verified");
      if(seen.has(value.sourceEntityId))throw Error("Duplicate terminal source entity");seen.add(value.sourceEntityId);
      const attributes=row(JSON.parse(String(value.sourceAttributesJson))),evidence:unknown=JSON.parse(String(value.sourceAttributeEvidenceJson));
      if(attributes["17_20036"]!==label||!Array.isArray(evidence)||evidence.some(item=>row(item).ownershipResolved===false))
        throw Error("Terminal source attributes are inconsistent");
      if(!pointTable&&["17_20010","17_20006","17_20005"].some(key=>typeof attributes[key]==="string"&&String(attributes[key]).trim()
        &&!/^(?:[-?]+|TBD|UNKNOWN|N\/?A)$/iu.test(String(attributes[key]).trim())))throw Error("Unresolved terminal row contradicts its device-tag evidence");
      if(pointTable)for(const [name,key]of [["sourceDisplayedTag","17_20010"],["sourceFullDeviceTag","17_20006"],["sourceIdentifyingTag","17_20005"]]){
        const raw=attributes[key!],decoded=typeof raw==="string"&&raw.trim()&&!/^(?:[-?]+|TBD|UNKNOWN|N\/?A)$/iu.test(raw.trim())?raw.trim():null;
        if(value[name!]!==decoded)throw Error("Terminal identity fields do not belong to this source record");
        if(decoded){const ownField=row(row(value.fieldEvidence)[key!]);
          const ownWitnesses=evidence.map(row).filter(item=>item.tag===key);
          if(ownField.rawValue!==raw||ownWitnesses.length!==1||ownWitnesses[0]!.value!==raw||ownWitnesses[0]!.attributeHandle!==ownField.attributeHandle
            ||ownWitnesses[0]!.duplicateDecodedTag!==false||ownWitnesses[0]!.tagEncodingAmbiguous!==false)throw Error("Terminal identity witness is inconsistent");
        }
      }
      const witnesses=evidence.map(row).filter(item=>item.tag==="17_20036");
      if(witnesses.length!==1||witnesses[0]!.value!==label||witnesses[0]!.attributeHandle!==field.attributeHandle
        ||witnesses[0]!.duplicateDecodedTag!==false||witnesses[0]!.tagEncodingAmbiguous!==false)
        throw Error("Terminal field witness is ambiguous");
      labels.push(label);
    }
    const list=labels.map(literal).join(chinese?"、":", ");
    return {applied:true,ok:true,errors:[],state:"complete",scope:"bounded_source_terminal_fields",expectedRowCount:wanted,deliveredRowCount:labels.length,
      answer:chinese?`前${wanted}条${pointTable?"源端子属性记录":"待核实源记录"}的接点标注：${list}。设备身份、数量未确认，不能与另一列表的设备标签按顺序配对，也不能据此采购。`
        :`The first ${wanted} ${pointTable?"source terminal-property":"unresolved source"} records show ${list}. Device identities and quantities are unconfirmed; do not pair them with another list by position or use them for procurement.`};
  }catch(error){return fail(chinese,error instanceof Error?error.message:String(error));}
}
