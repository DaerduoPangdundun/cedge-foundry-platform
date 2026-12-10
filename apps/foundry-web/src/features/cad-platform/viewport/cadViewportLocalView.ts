import type {CadViewportProjection} from './cadViewportCamera';
/** View-only request. Owner identity is a caller lifecycle fence, never a credential. */
export interface CadViewportLocalViewRequest {
 readonly sessionId:number;
 readonly ownerKey:string;
 readonly ids:readonly string[];
 readonly frameSelected?:boolean;
}
export type CadViewportLocalViewReason='enter'|'exit'|'owner-change'|'model-empty'|'members-removed'|'members-added'|'invalid-entry';
export interface CadViewportLocalViewEvent {
 readonly sessionId:number;
 readonly ownerKey:string;
 readonly active:boolean;
 readonly ids:readonly string[];
 readonly projection:CadViewportProjection;
 readonly reason:CadViewportLocalViewReason;
}

/** Renderer-internal accepted membership; it is not a new Local request. */
export interface CadViewportAcceptedLocalMembers {
 readonly ownerKey:string;
 readonly sessionId:number;
 readonly ids:readonly string[];
 readonly provenance?:{readonly scopeId:string;readonly entryId:string};
}

/** Committed controller history identity, never inferred from a transform context string. */
export interface CadViewportHistoryPresentation {
 readonly scopeId:string;
 readonly entryId:string|null;
 readonly navigationVersion:number;
 readonly retainedEntryIds:readonly string[];
 readonly ready:boolean;
}
