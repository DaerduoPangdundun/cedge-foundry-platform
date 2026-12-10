import type {CadAncestorInstance} from '../../../shared/cad-preview/CadSpatialScene';
export const CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT=100;
export const CAD_DRAWING_SOURCE_SKIP_MESSAGE_LIMIT=512;
export type CadDrawingSourceSkipReason='hidden'|'unsupported'|'annotation'|'non_coplanar'|'non_uniform_curve'|'degenerate'|'missing_curve_evidence'|'unsupported_curve_evidence'|'topology_budget'|'numeric_range';
export type CadDrawingSourceCopySkippedExample={reason:CadDrawingSourceSkipReason;message?:string;handle:string;entityType:string;sourceInstanceKey:string;primitivePath:number[];ancestors:{handle:string;entityType:string;blockId:string;definitionName?:string;arrayOrdinal:number;rows:number;columns:number}[]};
export type CadDrawingSourceCopySkippedDiagnostics={exampleLimit:number;examples:CadDrawingSourceCopySkippedExample[];omittedCount:number};
export type CadDrawingSourceSkipMetadata={handle:string;entityType:string;sourceInstanceKey:string;primitivePath:readonly number[];ancestorInstances:readonly Readonly<CadAncestorInstance>[]};
/** Bounded explanatory metadata only. Inputs must already be admitted by the
 * source scene walker; this collector never reads coordinates or proves placement. */
export function cadCreateDrawingSourceSkippedDiagnostics(definitionNames:ReadonlyMap<string,string>){
 const names=new Map(definitionNames),examples:CadDrawingSourceCopySkippedExample[]=[];let count=0;
 return {
  record(reason:CadDrawingSourceSkipReason,metadata:CadDrawingSourceSkipMetadata,message?:string){count++;if(examples.length>=CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT)return;
   const detail=typeof message==='string'?message.slice(0,CAD_DRAWING_SOURCE_SKIP_MESSAGE_LIMIT).replace(/[\u0000-\u001f\u007f]/gu,' ').trim():'';
   examples.push({reason,...(detail?{message:detail}:{}),handle:metadata.handle,entityType:metadata.entityType,sourceInstanceKey:metadata.sourceInstanceKey,primitivePath:[...metadata.primitivePath],ancestors:metadata.ancestorInstances.map(a=>({handle:a.handle,entityType:a.entityType,blockId:a.blockName,...(names.has(a.blockName)?{definitionName:names.get(a.blockName)!}:{}),arrayOrdinal:a.ordinal,rows:a.rows,columns:a.columns}))});
  },
  snapshot():CadDrawingSourceCopySkippedDiagnostics{return{exampleLimit:CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT,examples:examples.map(e=>({...e,primitivePath:[...e.primitivePath],ancestors:e.ancestors.map(a=>({...a}))})),omittedCount:count-examples.length};}
 };
}
