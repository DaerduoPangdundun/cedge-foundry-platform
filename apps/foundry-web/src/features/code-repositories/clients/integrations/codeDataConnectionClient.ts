import { apiGet } from "../../../../shared/api";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";

export function loadCodeDataConnectionRegistry(context: CodeProjectQueryContext) {
  return apiGet<DataConnectionRegistryResponse>(
    withProjectQuery("/api/data-connection", context.projectContext, context.defaultPortfolio)
  );
}
