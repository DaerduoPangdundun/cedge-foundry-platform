/** Validates producer coverage metadata for both the API and its review clients. */
export function reviewNativeSourceMembershipCoverage(value:unknown){
  const fail=():never=>{throw Error('Invalid native source membership coverage');};
  if(!value||typeof value!=='object'||Array.isArray(value))return fail();
  const c=value as Record<string,unknown>;
  const flags=['scopeAdditive','quantityEligible','roomIdentityConfirmed','floorIdentityConfirmed','automaticExclusionApproved','professionalBoqComplete'];
  const counts=['boundaryCandidateCount','sourceReferenceIncidenceCount','unresolvedMembershipEvidenceCount'];
  const keys=['schemaVersion','supportedFilters','scope',...counts,'referencesComplete','typedSourceReferenceIncidenceLimit','sourceObjectCount',...flags];
  if(Object.keys(c).length!==keys.length||keys.some(k=>!Object.hasOwn(c,k))
    ||c.schemaVersion!=='native-boundary-source-membership-coverage.v1'
    ||c.scope!=='candidate_sources_before_equivalence_dedup'
    ||!Array.isArray(c.supportedFilters)||c.supportedFilters.length!==1||c.supportedFilters[0]!=='sourceMemberLayer'
    ||c.typedSourceReferenceIncidenceLimit!==200000||c.sourceObjectCount!==null
    ||counts.some(k=>!Number.isSafeInteger(c[k])||Number(c[k])<0)||flags.some(k=>c[k]!==false)
    ||Number(c.sourceReferenceIncidenceCount)>200000
    ||typeof c.referencesComplete!=='boolean'||c.referencesComplete!==(c.unresolvedMembershipEvidenceCount===0)
    ||c.boundaryCandidateCount===0&&(c.sourceReferenceIncidenceCount!==0||c.unresolvedMembershipEvidenceCount!==0))return fail();
  return c;
}
