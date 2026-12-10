import {inspectSchema,inspectionOutputSchema,confirmationOutputSchema} from '../units/cad_source_unit_contract.js';
import {unitConfirmationSchema} from '../units/cad_source_unit_proposal.js';
import type {PlatformOperationContribution} from '../../operations/platform_operation_registry.js';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import type {PlatformOperationOwner} from '#shared/platform-operations';
import type {CadOperationServices} from './cad_operations.js';
import {CadError,cadDigest} from '../cad_source.js';
import {CadEngineIdentityError} from '../transport/platform_cad_engine_identity.js';
export const CAD_SOURCE_UNIT_OPERATIONS={inspect:'platform.cad.units.inspect.v1',confirm:'platform.cad.units.confirm.v1',status:'platform.cad.units.confirm.status.v1'};
async function safe<T>(work:()=>Promise<T>):Promise<T>{try{return await work();}catch(error){if(error instanceof PlatformOperationError)throw error;if(error instanceof CadError)throw new PlatformOperationError(error.code,error.publicMessage,error.status);if(error instanceof CadEngineIdentityError)throw new PlatformOperationError('cad_provider_unavailable',error.message,503);throw new PlatformOperationError('cad_units_unavailable','Source unit command or original authority is unavailable.',409);}}
export function cadSourceUnitOperations(services:Pick<CadOperationServices,'cad'|'auth'>,owner:PlatformOperationOwner):PlatformOperationContribution[]{
 const native=()=>{const value=services.cad()?.sourceUnits;if(!value)throw new PlatformOperationError('cad_units_unavailable','Source unit commands are unavailable.',503);return value;};
 return Object.entries(CAD_SOURCE_UNIT_OPERATIONS).map(([action,name]):PlatformOperationContribution=>({
  definition:{owner,operationId:name.replace(/\.v1$/,''),apiName:name,version:'1.0.0',title:'Source-bound CAD unit '+action,description:'Explicit source-SHA unit declaration for a native unitless drawing. Preserves raw source coordinates/header; requires original credential, current owner/manage, source/catalog/unit/engine pins and project CAS. No arbitrary scale, engineering calibration or professional approval. Lost mutation acknowledgements recover through the original-request status operation; do not automatically resubmit.',scope:'project',resourceRequired:true,resourceTypes:['upload-files'],effect:action==='confirm'?'execute':'read',execution:'sync',projectAccess:action==='confirm'?'write':'read',resultAccess:'custom',...(action==='confirm'?{nativeCommand:{provider:'platform.cad.units.command.v1',action:'confirm',statuses:['completed']}}:{}),requiredPermissions:[],allowedPrincipalSources:action==='inspect'?['verified_session','api_key','mcp_oauth']:['verified_session','api_key'],surfaces:['http','mcp'],inputSchema:action==='inspect'?inspectSchema:unitConfirmationSchema,outputSchema:action==='inspect'?inspectionOutputSchema:confirmationOutputSchema},
  ...(action === 'confirm' ? {} : { ephemeralDelivery: (_result, surface) => surface === 'mcp' }),
  isReady:()=>Boolean(services.cad()?.sourceUnits&&services.auth()?.resolveObjectSecurityPrincipal&&services.auth()?.resolveModelAuthorityCredential),
  authorize:async(_input,context)=>{if(!context.access.projectId||!context.access.resourceId||context.access.resourceType!=='upload-files')throw new PlatformOperationError('cad_units_scope','Exact source resource required',403);},
  execute:(input,context)=>safe(()=>action==='inspect'?native().inspect(context,input):action==='confirm'?native().confirm(context,input):native().status(context,input)),
  authorizeResult:async(input,result,context)=>safe(async()=>{const current=action==='inspect'?await native().inspect(context,input):await native().status(context,input);if(cadDigest(current)!==cadDigest(result))throw new PlatformOperationError('cad_units_changed','Unit command authority or current result changed',409);})
 }));
}
