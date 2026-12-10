export type BuildingQuantityCircleAreaReview={schemaVersion:"cad-source-circle-area-review.v1";sourceEntityType:"CIRCLE";
  centerWcs:[number,number,number];radiusRaw:number;planeNormal:[0,0,1|-1];areaCalculation:"pi_radius_squared_binary64";
  outputAreaRaw:number;containmentMethod:"sampled_XY_circle_64";sampleCount:64;instanceTransformApplied:false;quantityEligible:false};

export function reviewSourceCircleArea(value:unknown,row:Readonly<Record<string,string>>,evidence:Record<string,unknown>,boundary:Record<string,unknown>):BuildingQuantityCircleAreaReview{
  const invalid=():never=>{throw Error("Invalid native source circle area evidence");};
  if(!value||typeof value!=="object"||Array.isArray(value))return invalid();
  const proof=value as Record<string,unknown>;
  const keys=["schemaVersion","sourceEntityType","centerWcs","radiusRaw","planeNormal","areaCalculation","outputAreaRaw","containmentMethod","sampleCount","instanceTransformApplied","quantityEligible"];
  const vector=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==="number"&&Number.isFinite(n));
  if(Object.keys(proof).length!==keys.length||keys.some(k=>!Object.hasOwn(proof,k))||proof.schemaVersion!=="cad-source-circle-area-review.v1"||proof.sourceEntityType!=="CIRCLE"
    ||row.entityType!=="CIRCLE"||row.containerType!=="layout"||!row.containerName||!Number.isSafeInteger(evidence.sourceOrdinal)||Number(evidence.sourceOrdinal)<0
    ||typeof evidence.sourceHandle!=="string"||!vector(proof.centerWcs)||!vector(proof.planeNormal)||proof.planeNormal[0]!==0||proof.planeNormal[1]!==0||Math.abs(proof.planeNormal[2]!)!==1
    ||typeof proof.radiusRaw!=="number"||!Number.isFinite(proof.radiusRaw)||proof.radiusRaw<=0||proof.areaCalculation!=="pi_radius_squared_binary64"
    ||typeof proof.outputAreaRaw!=="number"||!Number.isFinite(proof.outputAreaRaw)||proof.outputAreaRaw<=0||proof.outputAreaRaw!==Number(row.areaRaw)
    ||proof.containmentMethod!=="sampled_XY_circle_64"||proof.sampleCount!==64||proof.instanceTransformApplied!==false||proof.quantityEligible!==false
    ||proof.centerWcs[2]!==boundary.planeElevationRaw||!Array.isArray(boundary.outerPoints)||boundary.outerPoints.length!==64||!Array.isArray(boundary.holePoints)||boundary.holePoints.length!==0)return invalid();
  const equal=(actual:number,expected:number,magnitude:number)=>{
    const budget=64*Number.EPSILON*(magnitude+Math.abs(actual)+Math.abs(expected))+64*Number.MIN_VALUE;
    if(!Number.isFinite(actual)||!Number.isFinite(expected)||!Number.isFinite(budget)||Math.abs(actual-expected)>budget)return invalid();
  };
  equal(proof.outputAreaRaw,Math.PI*proof.radiusRaw*proof.radiusRaw,proof.outputAreaRaw);
  for(let i=0;i<64;i++){
    const p=boundary.outerPoints[i];if(!Array.isArray(p)||p.length!==2||p.some(n=>typeof n!=="number"||!Number.isFinite(n)))return invalid();
    const angle=2*Math.PI*i/64;
    equal(p[0],proof.centerWcs[0]!+proof.radiusRaw*Math.cos(angle),Math.abs(proof.centerWcs[0]!)+proof.radiusRaw);
    equal(p[1],proof.centerWcs[1]!+proof.radiusRaw*Math.sin(angle),Math.abs(proof.centerWcs[1]!)+proof.radiusRaw);
  }
  return structuredClone(proof) as BuildingQuantityCircleAreaReview;
}
