import type {PlatformOperationIdentity, PlatformOperationSdkAuthoritySnapshot, PlatformOperationSdkPinValue} from "../../platform_operations.js";

/** An exact approved vendor object, reached through its physical Source. */
export interface PlatformFreeApplicationConnectorReadSelection {
  kind: "connector_read";
  alias: string;
  operation: Omit<PlatformOperationIdentity, "generation">;
  target: {kind: "data_connection_source"; resourceId: string; resourceType: "data-connection-source"; sourceId: string};
  objectRef: string;
  /** Preview only. The author ceiling never raises the provider's own bound. */
  rowLimit?: number;
}

/** Stable source/schema and original installation epoch; never remote rows. */
export interface PlatformFreeApplicationConnectorReadBinding extends PlatformFreeApplicationConnectorReadSelection {
  authoritySnapshot: PlatformOperationSdkAuthoritySnapshot;
  requestPins: Record<string, PlatformOperationSdkPinValue>;
  bindingSha256: string;
  seal: string;
}
