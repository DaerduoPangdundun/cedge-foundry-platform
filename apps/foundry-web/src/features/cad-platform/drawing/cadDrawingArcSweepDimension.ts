import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {cadDrawingArcDimensionRange} from './cadDrawingArcDimensionRange';
import {cadDrawingArcDimensionSource} from './cadDrawingArcDimensionSource';
import {cadDrawingArcPoint} from './cadDrawingArc';
import type {CadDrawingDimension,CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
export type CadDrawingArcSweepDimensionGeometry={anchor:CadDrawingPoint;labelPoint:CadDrawingPoint;signedRadians:number;signedDegrees:number;clockwise:boolean;major:boolean;offset:number};
/** Directed traversal angle, not a polyline corner or an unsigned minor angle.
 * The annotation offset and leader coordinates remain local metres. */
export function cadDrawingArcSweepDimensionGeometry(entity:CadDrawingEntity,dimension:CadDrawingDimension):CadDrawingArcSweepDimensionGeometry{
 if(dimension.kind!=='arc-sweep'||dimension.entityId!==entity.id||dimension.vertexIndex!==undefined||dimension.reflex!==undefined||dimension.axis!==undefined)throw Error('Invalid linked arc sweep annotation fields');
 if(dimension.edgeCount!==undefined&&entity.kind!=='path')throw Error('Arc edge intervals require a path');
 if(dimension.edgeCount!==undefined&&dimension.edgeCount!==1){
  const range=cadDrawingArcDimensionRange(entity,dimension.edgeIndex,dimension.edgeCount);
  if(!range.uniformDirection)throw Error('Arc sweep intervals require a consistent traversal direction');
  if(!Number.isFinite(dimension.offset)||dimension.offset===0||Math.abs(dimension.offset)>100000)throw Error('Invalid arc sweep annotation offset');
  const signedRadians=range.signedRadians,signedDegrees=(signedRadians/Math.PI)*180,anchor=range.anchor,labelPoint:CadDrawingPoint=[anchor[0]+dimension.offset*range.radialDirection[0],anchor[1]+dimension.offset*range.radialDirection[1]];
  if(![...anchor,...labelPoint,signedRadians,signedDegrees].every(Number.isFinite)||signedRadians===0||signedDegrees===0)throw Error('Arc sweep annotation geometry must retain a finite nonzero directed angle');
  return{anchor,labelPoint,signedRadians,signedDegrees,clockwise:signedRadians<0,major:Math.abs(signedRadians)>Math.PI&&Math.abs(signedRadians)<2*Math.PI,offset:dimension.offset};
 }
 const arc=cadDrawingArcDimensionSource(entity,dimension.edgeIndex);
 if(!Number.isFinite(dimension.offset)||dimension.offset===0||Math.abs(dimension.offset)>100000)throw Error('Invalid arc sweep annotation offset');
 const signedRadians=arc.sweepAngle,signedDegrees=(signedRadians/Math.PI)*180,angle=arc.startAngle+signedRadians/2,anchor=cadDrawingArcPoint(arc,.5),labelPoint:CadDrawingPoint=[anchor[0]+dimension.offset*Math.cos(angle),anchor[1]+dimension.offset*Math.sin(angle)];
 if(![...anchor,...labelPoint,signedRadians,signedDegrees].every(Number.isFinite)||signedRadians===0||Math.abs(signedRadians)>=2*Math.PI||signedDegrees===0||Math.abs(signedDegrees)>=360)throw Error('Arc sweep annotation geometry must retain a finite nonzero directed angle below a full turn');
 return{anchor,labelPoint,signedRadians,signedDegrees,clockwise:signedRadians<0,major:Math.abs(signedRadians)>Math.PI,offset:dimension.offset};
}
/** Shared screen/property/export wording preserves sign, direction and major arcs.
 * ASCII output is presentation-only DXF TEXT, not an external association. */
export function cadDrawingArcSweepDimensionText(g:CadDrawingArcSweepDimensionGeometry,locale='en-US',ascii=false):string{
 const magnitude=Math.abs(g.signedDegrees),number=Number(magnitude.toFixed(4))>=360&&magnitude<360?'359.9999':cadDrawingFormatNumber(magnitude),zh=locale.startsWith('zh'),direction=zh?(g.clockwise?'\u987a\u65f6\u9488':'\u9006\u65f6\u9488'):(g.clockwise?'CW':'CCW'),major=g.major?(zh?'\uff08\u4f18\u5f27\uff09':' (major)'):'';
 return(g.clockwise?'-':'+')+number+(ascii?' deg':'\u00b0')+' '+direction+major;
}
