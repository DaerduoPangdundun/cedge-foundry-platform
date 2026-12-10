/** Validate the API's source-bound circle proof before showing or exporting it. */
export function validateBuildingCircleAreaReview(meta:Record<string,unknown>,raw:Record<string,unknown>):void{
  const invalid=():never=>{throw Error('Building source circle area proof changed');};
  if(meta.areaMethod!=='analytic_source_circle_v1'){
    if(meta.circleAreaReview!==undefined&&meta.circleAreaReview!==null)invalid();
    return;
  }
  const object=(value:unknown,keys:string[])=>{
    if(!value||typeof value!=='object'||Array.isArray(value))return invalid();
    const result=value as Record<string,unknown>;
    if(Object.keys(result).length!==keys.length||keys.some(k=>!Object.hasOwn(result,k)))return invalid();
    return result;
  };
  const proof=object(meta.circleAreaReview,['schemaVersion','sourceEntityType','centerWcs','radiusRaw','planeNormal','areaCalculation','outputAreaRaw','containmentMethod','sampleCount','instanceTransformApplied','quantityEligible']);
  const vector=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));
  if(proof.schemaVersion!=='cad-source-circle-area-review.v1'||proof.sourceEntityType!=='CIRCLE'||!vector(proof.centerWcs)||!vector(proof.planeNormal)
    ||proof.planeNormal[0]!==0||proof.planeNormal[1]!==0||Math.abs(proof.planeNormal[2]!)!==1||proof.centerWcs[2]!==meta.planeElevationRaw
    ||typeof proof.radiusRaw!=='number'||!Number.isFinite(proof.radiusRaw)||proof.radiusRaw<=0||proof.areaCalculation!=='pi_radius_squared_binary64'
    ||typeof proof.outputAreaRaw!=='number'||!Number.isFinite(proof.outputAreaRaw)||proof.outputAreaRaw<=0||proof.outputAreaRaw!==Number(meta.nativeAreaRaw)||meta.nativeAreaRaw!==raw.area
    ||proof.containmentMethod!=='sampled_XY_circle_64'||proof.sampleCount!==64||meta.outerPointCount!==64||meta.holeCount!==0||meta.sourceHolesAlreadyDeducted!==false
    ||meta.boundaryStatus!=='sampled_source_closed_curve'||proof.instanceTransformApplied!==false||proof.quantityEligible!==false||meta.quantityEligible!==false)return invalid();
  const area=Math.PI*proof.radiusRaw*proof.radiusRaw;
  if(!Number.isFinite(area)||Math.abs(area-proof.outputAreaRaw)>128*Number.EPSILON*(area+proof.outputAreaRaw)+64*Number.MIN_VALUE)return invalid();
  const units=object(meta.unitVerification,['metadataSnapshotId','unitSource','scaleToMeters','unitConflictDetected','normalizationStatus','nativeNormalizationVerified']);
  if(typeof units.metadataSnapshotId!=='string'||!units.metadataSnapshotId||units.unitSource!==meta.unitSource||units.unitSource!==raw.unitSource||typeof units.unitConflictDetected!=='boolean'
    ||units.nativeNormalizationVerified!==true||!['available','units_unresolved','not_representable'].includes(String(units.normalizationStatus))
    ||units.normalizationStatus==='available'&&(typeof meta.normalizedM2!=='string'||!Number.isFinite(Number(meta.normalizedM2))||Number(meta.normalizedM2)<=0)
    ||units.normalizationStatus!=='available'&&meta.normalizedM2!==null||(units.unitConflictDetected===true||units.normalizationStatus==='not_representable')&&meta.requiresBoundaryReview!==true)return invalid();
  if(units.unitSource==='unknown'){
    if(units.scaleToMeters!==null||units.normalizationStatus!=='units_unresolved')return invalid();
  }else{
    if(!['insunits','project_source_override','project_default'].includes(String(units.unitSource))||typeof units.scaleToMeters!=='string'||!Number.isFinite(Number(units.scaleToMeters))||Number(units.scaleToMeters)<=0||units.normalizationStatus==='units_unresolved')return invalid();
    const scale=Number(units.scaleToMeters),normalized=(proof.outputAreaRaw*scale)*scale;
    if(Number.isFinite(normalized)&&normalized>0){
      const actual=Number(meta.normalizedM2);
      if(units.normalizationStatus!=='available'||Math.abs(actual-normalized)>128*Number.EPSILON*(actual+normalized)+64*Number.MIN_VALUE)return invalid();
    }else if(units.normalizationStatus!=='not_representable')return invalid();
  }
}
