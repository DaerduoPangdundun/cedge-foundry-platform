import type {CadDrawingBoundaryContour} from './cadDrawingBoundaryTypes';
import type {CadDrawingPoint} from './cadDrawingDocument';

/** SVG display only. Lengths and areas are calculated from analytic primitives. */
export function cadDrawingBoundarySvg(contours:readonly CadDrawingBoundaryContour[],screen:(point:CadDrawingPoint)=>CadDrawingPoint,zoom:number):string{
 if(!Number.isFinite(zoom)||zoom<=0)return '';
 return contours.map(contour=>{
  const first=contour.segments[0];if(!first)return '';
  return `M${screen(first.start).join(',')} `+contour.segments.map(segment=>{
   const end=screen(segment.end).join(',');
   return segment.arc?`A${segment.arc.radius*zoom},${segment.arc.radius*zoom} 0 ${Math.abs(segment.arc.sweepAngle)>Math.PI?1:0} ${segment.arc.sweepAngle>0?0:1} ${end}`:`L${end}`;
  }).join(' ')+' Z';
 }).join(' ');
}
