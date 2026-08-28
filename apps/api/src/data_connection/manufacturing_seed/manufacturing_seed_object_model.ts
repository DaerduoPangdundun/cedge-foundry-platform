import { dataConnectionSourceInstanceId } from "../sync/lineage.js";
import {
  platformObjectRecordId,
  type PlatformObjectProviderDefinition,
  type PlatformObjectProviderLinkContext,
  type PlatformObjectProviderLinkResolver
} from "../../platform/objects/platform_object_provider.js";
import type { JsonRecord } from "./manufacturing_seed_object_store.js";

export interface ManufacturingObjectProviderOptions {
  id: string;
  objectTypeId: string;
  dataSourceId: string;
  dataConnectionSourceId: string;
  syncId: string;
  primaryKey: string;
  displayField: string;
  fallbackIdPrefix: string;
  displayName?: (row: JsonRecord, index: number) => string | undefined;
  objectId?: (row: JsonRecord, index: number) => string;
  links?: PlatformObjectProviderLinkResolver<JsonRecord>[];
}

export const MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE = "ManufacturingSalesOrderLine";
export const MANUFACTURING_SEED_OBJECT_PROVIDER_VERSION = "manufacturing-seed-object-provider-v1";

export const MANUFACTURING_SEED_DATA_SOURCES = {
  erp: "manufacturing-erp-seed",
  mes: "manufacturing-mes-seed",
  wms: "manufacturing-wms-seed",
  qms: "manufacturing-qms-seed",
  eam: "manufacturing-eam-seed",
  iot: "manufacturing-iot-seed",
  supplier: "manufacturing-supplier-seed",
  event: "manufacturing-event-seed"
};

export const MANUFACTURING_SEED_DATA_CONNECTION_SOURCES = {
  erp: "source-manufacturing-erp-seed",
  mes: "source-manufacturing-mes-seed",
  wms: "source-manufacturing-wms-seed",
  qms: "source-manufacturing-qms-seed",
  eam: "source-manufacturing-eam-seed",
  iot: "source-manufacturing-iot-seed",
  supplier: "source-manufacturing-supplier-seed",
  event: "source-manufacturing-event-seed"
};

export const MANUFACTURING_SEED_SYNCS = {
  erp: "sync-manufacturing-erp-seed",
  mes: "sync-manufacturing-mes-seed",
  wms: "sync-manufacturing-wms-seed",
  qms: "sync-manufacturing-qms-seed",
  eam: "sync-manufacturing-eam-seed",
  iot: "sync-manufacturing-iot-seed",
  supplier: "sync-manufacturing-supplier-seed",
  event: "sync-manufacturing-event-seed"
};

export function manufacturingSeedObjectProvider(
  options: ManufacturingObjectProviderOptions
): PlatformObjectProviderDefinition<JsonRecord> {
  return {
    id: options.id,
    objectTypeId: options.objectTypeId,
    dataSourceId: options.dataSourceId,
    mode: "dataset",
    primaryKey: options.primaryKey,
    displayField: options.displayField,
    fallbackIdPrefix: options.fallbackIdPrefix,
    lineage: {
      dataConnectionSourceId: options.dataConnectionSourceId,
      sourceInstanceId: dataConnectionSourceInstanceId(options.dataConnectionSourceId),
      syncIds: [options.syncId],
      providerVersion: MANUFACTURING_SEED_OBJECT_PROVIDER_VERSION
    },
    sourceRecordId: (row, index) => platformObjectRecordId(row[options.primaryKey], `${options.fallbackIdPrefix}-${index + 1}`),
    ...(options.displayName ? { displayName: options.displayName } : {}),
    ...(options.objectId ? { objectId: options.objectId } : {}),
    ...(options.links ? { links: options.links } : {})
  };
}

export function stringValue(value: unknown): string {
  return String(value ?? "").trim();
}

export function objectIdFromField(row: JsonRecord, field: string, fallback: string): string {
  return platformObjectRecordId(row[field], fallback);
}

