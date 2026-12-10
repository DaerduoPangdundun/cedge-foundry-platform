import {createHmac,randomBytes} from "node:crypto";
import {openSync,closeSync,writeFileSync} from "node:fs";
import {platformRuntimeSecretPath,readPlatformRuntimeSecretFile} from "../../core/runtime/security/platform_runtime_secret_file.js";

/** Server-only native connection configuration witness. It is not a caller
 * credential and its independent secret never leaves the runtime secret store. */
export function createDataConnectionSourceConfigurationWitness(options:{appRoot:string;namespace:string}){
 if(!options.namespace.trim())throw new Error("Source configuration witness namespace is required");
 const secret=()=>{
  const path=platformRuntimeSecretPath(options.appRoot,"data-connection-source-configuration-key");
  let value=readPlatformRuntimeSecretFile(path);if(value){if(!/^[A-Za-z0-9_-]{43}$/u.test(value))throw new Error("Invalid Source configuration witness key");return value;}
  value=randomBytes(32).toString("base64url");
  try{const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,value+"\n","utf8");}finally{closeSync(fd);}return value;}
  catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;const existing=readPlatformRuntimeSecretFile(path);if(!existing||!/^[A-Za-z0-9_-]{43}$/u.test(existing))throw new Error("Invalid Source configuration witness key");return existing;}
 };
 const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).filter(([,entry])=>entry!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,entry])=>[key,canonical(entry)])):value;
 return(configuration:unknown)=>createHmac("sha256",secret()).update("platform-data-connection-source-configuration-v1\0").update(options.namespace).update("\0").update(JSON.stringify(canonical(configuration))).digest("hex");
}
