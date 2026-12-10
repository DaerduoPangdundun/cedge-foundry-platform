import { randomUUID } from "node:crypto";
import type {
  OntologyBranch,
  OntologyBranchArchiveRequest,
  OntologyBranchCreateRequest,
  OntologyBranchRestoreRequest,
  OntologyBranchesResponse
} from "#shared/ontology";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { withFoundryConfigMutationLock } from "../../platform/foundry-config/persistence/foundry_config_mutation.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

const BRANCH_RECORD_TYPE = "ontology-branches";
const SYSTEM_ACTOR = "ontology-manager";
export const ONTOLOGY_MAIN_BRANCH_ID = "main" as const;

interface OntologyBranchStore {
  schemaVersion: 1;
  projectId: string;
  revision: number;
  branches: OntologyBranch[];
  updatedAt: string;
  updatedBy: string;
}

export class OntologyBranchError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new OntologyBranchError(`${field} is required`, 400);
  return value.trim();
}

function branchTitle(value: unknown): string {
  const title = requiredText(value, "branch title");
  if (title.length > 120) throw new OntologyBranchError("branch title must be at most 120 characters", 400);
  return title;
}

function branchDescription(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new OntologyBranchError("branch description must be text", 400);
  const description = value.trim();
  if (description.length > 2000) throw new OntologyBranchError("branch description must be at most 2000 characters", 400);
  return description || undefined;
}

function branchName(value: unknown, title: string): string {
  const explicit = typeof value === "string" ? value.trim() : "";
  const slug = title
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const candidate = explicit || `feature/${slug || "change"}`;
  if (!/^[A-Za-z][A-Za-z0-9._/-]{0,95}$/.test(candidate) || candidate === ONTOLOGY_MAIN_BRANCH_ID) {
    throw new OntologyBranchError("branch name must start with a letter and contain only letters, numbers, dot, underscore, slash, or dash", 400);
  }
  return candidate;
}

function projectId(value: unknown): string {
  return requiredText(value, "projectId");
}

function nowIso(): string {
  return new Date().toISOString();
}

function branchByReference(branches: readonly OntologyBranch[], reference: string): OntologyBranch | undefined {
  const exact = branches.find((candidate) => candidate.branchId === reference);
  if (exact) return exact;
  const named = branches.filter((candidate) => candidate.name === reference);
  if (named.length > 1) throw new OntologyBranchError("Ontology branch name is ambiguous; specify its branch ID", 409);
  return named[0];
}

function mainBranch(project: string, currentVersion: string, at: string): OntologyBranch {
  return {
    branchId: ONTOLOGY_MAIN_BRANCH_ID,
    projectId: project,
    name: ONTOLOGY_MAIN_BRANCH_ID,
    title: "Main",
    description: "The protected default Ontology branch.",
    baseVersion: currentVersion,
    status: "active",
    protected: true,
    isDefault: true,
    createdAt: at,
    createdBy: SYSTEM_ACTOR,
    updatedAt: at,
    updatedBy: SYSTEM_ACTOR
  };
}

function persistenceFor(input: { persistence: PlatformPersistenceService; namespace: string; tenant: PlatformTenantScope }) {
  if (!input.persistence.ontologyManager) {
    throw new OntologyBranchError("Ontology branch persistence is unavailable", 503);
  }
  return input.persistence.ontologyManager;
}

async function readStore(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
}): Promise<OntologyBranchStore | null> {
  const manager = persistenceFor(input);
  const payload = await manager.getState<unknown>({
    namespace: input.namespace,
    ...input.tenant,
    recordType: BRANCH_RECORD_TYPE,
    recordId: input.projectId
  });
  if (payload === null) return null;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new OntologyBranchError("persisted Ontology branch state is invalid", 503);
  }
  const record = payload as Partial<OntologyBranchStore>;
  if (record.projectId !== input.projectId || record.schemaVersion !== 1 || !Array.isArray(record.branches)) {
    throw new OntologyBranchError("persisted Ontology branch state is invalid", 503);
  }
  return record as OntologyBranchStore;
}

async function writeStore(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  store: OntologyBranchStore;
  actor: string;
}): Promise<void> {
  const manager = persistenceFor(input);
  await manager.upsertState({
    namespace: input.namespace,
    ...input.tenant,
    recordType: BRANCH_RECORD_TYPE,
    recordId: input.projectId,
    projectId: input.projectId,
    payload: input.store,
    updatedAt: input.store.updatedAt,
    updatedBy: input.actor
  });
}

