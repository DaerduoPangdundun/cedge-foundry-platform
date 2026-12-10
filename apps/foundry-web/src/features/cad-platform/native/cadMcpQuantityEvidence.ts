import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadQuantityPage,CadQuantityPins,CadQuantityCall} from './cadMcpQuantities';
import {cadSourceEvidenceRequests,hydrateCadSourceEvidence,type CadSourceEvidenceExport,type CadEvidenceProgress} from './cadMcpSourceEvidence';
export type {CadEvidenceProgress};
export type CadQuantityExport=CadSourceEvidenceExport<CadQuantityPage>;
/** Preserve the quantity wire protocol while sharing bounded, verified source transport. */
export function cadEvidenceRequests(page:CadQuantityPage,projectId:string,file:CadProjectDrawing,pins:CadQuantityPins){
 return cadSourceEvidenceRequests(page,projectId,file,pins);
}
export function hydrateCadQuantityEvidence(call:CadQuantityCall,pins:CadQuantityPins,projectId:string,file:CadProjectDrawing,page:CadQuantityPage,signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void):Promise<CadQuantityExport>{
 return hydrateCadSourceEvidence(call,pins,projectId,file,page,signal,onProgress);
}
