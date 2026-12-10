import { newCadComponent, newCadPrimitive } from "./cadModelFactories";
import type { CadModelComponent } from "./cadModelingContracts";
import { cadSketchValidation, type CadSketchPoint } from "./cadSketchGeometry";

export type CadDraftShape = { kind: "line" | "polyline" | "rectangle" | "circle" | "wall-loop"; points: CadSketchPoint[]; closed: boolean };
export type CadDraftOptions = { height?: number; thickness?: number; base?: number };
export type CadDraftWallDefaults={height:number;thickness:number};
export const cadDraftWallDefaults:Readonly<CadDraftWallDefaults>={height:3,thickness:.2};
export function cadWallDimensionValid(value:unknown):value is number{
  return typeof value==='number'&&Number.isFinite(value)&&value>=.001&&value<=100000;
}

/** A single drawing gesture produces one atomic parameter/history edit. */
export function cadDraftComponents(shape: CadDraftShape, existing: CadModelComponent[], options: CadDraftOptions = {}): CadModelComponent[] {
  const { height = shape.kind !== "wall-loop" && (shape.kind === "rectangle" || shape.kind === "circle" || shape.closed) ? .2 : cadDraftWallDefaults.height, thickness = cadDraftWallDefaults.thickness, base = 0 } = options;
  if (!cadWallDimensionValid(height)||!cadWallDimensionValid(thickness)||!Number.isFinite(base)||Math.abs(base)>100000) throw new Error("Drafting height and thickness must be between 0.001 and 100000 metres; base must be within coordinate bounds.");
  const points = shape.points.map(point => [...point] as CadSketchPoint);
  const count=shape.kind==='wall-loop'?points.length:shape.kind==='polyline'&&!shape.closed?points.length-1:1;
  if(existing.length+count>100)throw new Error("A scene supports up to 100 components.");
  let components: CadModelComponent[];
  if(shape.kind==='wall-loop'){
    if(!shape.closed||points.length<3||new Set(points.map(point=>`${point[0]},${point[1]}`)).size!==points.length||cadSketchValidation(points,true))throw new Error('Invalid closed wall loop.');
    if(points.some((point,index)=>Math.hypot(point[0]-points[(index+1)%points.length]![0],point[1]-points[(index+1)%points.length]![1])<.001))throw new Error('Wall loop segments must be at least 0.001 metres long.');
    components=[];
    for(let index=0;index<points.length;index++)components.push({...newCadComponent('wall',[...existing,...components]),kind:'wall',start:[...points[index]!],end:[...points[(index+1)%points.length]!],base,height,thickness});
  } else if (shape.kind === "circle") {
    if (points.length !== 2 || cadSketchValidation(points, false)) throw new Error("A circle needs a centre and radius point.");
    const center = points[0]!, radius = Math.hypot(points[1]![0] - center[0], points[1]![1] - center[1]);
    if (radius < .001 || radius > 100000 || Math.abs(center[0]) + radius > 100000 || Math.abs(center[1]) + radius > 100000 || Math.abs(base + height / 2) > 100000) throw new Error("The circle radius or extent is outside supported drawing bounds.");
    const primitive = newCadPrimitive("cylinder", existing);
    components = [{ ...primitive, radius, depth: height, transform: { location: [center[0], center[1], base + height / 2], rotation: [0, 0, 0], scale: [1, 1, 1] } }];
  } else if (shape.kind === "rectangle") {
    if (points.length !== 2 || cadSketchValidation(points, false)) throw new Error("A rectangle needs two opposite corners.");
    const a = points[0]!, b = points[1]!, width = Math.abs(b[0] - a[0]), depth = Math.abs(b[1] - a[1]);
    if (width < .001 || depth < .001) throw new Error("A rectangle must be at least 0.001 metres wide and deep.");
    components = [{ ...newCadComponent("slab", existing), kind: "slab", x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width, depth, base, height }];
  } else {
    if (shape.kind === "line" && (shape.closed || points.length !== 2) || cadSketchValidation(points, shape.closed)) throw new Error("Invalid drawing contour.");
    if (shape.closed) components = [{ ...newCadComponent("profile_extrusion", existing), kind: "profile_extrusion", points, base, height }];
    else {
      components = [];
      for (let index = 1; index < points.length; index++) {
        components.push({ ...newCadComponent("wall", [...existing, ...components]), kind: "wall", start: points[index - 1]!, end: points[index]!, base, height, thickness });
      }
    }
  }
  if (existing.length + components.length > 100) throw new Error("A scene supports up to 100 components.");
  return components;
}
