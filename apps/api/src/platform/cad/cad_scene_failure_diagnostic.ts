import {createHash} from 'node:crypto';
import {CadSceneResponseError} from './transport/platform_cad_scene_response.js';
type Context={jobId:string;attempt:number;phase:string;sourceSha256:string};
export type CadSceneFailureDiagnostic={kind:'cad_scene_failure_diagnostic';jobId:string;attempt:number;phase:string;sourceSha256:string;reasonCode:string;httpStatus?:number};
/** Diagnostic only: no diagnostic entry carries engine-stop evidence or authorizes a retry. */
export function cadSceneFailureDiagnostic(error:unknown,context:Context):CadSceneFailureDiagnostic{
 const categories={http:'cad_scene_http_response_rejected',source:'cad_scene_source_response_rejected',metadata:'cad_scene_metadata_response_rejected',integrity:'cad_scene_integrity_response_rejected',coverage:'cad_scene_source_coverage_incomplete'} as const;
 const typed=error instanceof CadSceneResponseError&&Object.prototype.hasOwnProperty.call(categories,error.category)?error:undefined;
 const sha=(v:string)=>/^[a-f0-9]{64}$/.test(v)?v:createHash('sha256').update(v).digest('hex');
 const diagnostic:CadSceneFailureDiagnostic={kind:'cad_scene_failure_diagnostic',jobId:sha(context.jobId),sourceSha256:sha(context.sourceSha256),attempt:Number.isSafeInteger(context.attempt)&&context.attempt>=1&&context.attempt<=5?context.attempt:0,phase:['admitted','source_loading','engine_running','storing','terminal'].includes(context.phase)?context.phase:'unclassified',reasonCode:typed?categories[typed.category]:'cad_scene_failure_unclassified'};
 if(typed?.category==='http'&&Number.isInteger(typed.httpStatus)&&typed.httpStatus! >=400&&typed.httpStatus! <=599)diagnostic.httpStatus=typed.httpStatus;
 return diagnostic;
}
/** Messages, stacks, causes, URLs, headers, tokens, filenames and payloads never enter this log. */
export function emitCadSceneFailureDiagnostic(error:unknown,context:Context,emit:(value:CadSceneFailureDiagnostic)=>void=value=>console.warn(JSON.stringify(value))):void{
 try{emit(cadSceneFailureDiagnostic(error,context));}catch{/* Diagnostics must not alter the existing durable failure path. */}
}
