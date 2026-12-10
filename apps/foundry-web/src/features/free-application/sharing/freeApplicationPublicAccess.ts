import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {apiFetch,ApiError} from "../../../shared/api";
import type {FreeApplicationHttp,FreeApplicationPublicAccess} from "../bridge/freeApplicationClient";
import {verifyFreeApplicationSealedDocument} from "../documents/freeApplicationSealedDocument";

export const APPLICATION_SHARE_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
export function publicApplicationLocator(href:string){
  const url=new URL(href),id=url.searchParams.get("applicationShare"),tokens=new URLSearchParams(url.hash.slice(1));
  const slug=/^\/apps\/([a-z][a-z0-9-]*)\/?$/u.exec(url.pathname)?.[1],token=tokens.get("token");
  if(!id||!APPLICATION_SHARE_ID.test(id)||!slug||!token||token.length>2048||url.searchParams.getAll("applicationShare").length!==1||tokens.getAll("token").length!==1||url.searchParams.has("token"))throw new Error("Invalid application link");
  return {id,slug,token};
}
async function checked(response:Response){if(!response.ok){const body=await response.json().catch(()=>null);throw new ApiError(body?.error??"Shared application unavailable",response.status,body);}return response;}
export async function openPublicApplication(href:string,signal?:AbortSignal){
  const locator=publicApplicationLocator(href),prefix=`/api/public/application-shares/${locator.id}`;
  const response=await checked(await apiFetch(`${prefix}/open`,{method:"POST",cache:"no-store",referrerPolicy:"no-referrer",signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({token:locator.token})}));
  const opened=await response.json() as {launch:PlatformApplicationLaunchResponse;artifact:{html:string;sha256:string;version:number};sessionToken:string;frameUrl:string;sessionExpiresAt:string};
  if(opened.launch?.application.slug!==locator.slug||opened.artifact?.version!==opened.launch.binding.applicationVersion||opened.artifact.sha256!==opened.launch.artifact.sha256
    ||opened.frameUrl!==`${prefix}/artifact`||!/^[A-Za-z0-9_-]{43}$/u.test(opened.sessionToken)||!(Date.parse(opened.sessionExpiresAt)>Date.now())
    ||!await verifyFreeApplicationSealedDocument(opened.artifact.html,opened.artifact.sha256))throw new Error("Shared application publication changed");
  const transport:typeof apiFetch=async(path,init={})=>{
    if(path.startsWith(`${prefix}/artifacts/`)){
      if(init.method&&init.method!=="GET")throw new Error("Read-only application artifact");
      return apiFetch(path,{...init,cache:"no-store",referrerPolicy:"no-referrer"});
    }
    if(!path.startsWith("/api/")||path.includes("\\")||path.includes("#"))throw new Error("Invalid application request");
    const method=init.method??"GET";
    const body=typeof init.body==="string"?JSON.parse(init.body):undefined;
    if(init.body!==undefined&&typeof init.body!=="string")throw new Error("This shared application does not accept uploads");
    const envelope=await checked(await apiFetch(`${prefix}/request`,{method:"POST",cache:"no-store",referrerPolicy:"no-referrer",signal:init.signal,
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${opened.sessionToken}`},body:JSON.stringify({method,path,...(body===undefined?{}:{body})})}));
    const value=await envelope.json() as {status:number;headers:Record<string,string>;body:string};
    if(!Number.isInteger(value.status)||value.status<200||value.status>599||typeof value.body!=="string"||value.body.length>24*1024*1024)throw new Error("Invalid application response");
    const bytes=Uint8Array.from(atob(value.body),c=>c.charCodeAt(0));return new Response(bytes,{status:value.status,headers:value.headers});
  };
  const http:FreeApplicationHttp={apiFetch:transport,
    apiGet:async<T>(path:string,options:Parameters<FreeApplicationHttp["apiGet"]>[1]={})=>(await checked(await transport(path,{signal:options.signal}))).json() as Promise<T>,
    apiPost:async<T>(path:string,body:unknown={},options:Parameters<FreeApplicationHttp["apiPost"]>[2]={})=>(await checked(await transport(path,{method:"POST",signal:options.signal,body:JSON.stringify(body)}))).json() as Promise<T>,
    apiBlob:async(path,options={})=>(await checked(await transport(path,{signal:options.signal}))).blob()};
  const publicAccess:FreeApplicationPublicAccess={http,frameUrl:opened.frameUrl,artifactUrl:path=>{
    const parsed=new URL(path,"http://application.invalid"),match=/^\/api\/tool-results\/([^/]+)\/artifacts\/(\d+)$/u.exec(parsed.pathname);
    if(!match)throw new Error("Invalid application artifact");return `${prefix}/artifacts/${match[1]}/${match[2]}`;
  }};
  return {...opened,publicAccess};
}
