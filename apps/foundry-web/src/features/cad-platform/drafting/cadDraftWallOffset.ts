import type {CadWall} from '../modeling/cadModelingContracts';
import {cadCopyTransform} from '../modeling/cadObjectTransform';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadSketchValidation} from '../modeling/cadSketchGeometry';

/** A signed world-XY normal offset. This is a preview of a new parallel wall;
 * the copy transaction separately allocates identity and validates the scene. */
export function cadDraftWallOffset(wall:CadWall,distance:number){
 const path=cadDraftPath(wall);
 if(!path||cadDraftValidate(wall)||cadSketchValidation(path.outline,false)||!Number.isFinite(distance)||distance===0)throw Error('Invalid wall offset');
 const [a,b]=path.outline,dx=b![0]-a![0],dy=b![1]-a![1],length=Math.hypot(dx,dy);
 if(!Number.isFinite(length)||length<=1e-9)throw Error('Invalid wall axis');
 const delta:[number,number]=[-dy/length*distance,dx/length*distance];
 const transform=cadCopyTransform(wall.transform);transform.location[0]+=delta[0];transform.location[1]+=delta[1];
 const candidate:CadWall={...structuredClone(wall),transform};
 const candidatePath=cadDraftPath(candidate);
 if(cadDraftValidate(candidate)||!candidatePath||cadSketchValidation(candidatePath.outline,false))throw Error('Wall offset exceeds supported bounds');
 return {delta,candidate};
}
