import type { LocalizedText, OntologyObjectTypeId } from "./ontology.js";

export type BusinessCapabilityStatus = "ready" | "partial" | "blocked" | "planned";

export type BusinessCapabilityDemoFit = "current-demo" | "planned-demo" | "external";

export interface BusinessCapability {
  id: string;
  title: LocalizedText;
  summary: LocalizedText;
  domain: string;
  status: BusinessCapabilityStatus;
  demoFit: BusinessCapabilityDemoFit;
  objectTypes: OntologyObjectTypeId[];
  links: string[];
  dataSources: string[];
  toolboxes: string[];
  tools: string[];
  actionTypes: string[];
  scenarios: string[];
  marketplaceProducts: string[];
  frontendSections: string[];
  dataConnectionSources?: string[];
  dataConnectionSyncs?: string[];
  dataConnectionAgents?: string[];
  dataConnectionWebhooks?: string[];
  gaps: string[];
  nextActions: string[];
}

export type BusinessCapabilityValidationSeverity = "error" | "warning";

export interface BusinessCapabilityValidationIssue {
  capabilityId: string;
  field: keyof BusinessCapability;
  value: string;
  severity: BusinessCapabilityValidationSeverity;
  message: string;
}

export interface BusinessCapabilityValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    capabilities: number;
    errors: number;
    warnings: number;
  };
  issues: BusinessCapabilityValidationIssue[];
}
