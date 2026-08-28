import type { Locale } from "../../i18n/core";
import type {
  MarketingProductId,
  MarketingProductPage,
  MarketingPublicPage
} from "../../shared/marketing-routes";

export type {
  MarketingProductId,
  MarketingProductPage,
  MarketingPublicPage
} from "../../shared/marketing-routes";

export type MarketingLocale = Locale;

export type MarketingHomeAuthStatus = {
  authenticated: boolean;
  displayName?: string;
  email?: string;
  loading?: boolean;
};

export type MarketingHomeProps = {
  authStatus?: MarketingHomeAuthStatus;
  locale: MarketingLocale;
  onOpenWorkspace: () => void;
  onLocaleChange: (locale: MarketingLocale) => void;
  onSignIn: () => void;
  onSignOut: () => void | Promise<void>;
  page?: MarketingPublicPage;
};

export type MarketingDiscoveryCard = {
  artwork?: string;
  body: string;
  cta: string;
  href: string;
  id: string;
  kicker: string;
  title: string;
  visual: string;
};

export type MarketingAipNowCategory = {
  id: string;
  label: string;
};

export type MarketingAipNowSolution = {
  capabilities: string[];
  categoryId: string;
  detailHref: string;
  functionId: string;
  installHref: string;
  installInputs: string[];
  learningSteps: string[];
  packageContents: string[];
  projectHref: string;
  scenarioId: "school" | "maritime";
  eyebrow: string;
  overview: string;
  summary: string;
  title: string;
};

export type MarketingProductDetailCopy = MarketingDiscoveryCard & {
  architectureLead: string;
  briefTitle: string;
  capabilityLead: string;
  internalBrief: string;
  metric: string;
  navArchitecture: string;
  navCapabilities: string;
  navOverview: string;
  navUseCases: string;
  overview: string;
  primaryAction: string;
  proof: string;
  secondaryAction: string;
  serviceName: string;
  signalLabel: string;
  signals: string[];
  stage: string;
  useCaseLead: string;
  workspaceLabel: string;
  workspaceRoute: string;
};

export type MarketingHomeCopy = {
  signIn: string;
  eyebrow: string;
  heroTitle: string;
  heroSummary: string;
  primaryCta: string;
  secondaryCta: string;
  aipNowEyebrow: string;
  aipNowTitle: string;
  aipNowSummary: string;
  aipNowCatalogLabel: string;
  aipNowCatalogValue: string;
  aipNowMappingLabel: string;
  aipNowMappingValue: string;
  aipNowGovernanceLabel: string;
  aipNowGovernanceValue: string;
  aipNowFilterLabel: string;
  aipNowCategories: MarketingAipNowCategory[];
  aipNowSolutions: MarketingAipNowSolution[];
  aipNowLifecycle: Array<[string, string, string]>;
  aipNowCta: string;
  aipNowSecondaryCta: string;
  aipNowHeroTitle: string;
  aipNowHeroLineOne: string;
  aipNowHeroLineTwo: string;
  aipNowExplore: string;
  aipNowFeaturedLabel: string;
  aipNowSearchPlaceholder: string;
  aipNowFunctionsLabel: string;
  aipNowAllFunctions: string;
  aipNowFunctions: Array<{ id: string; label: string }>;
  aipNowNoResults: string;
  aipNowBackToFeatured: string;
  aipNowHowItWorks: string;
  aipNowInstall: string;
  aipNowInstallLead: string;
  aipNowInstallInputs: string;
  aipNowOpenProject: string;
  aipNowOverview: string;
  aipNowPackageContents: string;
  modelLabel: string;
  model: string[][];
  mapEyebrow: string;
  mapTitle: string;
  mapSummary: string;
  journey: string[][];
  discoverEyebrow: string;
  discoverTitle: string;
  discoverSummary: string;
  discoveryCards: MarketingDiscoveryCard[];
  productArchitecture: string[][];
  productDetails: MarketingProductDetailCopy[];
  modulesEyebrow: string;
  modulesTitle: string;
  modulesSummary: string;
  modules: Array<[string, string, string, string[]]>;
  connectorsEyebrow: string;
  connectorsTitle: string;
  connectorsSummary: string;
  proofEyebrow: string;
  proofTitle: string;
  proofSummary: string;
  proof: string[][];
  architectureEyebrow: string;
  architectureTitle: string;
  architectureSummary: string;
  layers: string[][];
  footer: string;
};
