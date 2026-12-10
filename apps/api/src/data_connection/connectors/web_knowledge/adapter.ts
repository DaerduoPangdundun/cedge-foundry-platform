import type {DataConnectionConnectorAdapter} from '../adapter.js';
import {connectorManifest,sourceCapabilitiesWithSyncExecution,sourceOperationsWithSyncExecution} from '../connector_adapter_helpers.js';
import {createConnectorServiceHttpDispatch} from '../connector_service_transport.js';
import {createConnectorServiceClientAdapter} from '../service_client_adapter.js';
export function createWebKnowledgeConnectorAdapter(options:{endpoint?:string;runtime?:{sourceId:string;configuration:Record<string,string>};fetchImpl?:typeof fetch}={}):DataConnectionConnectorAdapter {
  const manifest=connectorManifest({id:'platform.web-knowledge',sourceTypeId:'public-web-knowledge',name:'Public web knowledge',vendor:'Foundry Platform',family:'Web knowledge',protocol:'HTTPS',status:'beta',authMode:'none',
    tags:['web','knowledge','citations'],networkPolicy:'Approved public HTTPS origins, pinned DNS, robots rules and bounded requests.',writebackPolicy:'Read-only source access. Foundry owns artifact persistence.',
    operations:sourceOperationsWithSyncExecution(),capabilities:sourceCapabilitiesWithSyncExecution(),runtime:{placement:'connector_service',artifactTransport:'platform_blob_ndjson_v1',adapterId:'platform.web-knowledge',serviceName:'web-knowledge-connector-service',worker:{type:'foundry_worker',isolation:'service_process'},network:{egress:['direct_egress'],defaultEgress:'direct_egress',agentProxyRole:'network_only'}}});
  const endpoint=options.endpoint??process.env.WEB_KNOWLEDGE_CONNECTOR_SERVICE_URL;
  const dispatch=endpoint?createConnectorServiceHttpDispatch({endpoint,expectedManifest:manifest,fetchImpl:options.fetchImpl,timeoutMs:110000,
    ...(process.env.WEB_KNOWLEDGE_CONNECTOR_SERVICE_TOKEN?{headers:{Authorization:`Bearer ${process.env.WEB_KNOWLEDGE_CONNECTOR_SERVICE_TOKEN}`}}:{})}):async()=>{throw new Error('The independent web knowledge connector service is not configured');};
  const adapter=createConnectorServiceClientAdapter({manifest,dispatch:(request,execution)=>dispatch(options.runtime?{...request,sourceId:options.runtime.sourceId,config:{webKnowledgeRuntime:{...options.runtime.configuration}}}:request,execution)});
  return options.runtime?{...adapter,sourceIds:[options.runtime.sourceId]}:adapter;
}
