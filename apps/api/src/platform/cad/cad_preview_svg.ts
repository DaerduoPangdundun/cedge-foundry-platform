import {cadTextLines,cadWalkSpatialScene,type CadSpatialScene} from "#shared/agents";
import {STEP_VIEWPORT_COLOR_RANGE_LIMIT,stepSurfaceColor,stepSurfaceColorRanges} from "./cad_step_display_colors.js";

const maxVertices = 350_000;
const maxScannedVertices = maxVertices * 4;
const previewWidth = 1120, previewHeight = 840;
const palette = ["#263d56", "#216779", "#786042", "#695480", "#426d53"];
const fullTurn = Math.PI * 2;
type XY = [number, number];
type XYZ = [number, number, number];
type Path = {points: readonly number[]; closed?: boolean; cubic?: boolean; hatch?: boolean; color: string; fill?: string; strokeWidth?: number; entityId?:string};
type Label = {point: XY; value: string; height: number; angle: number; color: string; entityId?:string};
export type CadPreviewFrame = {left:number;bottom:number;right:number;top:number};
export type CadPreviewRegion = [number,number,number,number];
export type CadPreviewSelection = {width:number;height:number;entities:Array<{id:string;stroke?:string;label?:string}>};
type SelectionSink={idsByHandle:ReadonlyMap<string,string>;report(selection:CadPreviewSelection):void};

function textEmWidth(value:string) {
  return Array.from(value).reduce((sum,character)=>sum+(character.charCodeAt(0)<128 ? .78 : 1.1),0);
}

function xml(value: string) {
  return value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/[&<>]/gu, character =>
    character === "&" ? "&amp;" : character === "<" ? "&lt;" : "&gt;");
}

function fitPreviewRegion([left,bottom,right,top]:CadPreviewRegion):CadPreviewRegion {
  const width=right-left,height=top-bottom;
  const padX=Math.max(0,(height*previewWidth/previewHeight-width)/2);
  const padY=Math.max(0,(width*previewHeight/previewWidth-height)/2);
  return [left-padX,bottom-padY,right+padX,top+padY];
}

