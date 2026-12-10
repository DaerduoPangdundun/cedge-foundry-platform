import type {Cad3dCursorPosition} from './cad3dCursor';
import type {CadModelResult} from './cadModelingContracts';

export interface CadPrimitiveCreationReceipt {
  readonly model:CadModelResult;
  readonly createdId:string;
  readonly scopeId:string;
  readonly entryId:string;
  readonly selectionApplied:boolean;
}

/** Optional view-position snapshot; the guard retains actual caller authority. */
export interface CadPrimitiveCreationOptions {
  readonly position?:Cad3dCursorPosition;
  readonly publishGuard?:()=>boolean;
  readonly onAccepted?:(receipt:CadPrimitiveCreationReceipt)=>void;
}
