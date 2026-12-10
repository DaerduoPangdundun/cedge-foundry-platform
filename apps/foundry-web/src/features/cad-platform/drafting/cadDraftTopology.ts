import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchValidation} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftSupported,cadDraftValidate} from './cadDraftGeometry';
import type {CadDraftError} from './cadDraftTypes';

export type CadDraftTopologyAction='subdivide'|'remove';
export class CadDraftTopologyError extends Error {
 constructor(readonly reason:Exclude<CadDraftError,null>){super(reason);}
}
/** One closed profile, one explicitly selected vertex. Subdivision inserts the
 * following edge's local midpoint; its world midpoint is identical under the
 * retained affine transform. Never mutate parameters or bake a transform. */
export function cadDraftTopologyEdit(component:CadModelComponent,index:number,action:CadDraftTopologyAction):CadModelComponent {
 if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftTopologyError('unsupported');
 const count=component.points.length;
 if(count<3||count>256||!Number.isInteger(index)||index<0||index>=count||action==='remove'&&count===3||action==='subdivide'&&count===256)throw new CadDraftTopologyError('vertices');
 const next=structuredClone(component);
 if(action==='remove')next.points.splice(index,1);
 else{const a=next.points[index]!,b=next.points[(index+1)%count]!;next.points.splice(index+1,0,[a[0]+(b[0]-a[0])/2,a[1]+(b[1]-a[1])/2]);}
 const invalid=cadDraftValidate(next);if(invalid)throw new CadDraftTopologyError(invalid);
 const path=cadDraftPath(next);if(!path)throw new CadDraftTopologyError('unsupported');
 const worldInvalid=cadSketchValidation(path.outline,true);if(worldInvalid)throw new CadDraftTopologyError(worldInvalid);
 return next;
}
