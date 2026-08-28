import type { AgentRiskLevel } from "./index.js";

export interface ContainerRecord {
  Name: string;
  ID: string;
  Description?: string;
  PrivateAccess?: boolean;
  CreatedBy?: string;
}

export interface DocumentRecord {
  ID: string;
  Number: string;
  Name: string;
  Title?: string;
  Description?: string;
  State?: string;
  Version?: string;
  Revision?: string;
  Context?: string;
  FolderName?: string | null;
  FolderLocation?: string;
  PrimaryContentFile?: string | null;
  PrimaryContentSize?: number | null;
  PrimaryContentMimeType?: string | null;
}

export interface PartRecord {
  ID: string;
  Number: string;
  Name: string;
  State?: string;
  Version?: string;
  Revision?: string;
  Context?: string;
  FolderLocation?: string;
  DefaultUnit?: string;
  Source?: string;
  EndItem?: boolean;
}

export interface BomUseRecord {
  ParentID: string;
  ParentNumber: string;
  ParentName: string;
  UsageLinkID: string;
  LineNumber: number;
  FindNumber?: string;
  Quantity: number;
  Unit?: string;
  ChildID: string;
  ChildNumber: string;
  ChildName: string;
}

export interface BomImpactPartRef {
  id?: string;
  number: string;
  name: string;
  state?: string;
  version?: string;
  revision?: string;
  context?: string;
  source?: string;
  endItem?: boolean;
}

export interface BomImpactAssemblyRef {
  number: string;
  name: string;
  depth: number;
  path: string[];
  quantity?: number;
  unit?: string;
  lineNumber?: number;
  findNumber?: string;
}

export interface BomImpactDocumentRef {
  id: string;
  number?: string;
  name: string;
  title?: string;
  context?: string;
  state?: string;
  version?: string;
  revision?: string;
  score: number;
}

export interface BomImpactRisk {
  id: string;
  severity: AgentRiskLevel;
  label: string;
  detail: string;
  evidence?: unknown;
}

export interface BomTestTarget {
  number: string;
  name: string;
  role: "root_assembly" | "child_part" | "high_quantity_child" | "leaf_part";
  reason: string;
  quantity?: number;
  parentNumber?: string;
}

export interface BomTestTargetsResponse {
  ok: boolean;
  kind: "bom_test_targets";
  generatedAt: string;
  targets: BomTestTarget[];
}

export interface BomImpactReport {
  ok: boolean;
  kind: "bom_impact_report";
  generatedAt: string;
  target: string;
  riskLevel: AgentRiskLevel;
  matchedParts: BomImpactPartRef[];
  parentBom: BomUseRecord[];
  whereUsed: BomUseRecord[];
  impactedAssemblies: BomImpactAssemblyRef[];
  relatedDocuments: BomImpactDocumentRef[];
  live: {
    configured: boolean;
    partFound: boolean;
    part?: unknown;
    bomRows: number;
    error?: string;
  };
  risks: BomImpactRisk[];
  suggestedTestTargets: BomTestTarget[];
  nextActions: string[];
}

export interface DatasetSummary {
  GeneratedAt?: string;
  BaseUrl?: string;
  Containers: number;
  Documents: number;
  DocumentsWithPrimaryContent: number;
  Parts: number;
  BomUses: number;
}
