/** Literal specification facts; this projection never assigns a pipe or computes a quantity. */
type Row=Record<string,string>;
const nativeFields=['specId','drawingId','sourceEntityId','sourceHandle','layer','containerName','rawText','specKind','valuePrimary','valueSecondary','unit','methodVersion','evidenceJson'];
const invalid=():never=>{throw Error('Invalid native specification annotation evidence');};
const decimal=(value:string)=>value===''||/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(value);
export function projectBuildingSpecificationPage(rows:Row[],sourceSha256:string,snapshotId:string){
  if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!snapshotId||rows.length>200)return invalid();
  const seen=new Set<string>(),texts=new Set<string>();
  const records=rows.map(row=>{
    if(Object.keys(row).length!==nativeFields.length||nativeFields.some(key=>typeof row[key]!=='string')
      ||row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||!/^cad-spec:[a-f0-9]{32}$/u.test(row.specId!)
      ||!/^cad-entity:[a-f0-9]{32}$/u.test(row.sourceEntityId!)||!row.sourceHandle||!row.specKind||!row.methodVersion
      ||!decimal(row.valuePrimary!)||!decimal(row.valueSecondary!)||seen.has(row.specId!))return invalid();
    let evidence:Record<string,unknown>;
    try{const value:unknown=JSON.parse(row.evidenceJson!);if(!value||typeof value!=='object'||Array.isArray(value))return invalid();evidence=value as Record<string,unknown>;}catch{return invalid();}
    if(evidence.sourceDrawingSha256!==sourceSha256||evidence.textEntityId!==row.sourceEntityId
      ||evidence.textHandle!==row.sourceHandle||evidence.rawText!==row.rawText||evidence.methodVersion!==row.methodVersion)return invalid();
    if(evidence.unitExplicitlyDeclared!==undefined){
      const status=evidence.unitEvidence,explicit=evidence.unitExplicitlyDeclared;
      if(typeof explicit!=='boolean'||!['explicit_suffix','explicit_mm_suffix','unspecified','notation_convention'].includes(String(status)))return invalid();
      const literal=status==='explicit_suffix'||status==='explicit_mm_suffix';
      if(explicit!==literal||literal&&!row.unit||status==='explicit_mm_suffix'&&row.unit!=='mm'||status==='unspecified'&&row.unit!=='')return invalid();
    }
    if(row.specKind==='diameter_pair_notation'&&(
      row.methodVersion!=='source-diameter-pair-literal-v1'||![row.valuePrimary,row.valueSecondary].every(value=>Number(value)>0&&Number(value)<1e9)
      ||evidence.notationFamily!=='diameter_symbol_slash_pair'||evidence.diameterBasis!=='unresolved'
      ||evidence.classificationStatus!=='diameter_pair_roles_unresolved'||evidence.reviewRequired!==true||evidence.automaticPromotion!==false
      ||(row.unit==='mm'?evidence.unitEvidence!=='explicit_suffix'||evidence.unitExplicitlyDeclared!==true
        :row.unit!==''||evidence.unitEvidence!=='unspecified'||evidence.unitExplicitlyDeclared!==false)))return invalid();
    seen.add(row.specId!);texts.add(row.sourceEntityId!);
    const originalNativeRow=Object.fromEntries(nativeFields.map(key=>[key,row[key]!]));
    const review={schemaVersion:'cad-source-specification-annotation-review.v1',sourceSha256,sourceTable:'annotation_specs',
      sourceRowId:row.specId!,sourceSnapshotId:snapshotId,originalNativeRow,associationStatus:'not_evaluated',
      unitEvidence:{status:typeof evidence.unitEvidence==='string'?evidence.unitEvidence:'not_reported_by_native',
        sourceDeclarationVerified:evidence.unitExplicitlyDeclared===true,parsedUnit:row.unit||null,drawingUnitApplied:false},
      quantityMeaning:'source_specification_facts_not_components',professionalObjectIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false};
    return {objectId:row.specId!,objectType:'source_specification_annotation',label:row.rawText!,sourceSha256,
      sourceTable:'annotation_specs',sourceRowId:row.specId!,sourceSnapshotId:snapshotId,sourceLayer:row.layer!,sourceHandles:[row.sourceHandle!],
      scope:{containerType:'not_established',containerName:row.containerName!,quantityScope:'source_specification_annotation'},
      rawMeasurement:{specificationPrimary:row.valuePrimary||null,specificationSecondary:row.valueSecondary||null,parsedSpecificationUnit:row.unit||null},
      specification:{kind:row.specKind!,primary:row.valuePrimary||null,secondary:row.valueSecondary||null,unit:row.unit||null},
      sourceSpecificationReview:review,classificationStatus:typeof evidence.classificationStatus==='string'?evidence.classificationStatus:'source_specification_observation',
      calculationStatus:'needs_review',unresolvedReason:'source_annotation_requires_object_and_scope_review',calculations:[],
      approvedQuantity:null,installationQuantity:null,quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
  });
  return {records,coverage:{scope:'selected_native_page',sourceFactRows:rows.length,distinctSourceTextRows:texts.size,
    countMeaning:'specification_facts_and_distinct_text_sources_not_components',associationStatus:'not_evaluated',
    containerTypeEstablished:false,professionalObjectIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false,drawingBoqComplete:false}};
}
