import type {OutlineRing} from "./cad_straight_polygon_overlap.js";
import {buildingQuantityPolicy} from "./building_quantity_catalog.js";
import type {MixedHatchPaths} from "./building_quantity_hatch_extent.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract,type QuantityDecimal} from "./quantity_decimal.js";

const zero=quantityDecimal("0"),half=quantityDecimal("0.5");
const pi=quantityDecimal(buildingQuantityPolicy().rounding.pi);
const square=(value:QuantityDecimal)=>quantityMultiply(value,value);

function shoelace(ring:OutlineRing){
  const points=ring.map(({x,y})=>({x:quantityDecimal(String(x)),y:quantityDecimal(String(y))}));
  let doubled=zero;
  for(const [index,{x,y}] of points.entries()){
    const next=points[(index+1)%points.length]!;
    doubled=quantityAdd(doubled,quantitySubtract(quantityMultiply(x,next.y),quantityMultiply(y,next.x)));
  }
  return quantityMultiply({n:doubled.n<0n?-doubled.n:doubled.n,d:doubled.d},half);
}

function exactDecimal(value:QuantityDecimal){
  // Pass exact finite decimals to the quantity engine, which rounds only the final volume.
  if(10n**32n%value.d!==0n)throw Error("Mixed hatch area does not fit the quantity precision");
  const text=quantityFormat(value,32);
  quantityDecimal(text);
  return text;
}

export function measuredMixedHatchAreas(paths:MixedHatchPaths,scaleToMeters:string){
  try{
    const areaScale=square(quantityDecimal(scaleToMeters));
    const gross=quantityMultiply(shoelace(paths.outer.ring),areaScale);
    const straightHoles=paths.straightHoles.reduce((sum,hole)=>quantityAdd(sum,shoelace(hole.ring)),zero);
    const curvedFactors=paths.conicHoles.reduce((sum,hole)=>{
      const [x,y]=hole.majorAxisRaw.map(value=>quantityDecimal(String(value))) as [QuantityDecimal,QuantityDecimal];
      const factor=quantityMultiply(quantityAdd(square(x),square(y)),quantityDecimal(String(hole.ratio)));
      return quantityAdd(sum,factor);
    },zero);
    const straightVoids=quantityMultiply(straightHoles,areaScale),curveFactor=quantityMultiply(curvedFactors,areaScale);
    const net=quantitySubtract(gross,quantityAdd(straightVoids,quantityMultiply(pi,curveFactor)));
    if(net.n<=0n||curveFactor.n<=0n)return;
    return {grossArea:exactDecimal(gross),straightVoidArea:exactDecimal(straightVoids),
      curvedVoidAreaFactor:exactDecimal(curveFactor),netAreaM2:quantityFormat(net,15)};
  }catch{
    return;
  }
}
