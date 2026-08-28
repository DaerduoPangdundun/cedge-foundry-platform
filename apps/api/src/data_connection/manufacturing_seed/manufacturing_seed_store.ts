import { join } from "node:path";
import type { ManufacturingSourceDefinition } from "./manufacturing_seed_definitions.js";
import { readManufacturingSeedJson } from "./manufacturing_seed_json.js";

export type JsonRecord = Record<string, unknown>;

export interface SourceSnapshotContext {
  definition: ManufacturingSourceDefinition;
  sourceName: string;
  generatedAt: string;
  sampledAt: string;
  rows: JsonRecord[];
  filePath: string;
  fileExists: boolean;
}

export function manufacturingSeedRoot(appRoot: string): string {
  return join(appRoot, "..", "foundry_seed", "manufacturing_demo");
}

function recordId(table: string, record: JsonRecord, index: number): string {
  const candidates = [
    "id",
    "orderId",
    "lineId",
    "customerId",
    "supplierId",
    "materialId",
    "productionOrderId",
    "operationId",
    "machineId",
    "workCenterId",
    "plantId",
    "shiftId",
    "lotId",
    "reservationId",
    "transferId",
    "qualityLotId",
    "inspectionId",
    "workOrderId",
    "eventId",
    "sampleId",
    "poId",
    "asnId"
  ];
  for (const key of candidates) {
    if (record[key] !== undefined && record[key] !== null && String(record[key]).trim()) return String(record[key]);
  }
  return `${table}-${index + 1}`;
}

export function readManufacturingSeedSourceRows(
  root: string,
  definition: ManufacturingSourceDefinition
): SourceSnapshotContext {
  const filePath = join(root, definition.fileName);
  const loaded = readManufacturingSeedJson(root, definition.fileName);
  const fileExists = loaded !== undefined;
  const payload = loaded?.payload ?? {};
  const rows: JsonRecord[] = [];
  for (const table of definition.tables) {
    const records = Array.isArray(payload[table]) ? payload[table] as JsonRecord[] : [];
    records.forEach((record, index) => {
      rows.push({
        __table: table,
        __id: recordId(table, record, index),
        ...record
      });
    });
  }
  const sampledAt = typeof payload.generatedAt === "string"
    ? payload.generatedAt
    : loaded
      ? loaded.modifiedAt.toISOString()
      : new Date().toISOString();
  return {
    definition,
    sourceName: definition.name,
    generatedAt: new Date().toISOString(),
    sampledAt,
    rows,
    filePath,
    fileExists
  };
}

export function manufacturingSeedFileExists(root: string, definition: ManufacturingSourceDefinition): boolean {
  return readManufacturingSeedJson(root, definition.fileName) !== undefined;
}
