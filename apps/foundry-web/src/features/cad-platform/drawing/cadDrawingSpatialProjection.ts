import type {CadViewportProjectionFrame} from '../viewport/cadViewportContracts';
import type {CadDrawingPoint} from './cadDrawingDocument';

export function cadDrawingSpatialProject(frame:CadViewportProjectionFrame,point:CadDrawingPoint):CadDrawingPoint|null{
 const {matrix:m,width,height}=frame;
 if(m.length!==16||!m.every(Number.isFinite)||![width,height,...point].every(Number.isFinite)||width<=0||height<=0)return null;
 const x=m[0]!*point[0]+m[4]!*point[1]+m[12]!,y=m[1]!*point[0]+m[5]!*point[1]+m[13]!;
 const z=m[2]!*point[0]+m[6]!*point[1]+m[14]!,w=m[3]!*point[0]+m[7]!*point[1]+m[15]!;
 if(w<=0||z/w < -1||z/w>1)return null;
 const result:CadDrawingPoint=[(x/w+1)*width/2,(1-y/w)*height/2];
 return result.every(Number.isFinite)?result:null;
}
