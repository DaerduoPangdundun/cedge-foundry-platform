import type {
  SqlStudioBuildRecord,
  SqlStudioColumn,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioTableReference,
  SqlStudioTableSnapshot,
  SqlStudioWorksheet
} from "#shared/sql-studio";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformModelResourceRegistryService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformLogicService,
  PlatformSqlStudioAccessOptions
} from "../../../core/runtime/platform_runtime_services.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { SqlStudioPersistedWorksheetDraft } from "../persistence/platform_sql_studio_persistence.js";

export class SqlStudioServiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly details: Record<string, unknown> = {},
    readonly publicMessage?: string
  ) {
    super(message);
  }
}

export interface SqlStudioProjectContext {
  id: string;
  name: string;
  path: string;
  owner: string;
}

export interface SqlStudioServiceState {
  savedWorksheets: SqlStudioWorksheet[];
  worksheetDrafts: SqlStudioPersistedWorksheetDraft[];
  savedResultTables: SqlStudioTable[];
  tableSnapshots: SqlStudioTableSnapshot[];
  tableReferences: Array<SqlStudioTableReference & { tableId: string }>;
  savedBuilds: SqlStudioBuildRecord[];
  historyItems: SqlStudioHistoryItem[];
}

export type SqlStudioRequestContext = PlatformSqlStudioAccessOptions;

export interface SqlStudioServiceOptions {
  dataConnection?: () => Pick<import("../../../data_connection/service_contract.js").DataConnectionService, "registry"> | undefined;
  resolveModelPrincipal?: import("../../../aip_control/aip_control.js").AipModelAccessContext["resolvePrincipal"];
  appRoot?: string;
  modelResources?: PlatformModelResourceRegistryService;
  projects?: PlatformProjectService;
  storage?: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  dataConnectionMirrorDataset?: DataConnectionMirrorDatasetPersistence;
  objects?: Pick<PlatformObjectService, "query">;
  ontology?: Pick<PlatformOntologyService, "registry">;
  logic?: () => PlatformLogicService | undefined;
  now?: () => number;
}

export function stringBodyValue(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SqlStudioServiceError(`${name} must be a non-empty string`, 400);
  }
  return value;
}

export function stringBodyValueAllowEmpty(value: unknown, name: string): string {
  if (typeof value !== "string") {
    throw new SqlStudioServiceError(`${name} must be a string`, 400);
  }
  return value;
}

export function numberBodyValue(value: unknown, name: string): number {
  const parsed = optionalNumberValue(value);
  if (parsed === undefined) {
    throw new SqlStudioServiceError(`${name} must be a number`, 400);
  }
  return parsed;
}

export function optionalStringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function optionalNumberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function normalizeSqlStudioRowLimit(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (value <= 100) return 100;
  if (value <= 1000) return 1000;
  return 10000;
}

export function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "worksheet";
}

export function sqlIdentifier(value: string): string {
  return slug(value).replace(/-/g, "_");
}

export function sqlStudioColumnType(value: unknown): SqlStudioColumn["type"] {
  if (typeof value === "number") return Number.isInteger(value) ? "long" : "double";
  if (typeof value === "string" && looksLikeTimestamp(value)) return "timestamp";
  if (Array.isArray(value)) return "array";
  if (value && typeof value === "object") return "map";
  return "string";
}

function looksLikeTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T/u.test(value) && !Number.isNaN(Date.parse(value));
}
