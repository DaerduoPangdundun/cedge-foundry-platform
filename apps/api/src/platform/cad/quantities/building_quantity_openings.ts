/** Source opening symbols share the native review ledger, without inferred sizes or installation counts. */
type Row=Readonly<Record<string,string>>;
const invalid=(reason:string):never=>{throw Error("Invalid native opening candidate: "+reason);};
function decimal(value:string|undefined):string|null{
  if(value==="")return null;
  if(typeof value!=="string"||value.length>128||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value)||!Number.isFinite(Number(value)))return invalid("invalid source decimal");
  return value;
}
export function projectBuildingOpening(row:Row,sha:string,snapshotId:string){
  if(!/^[a-f0-9]{64}$/u.test(sha)||!snapshotId||row.drawingId!==`cad-drawing:${sha.slice(0,32)}`
    ||!/^cad-opening:[a-f0-9]{32}$/u.test(row.openingId||"")||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId||"")
    ||!row.handle||!row.containerName||typeof row.layer!=="string"||typeof row.evidenceJson!=="string"||Buffer.byteLength(row.evidenceJson)>32768)
    return invalid("mixed or absent source identity");
  let parsed:unknown;try{parsed=JSON.parse(row.evidenceJson);}catch{return invalid("malformed source evidence");}
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return invalid("source evidence object required");
  const evidence=parsed as Record<string,unknown>;
  if(evidence.sourceDrawingSha256!==sha||evidence.entityId!==row.entityId||evidence.handle!==row.handle||evidence.methodVersion!==row.methodVersion
    ||evidence.professionalObjectIdentityConfirmed!==false||evidence.quantityEligible!==false||evidence.approvedQuantity!==null||evidence.installationQuantity!==null)
    return invalid("source identity or review status disagrees");
  const swingGraphic=row.methodVersion==="source-arc-radial-leaf-opening-candidate-v1"||
    row.methodVersion==="source-arc-rectangular-leaf-opening-candidate-v1";
  const glazingGraphic=row.methodVersion==="source-three-line-glazing-candidate-v1";
  if(swingGraphic||glazingGraphic){
    const scope=evidence.sourceScope as Record<string,unknown>|undefined;
    if(!scope||scope.containerType!=="layout"||scope.containerName!==row.containerName||scope.layer!==row.layer)
      return invalid("opening graphic source scope disagrees");
    if([row.widthRaw,row.heightRaw,row.widthNormalizedM,row.heightNormalizedM].some(value=>value!==""))
      return invalid("graphic geometry cannot establish opening dimensions");
  }
  const placements=decimal(row.placementCount);
  if(placements===null||!Number.isInteger(Number(placements))||Number(placements)<1)return invalid("invalid source placement count");
  const rawMeasurement={sourceCandidateCount:"1",sourcePlacementCount:placements,widthRaw:decimal(row.widthRaw),heightRaw:decimal(row.heightRaw),
    widthNormalizedM:decimal(row.widthNormalizedM),heightNormalizedM:decimal(row.heightNormalizedM)};
  const handles=[row.handle];
  // Full native member evidence stays intact even when no distinct member-handle field exists.
  if(Array.isArray(evidence.sourceMemberHandles))for(const handle of evidence.sourceMemberHandles){
    if(typeof handle!=="string"||!handle||handle.length>256)return invalid("invalid member handle");
    if(!handles.includes(handle))handles.push(handle);
  }
  const review={schemaVersion:"cad-source-opening-candidate-review.v1",sourceSha256:sha,sourceTable:"openings",sourceRowId:row.openingId!,sourceSnapshotId:snapshotId,
    originalNativeRow:{...row},dimensionsMeaning:"native_source_symbol_extents_when_available_not_verified_opening_dimensions",
    physicalObjectIdentityConfirmed:false,professionalObjectIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false};
  if(Buffer.byteLength(JSON.stringify(review))>32768)return invalid("source review exceeds the CAD table budget");
  return {objectId:row.openingId!,objectType:"source_opening_candidate",sourceSha256:sha,sourceTable:"openings",sourceRowId:row.openingId!,sourceSnapshotId:snapshotId,
    sourceLayer:row.layer!,sourceHandles:handles,label:row.tag||row.blockName||`${swingGraphic?"ARC":glazingGraphic?"LINE":"INSERT"} ${row.handle}`,
    scope:{containerType:"layout",containerName:row.containerName!,quantityScope:"source_opening_symbol_candidate"},rawMeasurement,specification:null,
    sourceInstanceReview:review,classificationStatus:typeof evidence.classificationStatus==="string"?evidence.classificationStatus:"source_symbol_unconfirmed",
    calculationStatus:"needs_review",unresolvedReason:"physical_opening_identity_not_confirmed",calculations:[],approvedQuantity:null,installationQuantity:null,
    quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
}