function preview(region?:CadPreviewRegion) {
  const paths: Path[] = [];
  const labels: Label[] = [];
  let count = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  function include(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || ++count > maxScannedVertices)
      throw Error("CAD preview geometry exceeds its drawing budget");
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return {
    path(path: Path) {
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;
      for (let i = 0; i < path.points.length; i += 2) {
        const x=path.points[i]!,y=path.points[i+1]!;
        include(x,y);
        if(region){left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);}
      }
      if(region&&(right<region[0]||left>region[2]||top<region[1]||bottom>region[3]))return;
      paths.push(path);
    },
    label(label: Label) {
      const characters = Array.from(label.value.slice(0, 480)).slice(0, 240);
      const value=characters.join("");
      const width=label.height*textEmWidth(value);
      const [x, y] = label.point;
      const angle = -label.angle * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;
      for (const dx of [0, width]) {
        for (const dy of [-0.24 * label.height, label.height]) {
          const atX=x + dx * cos - dy * sin,atY=y + dx * sin + dy * cos;
          include(atX,atY);
          if(region){left=Math.min(left,atX);right=Math.max(right,atX);bottom=Math.min(bottom,atY);top=Math.max(top,atY);}
        }
      }
      if(region&&(right<region[0]||left>region[2]||top<region[1]||bottom>region[3]))return;
      labels.push({...label,value});
    },
    svg(onFrame?: (frame:CadPreviewFrame)=>void,onSelection?:SelectionSink["report"]) {
      if (!count) throw Error("The CAD result contains no drawable geometry");
      const width = previewWidth, height = previewHeight, margin = region?0:32;
      const [west,south,east,north]=region??[minX,minY,maxX,maxY];
      const spanX = east - west, spanY = north - south;
      const scale = Math.min((width - 2 * margin) / Math.max(spanX, 1e-12),
        (height - 2 * margin) / Math.max(spanY, 1e-12));
      if (!Number.isFinite(scale) || scale <= 0) throw Error("CAD preview extent is invalid");
      const dx = (width - spanX * scale) / 2, dy = (height - spanY * scale) / 2;
      const left=west-dx/scale, top=north+dy/scale;
      onFrame?.({left,bottom:top-height/scale,right:left+width/scale,top});
      const sx = (x: number) => (dx + (x - west) * scale).toFixed(2);
      const sy = (y: number) => (dy + (north - y) * scale).toFixed(2);
      // Keep authored linework legible after an inline card scales the preview down.
      const lineWidth=onSelection?2.6:.85;
      const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
        `<rect width="${width}" height="${height}" fill="#f8fafc"/>`,
        `<g fill="none" stroke-width="${lineWidth}" stroke-linejoin="round">`];
      const selection=new Map<string,{id:string;stroke?:string;label?:string}>();
      let selectionBytes=0;
      function record(id:string|undefined,key:"stroke"|"label",path:string) {
        if(!onSelection||!id)return;
        selectionBytes+=path.length;
        if(selectionBytes>48*1024){selection.clear();return;}
        const entry=selection.get(id)??{id};
        entry[key]=(entry[key]??"")+path;
        selection.set(id,entry);
      }
      let renderedVertices = 0;
      const hatchStepSquared = (0.3 / scale) ** 2;
      for (const {points:source, closed, cubic, hatch, color, fill, strokeWidth,entityId} of paths) {
        const points = hatch ? compactHatchOutline(source,hatchStepSquared) : source;
        renderedVertices += points.length / 2;
        if (renderedVertices > maxVertices) throw Error("CAD preview geometry exceeds its drawing budget");
        if (points.length === 2) {
          out.push(`<circle cx="${sx(points[0]!)}" cy="${sy(points[1]!)}" r="${hatch ? 0.3 : 1.6}" fill="${color}"/>`);
          continue;
        }
        const command = [`M${sx(points[0]!)} ${sy(points[1]!)}`];
        if (cubic) {
          for (let i = 2; i < points.length; i += 6) command.push(
            `C${sx(points[i]!)} ${sy(points[i+1]!)} ${sx(points[i+2]!)} ${sy(points[i+3]!)} ${sx(points[i+4]!)} ${sy(points[i+5]!)}`);
        } else {
          for (let i = 2; i < points.length; i += 2) command.push(`L${sx(points[i]!)} ${sy(points[i+1]!)}`);
        }
        if (closed) command.push("Z");
        const path=command.join("");
        record(entityId,"stroke",path);
        const fillAttribute = fill ? ` fill="${fill}"` : "";
        const widthAttribute = strokeWidth === undefined ? "" : ` stroke-width="${Math.max(lineWidth,strokeWidth)}"`;
        out.push(`<path d="${path}" stroke="${color}"${fillAttribute}${widthAttribute}/>`);
      }
      out.push("</g>");
      for (const label of labels) {
        const size = label.height * scale;
        if (size < 3) continue;
        const [x, y] = label.point, atX = sx(x), atY = sy(y);
        const textSize=Math.min(size,32);
        out.push(`<text x="${atX}" y="${atY}" font-family="sans-serif" font-size="${textSize.toFixed(2)}" fill="${label.color}" `
          + `transform="rotate(${label.angle.toFixed(2)} ${atX} ${atY})">${xml(label.value)}</text>`);
        if(label.entityId && label.value){
          const textWidth=textSize*textEmWidth(label.value),angle=label.angle*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
          const corners=[[0,-textSize],[textWidth,-textSize],[textWidth,.24*textSize],[0,.24*textSize]] as XY[];
          const outline=corners.map(([px,py],i)=>`${i===0?"M":"L"}${(Number(atX)+px*cos-py*sin).toFixed(2)} ${(Number(atY)+px*sin+py*cos).toFixed(2)}`).join("");
          record(label.entityId,"label",outline+"Z");
        }
      }
      if(selection.size)onSelection?.({width,height,entities:[...selection.values()]});
      return out.join("") + "</svg>";
    },
  };
}

// Coalesce hatch vertices inside a fraction of a pixel at the final PNG scale.
// Source geometry and quantities still use the original boundary.
function compactHatchOutline(source: readonly number[], stepSquared: number) {
  const points = source.slice(0,2);
  for (let i=2;i<source.length;i+=2) {
    const x=source[i]!, y=source[i+1]!;
    const dx=x-points[points.length-2]!, dy=y-points[points.length-1]!;
    if (dx*dx+dy*dy>=stepSquared) points.push(x,y);
  }
  return points;
}

