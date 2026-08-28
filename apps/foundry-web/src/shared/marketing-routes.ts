export type MarketingProductId = "data" | "ontology" | "governance" | "analysis" | "agents" | "commerce";

export type MarketingProductPage = `product:${MarketingProductId}`;

export type MarketingAipNowScenarioId = "school" | "maritime";

export type MarketingAipNowDetailPage = `aip-now:${MarketingAipNowScenarioId}`;

export type MarketingPublicPage = "home" | "aip-now" | "pricing" | MarketingAipNowDetailPage | MarketingProductPage;

export function marketingAipNowDetailPage(slug: string | null | undefined): MarketingAipNowDetailPage | null {
  return slug === "school" || slug === "maritime" ? `aip-now:${slug}` : null;
}

export function marketingAipNowScenarioIdFromPage(page: MarketingPublicPage): MarketingAipNowScenarioId | null {
  return page.startsWith("aip-now:") ? (page.slice("aip-now:".length) as MarketingAipNowScenarioId) : null;
}

export type MarketingProductProfile = {
  id: MarketingProductId;
  signalCount: number;
  slug: string;
  stage: string;
  workspaceRoute: string;
};

export const marketingProductProfiles: Record<MarketingProductId, MarketingProductProfile> = {
  agents: {
    id: "agents",
    signalCount: 4,
    slug: "agent-studio",
    stage: "05",
    workspaceRoute: "/foundry/?section=agent-studio"
  },
  analysis: {
    id: "analysis",
    signalCount: 4,
    slug: "analysis",
    stage: "04",
    workspaceRoute: "/foundry/?section=analysis"
  },
  commerce: {
    id: "commerce",
    signalCount: 4,
    slug: "commercial-operations",
    stage: "06",
    workspaceRoute: "/pricing"
  },
  data: {
    id: "data",
    signalCount: 5,
    slug: "data-foundation",
    stage: "01",
    workspaceRoute: "/foundry/?section=data-connection"
  },
  governance: {
    id: "governance",
    signalCount: 4,
    slug: "governance",
    stage: "03",
    workspaceRoute: "/foundry/?section=resource-management"
  },
  ontology: {
    id: "ontology",
    signalCount: 5,
    slug: "ontology",
    stage: "02",
    workspaceRoute: "/workspace/ontology"
  }
};

export const marketingProductIds = Object.keys(marketingProductProfiles) as MarketingProductId[];

export function marketingProductHref(id: MarketingProductId): string {
  return `/products/${marketingProductProfiles[id].slug}`;
}

export function marketingProductPage(id: MarketingProductId): MarketingProductPage {
  return `product:${id}`;
}

export function marketingProductIdFromPage(page: MarketingPublicPage): MarketingProductId | null {
  return page.startsWith("product:") ? (page.slice("product:".length) as MarketingProductId) : null;
}

export function marketingProductPageFromSlug(slug: string | null | undefined): MarketingProductPage | null {
  if (!slug) return null;
  const normalized = slug.toLowerCase();
  const profile = marketingProductIds
    .map((id) => marketingProductProfiles[id])
    .find((candidate) => candidate.slug === normalized || candidate.id === normalized);
  return profile ? marketingProductPage(profile.id) : null;
}
