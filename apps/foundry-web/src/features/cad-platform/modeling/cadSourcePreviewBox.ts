import type {CadSourceLine} from './cadModelingContracts';
import {cadSourcePreviewGeometry} from './cadSourcePreviewGeometry';
import {cadSourceEntityRestriction} from './cadSourceEntityRestriction';
export type CadSourceBoxMode='replace'|'add'|'subtract';
/** Window selection of complete visible source objects, in original source units. */
export function cadSourcePreviewBox(lines:readonly CadSourceLine[],start:readonly[number,number],end:readonly[number,number]):string[]{
 if(![...start,...end].every(Number.isFinite))return [];
 const minX=Math.min(start[0],end[0]),maxX=Math.max(start[0],end[0]),minY=Math.min(start[1],end[1]),maxY=Math.max(start[1],end[1]);
 return lines.filter(line=>{if(cadSourceEntityRestriction(line))return false;const geometry=cadSourcePreviewGeometry(line);return geometry&&geometry.points.every(([x,y])=>x>=minX&&x<=maxX&&y>=minY&&y<=maxY);}).map(line=>line.entityId);
}
