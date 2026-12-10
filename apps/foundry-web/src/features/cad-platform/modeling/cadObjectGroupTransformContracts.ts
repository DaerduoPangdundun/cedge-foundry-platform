import type {CadObjectTransform} from './cadModelingContracts';
export interface CadObjectGroupTransformItem {
 readonly id:string;
 readonly originalTransform?:CadObjectTransform;
 readonly nextTransform:CadObjectTransform;
}
/** Explicit compare-and-swap against the committed authored document context. */
export interface CadObjectGroupTransformCommit {
 readonly scopeId:string;
 readonly entryId:string;
 readonly navigationVersion:number;
 readonly items:readonly CadObjectGroupTransformItem[];
 readonly publishGuard?:()=>boolean;
}
