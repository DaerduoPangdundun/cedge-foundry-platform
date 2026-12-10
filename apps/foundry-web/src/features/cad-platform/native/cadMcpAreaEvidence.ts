import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadQuantityCall,CadQuantityPins} from './cadMcpQuantities';
import {readCadSelectedSourceEvidence,type CadEvidenceProgress} from './cadMcpSourceEvidence';

/** Complete original coordinates for selected source boundaries, including holes.
 * The caller retains the verified business-page source; geometry alone does not
 * establish a room identity or an approved engineering quantity.
 */
export async function readCadAreaOriginalEvidence(call:CadQuantityCall,pins:CadQuantityPins,projectId:string,file:CadProjectDrawing,source:Record<string,unknown>,spaceIds:readonly string[],signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void){
 const result=await readCadSelectedSourceEvidence(call,pins,projectId,file,source,'spaces',spaceIds,signal,onProgress);
 return {...result,table:'spaces' as const,records:result.records.map(row=>({spaceId:row.spaceId!,identityEvidenceJson:row.identityEvidenceJson!})),evidenceDelivery:{...result.evidenceDelivery,scope:'selected_source_boundaries'}};
}
