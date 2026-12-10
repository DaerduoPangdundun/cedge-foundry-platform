import { createHash } from "node:crypto";
import type {
  PlatformGeneratedJoinEdgeActivation,
  PlatformGeneratedJoinEdgeActivationInput,
  PlatformGeneratedJoinEdgeCandidate,
  PlatformGeneratedJoinEdgePersistence,
  PlatformGeneratedJoinEdgeScope
} from "../../ontology/storage/platform_ontology_generated_join_edge_persistence.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

type State = {
  revision: number;
  rowCount: number;
  updatedAt: string;
  edges: Set<string>;
  candidates: Map<string, PlatformGeneratedJoinEdgeCandidate>;
  mutations: Map<string, Map<string, "upsert" | "delete">>;
};

export function createMemoryPlatformGeneratedJoinEdgePersistence(persistence: {
  writeBatch: PlatformPersistenceService["writeBatch"];
  withAdvisoryLock: NonNullable<PlatformPersistenceService["withAdvisoryLock"]>;
}): PlatformGeneratedJoinEdgePersistence {
  const states = new Map<string, State>();
  const state = (scope: PlatformGeneratedJoinEdgeScope): State => {
    const key = scopeKey(scope);
    let current = states.get(key);
    if (!current) {
      current = {
        revision: 0,
        rowCount: 0,
        updatedAt: new Date(0).toISOString(),
        edges: new Set(),
        candidates: new Map(),
        mutations: new Map()
      };
      states.set(key, current);
    }
    return current;
  };
  const withActivationLock = <T>(scope: PlatformGeneratedJoinEdgeScope, task: () => Promise<T>) =>
    persistence.withAdvisoryLock(`memory-generated-join-edge:${scopeKey(scope)}`, task);
  const writeActivationOperations = async (input: PlatformGeneratedJoinEdgeActivationInput, activation: PlatformGeneratedJoinEdgeActivation) => {
    const operations = input.commitOperations?.(activation);
    if (operations?.length) await persistence.writeBatch(operations);
  };
  return {
    async getHead(scope) {
      const current = state(scope);
      return { revision: current.revision, rowCount: current.rowCount, updatedAt: current.updatedAt };
    },
    async listEdges(scope, options) {
      const current = state(scope);
      const keys = [...current.edges].sort();
      const afterKey = options.after ? edgeKey(options.after.fromValue, options.after.toValue) : undefined;
      const start = afterKey === undefined ? 0 : keys.findIndex((key) => key > afterKey);
      const rows = start < 0 ? [] : keys.slice(start, start + options.limit + 1);
      const page = rows.slice(0, options.limit).map(parseEdgeKey);
      const last = page.at(-1);
      return {
        edges: page,
        head: { revision: current.revision, rowCount: current.rowCount, updatedAt: current.updatedAt },
        ...(rows.length > options.limit && last ? { nextCursor: last } : {})
      };
    },
    async createCandidate(scope, input) {
      const current = state(scope);
      if (current.revision !== input.baseRevision) throw new Error("generated join edge base revision is stale");
      if (current.candidates.has(input.candidateId)) throw new Error("generated join edge candidate already exists");
      const candidate: PlatformGeneratedJoinEdgeCandidate = {
        candidateId: input.candidateId,
        baseRevision: input.baseRevision,
        status: "draft",
        mutationCount: 0,
        contentDigest: emptyDigest(),
        createdAt: input.createdAt,
        createdBy: input.createdBy
      };
      current.candidates.set(input.candidateId, candidate);
      current.mutations.set(input.candidateId, new Map());
      return { ...candidate };
    },
    async appendCandidateMutations(scope, candidateId, expectedMutationCount, mutations) {
      const current = state(scope);
      const candidate = current.candidates.get(candidateId);
      const staged = current.mutations.get(candidateId);
      if (!candidate || !staged || candidate.status !== "draft") throw new Error("generated join edge candidate is not mutable");
      if (candidate.mutationCount !== expectedMutationCount) throw new Error("generated join edge candidate mutation count is stale");
      for (const mutation of mutations) staged.set(edgeKey(mutation.fromValue, mutation.toValue), mutation.operation);
      const updated = {
        ...candidate,
        mutationCount: staged.size,
        contentDigest: chainedDigest(candidate.contentDigest, mutations)
      };
      current.candidates.set(candidateId, updated);
      return { ...updated };
    },
    async sealCandidate(scope, candidateId, expectedMutationCount, sealedAt) {
      const current = state(scope);
      const candidate = current.candidates.get(candidateId);
      if (!candidate || candidate.status !== "draft" || candidate.mutationCount !== expectedMutationCount) {
        throw new Error("generated join edge candidate could not be sealed");
      }
      const updated = { ...candidate, status: "pending" as const, sealedAt };
      current.candidates.set(candidateId, updated);
      return { ...updated };
    },
    async getCandidate(scope, candidateId) {
      const candidate = state(scope).candidates.get(candidateId);
      return candidate ? { ...candidate } : null;
    },
    activateCandidate: (scope, candidateId, input) => withActivationLock(scope, async () => {
      const current = state(scope);
      const candidate = current.candidates.get(candidateId);
      if (!candidate) throw new Error("generated join edge candidate was not found");
      if (candidate.status === "activated") {
        const activation = {
          candidate: { ...candidate },
          head: { revision: current.revision, rowCount: current.rowCount, updatedAt: current.updatedAt },
          inserted: 0,
          deleted: 0
        };
        await writeActivationOperations(input, activation);
        return activation;
      }
      if (candidate.status !== "pending") throw new Error("generated join edge candidate is not pending");
      if (candidate.baseRevision !== current.revision) throw new Error("generated join edge candidate base revision is stale");
      const mutations = current.mutations.get(candidateId);
      let inserted = 0;
      let deleted = 0;
      for (const [key, operation] of mutations ?? []) {
        if (operation === "upsert" && !current.edges.has(key)) inserted += 1;
        if (operation === "delete" && current.edges.has(key)) deleted += 1;
      }
      const head = {
        revision: current.revision + 1,
        rowCount: current.rowCount + inserted - deleted,
        updatedAt: input.activatedAt
      };
      const updated = {
        ...candidate,
        status: "activated" as const,
        activatedAt: input.activatedAt,
        activatedBy: input.activatedBy,
        activatedRevision: head.revision
      };
      const activation = { candidate: { ...updated }, head, inserted, deleted };
      await writeActivationOperations(input, activation);
      for (const [key, operation] of mutations ?? []) {
        if (operation === "upsert") current.edges.add(key);
        else current.edges.delete(key);
      }
      Object.assign(current, head);
      current.candidates.set(candidateId, updated);
      return activation;
    }),
    discardCandidate: (scope, candidateId) => withActivationLock(scope, async () => {
      const current = state(scope);
      const candidate = current.candidates.get(candidateId);
      if (!candidate || !["draft", "pending"].includes(candidate.status)) return false;
      current.candidates.set(candidateId, { ...candidate, status: "discarded" });
      return true;
    })
  };
}

