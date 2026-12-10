import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "../../../shared/types";

export type ResourceActionState =
  | {
      mode: "rename" | "archive" | "restore";
      name: string;
      project: PlatformProjectRecord;
      resource: PlatformProjectResourceRecord;
    }
  | null;