function target(value: string | undefined): string[] {
  return value ? [value] : [];
}

export function linkByField(
  linkTypeId: string,
  targetObjectTypeId: string,
  targetField: string,
  sourceField = targetField
): PlatformObjectProviderLinkResolver<JsonRecord> {
  return {
    linkTypeId,
    resolve: (row, context) => target(context.recordIdByField(targetObjectTypeId, targetField, row[sourceField]))
  };
}

export function linkByScenarioTarget(
  linkTypeId: string,
  sourceObjectType: string,
  targetObjectTypeId: string
): PlatformObjectProviderLinkResolver<JsonRecord> {
  return {
    linkTypeId,
    resolve: (row, context) => {
      if (row.objectType !== sourceObjectType) return [];
      return target(context.recordIdByField(targetObjectTypeId, objectPrimaryKey(targetObjectTypeId), row.objectId));
    }
  };
}

function objectPrimaryKey(objectTypeId: string): string {
  const keys: Record<string, string> = {
    ManufacturingSalesOrderLine: "lineId",
    ManufacturingPurchaseOrder: "poId",
    ManufacturingMachine: "machineId",
    ManufacturingQualityLot: "qualityLotId"
  };
  return keys[objectTypeId] ?? "id";
}

export function display(...values: unknown[]): string | undefined {
  const text = values.map(stringValue).filter(Boolean).join(" ");
  return text || undefined;
}

export function compositeId(...values: unknown[]): string {
  return values.map((value) => stringValue(value) || "unknown").join(":");
}

export function routeOperationId(row: JsonRecord): string {
  return compositeId(row.routeId, row.operationSeq);
}

export function supplierRiskId(row: JsonRecord): string {
  return compositeId(row.supplierId, row.materialId);
}

export function alternateSupplierLinkId(row: JsonRecord): string {
  return compositeId(row.materialId, row.primarySupplierId, row.alternateSupplierId);
}

export function productionOrderObjectId(row: JsonRecord): string {
  return stringValue(row.productionOrderObjectId) || stringValue(row.productionOrderId) || "unknown";
}

export function machineHealthId(row: JsonRecord): string {
  return `machine-health:${stringValue(row.machineId) || "unknown"}`;
}

export function downtimeEventId(row: JsonRecord): string {
  return `downtime:${stringValue(row.eventId) || "unknown"}`;
}

export function scenarioEventId(row: JsonRecord): string {
  return `scenario-event:${stringValue(row.eventId) || "unknown"}`;
}

export function linkByProductionOrder(linkTypeId: string): PlatformObjectProviderLinkResolver<JsonRecord> {
  return {
    linkTypeId,
    resolve: (row, context) => {
      const productionOrderId = stringValue(row.productionOrderId);
      if (!productionOrderId) return [];
      const candidates = (context.recordsByObjectType.get("ManufacturingProductionOrder") ?? [])
        .filter((record) => record.properties.productionOrderId === productionOrderId);
      const plantId = relatedPlantId(row, context);
      const plantMatched = plantId
        ? candidates.filter((record) => record.properties.plantId === plantId)
        : [];
      return (plantMatched.length ? plantMatched : candidates).map((record) => record.objectId);
    }
  };
}

function relatedPlantId(row: JsonRecord, context: PlatformObjectProviderLinkContext): string {
  const direct = stringValue(row.plantId);
  if (direct) return direct;
  const machineId = stringValue(row.machineId);
  const machine = machineId
    ? (context.recordsByObjectType.get("ManufacturingMachine") ?? [])
        .find((record) => record.properties.machineId === machineId)
    : undefined;
  const machinePlantId = stringValue(machine?.properties.plantId);
  if (machinePlantId) return machinePlantId;
  const workCenterId = stringValue(row.workCenterId);
  const workCenter = workCenterId
    ? (context.recordsByObjectType.get("ManufacturingWorkCenter") ?? [])
        .find((record) => record.properties.workCenterId === workCenterId)
    : undefined;
  return stringValue(workCenter?.properties.plantId);
}
