import proj4 from "proj4";
import {applyDrawingGeoreferenceAffine,drawingGeoreferenceBounds,fitDrawingGeoreference,parseDrawingGeoreferenceRegistration,
  type DrawingGeoreferenceAffine,type DrawingGeoreferencePoint,type DrawingGeoreferenceRegistration,type DrawingGeoreferenceMapProjection} from "#shared/applications";
export type {DrawingGeoreferenceMapProjection} from "#shared/applications";
export class DrawingGeoreferenceProjectionError extends Error{}
const fail=(message:string):never=>{throw new DrawingGeoreferenceProjectionError(message);};
const WGS84="EPSG:4326",maxMapLatitude=85.0511287798066;
export function drawingGeoreferenceResidualUnit(registration:DrawingGeoreferenceRegistration):string{
  if(registration.crs.axisOrder==="longitude_latitude")return "degrees";
  const unit=registration.crs.proj4Definition.match(/(?:^|\s)\+units=([^\s]+)/u)?.[1];
  if(unit)return unit;
  const factor=registration.crs.proj4Definition.match(/(?:^|\s)\+to_meter=([^\s]+)/u)?.[1];
  if(factor&&Number.isFinite(Number(factor))&&Number(factor)>0)return `CRS units (${factor} metres per unit)`;
  return fail("The projected CRS definition must explicitly declare +units or +to_meter.");
}

