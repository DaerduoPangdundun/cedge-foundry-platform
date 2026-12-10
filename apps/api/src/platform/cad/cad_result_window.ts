import type {CadJobSummary} from './cad_contract.js';
import {CadError} from './cad_source.js';

export const CAD_RESULT_DEFAULT_WINDOW_BYTES = 192 * 1024;
export const CAD_RESULT_MAX_WINDOW_BYTES = 320 * 1024;
/** Keep the unchanged MCP 512 KiB envelope and its 32 KiB text summary bounded. */
export const CAD_RESULT_DATA_MAX_BYTES = 448 * 1024;

/** Only accepts bytes already verified by the owner's complete EOF/SHA and closing authority checks. */
export function projectCadResultWindow(job:CadJobSummary,offset:number,totalBytes:number,bytes:Buffer){
  const project=(length:number)=>({job,content:bytes.subarray(0,length).toString('base64'),encoding:'base64' as const,offset,returnedBytes:length,totalBytes});
  const metadataBytes=Buffer.byteLength(JSON.stringify(project(0)),'utf8');
  // Base64 is JSON-safe ASCII. Account for its exact padded length and the
  // returnedBytes decimal digits without repeatedly encoding the same buffer.
  const fits=(length:number)=>metadataBytes+4*Math.ceil(length/3)+String(length).length-1<=CAD_RESULT_DATA_MAX_BYTES;
  if(!fits(0))throw new CadError('cad_result_budget','CAD result metadata exceeds the bounded delivery budget.',413);
  let low=0,high=bytes.length;
  while(low<high){const middle=Math.ceil((low+high)/2);if(fits(middle))low=middle;else high=middle-1;}
  if(!low&&offset<totalBytes)throw new CadError('cad_result_budget','CAD result metadata leaves no room for a complete byte window.',413);
  return project(low);
}
