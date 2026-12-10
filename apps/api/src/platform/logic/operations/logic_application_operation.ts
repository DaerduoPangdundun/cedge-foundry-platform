import type {PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {logicOperationContributions,LOGIC_OPERATIONS} from "./logic_operations.js";
import type {LogicOperationServices} from "./logic_operation_contract.js";

export const LOGIC_APPLICATION_COMPUTE_OPERATION="platform.logic.function.application.compute.v1";

/** Foreground computation uses the same native pure-run and saved-output
 * authority as published Function preview. Its separate identity leaves every
 * existing Function contract unchanged. App provenance is enforced separately
 * by the server-sealed App consumer; this port never infers an App from JSON. */
export function logicApplicationComputeOperation(services:LogicOperationServices):PlatformOperationContribution{
 const native=logicOperationContributions(services).find(item=>item.definition.apiName===LOGIC_OPERATIONS.preview);
 if(!native)throw new Error("Native pure Function computation is unavailable");
 const {governance:_governance,...definition}=native.definition;
 return {...native,definition:{...definition,operationId:"platform.logic.function.application.compute",apiName:LOGIC_APPLICATION_COMPUTE_OPERATION,
  title:"Compute a fixed published Function for an application",description:"Run a fixed native pure Function under the original current caller and reauthorize its native output sources.",
  effect:"compute",surfaces:["application"],allowedPrincipalSources:["verified_session"]}};
}
