import {gmshElmerManifest,FEM_OBJECT} from "#shared/data-connection";
import type {DataConnectionConnectorAdapter} from "../adapter.js";
import {connectorDiscoverObjectRefsResponse} from "../connector_adapter_helpers.js";
import {createConnectorServiceHttpDispatch,transportFailureResponse} from "../connector_service_transport.js";
import {createConnectorServiceClientAdapter} from "../service_client_adapter.js";

type Binding = {sourceId:string;projectId:string;studySha256:string};

export function createFemConnectorAdapter(options:{binding?:Binding;fetchImpl?:typeof fetch; env?:NodeJS.ProcessEnv}={}):DataConnectionConnectorAdapter {
  const env=options.env??process.env, manifest=gmshElmerManifest(), binding=options.binding;
  const endpoint=env.FEM_CONNECTOR_SERVICE_URL?.trim(),token=env.FEM_CONNECTOR_SERVICE_TOKEN?.trim();
  const send=endpoint&&token?createConnectorServiceHttpDispatch({
    endpoint,expectedManifest:manifest,headers:{authorization:"Bearer "+token},fetchImpl:options.fetchImpl,
    timeoutMs:900_000,maxTimeoutMs:900_000,maxResponseBytes:512*1024,maxSyncStreamBytes:2*1024*1024
  }):undefined;
  const adapter=createConnectorServiceClientAdapter({manifest,dispatch:(request,execution)=>{
    if(!binding && request.operation==="discoverSources") return connectorDiscoverObjectRefsResponse(request,[]);
    if(!binding||!send||!/^[a-f0-9]{64}$/.test(binding.studySha256))
      return transportFailureResponse(request,"fem.unconfigured","Configure the Gmsh / Elmer service and a project study first");
    if((request.sourceId && request.sourceId!==binding.sourceId)||(request.projectId&&request.projectId!==binding.projectId))
      throw Error("FEM source scope changed");
    // Credentials, service origin, runtime paths and solver decks are never source fields.
    if ((request.operation==="inspectSchema" || request.operation==="previewRecords") && request.objectRef===binding.sourceId) {
      request={...request,objectRef:FEM_OBJECT};
    }
    return send({...request,projectId:binding.projectId,sourceId:binding.sourceId,
      secretRef:undefined,config:{studySha256:binding.studySha256}},execution);
  }});
  return binding?{...adapter,sourceIds:[binding.sourceId]}:adapter;
}
