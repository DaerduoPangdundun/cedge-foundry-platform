import {cadDxfAffinePlacement} from '#shared/cad-dxf-affine';
import {cadRegionCircleFrameTransformCertificate,cadRegionTransformFrameAtOrigin} from '#shared/cad-region';
import type {CadRegionFrame} from '#shared/cad-region';
import type {CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';

const identity:CadRegionFrame={origin:[0,0],anchor:[0,0],xAxis:[1,0],yAxis:[0,1]};
const bits=new DataView(new ArrayBuffer(8));
function ulp(value:number):number{
  bits.setFloat64(0,Math.abs(value),false);
  const exponent=(bits.getUint32(0,false)>>>20)&2047;
  return exponent===0?Number.MIN_VALUE:2**(exponent-1075);
}
function perpendicular(x:readonly[number,number],y:readonly[number,number]){
  const sx=Math.max(...x.map(Math.abs)),sy=Math.max(...y.map(Math.abs));
  if(!Number.isFinite(sx)||!Number.isFinite(sy)||sx===0||sy===0)return;
  const a=x[0]/sx,b=x[1]/sx,c=y[0]/sy,d=y[1]/sy,det=a*d-b*c;
  const height=sy*(Math.abs(det)/Math.hypot(a,b));
  if(Number.isFinite(height)&&height>0&&det!==0)return{height,sign:Math.sign(det)};
}

/** Direct ELLIPSE is a fallback representation for an orthogonal support whose
 * tiny received components cannot survive INSERT angle serialization. The
 * existing component/perpendicular/sign qualification remains equally strict. */
export function cadDrawingEllipseNativeDxfSupport(geometry:CadDrawingEllipseGeometry){
  const source=perpendicular(geometry.frame.xAxis,geometry.frame.yAxis);
  if(!source)throw Error('Ellipse DXF native support cannot be represented reliably');
  const major=geometry.frame.xAxis;
  const majorLength=Math.sqrt(major[0]*major[0]+major[1]*major[1]);
  const minorLength=Math.sqrt(geometry.frame.yAxis[0]**2+geometry.frame.yAxis[1]**2);
  const ratio=minorLength/majorLength;
  if(!Number.isFinite(majorLength)||majorLength<=1e-12||!Number.isFinite(ratio)||ratio<=0||ratio>1)
    throw Error('Ellipse DXF native axis ratio cannot be represented reliably');
  const cross:[number,number]=[-source.sign*major[1],source.sign*major[0]];
  const crossLength=Math.sqrt(cross[0]*cross[0]+cross[1]*cross[1]);
  const restoredMinorLength=majorLength*ratio;
  const minor:[number,number]=[cross[0]/crossLength*restoredMinorLength,cross[1]/crossLength*restoredMinorLength];
  const rebuilt=perpendicular(major,minor);
  const expected=[...major,...geometry.frame.yAxis],actual=[...major,...minor],maximum=Math.max(...expected.map(Math.abs));
  if(!rebuilt||source.sign!==rebuilt.sign||Math.abs(source.height-rebuilt.height)>64*(ulp(source.height)+ulp(rebuilt.height))
    ||!actual.every((value,index)=>{
      const target=expected[index]!;
      return target===0?Math.abs(value)<=64*Number.EPSILON*maximum
        :value!==0&&Math.sign(value)===Math.sign(target)&&Math.abs(value-target)<=64*(ulp(value)+ulp(target))
          &&Math.abs(value-target)/Math.max(Math.abs(value),Math.abs(target))<=128*Number.EPSILON;
    }))throw Error('Ellipse DXF native axes fail the affine reconstruction certificate');
  const rebased=cadRegionTransformFrameAtOrigin(geometry.frame,identity,geometry.center);
  const decoded={...rebased,xAxis:major,yAxis:minor};
  // [-1,1] is a certified complete sin/cos enclosure. This conservative check
  // covers the entire stored interval without using displayed/sample vertices.
  const certificate=cadRegionCircleFrameTransformCertificate(geometry,identity,decoded,
    {cosValue:0,cosError:1,sinValue:0,sinError:1},CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR);
  if(!certificate.acceptable)throw Error('Ellipse DXF native centre or curve exceeds the affine precision certificate');
  const frame:CadRegionFrame={origin:geometry.center,anchor:rebased.anchor,xAxis:[geometry.radius,0],yAxis:[0,geometry.radius]};
  return{frame,placement:cadDxfAffinePlacement(frame.xAxis,frame.yAxis),major,ratio,normalZ:source.sign,certificate};
}
