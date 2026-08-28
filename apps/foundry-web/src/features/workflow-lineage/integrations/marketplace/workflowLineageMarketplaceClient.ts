import type { MarketplaceCatalogResponse } from "../../../../shared/types";
import { apiGet } from "../../../../shared/api";
import { withProjectIdQuery } from "../../../../shared/project-query";

export function loadWorkflowLineageMarketplaceCatalog(
  projectId: string
): Promise<MarketplaceCatalogResponse> {
  return apiGet<MarketplaceCatalogResponse>(withProjectIdQuery(
    "/api/marketplace?includeInstallations=false",
    projectId
  ));
}
