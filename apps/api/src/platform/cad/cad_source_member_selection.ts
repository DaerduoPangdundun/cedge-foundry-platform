import {CadError} from './cad_source.js';
const fail=(message:string,status=502):never=>{throw new CadError('cad_source_membership_invalid',message,status);};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail('Native source membership capability is missing.');
export function validateSourceMemberSelection(table:string,filters:Record<string,string|string[]>|undefined):boolean{
 if(!Object.hasOwn(filters??{},'sourceMemberLayer'))return false;
 if(table!=='spaces')fail('sourceMemberLayer is a spaces-only original source selector.',400);
 const value=filters!.sourceMemberLayer,values=Array.isArray(value)?value:[value];
 if(values.length<1||values.length>20||values.some(v=>typeof v!=='string'||!v.trim()||v.length>256))fail('sourceMemberLayer requires one to twenty nonempty bounded layers.',400);return true;
}
export function reviewSourceMemberPublicResult(result:{cadNativeMetadata?:Record<string,unknown>;rowCount:number;rows:unknown[]},sourceSha256:string,page:{snapshotId:string;totalRows:number;returnedRows:number}){
 const metadata=object(result.cadNativeMetadata),coverage=object(metadata.spaceAssemblyCoverage),cap=object(coverage.sourceMembershipProjection);
 if(metadata.schemaVersion!=='cad-native-preview-metadata.v1'||metadata.table!=='spaces'||metadata.sourceSha256!==sourceSha256||metadata.snapshotId!==page.snapshotId||typeof metadata.kernelSha256!=='string'||!/^[a-f0-9]{64}$/.test(metadata.kernelSha256)||result.rowCount!==page.totalRows||result.rows.length!==page.returnedRows)fail('Source-member result is outside the original native page.');
 if(cap.schemaVersion!=='native-boundary-source-membership-coverage.v1'||!Array.isArray(cap.supportedFilters)||!cap.supportedFilters.includes('sourceMemberLayer')||cap.scope!=='candidate_sources_before_equivalence_dedup'||cap.referencesComplete!==true||cap.sourceObjectCount!==null||cap.scopeAdditive!==false)fail('Native source-member filtering is unsupported or incomplete; an empty page cannot prove absence.');
 for(const flag of ['quantityEligible','roomIdentityConfirmed','floorIdentityConfirmed','automaticExclusionApproved','professionalBoqComplete'])if(cap[flag]!==false)fail('Source membership cannot approve quantities or exclusions.');
 return {kind:'native_source_member_layer',nativeCapabilityVersion:String(cap.schemaVersion),scope:'original_source_members_not_canonical_layer_or_physical_ownership',scopeAdditive:false,quantityEligible:false,roomIdentityConfirmed:false,floorIdentityConfirmed:false,automaticExclusionApproved:false,measurementExclusionApproved:false,professionalBoqComplete:false,sourceObjectCount:null};
}