function listedBranches(
  store: OntologyBranchStore | null,
  project: string,
  currentVersion: string | undefined,
  at: string,
  includeArchived: boolean
): OntologyBranch[] {
  const branches = (store?.branches ?? [])
    .filter((branch) => branch.projectId === project
      && (includeArchived || branch.status === "active")
      && branch.branchId !== ONTOLOGY_MAIN_BRANCH_ID)
    .map((branch) => ({ ...branch, isDefault: false, protected: false }));
  if (currentVersion !== undefined) branches.unshift(mainBranch(project, currentVersion, at));
  return branches.sort((left, right) => left.isDefault === right.isDefault
    ? left.name.localeCompare(right.name)
    : left.isDefault ? -1 : 1);
}

export async function listOntologyBranches(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  currentVersion: string;
  includeArchived?: boolean;
}): Promise<OntologyBranchesResponse> {
  const project = projectId(input.projectId);
  const generatedAt = nowIso();
  const store = await readStore({ ...input, projectId: project });
  return {
    ok: true,
    kind: "ontology_branches",
    generatedAt,
    projectId: project,
    currentVersion: input.currentVersion,
    defaultBranchId: ONTOLOGY_MAIN_BRANCH_ID,
    branches: listedBranches(store, project, input.currentVersion, generatedAt, input.includeArchived === true)
  };
}

export async function getOntologyBranch(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId: string;
  currentVersion?: string;
  includeArchived?: boolean;
}): Promise<OntologyBranch> {
  const project = projectId(input.projectId);
  const store = await readStore({ ...input, projectId: project });
  const branches = listedBranches(store, project, input.currentVersion, nowIso(), input.includeArchived === true);
  const branch = branchByReference(branches, input.branchId);
  if (!branch) throw new OntologyBranchError("Ontology branch was not found", 404);
  return branch;
}

export async function createOntologyBranch(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  actor: string;
  request: OntologyBranchCreateRequest;
  currentVersion: string;
}): Promise<OntologyBranch> {
  const project = projectId(input.request.projectId);
  const actor = requiredText(input.actor, "actor");
  const title = branchTitle(input.request.title);
  const description = branchDescription(input.request.description);
  const name = branchName(input.request.name, title);
  const fromBranchId = input.request.fromBranchId?.trim() || ONTOLOGY_MAIN_BRANCH_ID;
  if (fromBranchId !== ONTOLOGY_MAIN_BRANCH_ID) {
    throw new OntologyBranchError("Ontology branches can only be created from main", 409);
  }
  return withFoundryConfigMutationLock({ namespace: input.namespace }, input.persistence, input.tenant, async () => {
    const existing = await readStore({ ...input, projectId: project });
    if (existing?.branches.some((branch) => branch.status === "active" && (branch.name === name || branch.branchId === name))) {
      throw new OntologyBranchError(`Ontology branch already exists: ${name}`, 409);
    }
    const current = nowIso();
    const branch: OntologyBranch = {
      branchId: `ontology-branch-${randomUUID()}`,
      projectId: project,
      name,
      title,
      ...(description ? { description } : {}),
      sourceBranchId: ONTOLOGY_MAIN_BRANCH_ID,
      baseVersion: input.currentVersion,
      status: "active",
      protected: false,
      isDefault: false,
      createdAt: current,
      createdBy: actor,
      updatedAt: current,
      updatedBy: actor
    };
    const store: OntologyBranchStore = {
      schemaVersion: 1,
      projectId: project,
      revision: (existing?.revision ?? 0) + 1,
      branches: [...(existing?.branches ?? []), branch],
      updatedAt: current,
      updatedBy: actor
    };
    await writeStore({ ...input, projectId: project, store, actor });
    return branch;
  });
}

type OntologyBranchTransition = {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  actor: string;
  request: OntologyBranchArchiveRequest | OntologyBranchRestoreRequest;
  branchId: string;
};

