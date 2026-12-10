import { isDeepStrictEqual } from "node:util";
import type { PlatformProjectResourceRecord } from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";

const FREE_APPLICATION_TYPE = "runtime-free-application";
const PUBLICATION_KEYS = ["freeApplicationPublication", "freeApplicationPublicationHistory"] as const;

export function freeApplicationHasPublicationFiles(metadata: PlatformProjectResourceRecord["metadata"]): boolean {
  const history = metadata?.freeApplicationPublicationHistory;
  return metadata?.freeApplicationPublication != null
    || (Array.isArray(history) ? history.length > 0 : history != null);
}

/** Source editing does not confer authority to publish executable application code. */
export function freeApplicationPublicationRequiresManagement(
  existing: PlatformProjectResourceRecord | null,
  next: PlatformProjectResourceRecord
): boolean {
  const hasPublication = PUBLICATION_KEYS.some(key => existing?.metadata?.[key] !== undefined);
  if (existing?.resourceType === FREE_APPLICATION_TYPE && hasPublication && next.resourceType !== FREE_APPLICATION_TYPE) {
    throw new PlatformProjectError("published free application resource type cannot be changed", 409);
  }
  return PUBLICATION_KEYS.some(key => !isDeepStrictEqual(existing?.metadata?.[key], next.metadata?.[key]));
}
