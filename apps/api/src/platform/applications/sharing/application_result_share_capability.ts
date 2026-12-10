import type {ApplicationResultShareLease,ApplicationResultShareScope} from "../../../core/persistence/platform_application_result_share_persistence.js";
import type {ApplicationResultShareImage} from "./application_result_share_image.js";

export interface ApplicationResultShareView {kind:string;payload:Record<string,unknown>}
export interface ApplicationResultSharePreparedReference {
  reference:Record<string,unknown>; authority:Record<string,unknown>;
  referenceResourceId:string; sourceResourceId?:string;
}

/** Optional result adapters own source authority and public projection. The lease container has no application-specific branches. */
export interface ApplicationResultShareCapability {
  id:string;
  prepare(scope:ApplicationResultShareScope,reference:Record<string,unknown>):Promise<ApplicationResultSharePreparedReference>;
  open(lease:ApplicationResultShareLease):Promise<ApplicationResultShareView>;
  /** Optional bounded derivative; the adapter rechecks owner/source authority before and after reading it. */
  readImage?(lease:ApplicationResultShareLease):Promise<ApplicationResultShareImage>;
}
