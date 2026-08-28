import type { PlatformObjectRecord } from "#shared/objects";
import {
  materializePlatformObjectRecords,
  type PlatformObjectProviderInput
} from "../../platform/objects/platform_object_provider.js";
import {
  alternateSupplierLinkId,
  compositeId,
  downtimeEventId,
  machineHealthId,
  routeOperationId,
  stringValue,
  supplierRiskId
} from "./manufacturing_seed_object_model.js";
import {
  eamDowntimeEventProvider,
  eamMachineHealthProvider,
  eamMaintenanceWorkOrderProvider,
  erpCustomerProvider,
  erpMaterialProvider,
  erpPurchaseOrderProvider,
  erpSalesOrderLineProvider,
  erpSalesOrderProvider,
  erpSupplierProvider,
  eventScenarioProvider,
  iotSensorSampleProvider,
  mesMachineProvider,
  mesPlantProvider,
  mesProductionOperationProvider,
  mesProductionOrderProvider,
  mesRouteOperationProvider,
  mesRouteProvider,
  mesShiftProvider,
  mesWorkCenterProvider,
  qmsInspectionProvider,
  qmsQualityLotProvider,
  supplierAlternateProvider,
  supplierAsnProvider,
  supplierRiskProvider,
  wmsInventoryLotProvider,
  wmsReservationProvider,
  wmsTransferOptionProvider
} from "./manufacturing_seed_object_providers.js";
import {
  manufacturingSeedRows,
  readManufacturingSeedDataset,
  type JsonRecord,
  type ManufacturingSeedDataset
} from "./manufacturing_seed_object_store.js";

export function buildManufacturingSeedObjectRecords(appRoot: string): PlatformObjectRecord[] {
  const dataset = readManufacturingSeedDataset(appRoot);
  return materializePlatformObjectRecords({
    generatedAt: dataset.generatedAt,
    sourceSystem: "manufacturing-demo",
    providers: manufacturingSeedObjectProviderInputs(dataset)
  });
}

export function manufacturingSeedObjectProviderInputs(
  dataset: ManufacturingSeedDataset
): Array<PlatformObjectProviderInput<JsonRecord>> {
  return [
    { provider: erpCustomerProvider, rows: manufacturingSeedRows(dataset.erp, "customers") },
    { provider: erpSupplierProvider, rows: manufacturingSeedRows(dataset.erp, "suppliers") },
    { provider: erpMaterialProvider, rows: manufacturingSeedRows(dataset.erp, "materials") },
    { provider: erpSalesOrderProvider, rows: manufacturingSeedRows(dataset.erp, "salesOrders") },
    { provider: erpSalesOrderLineProvider, rows: manufacturingSeedRows(dataset.erp, "salesOrderLines") },
    { provider: erpPurchaseOrderProvider, rows: manufacturingSeedRows(dataset.erp, "purchaseOrders") },
    { provider: mesPlantProvider, rows: manufacturingSeedRows(dataset.mes, "plants") },
    { provider: mesWorkCenterProvider, rows: manufacturingSeedRows(dataset.mes, "workCenters") },
    { provider: mesMachineProvider, rows: manufacturingSeedRows(dataset.mes, "machines") },
    { provider: mesShiftProvider, rows: manufacturingSeedRows(dataset.mes, "shifts") },
    { provider: mesRouteProvider, rows: manufacturingSeedRows(dataset.mes, "routes") },
    {
      provider: mesRouteOperationProvider,
      rows: withSyntheticId(
        manufacturingSeedRows(dataset.mes, "routeOperations"),
        "routeOperationId",
        routeOperationId
      )
    },
    {
      provider: mesProductionOrderProvider,
      rows: withProductionOrderObjectIds(manufacturingSeedRows(dataset.mes, "productionOrders"))
    },
    { provider: mesProductionOperationProvider, rows: manufacturingSeedRows(dataset.mes, "productionOperations") },
    { provider: wmsInventoryLotProvider, rows: manufacturingSeedRows(dataset.wms, "inventoryLots") },
    { provider: wmsReservationProvider, rows: manufacturingSeedRows(dataset.wms, "reservations") },
    { provider: wmsTransferOptionProvider, rows: manufacturingSeedRows(dataset.wms, "transferOptions") },
    { provider: qmsQualityLotProvider, rows: manufacturingSeedRows(dataset.qms, "qualityLots") },
    { provider: qmsInspectionProvider, rows: manufacturingSeedRows(dataset.qms, "inspections") },
    {
      provider: eamMachineHealthProvider,
      rows: withSyntheticId(manufacturingSeedRows(dataset.eam, "machineHealth"), "machineHealthId", machineHealthId)
    },
    { provider: eamMaintenanceWorkOrderProvider, rows: manufacturingSeedRows(dataset.eam, "maintenanceWorkOrders") },
    {
      provider: eamDowntimeEventProvider,
      rows: withSyntheticId(manufacturingSeedRows(dataset.eam, "downtimeEvents"), "downtimeEventId", downtimeEventId)
    },
    { provider: iotSensorSampleProvider, rows: manufacturingSeedRows(dataset.iot, "sensorSamples") },
    {
      provider: supplierRiskProvider,
      rows: withSyntheticId(
        manufacturingSeedRows(dataset.supplierPortal, "supplierRisks"),
        "supplierRiskId",
        supplierRiskId
      )
    },
    { provider: supplierAsnProvider, rows: manufacturingSeedRows(dataset.supplierPortal, "asns") },
    {
      provider: supplierAlternateProvider,
      rows: withSyntheticId(
        manufacturingSeedRows(dataset.supplierPortal, "alternateSuppliers"),
        "alternateSupplierLinkId",
        alternateSupplierLinkId
      )
    },
    { provider: eventScenarioProvider, rows: manufacturingSeedRows(dataset.scenarioEvents, "scenarioEvents") }
  ];
}

function withSyntheticId(
  sourceRows: JsonRecord[],
  idField: string,
  createId: (row: JsonRecord, index: number) => string
): JsonRecord[] {
  return sourceRows.map((row, index) => ({
    ...row,
    [idField]: createId(row, index)
  }));
}

function withProductionOrderObjectIds(sourceRows: JsonRecord[]): JsonRecord[] {
  const counts = new Map<string, number>();
  for (const row of sourceRows) {
    const productionOrderId = stringValue(row.productionOrderId);
    if (productionOrderId) counts.set(productionOrderId, (counts.get(productionOrderId) ?? 0) + 1);
  }
  return sourceRows.map((row) => {
    const productionOrderId = stringValue(row.productionOrderId);
    return {
      ...row,
      productionOrderObjectId: counts.get(productionOrderId) && counts.get(productionOrderId)! > 1
        ? compositeId(row.productionOrderId, row.salesOrderLineId)
        : productionOrderId
    };
  });
}
