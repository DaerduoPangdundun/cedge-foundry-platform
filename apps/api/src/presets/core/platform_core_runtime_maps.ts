import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createPlatformMapService} from "../../platform/maps/platform_map_service.js";
import {mapOperationContributions} from "../../platform/maps/operations/map_operations.js";

interface MapComposition {services:PlatformRuntimeServices;auth?:PlatformAuthService}
const owners=new WeakMap<object,NonNullable<PlatformRuntimeServices["maps"]>>();
export function assertPlatformCoreMapsOwner(services:PlatformRuntimeServices):void {
  const registry=services.tools?.operations,existing=registry?owners.get(registry):undefined;
  if(existing&&services.maps&&services.maps!==existing)throw Error("The Maps registry already has a different native service owner");
}
/** Current native services and primary authority follow the operation registry owner. */
export function attachPlatformCoreMaps(state:MapComposition):void {
  const services=state.services,registry=services.tools?.operations;
  assertPlatformCoreMapsOwner(services);
  if(!registry||!services.projects||!services.objects||!services.ontology)return;
  const existing=owners.get(registry);
  const authority={projects:()=>state.services.projects,auth:()=>state.auth};
  services.maps??=existing??createPlatformMapService({...authority,objects:()=>state.services.objects,ontology:()=>state.services.ontology});
  owners.set(registry,services.maps);
  const family=mapOperationContributions({...authority,maps:()=>state.services.maps});registry.replaceOwner(family.owner,family.operations);
}
