import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {NativeApplicationCredentialAuthority} from "../../platform/operations/platform_operation_native_application_credential.js";
import {createFreeApplicationNativeConsumer} from "../../platform/applications/native-consumer/free_application_native_consumer.js";

/** Keep getters on the live composition owner, including when the services bag is cloned. */
export function createPlatformCoreNativeConsumer(state: {services:PlatformRuntimeServices;auth?:PlatformAuthService;appRoot?:string;namespace:string},
  delegated: NativeApplicationCredentialAuthority) {
  if (!state.appRoot) throw new Error("Published native applications require an actual runtime root");
  return state.services.freeApplicationNative ?? createFreeApplicationNativeConsumer({appRoot:state.appRoot,namespace:state.namespace,
    auth:()=>state.auth,projects:()=>state.services.projects,operations:()=>state.services.tools?.operations,
    drawingDocuments:()=>state.services.drawingDocuments,persistence:()=>state.services.persistence,delegate:()=>delegated});
}