function scopeKey(scope: PlatformGeneratedJoinEdgeScope): string {
  const tenant = platformTenantScope(scope);
  return [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId]
    .map((value) => `${value.length}:${value}`).join("|");
}

function edgeKey(fromValue: string, toValue: string): string {
  return `${fromValue.length}:${fromValue}${toValue.length}:${toValue}`;
}

function parseEdgeKey(key: string): { fromValue: string; toValue: string } {
  const separator = key.indexOf(":");
  const fromLength = Number(key.slice(0, separator));
  const fromStart = separator + 1;
  const fromValue = key.slice(fromStart, fromStart + fromLength);
  const toPrefixStart = fromStart + fromLength;
  const toSeparator = key.indexOf(":", toPrefixStart);
  const toLength = Number(key.slice(toPrefixStart, toSeparator));
  return { fromValue, toValue: key.slice(toSeparator + 1, toSeparator + 1 + toLength) };
}

function emptyDigest(): string {
  return createHash("sha256").update("generated-join-edge-candidate-v2\n").digest("hex");
}

function chainedDigest(
  previous: string,
  mutations: Array<{ operation: "upsert" | "delete"; fromValue: string; toValue: string }>
): string {
  const hash = createHash("sha256").update("generated-join-edge-candidate-v2-batch\n").update(previous).update("\n");
  for (const mutation of mutations) {
    hash.update(`${mutation.operation.length}:${mutation.operation}`);
    hash.update(`${mutation.fromValue.length}:${mutation.fromValue}`);
    hash.update(`${mutation.toValue.length}:${mutation.toValue}\n`);
  }
  return hash.digest("hex");
}
