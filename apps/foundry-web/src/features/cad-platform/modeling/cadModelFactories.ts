import {cadValid3dCursorPosition,type Cad3dCursorPosition} from './cad3dCursor';
import type { CadModelParameters, CadPrimitiveKind, CadModelComponent, CadPrimitive, CadObjectTransform } from "./cadModelingContracts";

export function cadRoomParameters(): CadModelParameters {
  return { units: "m", components: [
    { id: "wall-1", kind: "wall", start: [0, 0], end: [6, 0], base: 0, height: 3, thickness: .2, openings: [{ kind: "door", offset: 1, width: 1, sill: 0, height: 2.1 }] },
    { id: "wall-2", kind: "wall", start: [6, 0], end: [6, 4], base: 0, height: 3, thickness: .2, openings: [{ kind: "window", offset: 1, width: 1.5, sill: 1, height: 1.2 }] },
    { id: "wall-3", kind: "wall", start: [6, 4], end: [0, 4], base: 0, height: 3, thickness: .2 },
    { id: "wall-4", kind: "wall", start: [0, 4], end: [0, 0], base: 0, height: 3, thickness: .2 },
    { id: "floor-1", kind: "slab", x: -.1, y: -.1, base: -.2, width: 6.2, depth: 4.2, height: .2 },
  ] };
}

export function newCadPrimitive(primitive: CadPrimitiveKind, components: CadModelComponent[] = [], position?:Cad3dCursorPosition): CadPrimitive {
  if(!['cube','sphere','cylinder','cone','torus'].includes(primitive))throw new RangeError('Invalid CAD primitive kind.');
  if(position!==undefined&&!cadValid3dCursorPosition(position))throw new RangeError('Invalid CAD primitive position.');
  const usedIds=new Set(components.map(component=>component.id));
  let index = 1;
  while (usedIds.has(`${primitive}-${index}`)) index += 1;
  const common = { id: `${primitive}-${index}`, kind: "primitive" as const, primitive,
    transform: { location: position===undefined?[0, 0, 0]:[...position], rotation: [0, 0, 0], scale: [1, 1, 1] } as CadObjectTransform };
  if (primitive === "cube") return { ...common, size: 2 };
  if (primitive === "sphere") return { ...common, radius: 1 };
  if (primitive === "cylinder") return { ...common, radius: 1, depth: 2 };
  if (primitive === "cone") return { ...common, radius: 1, radius2: 0, depth: 2 };
  return { ...common, radius: 1, minorRadius: 0.25 };
}

export function newCadComponent(kind: CadModelComponent["kind"], components: CadModelComponent[], primitive: CadPrimitiveKind = "cube"): CadModelComponent {
  if (kind === "primitive") return newCadPrimitive(primitive, components);
  let index = components.length + 1;
  while (components.some(component => component.id === `${kind}-${index}`)) index += 1;
  const id = `${kind}-${index}`;
  if (kind === "wall") return { id, kind, start: [0, 0], end: [4, 0], base: 0, height: 3, thickness: .2 };
  if (kind === "slab") return { id, kind, x: 0, y: 0, base: -.2, width: 4, depth: 4, height: .2 };
  return { id, kind, points: [[0, 0], [3, 0], [3, 2], [0, 2]], base: 0, height: 1 };
}
