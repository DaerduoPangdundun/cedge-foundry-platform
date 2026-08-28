import type {
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillCursor,
  PlatformMemorySkillsResponse,
  PlatformMemorySkillRecord
} from "#shared/memory";
import { pageEnvelope } from "#shared";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { MemoryError } from "./memory_errors.js";

export interface PlatformMemorySkillSeed {
  name: string;
  content: string;
}

const MEMORY_AREA = "memory";
const MEMORY_SKILL_RECORD_TYPE = "skill";
const MEMORY_SKILL_PAGE_SIZE = 500;
const MEMORY_SKILL_FULL_SCAN_LIMIT = 5_000;
const SAFE_SKILL_NAME_RE = /^[a-z0-9_.:-]{2,80}$/i;

function cleanSkillText(value: unknown, maxChars: number): string {
  return String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

function skillTitle(content: string, fallback: string): string {
  const match = content.match(/^title:\s*(.+)$/m);
  return match?.[1]?.trim() || fallback;
}

function skillTags(content: string): string[] {
  const match = content.match(/^tags:\s*\[(.+)]$/m);
  return match ? match[1].split(",").map((item) => item.trim()).filter(Boolean) : [];
}

function skillSummary(content: string): string {
  const match = content.match(/## When To Use\s+([\s\S]*?)(?:\n## |\n# |$)/);
  return cleanSkillText(match?.[1] || content, 220);
}

function memoryPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function skillPath(storage: PlatformStorageOptions, name: string): string {
  return `platform://${memoryPersistenceNamespace(storage)}/${MEMORY_AREA}/${MEMORY_SKILL_RECORD_TYPE}/${name}`;
}

function requireMemorySkillPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new MemoryError("PostgreSQL persistence is required for memory skills", 503);
  }
  return persistence;
}

function requireDedicatedMemoryPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["memory"]> {
  if (!persistence.memory) {
    throw new MemoryError("PostgreSQL memory persistence is required", 503);
  }
  return persistence.memory;
}

function validateSkillName(name: string): void {
  if (!SAFE_SKILL_NAME_RE.test(name)) {
    throw new MemoryError("invalid memory skill name", 400);
  }
}

function skillRecord(
  name: string,
  content: string,
  storage: PlatformStorageOptions,
  updatedAt: string
): PlatformMemorySkillRecord {
  return {
    name,
    title: skillTitle(content, name),
    summary: skillSummary(content),
    tags: skillTags(content),
    path: skillPath(storage, name),
    bytes: Buffer.byteLength(content, "utf8"),
    updatedAt,
    content
  };
}

function skillDescriptor(record: PlatformMemorySkillRecord): PlatformMemorySkillDescriptor {
  const { content: _content, ...descriptor } = record;
  return descriptor;
}

export async function writeSkillSeeds(
  _appRoot: string,
  skills: PlatformMemorySkillSeed[],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  const persistenceService = requireMemorySkillPersistence(persistence);
  const namespace = memoryPersistenceNamespace(storage);
  const uniqueSkills = new Map<string, PlatformMemorySkillSeed>();
  for (const skill of skills) {
    validateSkillName(skill.name);
    if (!uniqueSkills.has(skill.name)) uniqueSkills.set(skill.name, skill);
  }
  if (!uniqueSkills.size) return;

  const existingNames = new Set(
    (await listCompleteMemorySkillRecords(persistenceService, storage, tenant)).map((skill) => skill.name)
  );
  const updatedAt = new Date().toISOString();
  const records = [...uniqueSkills.values()]
    .filter((skill) => !existingNames.has(skill.name))
    .map((skill) => skillRecord(skill.name, skill.content, storage, updatedAt));
  if (!records.length) return;

  try {
    await persistenceService.writeBatch([
      ...records.map((skill) => ({
        kind: "memory-skill.upsert" as const,
        namespace,
        ...tenant,
        skill
      })),
      ...records.map((skill) => ({
        kind: "event.append" as const,
        event: {
          namespace,
          area: MEMORY_AREA,
          ...tenant,
          eventType: "memory.skill.seeded",
          recordId: skill.name,
          payload: {
            name: skill.name,
            updatedAt
          }
        }
      }))
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist memory skill seeds");
    throw error;
  }
}

export async function ensureSkillSeeds(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  await writeSkillSeeds(appRoot, [], storage, persistence, tenant);
}

export async function listMemorySkills(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySkillDescriptor[]> {
  const persistenceService = requireMemorySkillPersistence(persistence);
  try {
    const skills = await listCompleteMemorySkillRecords(persistenceService, storage, tenant);
    return skills
      .map(skillDescriptor)
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List memory skills");
    throw error;
  }
}

export async function listMemorySkillPage(
  _appRoot: string,
  options: PlatformTenantScope & {
    limit?: number;
    cursor?: PlatformMemorySkillCursor;
  } = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformMemorySkillsResponse> {
  const persistenceService = requireMemorySkillPersistence(persistence);
  try {
    const limit = Math.max(1, Math.min(MEMORY_SKILL_PAGE_SIZE, options.limit ?? 20));
    const page = await requireDedicatedMemoryPersistence(persistenceService)
      .listSkillsPage(memoryPersistenceNamespace(storage), {
        ...options,
        limit,
        ...(options.cursor ? { cursor: options.cursor } : {})
      });
    return pageEnvelope(page.skills.map(skillDescriptor), limit, page.nextCursor);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List memory skill page");
    throw error;
  }
}

async function listCompleteMemorySkillRecords(
  persistenceService: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): Promise<PlatformMemorySkillRecord[]> {
  const skills = await listPagedMemorySkillRecords(
    persistenceService,
    storage,
    MEMORY_SKILL_FULL_SCAN_LIMIT + 1,
    tenant
  );
  if (skills.length > MEMORY_SKILL_FULL_SCAN_LIMIT) {
    throw new MemoryError(
      `memory skill full scan exceeds the ${MEMORY_SKILL_FULL_SCAN_LIMIT}-record safety limit; use the paginated skill API`,
      413
    );
  }
  return skills;
}

async function listPagedMemorySkillRecords(
  persistenceService: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  maxRecords?: number,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySkillRecord[]> {
  const memory = requireDedicatedMemoryPersistence(persistenceService);
  const skills: PlatformMemorySkillRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: PlatformMemorySkillCursor | undefined;
  do {
    const remaining = typeof maxRecords === "number"
      ? Math.max(0, maxRecords - skills.length)
      : MEMORY_SKILL_PAGE_SIZE;
    if (remaining === 0) break;
    const page = await memory.listSkillsPage(memoryPersistenceNamespace(storage), {
      limit: Math.min(MEMORY_SKILL_PAGE_SIZE, remaining),
      ...tenant,
      ...(cursor ? { cursor } : {})
    });
    skills.push(...page.skills);
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
    } else if (seenCursors.has(nextCursor.name)) {
      throw new Error("memory skill pagination cursor did not advance");
    } else {
      seenCursors.add(nextCursor.name);
      cursor = nextCursor;
    }
  } while (cursor);
  return skills;
}

export async function getMemorySkill(
  _appRoot: string,
  name: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemorySkillRecord> {
  validateSkillName(name);
  const persistenceService = requireMemorySkillPersistence(persistence);
  try {
    const record = await requireDedicatedMemoryPersistence(persistenceService)
      .getSkill(memoryPersistenceNamespace(storage), name, tenant);
    if (record) return record;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read memory skill");
    throw error;
  }
  throw new MemoryError("memory skill not found", 404);
}
