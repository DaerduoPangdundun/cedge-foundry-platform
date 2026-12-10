import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchOutlineDiagnostics} from '../modeling/cadSketchGeometry';
import {cadDraftPath} from './cadDraftGeometry';
export function cadDraftOutlineIssue(component:CadModelComponent){
 if(component.kind!=='profile_extrusion')return null;
 const issue=cadSketchOutlineDiagnostics(component.points),path=cadDraftPath(component);
 if(!issue||!path||path.outline.some(point=>point.some(value=>!Number.isFinite(value))))return null;
 return {...issue,points:path.outline};
}
export type CadDraftOutlineIssue=NonNullable<ReturnType<typeof cadDraftOutlineIssue>>;
export function cadDraftOutlineIssueLabel(issue:CadDraftOutlineIssue,locale:string){
 const zh=locale.startsWith('zh'),indices=issue.edgeIndices.length?issue.edgeIndices:issue.vertexIndices;
 return `${issue.edgeIndices.length?(zh?'边':'Edges'):(zh?'顶点':'Vertices')} ${indices.slice(0,4).map(index=>index+1).join(', ')}${indices.length>4?'…':''}`;
}
