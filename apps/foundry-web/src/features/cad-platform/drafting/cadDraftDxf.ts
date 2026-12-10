import {cadDxfLiteralText as cadDraftDxfLiteralText} from '#shared/cad-text-dxf';
export {cadDraftDxfLiteralText};
import {cadValidateDraftAnnotations,type CadDraftAnnotation} from "./cadDraftAnnotations";
import type { CadModelComponent } from "../modeling/cadModelingContracts";
import { cadSketchFootprint, cadSketchOutline, cadSketchOpeningFootprint, cadSketchWallOpeningsValid, cadSketchValidation, type CadSketchPoint } from "../modeling/cadSketchGeometry";
import { cadDraftCircle } from "../modeling/cadDraftCircle";
import { cadDraftDxfDimensions, type CadDraftAlignedDimension } from "./cadDraftDxfDimensions";
export const cadDraftWallFootprintLayer="CEDGE_WALL_FOOTPRINT";
export const cadDraftClosedPlanLayers={slab:"CEDGE_SLAB_OUTLINE",profile_extrusion:"CEDGE_CLOSED_PROFILE"} as const;
export const cadDraftOpeningProjectionLayers={door:"CEDGE_DOOR_PROJECTION",window:"CEDGE_WINDOW_PROJECTION"} as const;


