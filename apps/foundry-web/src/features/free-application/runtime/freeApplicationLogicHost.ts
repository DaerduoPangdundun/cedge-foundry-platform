import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {freeApplicationReadonlyLogicCall} from "./freeApplicationReadonlyLogic";

const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid native calculation response.");return value as Record<string,unknown>;};
/** This per-frame map is an index only. Every reopened output is authorized by
 * the server's receipt and native source gate; no browser state grants access. */
export function createFreeApplicationLogicHost(launch:PlatformApplicationLaunchResponse,options:{post(path:string,body:unknown,signal?:AbortSignal):Promise<unknown>;assertCurrent(signal?:AbortSignal):Promise<void>;assertActive():void;publicAccess?:boolean}){
 const runs=new Map<string,{call:ReturnType<typeof freeApplicationReadonlyLogicCall>;result:Record<string,unknown>}>();
 function compatible(value:unknown){const result=object(value),native=object(result.nativeResult),data=object(native.data),execution=object(native.execution),summary=object(data.run);if(result.kind!=="application_logic_compute_result"||native.ok!==true||typeof summary.runId!=="string"||summary.status!=="completed")throw new Error("The native calculation did not complete.");return{ok:true,run:{...summary,runId:summary.runId,actor:execution.actor,projectId:execution.projectId,resourceId:execution.resourceId,outputs:object(data.outputs)},applicationResult:result};}
 function allowed(){if(options.publicAccess)throw new Error("Public sharing cannot execute or reopen private application calculations.");options.assertActive();}
 return{
  async run(value:unknown){allowed();const call=freeApplicationReadonlyLogicCall(launch,value);await options.assertCurrent();allowed();const response=compatible(await options.post(call.path,call.body));await options.assertCurrent();allowed();if(runs.size>=16)runs.delete(runs.keys().next().value!);runs.set(response.run.runId as string,{call,result:response.applicationResult});return response;},
  async read(runId:string,signal?:AbortSignal){allowed();const saved=runs.get(runId);if(!saved)throw new Error("Recompute this calculation to restore its application provenance.");await options.assertCurrent(signal);allowed();const response=compatible(await options.post(saved.call.path.replace("/call?","/result?"),{...saved.call.body,result:saved.result},signal));if(response.run.runId!==runId)throw new Error("Calculation result identity changed.");await options.assertCurrent(signal);allowed();return response;},
  dispose(){runs.clear();}
 };
}
