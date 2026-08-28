import { collectCursorPages } from "../../../shared/cursorPagination";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  MarketplaceCatalogResponse,
  MarketplaceInstallation
} from "../../../shared/types";

const MARKETPLACE_INSTALLATION_PAGE_LIMIT = 500;
const MARKETPLACE_INSTALLATION_MAX_ITEMS = 100_000;

type MarketplaceInstallationCursor = NonNullable<
  NonNullable<MarketplaceCatalogResponse["installationPage"]>["nextCursor"]
>;

export async function loadMarketplaceCatalogPages(
  projectId: string | null,
  loadPage: (path: string, signal?: AbortSignal) => Promise<MarketplaceCatalogResponse>,
  signal?: AbortSignal
): Promise<MarketplaceCatalogResponse> {
  if (!projectId) return loadPage("/api/marketplace", signal);

  let firstPage: MarketplaceCatalogResponse | undefined;
  const result = await collectCursorPages<
    MarketplaceCatalogResponse,
    MarketplaceInstallationCursor,
    MarketplaceInstallation
  >({
    context: "Marketplace installation directory",
    cursorKey: (cursor) => `${cursor.installedAt}\u0000${cursor.installationId}`,
    itemKey: (installation) => installation.installationId,
    items: (page) => page.installations,
    loadPage: async (cursor, requestSignal) => {
      const params = new URLSearchParams({
        limit: String(MARKETPLACE_INSTALLATION_PAGE_LIMIT)
      });
      if (cursor) {
        params.set("cursorInstalledAt", cursor.installedAt);
        params.set("cursorInstallationId", cursor.installationId);
      }
      const page = await loadPage(
        withProjectIdQuery(`/api/marketplace?${params.toString()}`, projectId),
        requestSignal
      );
      firstPage ??= page;
      return page;
    },
    maxItems: MARKETPLACE_INSTALLATION_MAX_ITEMS,
    nextCursor: (page) => page.installationPage?.nextCursor ?? undefined,
    signal
  });
  if (!firstPage) throw new Error("Marketplace installation directory returned no page");

  return {
    ...firstPage,
    installations: result.items,
    ...(firstPage.installationPage ? {
      installationPage: {
        ...firstPage.installationPage,
        nextCursor: null
      }
    } : {})
  };
}
