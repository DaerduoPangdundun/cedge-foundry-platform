import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";
import {jsonCharCount,recordArrayForModel} from "../../agents/models/platform_agent_tool_result_model_support.js";
import {cadMtextDisplayText} from './platform_agent_cad_mtext_display.js';

/** Copy literal text by serialized size, separately from bulky inspection statistics. */
export function cadInspectionSourceTextEvidence(value:unknown,maxCharacters:number):Record<string,unknown>|undefined {
  const source=recordValue(value);
  if(source.operation!=="inspect"||source.ok===false||maxCharacters<700)return undefined;
  if(recordValue(source.sourceNativeText).schema==='cad-native-text-evidence-v1')return cadNativeTextEvidenceForModel(recordValue(source.sourceNativeText),maxCharacters);
  const collections=recordArrayForModel(source.semanticProfile).flatMap((profile,index)=>{
    const rows=recordArrayForModel(profile.annotationVocabulary);
    if(!rows.length)return [];
    return [{resultPath:`semanticProfile[${index}].annotationVocabulary`,returnedSourceRows:rows.length,
      texts:rows.map(row=>typeof row.text==="string"?row.text:null),
      textOccurrenceCounts:rows.map(row=>row.count??null),
      copiedRows:rows.length,omittedRows:0,nextSourceIndex:null as number|null}];
  });
  if(!collections.length)return undefined;
  const packet={scope:"returned_annotation_vocabulary_only",collections,
    drawingWideTextComplete:false,omittedCollections:0,
    instruction:"Each texts[i] and textOccurrenceCounts[i] describes source row i at resultPath in the sealed result. Counts are text occurrences, not device quantities. All copied strings are literal, uncut source text. The native vocabulary may itself be bounded: missing text does not establish absence in the drawing. Query source text if more evidence is needed."};
  // Omit complete records only when their actual serialized size does not fit.
  while(jsonCharCount(packet)>maxCharacters){
    const collection=[...collections].reverse().find(item=>item.texts.length>0);
    if(!collection){
      if(!collections.length)return undefined;
      collections.pop();packet.omittedCollections++;continue;
    }
    collection.texts.pop();collection.textOccurrenceCounts.pop();
    collection.copiedRows=collection.texts.length;
    collection.omittedRows=collection.returnedSourceRows-collection.copiedRows;
    collection.nextSourceIndex=collection.copiedRows;
  }
  return packet;
}

/** Keep source strings and placement handles intact, with an explicit native
 * continuation if a serialized-size budget cannot fit the complete page. */
function cadNativeTextEvidenceForModel(source:Record<string,unknown>,maxCharacters:number):Record<string,unknown>|undefined{
 const columns=source.columns,rows=source.rows;
 if(source.sourceTableReadComplete!==true||!Array.isArray(columns)||!Array.isArray(rows)
  ||typeof source.sourceSha256!=='string'||!/^[a-f0-9]{64}$/u.test(source.sourceSha256)
  ||typeof source.snapshotId!=='string'||!source.snapshotId||columns.indexOf('sourceRowNumber')!==0
  ||columns.indexOf('handle')<0||columns.indexOf('text')<0
  ||rows.some(row=>!Array.isArray(row)||row.length!==columns.length))return undefined;
 const typeIndex=columns.indexOf('entityType'),textIndex=columns.indexOf('text');let formattedRows=0,rawCharacters=0,displayCharacters=0;
 const displayRows=rows.map(row=>{const original=row[textIndex];if(typeof original!=='string'||row[typeIndex]!=='MTEXT')return row;
  const display=cadMtextDisplayText(original);if(display===original)return row;formattedRows++;rawCharacters+=original.length;displayCharacters+=display.length;
  const copy=[...row];copy[textIndex]=display;return copy;});
 const make=(count:number)=>({scope:'current_drawing_native_text_records',sourceTable:'texts',sourceSha256:source.sourceSha256,
  snapshotId:source.snapshotId,sourceTableReadComplete:true,sourceTableRowCount:source.sourceTableRowCount,
  columns,rows:displayRows.slice(0,count),modelVisibleTextRows:count,omittedTextRows:rows.length-count,modelRowsComplete:count===rows.length,
  nextNativeOffset:count<rows.length?Number(rows[count][0])-1:null,coordinateUnits:source.coordinateUnits,
  ...(count<rows.length?{continuation:{action:'query',table:'texts',offset:Number(rows[count][0])-1,expectedSnapshotId:source.snapshotId,fieldNames:[],limit:200}}:{}),
  deviceOwnershipEstablished:false,physicalQuantityEstablished:false,modifierBindingsEstablished:false,
  ...(formattedRows?{textEncoding:'native_mtext_display',formattingRemovedRows:formattedRows,removedFormattingCharacters:rawCharacters-displayCharacters,
   rawFormattingResultPath:'sourceNativeText.rows'}:{}),
  instruction:'Rows are independent source entities. Quote each record with its handle; preserve exact digits, units and alternatives. Do not splice rows into a specification or assign nearby labels, terminals or OPTIONAL to a component without relation evidence. Positions and repeats are not device quantities; block text is definition content. Copy continuation, including fieldNames=[], for omitted rows. Raw MTEXT remains sealed.'});
 let low=0,high=rows.length;
 while(low<high){const mid=Math.ceil((low+high)/2);if(jsonCharCount(make(mid))<=maxCharacters)low=mid;else high=mid-1;}
 const result=make(low);return jsonCharCount(result)<=maxCharacters?result:undefined;
}
