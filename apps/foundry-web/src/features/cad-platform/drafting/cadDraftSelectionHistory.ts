import type {CadModelComponent} from '../modeling/cadModelingApi';
export type CadDraftHistoryContext={scopeId:string;entryId:string|null;retainedEntryIds:readonly string[];navigationVersion:number;ready:boolean};
export type CadDraftHistorySelection={componentId:string;index:number;indices:number[];edges?:number[];activeEdge?:number};
export type CadDraftHistorySnapshot={mode:'vertex'|'edge';selection:CadDraftHistorySelection|null;componentSignature:string|null};
/** Session-local sidecar. Opaque entry identity and scope are mandatory; geometry
 * is a verification guard, never a way to find another history entry. */
export class CadDraftSelectionHistory {
 private scope:string|undefined;private retained=new Set<string>();private entries=new Map<string,CadDraftHistorySnapshot>();
 sync(context:CadDraftHistoryContext){const changed=this.scope!==context.scopeId;if(changed){this.scope=context.scopeId;this.entries.clear();}this.retained=new Set(context.retainedEntryIds);for(const id of this.entries.keys())if(!this.retained.has(id))this.entries.delete(id);return changed;}
 remember(context:CadDraftHistoryContext,snapshot:CadDraftHistorySnapshot){this.sync(context);if(!context.entryId||!this.retained.has(context.entryId)||!context.ready&&snapshot.selection!==null)return;this.entries.set(context.entryId,structuredClone(snapshot));}
 get(context:CadDraftHistoryContext):CadDraftHistorySnapshot|undefined{this.sync(context);const value=context.entryId?this.entries.get(context.entryId):undefined;return value?structuredClone(value):undefined;}
 get size(){return this.entries.size;}
}
export function cadDraftHistorySnapshot(mode:'vertex'|'edge',selection:CadDraftHistorySelection|null,components:readonly CadModelComponent[]):CadDraftHistorySnapshot|undefined{
 if(!selection)return {mode,selection:null,componentSignature:null};
 const component=components.find(item=>item.id===selection.componentId);if(component?.kind!=='profile_extrusion')return;
 const valid=(indices:readonly number[])=>indices.length>0&&new Set(indices).size===indices.length&&indices.every(index=>Number.isInteger(index)&&index>=0&&index<component.points.length);
 if(!valid(selection.indices)||!selection.indices.includes(selection.index)||mode==='edge'&&(!selection.edges||!valid(selection.edges)||selection.activeEdge===undefined||!selection.edges.includes(selection.activeEdge)))return;
 return {mode,selection:structuredClone(selection),componentSignature:JSON.stringify(component)};
}
export function cadDraftHistorySnapshotMatches(snapshot:CadDraftHistorySnapshot,components:readonly CadModelComponent[]){return snapshot.selection===null||JSON.stringify(components.find(item=>item.id===snapshot.selection!.componentId))===snapshot.componentSignature;}
