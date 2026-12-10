import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";

export interface PlatformGeneratedJoinEdgeScope extends PlatformTenantScope {
  namespace: string;
  projectId: string;
  resourceId: string;
}

export interface PlatformGeneratedJoinEdgeMutation {
  operation: "upsert" | "delete";
  fromValue: string;
  toValue: string;
}

export interface PlatformGeneratedJoinEdgeHead {
  revision: number;
  rowCount: number;
  updatedAt: string;
}

export interface PlatformGeneratedJoinEdgePage {
  edges: Array<{ fromValue: string; toValue: string }>;
  head: PlatformGeneratedJoinEdgeHead;
  nextCursor?: { fromValue: string; toValue: string };
}

export type PlatformGeneratedJoinEdgeSnapshot = Pick<PlatformGeneratedJoinEdgePage, "edges" | "head">;

export interface PlatformGeneratedJoinEdgeCandidate {
  candidateId: string;
  baseRevision: number;
  status: "draft" | "pending" | "activated" | "discarded";
  mutationCount: number;
  contentDigest: string;
  createdAt: string;
  createdBy: string;
  sealedAt?: string;
  activatedAt?: string;
  activatedBy?: string;
  activatedRevision?: number;
}

export interface PlatformGeneratedJoinEdgeActivation {
  candidate: PlatformGeneratedJoinEdgeCandidate;
  head: PlatformGeneratedJoinEdgeHead;
  inserted: number;
  deleted: number;
}

export type PlatformGeneratedJoinEdgeActivationOperation = Extract<PlatformPersistenceWriteOperation, {
  kind: "control-panel-approval.upsert" | "event.append" | "materialization-job.upsert";
}>;

export interface PlatformGeneratedJoinEdgeActivationInput {
  activatedAt: string;
  activatedBy: string;
  commitOperations?: (activation: PlatformGeneratedJoinEdgeActivation) => PlatformGeneratedJoinEdgeActivationOperation[];
}

export interface PlatformGeneratedJoinEdgePersistence {
  getHead(scope: PlatformGeneratedJoinEdgeScope): Promise<PlatformGeneratedJoinEdgeHead>;
  listEdges(
    scope: PlatformGeneratedJoinEdgeScope,
    options: { limit: number; after?: { fromValue: string; toValue: string } }
  ): Promise<PlatformGeneratedJoinEdgePage>;
  createCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    input: { candidateId: string; baseRevision: number; createdAt: string; createdBy: string }
  ): Promise<PlatformGeneratedJoinEdgeCandidate>;
  appendCandidateMutations(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    expectedMutationCount: number,
    mutations: PlatformGeneratedJoinEdgeMutation[]
  ): Promise<PlatformGeneratedJoinEdgeCandidate>;
  sealCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    expectedMutationCount: number,
    sealedAt: string
  ): Promise<PlatformGeneratedJoinEdgeCandidate>;
  getCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string
  ): Promise<PlatformGeneratedJoinEdgeCandidate | null>;
  activateCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    input: PlatformGeneratedJoinEdgeActivationInput
  ): Promise<PlatformGeneratedJoinEdgeActivation>;
  discardCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string
  ): Promise<boolean>;
}
