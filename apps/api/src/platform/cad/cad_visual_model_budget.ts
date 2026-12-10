import {
  OpenAICompatibleChat, estimateLlmExecutionInput, ensureDirectConnectionForLocalModelEndpoint, fetchLlmProviderWithEvidence,
  withLlmExecutionBudget, withLlmProviderAttemptEvidence, type ChatCompletionResult, type LlmProviderAttemptEvidence
} from "#agent";
import {createModelExecutionBudget,ModelExecutionBudgetError,type completeWithModelExecutionBudget} from "../model-resources/platform_model_execution_budget.js";

/** CAD-specific single-image reservation. Function text-only accounting is unchanged. */
export async function completeCadVisualWithBudget(options:Parameters<typeof completeWithModelExecutionBudget>[0]):Promise<ChatCompletionResult>{
 const images=options.messages.flatMap(m=>m.contentParts??[]).filter(p=>p.type==='image_url');
 if(images.length!==1||images[0]!.type!=='image_url'||!images[0]!.image_url.url.startsWith('data:image/png;base64,')||images[0]!.image_url.url.length>2*1024*1024*4/3+100)
  throw new ModelExecutionBudgetError('CAD visual review requires one bounded local PNG.',400);
 const estimate=estimateLlmExecutionInput(options.messages,options.completionOptions);
 // The fixed 1600x1000 raster has a conservative image allowance. Reported
 // provider usage remains authoritative; an overrun is persisted and refused.
 const allowanceInput=estimate.inputTokens+8192;
 const store=createModelExecutionBudget(options.kernel,options.namespace,options.identity,{maxProviderCalls:1,maxInputTokens:32768,maxOutputTokens:2048,maxTotalTokens:34816});
 const reservation=await store.reserve(allowanceInput,Math.min(2048,options.config.maxTokens,options.completionOptions.maxOutputTokens??2048));
 const providerAttempts: LlmProviderAttemptEvidence[] = [];
 let settled=false;const zero=()=>({inputTokens:0,outputTokens:0,totalTokens:0});
 try{
  const config = { ...options.config, maxRetries: 1 };
  const completionOptions = { ...options.completionOptions, maxOutputTokens: reservation.outputTokens };
  const result = await withLlmProviderAttemptEvidence(providerAttempts, async () => {
   if (config.provider === "google") return completeGoogleCadImage({ ...options, config, completionOptions });
   const bounded = await withLlmExecutionBudget({ maxProviderCalls: 1 }, () =>
    new OpenAICompatibleChat(config).completeWithTools(options.messages, completionOptions));
   return bounded.result;
  });
  const u=result.usage,known=Boolean(u&&[u.inputTokens,u.outputTokens,u.totalTokens].every(v=>Number.isSafeInteger(v)&&Number(v)>=0)&&u.totalTokens!>=u.inputTokens!+u.outputTokens!);
  const after=await store.settle(reservation.id,{coverage:"shared_sdk_clients",logicalCalls:1,pendingAllowance:zero(),mediaTextEstimateOnly:true,httpAttempts:1,responsesWithUsage:known?1:0,responsesWithoutUsage:known?0:1,
   usage:known?{inputTokens:u!.inputTokens!,outputTokens:u!.outputTokens!,totalTokens:u!.totalTokens!}:zero(),
   unconfirmedAllowance:known?zero():{inputTokens:allowanceInput,outputTokens:reservation.outputTokens,totalTokens:allowanceInput+reservation.outputTokens}}, providerAttempts[0]);
  settled=true;if(after.overLimit)throw new ModelExecutionBudgetError('CAD visual provider usage exceeded its reserved budget.',429);
  return result;
 }catch(error){
  const dispatched = providerAttempts.length > 0;
  if(!settled)await store.settle(reservation.id,{coverage:"shared_sdk_clients",logicalCalls:dispatched?1:0,pendingAllowance:zero(),mediaTextEstimateOnly:true,httpAttempts:dispatched?1:0,responsesWithUsage:0,responsesWithoutUsage:dispatched?1:0,usage:zero(),
   unconfirmedAllowance:dispatched?{inputTokens:allowanceInput,outputTokens:reservation.outputTokens,totalTokens:allowanceInput+reservation.outputTokens}:zero()}, providerAttempts[0]);
  throw error;
 }
}

/** Isolated CAD transport: the shared Agent Google text adapter stays unchanged. */
async function completeGoogleCadImage(options:Parameters<typeof completeWithModelExecutionBudget>[0]):Promise<ChatCompletionResult>{
 const {config,messages,completionOptions}=options;
 if(!config.apiKey)throw Error('CAD Google credential unavailable');
 const base=config.apiBase.replace(/\/$/u,''),model=config.model.startsWith('models/')?config.model:'models/'+config.model;
 const endpoint=base.includes(':generateContent')?base:base+'/'+model.split('/').map(encodeURIComponent).join('/')+':generateContent';
 ensureDirectConnectionForLocalModelEndpoint(endpoint);
 const contents=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:m.contentParts?.map(p=>{
  if(p.type==='text')return {text:p.text};
  if(p.type==='image_url'&&p.image_url.url.startsWith('data:image/png;base64,'))return {inlineData:{mimeType:'image/png',data:p.image_url.url.slice('data:image/png;base64,'.length)}};
  throw Error('Unsupported CAD image part');
 })??[{text:m.content}]}));
 const controller=new AbortController(),abort=()=>controller.abort(completionOptions.signal?.reason),timer=setTimeout(()=>controller.abort(),config.timeoutMs);
 completionOptions.signal?.addEventListener('abort',abort,{once:true});if(completionOptions.signal?.aborted)abort();
 try{
  controller.signal.throwIfAborted();await config.authorizeRequest?.();controller.signal.throwIfAborted();
  const body = JSON.stringify({
   contents,systemInstruction:{parts:[{text:messages.filter(m=>m.role==='system').map(m=>m.content).join('\n\n')}]},
   generationConfig:{temperature:config.temperature,maxOutputTokens:completionOptions.maxOutputTokens,responseMimeType:'application/json',...(completionOptions.responseFormat?.type==='json_schema'?{responseJsonSchema:completionOptions.responseFormat.json_schema.schema}:{})}
  });
  const response = await fetchLlmProviderWithEvidence(config, endpoint, { method: "POST",
   headers: { "x-goog-api-key": config.apiKey, "Content-Type": "application/json", Accept: "application/json" },
   signal: controller.signal, body });
  if(!response.ok)throw Object.assign(Error('CAD vision provider request failed'),{status:response.status});
  const text = await response.text();
  let parsed: {candidates?:Array<{content?:{parts?:Array<{text?:string;thought?:boolean}>};finishReason?:string}>;usageMetadata?:{promptTokenCount?:number;candidatesTokenCount?:number;totalTokenCount?:number}};
  try { parsed = JSON.parse(text); }
  catch { throw new Error("CAD vision provider returned invalid JSON"); }
  await config.authorizeRequest?.();controller.signal.throwIfAborted();
  const content=parsed.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text??'').join('\n').trim();if(!content)throw Error('CAD vision provider returned no content');
  const u=parsed.usageMetadata;
  return {content,toolCalls:[],finishReason:parsed.candidates?.[0]?.finishReason,usage:u?{inputTokens:u.promptTokenCount,outputTokens:u.candidatesTokenCount,totalTokens:u.totalTokenCount}:undefined};
 }finally{clearTimeout(timer);completionOptions.signal?.removeEventListener('abort',abort);}
}
