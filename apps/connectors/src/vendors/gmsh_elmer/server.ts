import {pathToFileURL} from "node:url";
import {isAbsolute} from "node:path";
import {mkdir,realpath} from "node:fs/promises";
import {createConnectorServiceRuntime} from "../../service_dispatch.js";
import {startConnectorServiceServer} from "../../service_server.js";
import {nativeWorker} from "./native.js";
import {createFemRuntime} from "./service.js";

export async function startFemService(env=process.env) {
  const input=env.FEM_INPUT_ROOT,work=env.FEM_WORK_ROOT,bearerToken=env.FEM_CONNECTOR_SERVICE_TOKEN?.trim();
  const port=Number(env.FEM_CONNECTOR_SERVICE_PORT??0);
  if(!input||!work||!isAbsolute(input)||!isAbsolute(work)||!bearerToken || !Number.isInteger(port)||port<0||port>65535)
    throw Error("Provide absolute FEM_INPUT_ROOT, FEM_WORK_ROOT, a service token and a valid port");
  await mkdir(work,{recursive:true});
  if(await realpath(input)===await realpath(work))throw Error("Separate the FEM input and working directories");
  const worker=nativeWorker(env,work);
  const service=createConnectorServiceRuntime(createFemRuntime({input,work,worker,parallel:Number(env.FEM_WORKERS??1)}));
  if(!service.validate().ok)throw Error("Invalid FEM service contract");
  return startConnectorServiceServer(service,{host:env.FEM_CONNECTOR_SERVICE_HOST??"127.0.0.1",port,bearerToken,
    healthProbe:async()=>{try{return {ok:true,details:{toolchain:await worker.probe()}}}catch{return {ok:false}}}});
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const started=await startFemService();
  console.log("Gmsh / Elmer connector listening on "+started.url);
}
