import type { CadModelComponent, CadModelResult, CadObjectTransform } from './cadModelingContracts';
import type {CadObjectGroupTransformItem} from './cadObjectGroupTransformContracts';
import type { CadDuplicatePlan } from './cadDuplicatePlan';
import { cadCopyTransform, cadValidTransform } from './cadObjectTransform';
/** Descriptor only; controller WeakMap ownership is still required before commit. */
export type CadDuplicateIntent = Readonly<{
    scopeId: string;
    entryId: string;
    navigationVersion: number;
    sourceIds: readonly string[];
    activeSourceId: string;
    activeCopyId: string;
    /** Stored active Base after duplication, independent of the created membership. */
    activeId?: string;
    copies: readonly CadModelComponent[];
    names: Readonly<Record<string, string>>;
    items: readonly Readonly<{
        sourceId: string;
        copyId: string;
        originalTransform: CadObjectTransform;
    }>[];
}>;
export type CadDuplicateIntentCommitReceipt = Readonly<{
    createdIds: readonly string[];
    /** Planned membership includes unaffected selected objects. */
    selectedIds?: readonly string[];
    activeId: string;
    selectionApplied: boolean;
    scopeId: string;
    entryId: string;
    navigationVersion: number;
    model: CadModelResult;
}>;
export function cadFreezeDuplicateIntent<T>(value: T): T {
    if (value && typeof value === 'object') {
        for (const child of Object.values(value))
            cadFreezeDuplicateIntent(child);
        Object.freeze(value);
    }
    return value;
}
/** Common XYZ translation remains compatible; per-copy input carries deltas only. */
export type CadDuplicateTranslation = readonly [number,number,number] | Readonly<{
 items:readonly Readonly<{copyId:string;delta:readonly [number,number,number]}>[];
}>;
export function cadTranslateDuplicateIntent(plan:CadDuplicatePlan,input:CadDuplicateTranslation):CadModelComponent[]|null {
 let entries:readonly {copyId:string;delta:readonly number[]}[];
 if(Array.isArray(input)){
  if(input.length!==3||!input.every(Number.isFinite))return null;
  entries=plan.copies.map(copy=>({copyId:copy.id,delta:input}));
 }else{
  if(!input||typeof input!=='object'||!('items' in input)||!Array.isArray(input.items))return null;
  entries=input.items;
 }
 if(entries.length!==plan.copies.length)return null;
 const allowed=new Set(plan.copies.map(copy=>copy.id)),deltas=new Map<string,[number,number,number]>();
 for(const entry of entries){
  if(!entry||typeof entry.copyId!=='string'||!allowed.has(entry.copyId)||deltas.has(entry.copyId)
   ||!Array.isArray(entry.delta)||entry.delta.length!==3)return null;
  const delta=[...entry.delta] as [number,number,number];
  if(!delta.every(Number.isFinite))return null;
  deltas.set(entry.copyId,delta);
 }
 const copies=structuredClone(plan.copies);
 for(const copy of copies){
  const transform=cadCopyTransform(copy.transform),delta=deltas.get(copy.id)!;
  if(!cadValidTransform(transform))return null;
  for(let axis=0;axis<3;axis++)transform.location[axis]!+=delta[axis]!;
  if(!cadValidTransform(transform))return null;
  if(delta.some(value=>value!==0))copy.transform=transform;
 }
 return copies;
}

/** Native next transforms are evaluated before submission; translation callers retain their existing contract. */
export type CadDuplicateTransform = CadDuplicateTranslation | Readonly<{
    kind: 'transforms';
    items: readonly CadObjectGroupTransformItem[];
}>;
export function cadApplyDuplicateIntent(plan: CadDuplicatePlan, input: CadDuplicateTransform): CadModelComponent[] | null {
    if (!input || typeof input !== 'object' || !('kind' in input) || input.kind !== 'transforms')
        return cadTranslateDuplicateIntent(plan, input as CadDuplicateTranslation);
    if (!Array.isArray(input.items) || input.items.length !== plan.copies.length)
        return null;
    const copiesById = new Map(plan.copies.map(copy => [copy.id, copy]));
    const nextById = new Map<string, CadObjectTransform>();
    for (const item of input.items) {
        if (!item || typeof item.id !== 'string' || !copiesById.has(item.id) || nextById.has(item.id))
            return null;
        if (!item.originalTransform)
            return null;
        const original = cadCopyTransform(copiesById.get(item.id)!.transform);
        for (const transform of [item.originalTransform, item.nextTransform]) {
            if (!transform || ![transform.location, transform.rotation, transform.scale].every(vector =>
                Array.isArray(vector) && vector.length === 3 && [0, 1, 2].every(axis =>
                    Object.hasOwn(vector, axis) && typeof vector[axis] === 'number' && Number.isFinite(vector[axis])))
                || !cadValidTransform(transform))
                return null;
        }
        if (!cadValidTransform(original) || !['location', 'rotation', 'scale'].every(channel => {
            const key = channel as keyof CadObjectTransform;
            return original[key].every((value, axis) => value === item.originalTransform[key][axis]);
        }))
            return null;
        nextById.set(item.id, cadCopyTransform(item.nextTransform));
    }
    const copies = structuredClone(plan.copies);
    for (const copy of copies) {
        const original = cadCopyTransform(copy.transform), next = nextById.get(copy.id)!;
        if (!['location', 'rotation', 'scale'].every(channel => {
            const key = channel as keyof CadObjectTransform;
            return original[key].every((value, axis) => value === next[key][axis]);
        }))
            copy.transform = next;
    }
    return copies;
}
