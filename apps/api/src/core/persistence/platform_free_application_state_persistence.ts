import type {FreeApplicationStateScope,FreeApplicationStateEntry} from "#shared/applications";
export interface FreeApplicationStoredState {scope:FreeApplicationStateScope;entries:Record<string,Omit<FreeApplicationStateEntry,"key">>}
/** A single mutable row per actor/application/project; no resource-version or binary copies. */
export interface PlatformFreeApplicationStatePersistence {
  readState(namespace:string,scope:FreeApplicationStateScope):Promise<FreeApplicationStoredState|null>;
  saveState(namespace:string,state:FreeApplicationStoredState):Promise<void>;
}
