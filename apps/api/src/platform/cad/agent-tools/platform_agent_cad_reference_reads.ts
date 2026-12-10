import {randomUUID} from "node:crypto";
import type {CadDeliveryCheck} from "./platform_agent_cad_delivery_gate.js";
import {checkCadFinalDelivery} from "./platform_agent_cad_delivery_gate.js";
import {requiresCadReferenceFollowup} from "./platform_agent_cad_reference_delivery.js";
import {cadDirectSourceRequestEligible} from "./platform_agent_cad_direct_source_delivery.js";
import {cadReferenceReadPlan} from "./platform_agent_cad_reference_read_plan.js";
import {runAgentModelToolCallWorkItem} from "../../agents/runtime/platform_agent_runtime_tool_calls.js";
import {assistantToolCallMessage} from "../../agents/runtime/platform_agent_runtime_messages.js";
import {runtimeCheckpoint,traceEvent} from "../../agents/runtime/platform_agent_runtime_tools.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import type {AgentModelToolLoopRuntimeInput} from "../../agents/runtime/platform_agent_runtime_types.js";

export async function runCadReferenceSourceReads(input:AgentModelToolLoopRuntimeInput,turn:number):Promise<{
  delivery:CadDeliveryCheck;executedReads:number;stopReason:string
}|undefined>{
  const config=row(input.bindingByToolName.get("agent.cad")?.config);
  if(!cadDirectSourceRequestEligible(input)||!requiresCadReferenceFollowup(input.userInput)||config.allowDiscoveredDrawings!==true
    ||["fileId","sourceFileId","drawingId","expectedSourceSha256","expectedSnapshotId"].some(key=>config[key]!==undefined&&config[key]!==null&&config[key]!=="")
    ||config.sourceScope!==undefined&&config.sourceScope!=="project_file")return;
  const providers=[...input.providerNameToToolName].filter(([,name])=>name==="agent.cad");
  if(providers.length!==1)return;
  let plan=cadReferenceReadPlan(input.toolCalls,input.draft.projectId,input.userInput);if(!plan)return;
  const resource=row(row(input.toolCalls[0]!.resultPreview).drawing).sourceResourceId;
  if(config.sourceResourceId!==undefined&&config.sourceResourceId!==resource)return;
  let executedReads=0,stopReason="Reference source evidence is complete";
  const session=input.hooks?.kernel?.service("session.events");let runtimeStepStarted=false,stepStatus:"completed"|"failed"|"canceled"="completed";
  try{
  for(;;){
    await runtimeCheckpoint(input.hooks);
    if(plan.kind!=="read"){if(plan.kind==="stop")stopReason=plan.reason;break;}
    if(input.toolCalls.length>=input.runtimeBudget.maxToolCalls){stopReason="Referenced target reads exceed the remaining tool-call budget";break;}
    if(session&&!runtimeStepStarted){session.startToolStep({step:turn,messages:input.messages});runtimeStepStarted=true;}
    const call={id:"runtime-cad-reference-"+randomUUID(),name:providers[0]![0],arguments:plan.arguments};
    input.trace.push(traceEvent("output_validation","Followed a witnessed source BOM reference",{status:"pending",toolName:"agent.cad",
      metadata:{invocationOrigin:"cad_source_reference",parentResultId:plan.parentResultId,parentSourceSha256:plan.parentSourceSha256,
        targetDrawingNumber:plan.target,turn,providerCallAdded:false,budgetExpanded:false}}));
    input.messages.push(assistantToolCallMessage({content:"Runtime read of the source-authored BOM reference: "+plan.target,toolCalls:[call]}));
    input.hooks?.kernel?.service("session.events")?.synchronizeMessages(input.messages,"assistant");
    const before=input.toolCalls.length;
    const executed=await runAgentModelToolCallWorkItem({...input,input:input.userInput,turn},call,
      {kind:"cad_source_reference",parentResultId:plan.parentResultId,targetDrawingNumber:plan.target});
    if(executed.skipped||input.toolCalls.length!==before+1){stopReason="The governed reference read did not execute";stepStatus="failed";break;}
    if(executed.executedToolCall?.ok===false)stepStatus="failed";
    executedReads++;
    plan=cadReferenceReadPlan(input.toolCalls,input.draft.projectId,input.userInput);
    if(!plan){stopReason="Source reference authority is no longer available";break;}
  }
  await runtimeCheckpoint(input.hooks);
  }catch(error){stepStatus=input.hooks?.signal?.aborted?"canceled":"failed";throw error;}
  finally{if(runtimeStepStarted)session?.endStep(turn,stepStatus);}
  const delivery=checkCadFinalDelivery(input.userInput,"",input.toolCalls,true,input.request.conversationHistory);
  if(!delivery.applied||!delivery.answer)return;
  input.trace.push(traceEvent("output_validation","Checked automatic source-reference delivery",{status:delivery.ok?"completed":"incomplete",
    metadata:{turn,executedReads,stopReason,modelConfirmationSkipped:true,budgetExpanded:false}}));
  return {delivery,executedReads,stopReason};
}
