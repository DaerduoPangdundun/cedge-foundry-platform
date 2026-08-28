import { join } from "node:path";
import {
  readManufacturingSeedJson,
  type LoadedManufacturingSeedJson
} from "./manufacturing_seed_json.js";

export type JsonRecord = Record<string, unknown>;

export interface ManufacturingSeedDataset {
  generatedAt: string;
  erp: JsonRecord;
  mes: JsonRecord;
  wms: JsonRecord;
  qms: JsonRecord;
  eam: JsonRecord;
  iot: JsonRecord;
  supplierPortal: JsonRecord;
  scenarioEvents: JsonRecord;
}

export function manufacturingSeedObjectRoot(appRoot: string): string {
  return join(appRoot, "..", "foundry_seed", "manufacturing_demo");
}

function seedFile(root: string, fileName: string): JsonRecord {
  return readManufacturingSeedJson(root, fileName)?.payload ?? {};
}

function generatedAt(
  manifest: JsonRecord,
  payloads: JsonRecord[],
  loadedManifest: LoadedManufacturingSeedJson | undefined
): string {
  if (typeof manifest.generatedAt === "string") return manifest.generatedAt;
  for (const payload of payloads) {
    if (typeof payload.generatedAt === "string") return payload.generatedAt;
  }
  return loadedManifest?.modifiedAt.toISOString() ?? new Date().toISOString();
}

export function readManufacturingSeedDataset(appRoot: string): ManufacturingSeedDataset {
  const root = manufacturingSeedObjectRoot(appRoot);
  const loadedManifest = readManufacturingSeedJson(root, "manifest.json");
  const manifest = loadedManifest?.payload ?? {};
  const erp = seedFile(root, "erp.json");
  const mes = seedFile(root, "mes.json");
  const wms = seedFile(root, "wms.json");
  const qms = seedFile(root, "qms.json");
  const eam = seedFile(root, "eam.json");
  const iot = seedFile(root, "iot.json");
  const supplierPortal = seedFile(root, "supplier_portal.json");
  const scenarioEvents = seedFile(root, "scenario_events.json");
  return {
    generatedAt: generatedAt(manifest, [erp, mes, wms, qms, eam, iot, supplierPortal, scenarioEvents], loadedManifest),
    erp,
    mes,
    wms,
    qms,
    eam,
    iot,
    supplierPortal,
    scenarioEvents
  };
}

export function manufacturingSeedRows(payload: JsonRecord, table: string): JsonRecord[] {
  const value = payload[table];
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
