/** Explicit native diagnostic fields. Nested provider evidence and future unknown fields stay private. */
export const CAD_QUANTITY_COVERAGE_FIELDS: ReadonlySet<string> = new Set([
  "coverageId",
  "drawingId",
  "drawingSourceSha256",
  "scope",
  "methodVersion",
  "placedEntityCount",
  "directQuantityPrimitiveCount",
  "insertInstanceCount",
  "matchedDefinitionInstanceCount",
  "unmatchedDefinitionInstanceCount",
  "expandedDefinitionEntityCount",
  "expandedQuantityPrimitiveCount",
  "expandedSourceQuantityPrimitiveCount",
  "expandedLengthPrimitiveCount",
  "expandedAreaPrimitiveCount",
  "nonuniformScaleInstanceCount",
  "anisotropicLengthPrimitiveCount",
  "unsupportedAnisotropicLengthEntityCount",
  "arrayInsertInstanceCount",
  "arrayItemMultiplicity",
  "nestedInsertReferenceCount",
  "nestedInsertExpandedReferenceCount",
  "nestedInsertUnmatchedReferenceCount",
  "nestedInsertCycleCount",
  "nestedInsertDepthTruncatedCount",
  "nestedInsertExpansionApplied",
  "maximumNestedInsertDepth",
  "maximumNestedInsertDepthReached",
  "nestedQuantitySourcePrimitiveCount",
  "nestedQuantityRollupRowCount",
  "definitionLayerZeroInheritanceApplied",
  "blockDefinitionTemplatesDirectlyCounted",
  "maximumDefinitionEntitiesPerInstance",
  "definitionInstancesTruncated",
  "maximumExpandedPrimitives",
  "maximumExpandedSourcePrimitives",
  "maximumExpandedInsertReferences",
  "insertReferenceBudgetExhausted",
  "sourcePrimitiveBudgetExhausted",
  "primitiveBudgetExhausted",
  "quantityExpansionComplete",
  "quantityExpansionStatus",
  "quantityIncompleteReasonCount",
  "quantityIncompleteReasonsJson",
  "sourceHatchFailureCount",
  "sourceHatchFailureSamplesJson",
  "sourceHatchFailureSamplesTruncated",
  "sourceHatchFailureSampleLimit",
  "sourceHatchFailureSampleByteLimit",
  "sourceHatchFailureDiagnosticsScope",
  "quantityCompletenessMethodVersion",
  "professionalClassificationApplied"
]);

export function projectCadWallCandidateCoverage(evidence:unknown,sourceSha256:string){
  if(typeof evidence!=="string"||Buffer.byteLength(evidence)>262144)return undefined;
  try{
    const decoded=JSON.parse(evidence);
    const wall=decoded.wallCandidateCoverage;
    if(decoded.wallCandidateCoverageState!=="available"||wall?.sourceSha256!==sourceSha256||wall.primaryLayerFiltered===true)return undefined;
    const {segmentLimitReached,pairBudgetExhausted,rowLimitReached}=wall;
    if([segmentLimitReached,pairBudgetExhausted,rowLimitReached].some(flag=>typeof flag!=="boolean"))return undefined;
    const {segments,pairs,rows}=wall.limits??{};
    if([segments,pairs,rows].some(limit=>!Number.isSafeInteger(limit)||limit<=0))return undefined;
    return {sourceSha256,limits:{segments,pairs,rows},segmentLimitReached,pairBudgetExhausted,rowLimitReached};
  }catch{return undefined;}
}

export type CadWallInventoryWitness={sourceSha256:string;returnedRowCount:number;unitsEstablished:boolean;
  segmentLimitReached:boolean;pairBudgetExhausted:boolean;rowLimitReached:boolean;completeWithinPolicy:boolean};

export function readCadWallInventoryWitness(value:unknown,sourceSha256:string):CadWallInventoryWitness|undefined{
  if(!value||typeof value!=="object"||Array.isArray(value))return;
  const witness=value as Record<string,unknown>;
  const {returnedRowCount,unitsEstablished,segmentLimitReached,pairBudgetExhausted,rowLimitReached,completeWithinPolicy}=witness;
  if(witness.sourceSha256!==sourceSha256||typeof returnedRowCount!=="number"||!Number.isSafeInteger(returnedRowCount)||returnedRowCount<0||
    typeof unitsEstablished!=="boolean"||typeof segmentLimitReached!=="boolean"||typeof pairBudgetExhausted!=="boolean"||typeof rowLimitReached!=="boolean"||
    completeWithinPolicy!==(unitsEstablished&&!segmentLimitReached&&!pairBudgetExhausted&&!rowLimitReached))return;
  return {sourceSha256,returnedRowCount,unitsEstablished,segmentLimitReached,pairBudgetExhausted,rowLimitReached,completeWithinPolicy};
}

export function projectCadWallInventoryWitness(evidence:unknown,sourceSha256:string){
  if(typeof evidence!=="string"||Buffer.byteLength(evidence)>262144)return;
  try{
    const decoded=JSON.parse(evidence);
    if(decoded.wallCandidateCoverageState!=="available")return;
    return projectNativeWallInventoryWitness(decoded.wallCandidateCoverage,sourceSha256);
  }catch{return undefined;}
}

export function projectNativeWallInventoryWitness(value:unknown,sourceSha256:string){
  if(!value||typeof value!=="object"||Array.isArray(value))return;
  const wall=value as Record<string,unknown>;
  if(wall.containerPolicy!=="top_level_layout_only"||wall.planeRequired!==true||
    wall.quantityEligible!==false||wall.primaryLayerFiltered!==false)return;
  return readCadWallInventoryWitness({...wall,completeWithinPolicy:wall.candidateInventoryCompleteWithinDeclaredPolicy},sourceSha256);
}
