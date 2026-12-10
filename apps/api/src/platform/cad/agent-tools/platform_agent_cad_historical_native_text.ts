import {recordValue} from '../../agents/runtime/platform_agent_runtime_values.js';
import {cadInspectionSourceTextEvidence} from './platform_agent_cad_source_text_evidence.js';

/** Only called after scoped sealed-result authorization. Reuse source rows,
 * never the previous answer; keep whole-row omissions and continuation visible. */
export function historicalCadNativeTextFacts(result:Record<string,unknown>,electrical:Record<string,unknown>|null):Record<string,unknown>|null{
 const native=recordValue(result.sourceNativeText),drawing=recordValue(result.drawing);
 if(result.ok!==true||result.kind!=='agent_cad'||result.operation!=='inspect'
  ||native.schema!=='cad-native-text-evidence-v1'||native.sourceTable!=='texts'||native.sourceTableReadComplete!==true
  ||typeof native.sourceSha256!=='string'||!/^[a-f0-9]{64}$/u.test(native.sourceSha256)||drawing.sourceSha256!==native.sourceSha256
  ||typeof native.snapshotId!=='string'||!native.snapshotId||native.snapshotId.length>2048
  ||!Array.isArray(native.columns)||!Array.isArray(native.rows)||native.rows.length>2000
  ||!Number.isSafeInteger(native.sourceTableRowCount)||Number(native.sourceTableRowCount)<native.rows.length
  ||native.nonemptyTextRowCount!==native.rows.length)return null;
 const columns=native.columns,number=columns.indexOf('sourceRowNumber'),handle=columns.indexOf('handle'),text=columns.indexOf('text'),type=columns.indexOf('entityType');
 if(number!==0||handle<0||text<0||type<0)return null;
 const seen=new Set<string>();let prior=0;
 for(const row of native.rows){
  if(!Array.isArray(row)||row.length!==columns.length||!Number.isSafeInteger(row[number])||row[number]<=prior||row[number]>Number(native.sourceTableRowCount)
   ||typeof row[handle]!=='string'||!row[handle]||seen.has(row[handle])||typeof row[text]!=='string'||!row[text].trim()
   ||!['TEXT','MTEXT','ATTRIB'].includes(row[type]))return null;
  prior=row[number];seen.add(row[handle]);
 }
 if(electrical&&recordValue(electrical.source).sha256!==native.sourceSha256)return null;
 const base=electrical??{schema:'cad-historical-native-text-facts-v1',source:{sha256:native.sourceSha256,snapshotId:native.snapshotId,drawingName:drawing.name},
  reviewBoundary:{historicalOnly:true,freshRead:false,currentSourceRevalidated:false,sourceAclRevalidated:false,
   physicalQuantityApproved:false,procurementApproved:false,automaticPromotionAllowed:false}};
 const remaining=56_000-JSON.stringify(base).length;
 const sourceTextEvidence=cadInspectionSourceTextEvidence(result,remaining);
 if(!sourceTextEvidence)return electrical;
 return {...base,sourceTextEvidence};
}
