import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {ResolvedPlatformTenantScope} from "../../platform/tenancy/platform_tenant_scope.js";
import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import {createPlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {createPlatformCadService} from "../../platform/cad/cad_service.js";
import {configuredCadTakeoffReviewProfiles,createCadTakeoffSituationReview} from "../../platform/cad/cad_takeoff_situation_review.js";
import {cadOperationContributions} from "../../platform/cad/operations/cad_operations.js";
import {cadTransportConfigured,createConfiguredCadEngine} from "../../platform/cad/transport/platform_cad_engine.js";
import {createPlatformMediaService} from "../../platform/media/platform_media_service.js";
import {mediaOperationContributions} from "../../platform/media/operations/media_operations.js";
import {nativeApplicationWorkerConfig} from "../../core/runtime/config/native_application_worker_config.js";
import {cadAreaSnapshotConfig} from "../../core/runtime/config/cad_area_snapshot_config.js";
import {NativeApplicationJobScheduler} from "../../core/runtime/lifecycle/native_application_job_scheduler.js";
import {createPlatformDrawingDocumentService} from "../../platform/drawing-documents/drawing_document_service.js";
import {drawingDocumentOperationContributions} from "../../platform/drawing-documents/operations/drawing_document_operations.js";
import {drawingDocumentApplicationOperation} from "../../platform/drawing-documents/operations/drawing_document_application_operation.js";
import {createNativeApplicationCredentialAuthority} from "../../platform/operations/platform_operation_native_application_credential.js";
import {createPlatformCoreNativeConsumer} from "./platform_core_runtime_native_consumer.js";
import {createNativeWorkflowCredentialAuthority} from "../../platform/operations/platform_operation_native_workflow_credential.js";
import {createDrawingDocumentWorkflowProvider} from "../../platform/drawing-documents/drawing_document_workflow_provider.js";
import {drawingDocumentWorkflowOperation} from "../../platform/drawing-documents/operations/drawing_document_workflow_operation.js";
import {attachPlatformCoreApplicationReads} from "./platform_core_runtime_application_reads.js";

interface NativeApplicationComposition {
  services:PlatformRuntimeServices;
  auth?:PlatformAuthService;
  namespace:string;
  appRoot?:string;
  storage?:PlatformStorageOptions;
  nativeApplicationTenants?:ResolvedPlatformTenantScope[];
}
interface NativeApplicationOwner {
  persistence:PlatformRuntimeServices["persistence"];
  kernel:NonNullable<PlatformRuntimeServices["persistence"]>["executions"];
  cad?:PlatformRuntimeServices["cad"];
  media:PlatformRuntimeServices["media"];
  drawingDocuments:PlatformRuntimeServices["drawingDocuments"];
  freeApplicationNative:PlatformRuntimeServices["freeApplicationNative"];
  workflowNativeOperations:PlatformRuntimeServices["workflowNativeOperations"];
  scheduler:NativeApplicationJobScheduler;
}
const owners=new WeakMap<object,NativeApplicationOwner>();
export function assertPlatformCoreNativeApplicationOwner(services:PlatformRuntimeServices):void {
  const registry=services.tools?.operations,owner=registry?owners.get(registry):undefined;
  if(!owner)return;
  if(owner.persistence!==services.persistence||owner.kernel!==services.persistence?.executions)throw Error("Native applications cannot silently replace their execution persistence owner");
  if(services.cad&&services.cad!==owner.cad||services.media&&services.media!==owner.media
    ||services.drawingDocuments&&services.drawingDocuments!==owner.drawingDocuments
    ||services.freeApplicationNative&&services.freeApplicationNative!==owner.freeApplicationNative
    ||services.workflowNativeOperations&&services.workflowNativeOperations!==owner.workflowNativeOperations
    ||services.nativeApplicationJobScheduler&&services.nativeApplicationJobScheduler!==owner.scheduler)throw Error("Native application registry already has a different owner");
}
/** Reuse the actual registry owner across service-bag clones, with live primary-auth/domain getters. */
export function attachPlatformCoreNativeApplications(state:NativeApplicationComposition):void {
  const services=state.services,registry=services.tools?.operations;
  assertPlatformCoreNativeApplicationOwner(services);
  attachPlatformCoreApplicationReads(state);
  if(!registry||!services.projects||!services.persistence?.executions||!state.appRoot||!state.storage||!state.nativeApplicationTenants?.length)return;
  let owner=owners.get(registry);
  if(!owner){
    if(services.workflowNativeOperations)throw Error("Native applications cannot replace an independently configured Workflow provider");
    const config=nativeApplicationWorkerConfig(),tenants=structuredClone(state.nativeApplicationTenants);
    const authority={projects:()=>state.services.projects,auth:()=>state.auth};
    const credentials=createNativeOperationCredentialAuthority({appRoot:state.appRoot,namespace:state.namespace,auth:authority.auth});
    const delegatedCredentials=createNativeApplicationCredentialAuthority({credentials,applications:()=>state.services.freeApplicationNative});
    const workflowCredentials=createNativeWorkflowCredentialAuthority({credentials,workflows:()=>({authorize:async(selection,access,purpose)=>{
      const workflow=state.services.workflowExecution?.service();
      if(!workflow)throw Error("The current Workflow native authority is unavailable");
      return workflow.authorizeNativeChild(selection,access,purpose);
    }})});
    const blobStore=createPlatformBlobStore(state.appRoot,state.storage);
    let scheduler:NativeApplicationJobScheduler;
    const ready=()=>Boolean(state.auth?.resolveModelAuthorityCredential&&state.auth.resolveObjectSecurityPrincipal&&state.services.projects&&state.services.freeApplicationNative);
    const cad=services.cad??(cadTransportConfigured()?createPlatformCadService({...authority,...cadAreaSnapshotConfig(),engine:createConfiguredCadEngine(),credentialAuthority:credentials,
      operations:()=>state.services.tools?.operations,kernel:services.persistence.executions,namespace:state.namespace,blobStore,
      takeoffReview:createCadTakeoffSituationReview(()=>state.services.agents,configuredCadTakeoffReviewProfiles()),
      projectUnitCommands:{appRoot:state.appRoot,persistence:services.persistence,storage:state.storage},
      supportedTenants:config.enabled?tenants:[],workerAvailable:()=>scheduler?.accepting()===true,
      onSceneQueued:()=>scheduler?.wakeCad()}):undefined);
    const media=services.media??createPlatformMediaService({...authority,appRoot:state.appRoot,namespace:state.namespace,storage:state.storage,
      persistence:services.persistence,kernel:services.persistence.executions,blobStore,modelResources:()=>state.services.modelResources,
      credentials,operations:()=>state.services.tools?.operations,supportedTenants:config.enabled?tenants:[],dispatchMode:"background",maxJobsPerTick:config.maxJobsPerTick});
    const drawingDocuments=services.drawingDocuments??createPlatformDrawingDocumentService({...authority,appRoot:state.appRoot,namespace:state.namespace,storage:state.storage,
      persistence:services.persistence,kernel:services.persistence.executions,blobStore,credentials,delegatedCredentials,workflowCredentials,operations:()=>state.services.tools?.operations,
      engineConfiguration:{pythonExecutable:process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim()||(process.platform==="win32"?"python":"python3"),memoryLimitMiB:192},
      supportedTenants:config.enabled?tenants:[],dispatchMode:"background",maxJobsPerTick:config.maxJobsPerTick});
    scheduler=new NativeApplicationJobScheduler({...config,tenants,cad,media,drawingDocuments,ready,workerId:`${state.namespace}:native-application-worker`,
      onError:()=>console.error("Native application worker tick failed; application execution records remain authoritative.")});
    services.drawingDocuments=drawingDocuments;
    const freeApplicationNative=createPlatformCoreNativeConsumer(state,delegatedCredentials);
    const workflowNativeOperations=createDrawingDocumentWorkflowProvider({...authority,drawingDocuments:()=>state.services.drawingDocuments,
      operations:()=>state.services.tools?.operations,workflowCredentials:()=>workflowCredentials});
    owner={persistence:services.persistence,kernel:services.persistence.executions,cad,media,drawingDocuments,freeApplicationNative,workflowNativeOperations,scheduler};owners.set(registry,owner);
  }
  services.cad=owner.cad;services.media=owner.media;services.drawingDocuments=owner.drawingDocuments;services.freeApplicationNative=owner.freeApplicationNative;services.workflowNativeOperations=owner.workflowNativeOperations;services.nativeApplicationJobScheduler=owner.scheduler;
  const cad=cadOperationContributions({cad:()=>state.services.cad,auth:()=>state.auth,projects:()=>state.services.projects});registry.replaceOwner(cad.owner,cad.operations);
  const media=mediaOperationContributions({media:()=>state.services.media,auth:()=>state.auth});registry.replaceOwner(media.owner,media.operations);
  const drawingServices={drawingDocuments:()=>state.services.drawingDocuments,auth:()=>state.auth};
  const drawings=drawingDocumentOperationContributions(drawingServices);
  registry.replaceOwner(drawings.owner,[...drawings.operations,drawingDocumentApplicationOperation(drawingServices,drawings.owner),drawingDocumentWorkflowOperation(drawingServices,drawings.owner)]);
}