export function cadDrawingPreviewSvg(scene: CadSpatialScene,onFrame?: (frame:CadPreviewFrame)=>void,selection?:SelectionSink,region?:CadPreviewRegion) {
  const drawing = preview(region && fitPreviewRegion(region));
  cadWalkSpatialScene(scene, (entity, matrix,_layers,ancestors) => {
    const [a, b, c, d, tx, ty] = matrix;
    const entityId=selection?.idsByHandle.get((ancestors[0]??entity[0]).toUpperCase());
    const p = entity[4], tag = p[0];
    const wallCut = scene.layers[entity[2]]?.toUpperCase() === "A-WALL-CUT";
    const color = wallCut ? "#283943" : palette[entity[2] % palette.length] ?? palette[0]!;
    const point = (x: number, y: number): XY => [a*x + c*y + tx, b*x + d*y + ty];
    const add = (coords: readonly number[], closed = false, fill?: string) => {
      if (!coords.length) return;
      if (coords.length > maxVertices * 2)
        throw Error("CAD preview path exceeds its vertex budget");
      const points: number[] = [];
      for (let i = 0; i < coords.length; i += 2) {
        const x = coords[i]!, y = coords[i + 1]!;
        points.push(a*x + c*y + tx, b*x + d*y + ty);
      }
      const cutOutline = wallCut && tag === "P" && closed;
      drawing.path({points,closed,hatch:tag === "H",color,fill:cutOutline ? "#e1e7eb" : fill,strokeWidth:cutOutline ? 1.55 : undefined,entityId});
    };
    if (tag === "L" || tag === "D") add(p.slice(1) as number[]);
    else if (tag === "P" || tag === "F") add(p[1] as number[], tag === "F" || p[2] === true, tag === "F" ? "#d7e2ec" : undefined);
    else if (tag === "S") {
      const coords=p[1] as number[];
      for(let i=0;i<coords.length;i+=4) add(coords.slice(i,i+4));
    } else if (tag === "H") {
      for (const loop of p[1] as number[][]) add(loop, true);
    } else if (tag === "M") {
      const coords=p[1] as number[], indices=p[2] as number[];
      for(let i=0;i<indices.length;i+=3) add(indices.slice(i,i+3).flatMap(index=>coords.slice(index*2,index*2+2)), true, "#d7e2ec");
    } else if (tag === "C" || tag === "A" || tag === "R") {
      const [x,y,r] = p.slice(1,4) as XYZ;
      const from = tag === "A" ? p[4] as number : 0, rawSweep = tag === "A" ? (p[5] as number)-from : fullTurn;
      const sweep = Math.abs(rawSweep) >= fullTurn ? fullTurn : ((rawSweep % fullTurn) + fullTurn) % fullTurn;
      if (sweep === 0) return;
      const segments = Math.ceil(sweep / (Math.PI / 2));
      const step = sweep / segments;
      const handle = (4 / 3) * Math.tan(step / 4);
      const curve = (radius: number) => {
        const start = (angle: number): XY => [x + radius*Math.cos(angle), y + radius*Math.sin(angle)];
        const points: number[] = point(...start(from));
        for (let i = 0; i < segments; i++) {
          const begin = from + i*step, end = begin + step;
          const [x0,y0] = start(begin), [x1,y1] = start(end), tangent = radius*handle;
          points.push(
            ...point(x0 - tangent*Math.sin(begin), y0 + tangent*Math.cos(begin)),
            ...point(x1 + tangent*Math.sin(end), y1 - tangent*Math.cos(end)),
            ...point(x1,y1));
        }
        drawing.path({points, cubic:true, closed:tag !== "A", color,entityId});
      };
      curve(r);
      if(tag === "R" && (p[4] as number) > 0) curve(p[4] as number);
    } else if (tag === "T") {
      const angle = (p[5] as number) * Math.PI/180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const x=p[1] as number, y=p[2] as number, localHeight=p[4] as number;
      const height=localHeight*Math.hypot(-a*sin+c*cos, -b*sin+d*cos);
      const rotation=-Math.atan2(b*cos+d*sin, a*cos+c*sin)*180/Math.PI;
      const lines=cadTextLines((p[3] as string).slice(0, 4096)).slice(0, 64);
      for(const [index,value] of lines.entries()){
        const offset=index*localHeight*1.3;
        drawing.label({point:point(x+offset*sin,y-offset*cos),value,height,angle:rotation,color,entityId});
      }
    }
  });
  return drawing.svg(onFrame,selection?.report);
}

