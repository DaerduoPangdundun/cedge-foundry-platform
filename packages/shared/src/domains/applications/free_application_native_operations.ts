import type {PlatformOperationIdentity, PlatformOperationSdkAuthoritySnapshot, PlatformOperationSdkPinValue} from "../../platform_operations.js";

/** A draft selects existing server capabilities. It cannot supply a credential or a published grant. */
export interface PlatformFreeApplicationNativeSelection {
  alias: string;
  operation: Omit<PlatformOperationIdentity, "generation">;
  target: {kind: "project_resource"; resourceId: string; resourceType: "upload-files"};
  branchName?: string;
}

/** Minted against the actual publication and native source; the seal is not a bearer credential. */
export interface PlatformFreeApplicationNativeBinding extends PlatformFreeApplicationNativeSelection {
  authoritySnapshot: PlatformOperationSdkAuthoritySnapshot;
  requestPins: Record<string, PlatformOperationSdkPinValue>;
  bindingSha256: string;
  seal: string;
}