/** Explicit source CRS, fixed map display CRS. No region or drawing length unit is inferred. */
export function projectDrawingGeoreference(value:DrawingGeoreferenceRegistration,affine?:DrawingGeoreferenceAffine):{affine:DrawingGeoreferenceAffine;residualUnit:string;map:DrawingGeoreferenceMapProjection}{
  const registration=parseDrawingGeoreferenceRegistration(value),fit=affine??fitDrawingGeoreference(registration),definition=registration.crs.proj4Definition;
  const residualUnit=drawingGeoreferenceResidualUnit(registration);
  if(registration.crs.axisOrder==="longitude_latitude"&&/(?:^|\s)\+units=(?!degrees(?:\s|$))/u.test(definition))fail("Geographic target coordinates must use longitude and latitude in degrees.");
  if(!/(?:^|\s)\+datum=[a-z0-9_]+(?:\s|$)/iu.test(definition)&&!/(?:^|\s)\+towgs84=/u.test(definition))fail("The CRS definition must explicitly declare its datum or a supported +towgs84 transformation.");
  // Proj4 can silently fall back for unknown unit/datum names. A display must not disguise that as a verified CRS.
  let parsed:Record<string,unknown>;
  try{parsed=new proj4.Proj(definition) as unknown as Record<string,unknown>;}catch{return fail("The selected explicit CRS definition is unsupported.");}
  const datum=definition.match(/(?:^|\s)\+datum=([^\s]+)/u)?.[1];
  if(datum&&typeof parsed.datumName!=="string")fail("The explicitly named datum is unsupported.");
  const unit=definition.match(/(?:^|\s)\+units=([^\s]+)/u)?.[1],toMetre=definition.match(/(?:^|\s)\+to_meter=([^\s]+)/u)?.[1];
  if(unit&&toMetre)fail("Declare either +units or +to_meter so the coordinate unit is unambiguous.");
  if(registration.crs.axisOrder==="longitude_latitude"&&toMetre)fail("Geographic longitude/latitude coordinates cannot declare a projected +to_meter factor.");
  if(registration.crs.axisOrder==="easting_northing"&&unit!=="m"&&!(typeof parsed.to_meter==="number"&&Number.isFinite(parsed.to_meter)&&parsed.to_meter>0&&parsed.to_meter<=1e6))fail("The selected projected coordinate unit is unsupported.");
  const helmert=definition.match(/(?:^|\s)\+towgs84=([^\s]+)/u)?.[1];
  if(helmert){const parts=helmert.split(","),parameters=parts.map(Number);if(![3,7].includes(parameters.length)||parts.some(p=>!p)||parameters.some(n=>!Number.isFinite(n)||Math.abs(n)>1e9))fail("The explicit datum transformation must contain three or seven finite parameters.");}
  if(typeof parsed.datumName!=="string"){
    const ellipsoid=definition.match(/(?:^|\s)\+ellps=([^\s]+)/u)?.[1],explicitAxes=/(?:^|\s)\+a=/u.test(definition)&&/(?:^|\s)\+(?:b|rf)=/u.test(definition);
    const wgs=new proj4.Proj(WGS84) as unknown as Record<string,unknown>;
    const knownEllipsoid=ellipsoid&&(/^(?:WGS84)$/iu.test(ellipsoid)||parsed.a!==wgs.a||parsed.b!==wgs.b);
    if(!helmert||!explicitAxes&&!knownEllipsoid)fail("The selected datum is unsupported; provide an explicit supported ellipsoid and +towgs84 transformation.");
  }
  if(typeof parsed.a!=="number"||typeof parsed.b!=="number"||![parsed.a,parsed.b].every(n=>Number.isFinite(n)&&n>0))fail("The explicit CRS ellipsoid is invalid.");
  let transform:proj4.Converter;
  try{transform=proj4(definition,WGS84);}catch{return fail("The selected explicit CRS definition is unsupported.");}
  const project=(coordinate:DrawingGeoreferencePoint):DrawingGeoreferencePoint=>{
    let result:number[];try{result=transform.forward(coordinate);}catch{return fail("The selected CRS cannot transform these anchor coordinates.");}
    if(result.length<2||!result.slice(0,2).every(Number.isFinite)||Math.abs(result[0]!)>180||Math.abs(result[1]!)>maxMapLatitude)fail("The drawing lies outside the supported longitude/latitude map range.");
    return [result[0]!,result[1]!];
  };
  const bounds=drawingGeoreferenceBounds(registration.source),[left,bottom,right,top]=bounds;
  const sourceCorners:DrawingGeoreferencePoint[]=[[left,top],[right,top],[right,bottom],[left,bottom]];
  const cornersWgs84=sourceCorners.map(point=>project(applyDrawingGeoreferenceAffine(fit,point))) as DrawingGeoreferenceMapProjection["cornersWgs84"];
  const west=Math.min(...cornersWgs84.map(p=>p[0])),east=Math.max(...cornersWgs84.map(p=>p[0])),south=Math.min(...cornersWgs84.map(p=>p[1])),north=Math.max(...cornersWgs84.map(p=>p[1]));
  if(east-west>=180||east<=west||north<=south)fail("The registered drawing crosses the antimeridian or has a degenerate map footprint.");
  const orient=(a:DrawingGeoreferencePoint,b:DrawingGeoreferencePoint,c:DrawingGeoreferencePoint)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const turns=cornersWgs84.map((p,i)=>orient(p,cornersWgs84[(i+1)%4]!,cornersWgs84[(i+2)%4]!));
  if(turns.some(n=>!Number.isFinite(n)||Math.abs(n)<1e-16)||turns.some(n=>Math.sign(n)!==Math.sign(turns[0]!)))fail("The registered drawing does not form a valid map-image quadrilateral.");
  const anchorCoordinates=registration.anchors.map((a,index)=>({index,observedWgs84:project(a.target),predictedWgs84:project(fit.anchorResiduals[index]!.predicted)}));
  const radius=6378137,mercator=(p:DrawingGeoreferencePoint):DrawingGeoreferencePoint=>[radius*p[0]*Math.PI/180,radius*Math.log(Math.tan(Math.PI/4+p[1]*Math.PI/360))];
  const [tl,tr,br,bl]=cornersWgs84.map(mercator);
  let maxApproximationDeviationMetres=0;
  // This is an explicit bilinear corner comparison, not a measured error of the browser renderer.
  for(let row=0;row<5;row++)for(let col=0;col<5;col++){
    const u=col/4,v=row/4,p:DrawingGeoreferencePoint=[left+(right-left)*u,top-(top-bottom)*v];
    const actual=mercator(project(applyDrawingGeoreferenceAffine(fit,p))),interpolated:DrawingGeoreferencePoint=[0,0];
    for(const axis of [0,1] as const)interpolated[axis]=(1-u)*(1-v)*tl![axis]+u*(1-v)*tr![axis]+u*v*br![axis]+(1-u)*v*bl![axis];
    // Ground-distance approximation at the sample latitude; this is not a survey accuracy claim.
    const latitude=project(applyDrawingGeoreferenceAffine(fit,p))[1],deviation=Math.hypot(actual[0]-interpolated[0],actual[1]-interpolated[1])*Math.cos(latitude*Math.PI/180);
    maxApproximationDeviationMetres=Math.max(maxApproximationDeviationMetres,deviation);
  }
  const ring=turns[0]!>0 ? [...cornersWgs84] : [...cornersWgs84].reverse();ring.push([...ring[0]!] as DrawingGeoreferencePoint);
  return {affine:fit,residualUnit,map:{coordinateSystem:"wgs84-longitude-latitude",cornerOrder:"top-left,top-right,bottom-right,bottom-left",cornersWgs84,bounds:{west,south,east,north},
    footprint:{type:"FeatureCollection",features:[{type:"Feature",geometry:{type:"Polygon",coordinates:[ring]},properties:{kind:"manually_registered_drawing",quantityEligible:false}}]},anchorCoordinates,
    imageWarping:"four_corner_map_display",independentAccuracyVerified:false,projectionSampling:{method:"5x5-bilinear-mercator-corners",maxApproximationDeviationMetres}}};
}