async function updateOntologyBranch(input: OntologyBranchTransition, status: "active" | "archived"): Promise<OntologyBranch> {
  const project = projectId(input.request.projectId);
  const actor = requiredText(input.actor, "actor");
  const archiving = status === "archived";
  if (input.branchId === ONTOLOGY_MAIN_BRANCH_ID) {
    throw new OntologyBranchError(`main branch cannot be ${archiving ? "archived" : "restored"}`, 409);
  }
  return withFoundryConfigMutationLock({ namespace: input.namespace }, input.persistence, input.tenant, async () => {
    const existing = await readStore({ ...input, projectId: project });
    const branches = existing?.branches.filter((candidate) => candidate.projectId === project) ?? [];
    const branch = branchByReference(archiving ? branches.filter((candidate) => candidate.status === "active") : branches, input.branchId);
    if (!existing || !branch) throw new OntologyBranchError("Ontology branch was not found", 404);
    if (!archiving && branch.status !== "archived") {
      throw new OntologyBranchError("only archived Ontology branches can be restored", 409);
    }
    if (input.request.expectedUpdatedAt && input.request.expectedUpdatedAt !== branch.updatedAt) {
      throw new OntologyBranchError(`Ontology branch changed; reload before ${archiving ? "archiving" : "restoring"}`, 409);
    }
    if (archiving) {
      const drafts = input.persistence.foundryConfig;
      if (!drafts) throw new OntologyBranchError("Ontology branch draft persistence is unavailable", 503);
      const branchIds = [branch.branchId];
      // Historical drafts can use a name. An exact ID always belongs to its original branch.
      if (!branches.some((other) => other.branchId === branch.name)) branchIds.push(branch.name);
      if (await drafts.hasActiveBranchDrafts(input.namespace, { ...input.tenant, projectId: project, branchIds })) {
        throw new OntologyBranchError("Ontology branch has active working states and cannot be archived", 409);
      }
    } else {
      const conflict = branches.find((candidate) => candidate.status === "active"
        && (candidate.name === branch.name || candidate.branchId === branch.name || candidate.name === branch.branchId));
      if (conflict) throw new OntologyBranchError(`Ontology branch conflicts with an active branch: ${conflict.name}`, 409);
    }
    const { archivedAt: _archivedAt, archivedBy: _archivedBy, ...branchDetails } = branch;
    const priorTime = Date.parse(branch.updatedAt);
    const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(priorTime) ? priorTime + 1 : 0)).toISOString();
    const updated: OntologyBranch = {
      ...branchDetails,
      status,
      updatedAt,
      updatedBy: actor,
      ...(archiving ? { archivedAt: updatedAt, archivedBy: actor } : {})
    };
    const store: OntologyBranchStore = {
      ...existing,
      revision: existing.revision + 1,
      branches: existing.branches.map((candidate) => candidate.branchId === branch.branchId ? updated : candidate),
      updatedAt,
      updatedBy: actor
    };
    await writeStore({ ...input, projectId: project, store, actor });
    return updated;
  });
}

export function archiveOntologyBranch(input: OntologyBranchTransition): Promise<OntologyBranch> {
  return updateOntologyBranch(input, "archived");
}

export function restoreOntologyBranch(input: OntologyBranchTransition): Promise<OntologyBranch> {
  return updateOntologyBranch(input, "active");
}

export async function assertOntologyBranch(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId: string | undefined;
  currentVersion: string;
}): Promise<OntologyBranch> {
  const branchId = input.branchId?.trim() || ONTOLOGY_MAIN_BRANCH_ID;
  return getOntologyBranch({ ...input, branchId });
}

export async function ontologyBranchDraftReferences(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId: string;
}): Promise<string[]> {
  if (input.branchId === ONTOLOGY_MAIN_BRANCH_ID) return [ONTOLOGY_MAIN_BRANCH_ID];
  const store = await readStore(input);
  const branches = (store?.branches ?? []).filter(candidate => candidate.projectId === input.projectId);
  const exact = branches.find(candidate => candidate.branchId === input.branchId);
  const named = branches.filter(candidate => candidate.name === input.branchId);
  if (!exact && named.length > 1) return [];
  const owner = exact ?? named[0];
  if (!owner) return [input.branchId];
  const nameIsUnique = !branches.some(candidate => candidate.branchId !== owner.branchId
    && (candidate.name === owner.name || candidate.branchId === owner.name));
  return nameIsUnique && owner.name !== owner.branchId ? [owner.branchId, owner.name] : [owner.branchId];
}

export function ontologyBranchesResponse(
  projectId: string,
  currentVersion: string,
  branches: OntologyBranch[],
  generatedAt = nowIso()
): OntologyBranchesResponse {
  return {
    ok: true,
    kind: "ontology_branches",
    generatedAt,
    projectId,
    currentVersion,
    defaultBranchId: ONTOLOGY_MAIN_BRANCH_ID,
    branches
  };
}