function triple(value: unknown, integer = false): value is XYZ {
  return Array.isArray(value) && value.length === 3 && [0,1,2].every(i =>
    typeof value[i] === "number" && (integer ? Number.isSafeInteger(value[i]) : Number.isFinite(value[i])));
}

export function cadModelPreviewTriangles(mesh: unknown) {
  const value = mesh as {units?: unknown; axis?: unknown; parts?: unknown; componentMeshes?: unknown};
  if (value?.units !== "m" || value.axis !== "Z_UP" || !Array.isArray(value.parts) || !value.parts.length)
    throw Error("CAD preview needs a validated model mesh");
  const parts=Array.isArray(value.componentMeshes)&&value.componentMeshes.some(part=>stepSurfaceColor(part?.surfaceColor))
    ?value.componentMeshes:value.parts;
  const triangles: number[][] = [];
  const sqrt2 = Math.sqrt(2), sqrt3 = Math.sqrt(3), sqrt6 = Math.sqrt(6);
  let vertexCount = 0, triangleCount = 0, remainingColors = STEP_VIEWPORT_COLOR_RANGE_LIMIT;
  for (const part of parts) {
    if (!Array.isArray(part?.vertices) || !Array.isArray(part.triangles)) throw Error("Invalid CAD model mesh");
    vertexCount += part.vertices.length;
    triangleCount += part.triangles.length;
    if (vertexCount > maxVertices || triangleCount * 3 > maxVertices)
      throw Error("CAD model preview exceeds its mesh budget");
    const projected: XYZ[] = part.vertices.map((vertex: unknown) => {
      if (!triple(vertex)) throw Error("Invalid CAD model vertex");
      const [x,y,z] = vertex;
      return [(x + y)/sqrt2, (-x + y + 2*z)/sqrt6, (x - y + z)/sqrt3];
    });
    const baseColor = stepSurfaceColor(part.surfaceColor) ? part.surfaceColor : undefined;
    const ranges = stepSurfaceColorRanges(part.colorRanges, part.triangles.length, remainingColors) ? part.colorRanges : [];
    remainingColors -= ranges.length;
    let colorIndex = 0;
    for (const [faceIndex,face] of part.triangles.entries()) {
      if (!triple(face,true) || face.some(index=>index<0 || index>=projected.length)) throw Error("Invalid CAD model face");
      const [a,b,c] = face.map(index=>projected[index]!) as [XYZ,XYZ,XYZ];
      const normal = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
      // A sheet is visible from either side. Solid backs are hidden by the body.
      if (normal <= 0 && (normal === 0 || part.referenceSurface !== true)) continue;
      const slopeX = (b[1]-a[1])*(c[2]-a[2]) - (b[2]-a[2])*(c[1]-a[1]);
      const slopeY = (b[2]-a[2])*(c[0]-a[0]) - (b[0]-a[0])*(c[2]-a[2]);
      // Light from the upper left keeps the three principal faces distinct.
      const light = Math.sign(normal)*(-0.58*slopeX + 0.15*slopeY + 0.8*normal)
        / Math.hypot(slopeX, slopeY, normal);
      const shade = Math.round(69 * Math.max(0, light));
      while (colorIndex < ranges.length && ranges[colorIndex]![1] <= faceIndex) colorIndex++;
      const range = ranges[colorIndex];
      const color = range && range[0] <= faceIndex ? range.slice(2) : baseColor;
      if (color) {
        const [red,green,blue] = color.map((channel:number) => Math.round(channel * (170 + (85 * shade / 69))));
        // Negative values carry shaded RGB while preserving the existing ten-value triangle format.
        triangles.push([...a,...b,...c,-(1 + red! * 65536 + green! * 256 + blue!)]);
      } else triangles.push([...a,...b,...c,shade]);
    }
  }
  if (!triangles.length) throw Error("CAD preview has no visible faces");
  return JSON.stringify(triangles);
}
