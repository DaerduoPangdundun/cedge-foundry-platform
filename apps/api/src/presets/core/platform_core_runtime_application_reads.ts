import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createFreeApplicationReadConsumer} from "../../platform/applications/read-consumer/free_application_read_consumer.js";
import {createFreeApplicationLogicConsumer} from "../../platform/applications/logic-consumer/free_application_logic_consumer.js";
import {createFreeApplicationConnectorReadConsumer} from "../../platform/applications/connector-read-consumer/free_application_connector_read_consumer.js";

interface ReadComposition {services:PlatformRuntimeServices;auth?:PlatformAuthService;appRoot?:string;namespace:string}
interface ReadOwner {persistence:PlatformRuntimeServices["persistence"];appRoot:string;namespace:string;state:ReadComposition;sql:ReturnType<typeof createFreeApplicationReadConsumer>;connector:ReturnType<typeof createFreeApplicationConnectorReadConsumer>;logic:ReturnType<typeof createFreeApplicationLogicConsumer>}
const owners=new WeakMap<object,ReadOwner>();
/** Synchronous application reads do not own or require a native job kernel. */
export function attachPlatformCoreApplicationReads(state:ReadComposition):void{
 const {services}=state,registry=services.tools?.operations;
 if(!registry||!services.projects||!services.persistence||!state.appRoot)return;
 let owner=owners.get(registry);
 if(owner){
  if(owner.persistence!==services.persistence||owner.appRoot!==state.appRoot||owner.namespace!==state.namespace)throw Error("Application reads cannot replace their persistence, root or namespace owner");
  if(services.freeApplicationRead&&services.freeApplicationRead!==owner.sql||services.freeApplicationConnectorRead&&services.freeApplicationConnectorRead!==owner.connector||services.freeApplicationLogic&&services.freeApplicationLogic!==owner.logic)throw Error("Application read registry already has a different owner");
  owner.state.services=services;owner.state.auth=state.auth;
 }else{
  if(services.freeApplicationRead||services.freeApplicationConnectorRead||services.freeApplicationLogic)throw Error("Application reads already have an unregistered core owner");
  const live={...state};
  const options={appRoot:state.appRoot,namespace:state.namespace,auth:()=>live.auth,projects:()=>live.services.projects,operations:()=>live.services.tools?.operations,dataConnection:()=>live.services.dataConnection};
  owner={persistence:services.persistence,appRoot:state.appRoot,namespace:state.namespace,state:live,
   sql:createFreeApplicationReadConsumer({...options,sqlStudio:()=>live.services.sqlStudio}),connector:createFreeApplicationConnectorReadConsumer(options),logic:createFreeApplicationLogicConsumer({...options,logic:()=>live.services.logic})};
  owners.set(registry,owner);
 }
 services.freeApplicationRead=owner.sql;services.freeApplicationConnectorRead=owner.connector;services.freeApplicationLogic=owner.logic;
}