/** Authored drawing geometry, in metres. Walls with openings retain their plan projections. */
export function cadDraftDxf(components: readonly CadModelComponent[], inputAnnotations: readonly CadDraftAnnotation[] = [],
  dimensions: readonly CadDraftAlignedDimension[] = [], forceWallFootprints=false): string {
  const annotations=cadValidateDraftAnnotations(inputAnnotations);
  const includeWallFootprints=forceWallFootprints||
    components.some(component=>component.kind==="wall"&&Boolean(component.openings?.length));
  if ((!components.length && !annotations.length && !dimensions.length) || components.length > 10000) throw Error("Drawing requires 1–10000 components");
  const ids = new Set<string>(), entities: string[] = [];
  const geometryLayers=new Set(["0","CEDGE_DRAFT"]);
  const wallFootprints:number[][][]=[];
  const openingFootprints:{points:number[][];layer:string}[]=[];
  const pair = (code: number, value: string | number) => `${code}\n${value}\n`;
  const number = (value: number) => {
    if (!Number.isFinite(value) || Math.abs(value) > 100000) throw Error("Drawing coordinate exceeds supported bounds");
    return Object.is(value, -0) || Math.abs(value) < 1e-14 ? "0" : String(value);
  };
  const addClosedPolyline=(points:number[][],layer:string)=>{
    geometryLayers.add(layer);
    const handle=(0x100+entities.length).toString(16).toUpperCase();
    entities.push(pair(0,"LWPOLYLINE")+pair(5,handle)+pair(100,"AcDbEntity")+pair(8,layer)
      +pair(100,"AcDbPolyline")+pair(90,points.length)+pair(70,1)+pair(38,number(points[0]![2]!))
      +points.map(([x,y])=>pair(10,number(x!))+pair(20,number(y!))).join(""));
  };
  for (const component of components) {
    if (!component.id || ids.has(component.id)) throw Error("Drawing component identities must be unique");
    ids.add(component.id);
    if (component.kind === "primitive") {
      const circle = cadDraftCircle(component);
      if (!circle) throw Error("Solid primitives other than horizontal circular cylinders cannot be exported as a 2D drawing");
      if (!(circle.radius > 0) || !Number.isFinite(circle.radius)) throw Error("Invalid drawing circle radius");
      const handle = (0x100 + entities.length).toString(16).toUpperCase();
      entities.push(pair(0, "CIRCLE") + pair(5, handle) + pair(100, "AcDbEntity") + pair(8, "CEDGE_DRAFT")
        + pair(100, "AcDbCircle") + pair(10, number(circle.center[0])) + pair(20, number(circle.center[1]))
        + pair(30, number(circle.base)) + pair(40, number(circle.radius)));
      continue;
    }
    if (!Number.isFinite(component.base) || component.kind === "slab" && (!(component.width > 0) || !(component.depth > 0))) throw Error("Invalid drawing dimensions");
    const outline = cadSketchOutline(component), closed = component.kind !== "wall";
    if (cadSketchValidation(outline, closed)) throw Error("Invalid drawing outline");
    const transform = component.transform ?? { location: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    if (![transform.location, transform.rotation, transform.scale].every(vector => vector.length === 3 && vector.every(Number.isFinite))
      || transform.scale.some(value => value < .000001 || value > 10000)
      || [...transform.location, ...transform.rotation].some(value => Math.abs(value) > 100000)) throw Error("Invalid drawing transform");
    const [rx, ry, rz] = transform.rotation.map(value => value * Math.PI / 180);
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    // Native convention is Rz * Ry * Rx. A drawing plane must remain parallel to world XY.
    if (Math.abs(sy) > 1e-10 || Math.abs(cy * sx) > 1e-10) throw Error("Tilted drawing planes cannot be exported as XY geometry");
    const toWorld = ([x, y]:CadSketchPoint) => {
      const a = x * transform.scale[0], b = y * transform.scale[1], c = component.base * transform.scale[2];
      const u = a, v = b * cx - c * sx, w = b * sx + c * cx;
      const p = u * cy + w * sy, q = v, r = -u * sy + w * cy;
      return [p * cz - q * sz + transform.location[0], p * sz + q * cz + transform.location[1], r + transform.location[2]];
    };
    const points=outline.map(toWorld);
    for (const point of points) point.forEach(number);
    if (cadSketchValidation(points.map(([x, y]) => [x!, y!]), closed)) throw Error("Transformed drawing outline is degenerate");
    const handle = (0x100 + entities.length).toString(16).toUpperCase();
    const common = pair(5, handle) + pair(100, "AcDbEntity") + pair(8, "CEDGE_DRAFT");
    if (!closed) {
      entities.push(pair(0, "LINE") + common + pair(100, "AcDbLine")
        + [10, 20, 30].map((code, axis) => pair(code, number(points[0]![axis]!))).join("")
        + [11, 21, 31].map((code, axis) => pair(code, number(points[1]![axis]!))).join(""));
      if(includeWallFootprints&&component.kind==="wall"){
        const footprint=cadSketchFootprint(component).map(toWorld);
        if(cadSketchValidation(footprint.map(([x,y])=>[x!,y!])))throw Error("Invalid wall footprint");
        wallFootprints.push(footprint);
        if(!cadSketchWallOpeningsValid(component))throw Error("Invalid wall opening dimensions");
        for(const opening of component.openings??[]){
          const localProjection=cadSketchOpeningFootprint(component,opening);
          if(!localProjection.length)throw Error("Invalid wall opening dimensions");
          const layer=cadDraftOpeningProjectionLayers[opening.kind];
          const projection=localProjection.map(toWorld);
          if(cadSketchValidation(projection.map(([x,y])=>[x!,y!])))throw Error("Invalid wall opening projection");
          openingFootprints.push({points:projection,layer});
        }
      }
    } else {
      addClosedPolyline(points,cadDraftClosedPlanLayers[component.kind]);
    }
  }
  for(const footprint of wallFootprints)addClosedPolyline(footprint,cadDraftWallFootprintLayer);
  for(const opening of openingFootprints)addClosedPolyline(opening.points,opening.layer);
  const annotationNumber=(value:number)=>Object.is(value,-0)?"0":String(value);
  for(const annotation of annotations){
    const handle=(0x100+entities.length).toString(16).toUpperCase(),common=pair(5,handle)+pair(100,"AcDbEntity")+pair(8,annotation.layer);
    const position=pair(10,annotationNumber(annotation.position[0]))+pair(20,annotationNumber(annotation.position[1]))+pair(30,"0");
    const encoded=cadDraftDxfLiteralText(annotation.text,annotation.kind==="mtext");
    if(annotation.kind==="text"){
      entities.push(pair(0,"TEXT")+common+pair(100,"AcDbText")+position+pair(40,annotationNumber(annotation.height))+pair(1,encoded)
        +pair(50,annotation.rotationDegrees)+pair(7,"CEDGE_TEXT")+pair(72,0)+pair(100,"AcDbText")+pair(73,0));
    }else{
      // DXF MTEXT group50 is radians; use the unambiguous WCS X-direction vector.
      const radians=(annotation.rotationDegrees%360)*Math.PI/180;
      const characters=Array.from(encoded),chunks:string[]=[];
      for(let offset=0;offset<characters.length;offset+=250)chunks.push(characters.slice(offset,offset+250).join(""));
      if(characters.length%250===0)chunks.push("");
      entities.push(pair(0,"MTEXT")+common+pair(100,"AcDbMText")+position+pair(40,annotationNumber(annotation.height))+pair(41,annotationNumber(annotation.width))
        +pair(71,7)+pair(72,1)+pair(7,"CEDGE_TEXT")+pair(11,number(Math.cos(radians)))+pair(21,number(Math.sin(radians)))+pair(31,0)
        +chunks.map((chunk,index)=>pair(index===chunks.length-1?1:3,chunk)).join(""));
    }
  }
  const dimensionOutput=cadDraftDxfDimensions(dimensions,pair,0x100+entities.length);
  const layers=[...new Set([...geometryLayers,...annotations.map(note=>note.layer)])];
  const textStyles=annotations.length?pair(0,"TABLE")+pair(2,"STYLE")+pair(5,"20")+pair(100,"AcDbSymbolTable")+pair(70,1)
    +pair(0,"STYLE")+pair(5,"21")+pair(330,"20")+pair(100,"AcDbSymbolTableRecord")+pair(100,"AcDbTextStyleTableRecord")
    +pair(2,"CEDGE_TEXT")+pair(70,0)+pair(40,0)+pair(41,1)+pair(50,0)+pair(71,0)+pair(42,.2)+pair(3,"arial.ttf")+pair(4,"")+pair(0,"ENDTAB"):"";

  // Declare referenced symbols so a reopened drawing retains its actual layer.
  // Symbol-table handles stay below the entity handle range beginning at 0x100.
  const tables = pair(0,"SECTION") + pair(2,"TABLES")
    + pair(0,"TABLE") + pair(2,"LTYPE") + pair(5,"10") + pair(100,"AcDbSymbolTable") + pair(70,1)
    + pair(0,"LTYPE") + pair(5,"11") + pair(330,"10") + pair(100,"AcDbSymbolTableRecord") + pair(100,"AcDbLinetypeTableRecord")
    + pair(2,"CONTINUOUS") + pair(70,0) + pair(3,"Solid line") + pair(72,65) + pair(73,0) + pair(40,0) + pair(0,"ENDTAB")
    + pair(0,"TABLE") + pair(2,"LAYER") + pair(5,"12") + pair(100,"AcDbSymbolTable") + pair(70,layers.length)
    + layers.map((name,index)=>pair(0,"LAYER") + pair(5,(index<2?0x13+index:0x100000+index).toString(16).toUpperCase()) + pair(330,"12")
      + pair(100,"AcDbSymbolTableRecord") + pair(100,"AcDbLayerTableRecord") + pair(2,name) + pair(70,0) + pair(62,7) + pair(6,"CONTINUOUS")).join("")
    + pair(0,"ENDTAB") + textStyles + dimensionOutput.tables + pair(0,"ENDSEC");
  return pair(0, "SECTION") + pair(2, "HEADER") + pair(9, "$ACADVER") + pair(1, annotations.length ? "AC1021" : "AC1015")
    + pair(9, "$INSUNITS") + pair(70, 6) + pair(9, "$MEASUREMENT") + pair(70, 1) + pair(0, "ENDSEC")
    + tables + dimensionOutput.blocks + pair(0, "SECTION") + pair(2, "ENTITIES") + entities.join("")
    + dimensionOutput.entities.join("") + pair(0, "ENDSEC") + pair(0, "EOF");
}
