import {cadValidateSceneWorkerRequest,type CadSceneValidationRequest} from './cadSceneValidationProtocol';

const port=globalThis as unknown as {onmessage:((event:MessageEvent<CadSceneValidationRequest>)=>void)|null;postMessage:(value:unknown,transfer?:Transferable[])=>void};
port.onmessage=event=>{
 void cadValidateSceneWorkerRequest(event.data?.preview,undefined,event.data?.prepare2D).then(reply=>{
  if(reply.type==='prepared-2d')port.postMessage(reply,[reply.content]);
  else port.postMessage(reply);
 });
};
