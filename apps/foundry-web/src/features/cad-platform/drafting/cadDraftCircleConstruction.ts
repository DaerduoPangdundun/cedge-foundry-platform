import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
export type CadDraftCircleMode='radius'|'diameter'|'three-point';
export const cadCirclePointCount=(mode:CadDraftCircleMode)=>mode==='three-point'?3:2;

/** Normalize around the first point before solving the analytic circumcircle. */
export function cadDraftCircleConstruction(mode:CadDraftCircleMode,points:readonly CadSketchPoint[]){
 if(points.length!==cadCirclePointCount(mode)||points.some(p=>p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)))return;
 const a=points[0]!,b=points[1]!;
 let center:CadSketchPoint=[...a],edge:CadSketchPoint=[...b];
 if(mode==='diameter')center=[a[0]+(b[0]-a[0])/2,a[1]+(b[1]-a[1])/2];
 if(mode==='three-point'){
  const c=points[2]!,scale=Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]),Math.abs(c[0]-a[0]),Math.abs(c[1]-a[1]));
  if(!(scale>0))return;
  const bx=(b[0]-a[0])/scale,by=(b[1]-a[1])/scale,cx=(c[0]-a[0])/scale,cy=(c[1]-a[1])/scale;
  const determinant=2*(bx*cy-by*cx);
  if(Math.abs(determinant)<1e-10)return;
  const bb=bx*bx+by*by,cc=cx*cx+cy*cy;
  center=[a[0]+(bb*cy-cc*by)/determinant*scale,a[1]+(bx*cc-cx*bb)/determinant*scale];edge=[...a];
 }
 const radius=Math.hypot(edge[0]-center[0],edge[1]-center[1]);
 if(!Number.isFinite(radius)||radius<.001||radius>100000||center.some(v=>!Number.isFinite(v)||Math.abs(v)+radius>100000))return;
 return {center,radius,points:[center,edge] as [CadSketchPoint,CadSketchPoint]};
}

export function cadCircleConstructionCopy(locale:string){
 if(locale==='zh-HK')return {title:'圓的構造方式',radius:'圓心與半徑',diameter:'兩點定直徑',threePoint:'三點定圓',hint:'依次輸入圓周上的三個非共線點。',diameterHint:'依次輸入直徑的兩個端點，長度輸入表示直徑。',invalid:'無法構造有效圓：請檢查點是否重合或共線，半徑至少為 1 mm，且整個圓須在座標範圍內。'};
 if(locale.startsWith('zh'))return {title:'圆的构造方式',radius:'圆心与半径',diameter:'两点定直径',threePoint:'三点定圆',hint:'依次输入圆周上的三个非共线点。',diameterHint:'依次输入直径的两个端点，长度输入表示直径。',invalid:'无法构造有效圆：请检查点是否重合或共线，半径至少为 1 mm，且整个圆须在坐标范围内。'};
 return {title:'Circle construction',radius:'Centre and radius',diameter:'Two-point diameter',threePoint:'Three-point circle',hint:'Enter three distinct, non-collinear points on the circumference.',diameterHint:'Enter the two diameter endpoints; a distance input specifies the diameter.',invalid:'Cannot construct a valid circle: points must be distinct and non-collinear, radius at least 1 mm, and the entire circle within coordinate bounds.'};
}
