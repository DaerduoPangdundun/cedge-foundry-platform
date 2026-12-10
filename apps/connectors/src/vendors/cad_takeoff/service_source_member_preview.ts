import type {CadBridgeDispatch,CadBridgeResponse} from './bridge_contract.js';
import type {CadTakeoffConnectorServiceConfig} from './service_config.js';
import type {ParsedObjectRef} from './service_sources.js';
import {bridgeRequest} from './service_request.js';
import {cadExecutionRequest,cadExecutionRemainingMs} from './bridge_execution.js';
import {assertCadPreviewIdentity,createCadPreviewIdentity} from './service_preview_cache.js';
import {cadProjectUnitPolicyIdentity} from './service_project_units.js';
import {CAD_COMPLETE_AREA_SCHEMA} from './service_preview_gzip_artifact.js';
const flags=['quantityEligible','roomIdentityConfirmed','floorIdentityConfirmed','automaticExclusionApproved','measurementExclusionApproved','professionalBoqComplete'] as const;
function invalid(message:string):never{throw new Error('CAD sourceMemberLayer: '+message);}
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:invalid('invalid evidence object');
function unqualified(v:Record<string,unknown>){for(const flag of flags)if(v[flag]!==false)invalid('source references cannot approve quantities or exclusions');}
/** No geometry matching here: the native predicate alone selects the page. */
export async function readSpaceSourceMemberPreview(config:CadTakeoffConnectorServiceConfig,bridge:CadBridgeDispatch,drawing:ParsedObjectRef,
 query:{fieldNames?:string[];filters?:Record<string,string|string[]>;limit:number;offset:number},
 identityReader?:ReturnType<typeof createCadPreviewIdentity>):Promise<CadBridgeResponse|undefined>{
 if(!Object.hasOwn(query.filters??{},'sourceMemberLayer'))return undefined;
 if(drawing.table!=='spaces')invalid('this selector is spaces-only');
 const raw=query.filters!.sourceMemberLayer,values=Array.isArray(raw)?raw:[raw];
 if(values.length<1||values.length>20||values.some(v=>typeof v!=='string'||v.trim().length===0||v.length>256))invalid('select one to twenty nonempty bounded layer strings');
 const names=CAD_COMPLETE_AREA_SCHEMA.map(f=>f[0]),allowed=new Set([...names,'sourceMemberLayer']);
 if(Object.keys(query.filters!).some(k=>!allowed.has(k)))invalid('unsupported native selector');
 if(query.fieldNames&&(new Set(query.fieldNames).size!==query.fieldNames.length||query.fieldNames.some(n=>!names.includes(n))))invalid('unsupported or duplicate projected field');
 const identity=identityReader??createCadPreviewIdentity(config),execution=cadExecutionRequest(bridgeRequest(config,{operation:'preview',file:drawing.relativePath,table:'spaces',filters:query.filters,fieldNames:names,limit:query.limit,offset:query.offset}),config.timeoutMs),policy=cadProjectUnitPolicyIdentity(config.projectUnitPolicy);
 const before=await identity(drawing.relativePath,execution);const result=await bridge(execution);cadExecutionRemainingMs(execution);assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));
 if(cadProjectUnitPolicyIdentity(config.projectUnitPolicy)!==policy)invalid('unit policy changed during preview');
 if(!result.ok)return result;
 if(result.operation!=='preview'||result.table!=='spaces'||result.sourceSha256!==before.sourceSha256)invalid('native response is outside the original source/table');
 const capability=object(result.spaceAssemblyCoverage?.sourceMembershipProjection);
 if(capability.schemaVersion!=='native-boundary-source-membership-coverage.v1'||!Array.isArray(capability.supportedFilters)||!capability.supportedFilters.includes('sourceMemberLayer')||capability.scope!=='candidate_sources_before_equivalence_dedup'||capability.referencesComplete!==true||capability.sourceObjectCount!==null||capability.scopeAdditive!==false)invalid('native source membership capability is missing, old or incomplete');
 // Coverage v1 includes no measurementExclusionApproved field; producer refs do.
 for(const flag of flags.filter(f=>f!=='measurementExclusionApproved'))if(capability[flag]!==false)invalid('capability cannot approve quantities or exclusions');
 if(result.schema?.length!==names.length||result.schema.some((f,i)=>f.name!==names[i]||f.type!==CAD_COMPLETE_AREA_SCHEMA[i]![1]))invalid('complete native space schema is required before projection');
 if(!Array.isArray(result.rows)||!Number.isSafeInteger(result.rowCount)||result.rowCount!<0||query.offset>result.rowCount!||result.rows.length!==Math.min(query.limit,result.rowCount!-query.offset))invalid('native page is incomplete or inconsistent');
 const seen=new Set<string>();
 for(const cells of result.rows){
  if(cells.length!==names.length||cells.some(v=>typeof v!=='string'))invalid('native string-cell row is invalid');const row=Object.fromEntries(names.map((n,i)=>[n,cells[i]!]));if(!row.spaceId||seen.has(row.spaceId))invalid('duplicate or missing candidate identity');seen.add(row.spaceId);
  const evidence=object(JSON.parse(row.identityEvidenceJson!));if(evidence.sourceSha256!==before.sourceSha256)invalid('foreign source identity');
  const aliases=evidence.equivalentBoundarySources??[];if(!Array.isArray(aliases))invalid('invalid equivalent source inventory');
  for(const rawOrigin of [evidence,...aliases]){const origin=object(rawOrigin),membership=object(origin.sourceMembership);if(origin.sourceSha256!==before.sourceSha256||membership.schemaVersion!=='native-boundary-source-membership.v1'||membership.sourceSha256!==before.sourceSha256||membership.referencesComplete!==true||membership.sourceObjectCount!==null||membership.scopeAdditive!==false)invalid('retained original source membership is incomplete');unqualified(membership);
   if(!Array.isArray(membership.sourceReferences)||membership.sourceReferences.length===0)invalid('missing typed native source references');for(const rawRef of membership.sourceReferences){const ref=object(rawRef),scope=object(ref.scope);if(ref.schemaVersion!=='native-source-entity-reference.v1'||ref.sourceSha256!==before.sourceSha256||typeof ref.entityId!=='string'||!/^cad-entity:[a-f0-9]{32}$/.test(ref.entityId)||typeof scope.layer!=='string'||scope.layer.length===0||typeof scope.containerType!=='string'||typeof scope.containerName!=='string'||!scope.containerName)invalid('typed reference has an unknown original scope');unqualified(ref);}
  }
 }
 const selected=query.fieldNames??names,indexes=selected.map(n=>names.indexOf(n));const {completeRows:_complete,projectionArtifact:_artifact,...publicResult}=result;
 return {...publicResult,schema:indexes.map(i=>result.schema![i]!),rows:result.rows.map(row=>indexes.map(i=>row[i]!)),diagnostics:[...(result.diagnostics??[]),'Native sourceMemberLayer selects non-additive original-source membership; canonical layer and candidate area are unchanged.']};
}
