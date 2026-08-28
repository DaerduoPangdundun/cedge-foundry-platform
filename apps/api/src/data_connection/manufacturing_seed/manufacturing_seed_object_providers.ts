import type { PlatformObjectProviderDefinition } from "../../platform/objects/platform_object_provider.js";
import {
  MANUFACTURING_SEED_DATA_CONNECTION_SOURCES as DATA_CONNECTION_SOURCES,
  MANUFACTURING_SEED_DATA_SOURCES as DATA_SOURCES,
  MANUFACTURING_SEED_SYNCS as SYNCS,
  display,
  downtimeEventId,
  linkByField,
  linkByProductionOrder,
  linkByScenarioTarget,
  machineHealthId,
  manufacturingSeedObjectProvider as provider,
  objectIdFromField,
  productionOrderObjectId,
  scenarioEventId
} from "./manufacturing_seed_object_model.js";
import type { JsonRecord } from "./manufacturing_seed_object_store.js";

export const erpCustomerProvider = provider({
  id: "manufacturing.seed.customers",
  objectTypeId: "ManufacturingCustomer",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "customerId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-customer"
});

export const erpSupplierProvider = provider({
  id: "manufacturing.seed.suppliers",
  objectTypeId: "ManufacturingSupplier",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "supplierId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-supplier"
});

export const erpMaterialProvider = provider({
  id: "manufacturing.seed.materials",
  objectTypeId: "ManufacturingMaterial",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "materialId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-material",
  displayName: (row) => display(row.materialId, row.name)
});

export const erpSalesOrderProvider = provider({
  id: "manufacturing.seed.sales-orders",
  objectTypeId: "ManufacturingSalesOrder",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "orderId",
  displayField: "orderId",
  fallbackIdPrefix: "manufacturing-sales-order",
  links: [
    linkByField("manufacturing-sales-order-customer", "ManufacturingCustomer", "customerId")
  ]
});

export const erpSalesOrderLineProvider = provider({
  id: "manufacturing.seed.sales-order-lines",
  objectTypeId: "ManufacturingSalesOrderLine",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "lineId",
  displayField: "lineId",
  fallbackIdPrefix: "manufacturing-sales-order-line",
  displayName: (row) => display(row.lineId, row.materialId, row.status),
  links: [
    linkByField("manufacturing-sales-order-line-order", "ManufacturingSalesOrder", "orderId"),
    linkByField("manufacturing-sales-order-line-customer", "ManufacturingCustomer", "customerId"),
    linkByField("manufacturing-sales-order-line-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-sales-order-line-plant", "ManufacturingPlant", "plantId")
  ]
});

export const erpPurchaseOrderProvider = provider({
  id: "manufacturing.seed.purchase-orders",
  objectTypeId: "ManufacturingPurchaseOrder",
  dataSourceId: DATA_SOURCES.erp,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.erp,
  syncId: SYNCS.erp,
  primaryKey: "poId",
  displayField: "poId",
  fallbackIdPrefix: "manufacturing-purchase-order",
  displayName: (row) => display(row.poId, row.materialId, row.status),
  links: [
    linkByField("manufacturing-purchase-order-supplier", "ManufacturingSupplier", "supplierId"),
    linkByField("manufacturing-purchase-order-material", "ManufacturingMaterial", "materialId")
  ]
});

export const mesPlantProvider = provider({
  id: "manufacturing.seed.plants",
  objectTypeId: "ManufacturingPlant",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "plantId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-plant"
});

export const mesWorkCenterProvider = provider({
  id: "manufacturing.seed.work-centers",
  objectTypeId: "ManufacturingWorkCenter",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "workCenterId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-work-center",
  links: [
    linkByField("manufacturing-work-center-plant", "ManufacturingPlant", "plantId")
  ]
});

export const mesMachineProvider = provider({
  id: "manufacturing.seed.machines",
  objectTypeId: "ManufacturingMachine",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "machineId",
  displayField: "name",
  fallbackIdPrefix: "manufacturing-machine",
  links: [
    linkByField("manufacturing-machine-work-center", "ManufacturingWorkCenter", "workCenterId"),
    linkByField("manufacturing-machine-plant", "ManufacturingPlant", "plantId")
  ]
});

export const mesShiftProvider = provider({
  id: "manufacturing.seed.shifts",
  objectTypeId: "ManufacturingShift",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "shiftId",
  displayField: "shiftId",
  fallbackIdPrefix: "manufacturing-shift",
  links: [
    linkByField("manufacturing-shift-plant", "ManufacturingPlant", "plantId")
  ]
});

export const mesRouteProvider = provider({
  id: "manufacturing.seed.routes",
  objectTypeId: "ManufacturingRoute",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "routeId",
  displayField: "routeId",
  fallbackIdPrefix: "manufacturing-route",
  links: [
    linkByField("manufacturing-route-material", "ManufacturingMaterial", "materialId")
  ]
});

export const mesRouteOperationProvider = provider({
  id: "manufacturing.seed.route-operations",
  objectTypeId: "ManufacturingRouteOperation",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "routeOperationId",
  displayField: "operationName",
  fallbackIdPrefix: "manufacturing-route-operation",
  objectId: (row, index) => objectIdFromField(row, "routeOperationId", `route-operation-${index + 1}`),
  displayName: (row) => display(row.routeId, row.operationSeq, row.operationName),
  links: [
    linkByField("manufacturing-route-operation-route", "ManufacturingRoute", "routeId")
  ]
});

export const mesProductionOrderProvider = provider({
  id: "manufacturing.seed.production-orders",
  objectTypeId: "ManufacturingProductionOrder",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "productionOrderObjectId",
  displayField: "productionOrderId",
  fallbackIdPrefix: "manufacturing-production-order",
  objectId: (row) => productionOrderObjectId(row),
  displayName: (row) => display(row.productionOrderId, row.materialId, row.status),
  links: [
    linkByField("manufacturing-production-order-sales-order-line", "ManufacturingSalesOrderLine", "lineId", "salesOrderLineId"),
    linkByField("manufacturing-production-order-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-production-order-plant", "ManufacturingPlant", "plantId"),
    linkByField("manufacturing-production-order-route", "ManufacturingRoute", "routeId")
  ]
});

export const mesProductionOperationProvider = provider({
  id: "manufacturing.seed.production-operations",
  objectTypeId: "ManufacturingProductionOperation",
  dataSourceId: DATA_SOURCES.mes,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.mes,
  syncId: SYNCS.mes,
  primaryKey: "operationId",
  displayField: "operationName",
  fallbackIdPrefix: "manufacturing-production-operation",
  displayName: (row) => display(row.operationId, row.operationName, row.status),
  links: [
    linkByProductionOrder("manufacturing-production-operation-production-order"),
    linkByField("manufacturing-production-operation-work-center", "ManufacturingWorkCenter", "workCenterId"),
    linkByField("manufacturing-production-operation-machine", "ManufacturingMachine", "machineId")
  ]
});

export const wmsInventoryLotProvider = provider({
  id: "manufacturing.seed.inventory-lots",
  objectTypeId: "ManufacturingInventoryLot",
  dataSourceId: DATA_SOURCES.wms,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.wms,
  syncId: SYNCS.wms,
  primaryKey: "lotId",
  displayField: "lotId",
  fallbackIdPrefix: "manufacturing-inventory-lot",
  displayName: (row) => display(row.lotId, row.materialId, row.qualityStatus),
  links: [
    linkByField("manufacturing-inventory-lot-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-inventory-lot-plant", "ManufacturingPlant", "plantId")
  ]
});

export const wmsReservationProvider = provider({
  id: "manufacturing.seed.reservations",
  objectTypeId: "ManufacturingReservation",
  dataSourceId: DATA_SOURCES.wms,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.wms,
  syncId: SYNCS.wms,
  primaryKey: "reservationId",
  displayField: "reservationId",
  fallbackIdPrefix: "manufacturing-reservation",
  links: [
    linkByField("manufacturing-reservation-sales-order-line", "ManufacturingSalesOrderLine", "lineId", "salesOrderLineId"),
    linkByField("manufacturing-reservation-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-reservation-plant", "ManufacturingPlant", "plantId")
  ]
});

export const wmsTransferOptionProvider = provider({
  id: "manufacturing.seed.transfer-options",
  objectTypeId: "ManufacturingTransferOption",
  dataSourceId: DATA_SOURCES.wms,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.wms,
  syncId: SYNCS.wms,
  primaryKey: "transferId",
  displayField: "transferId",
  fallbackIdPrefix: "manufacturing-transfer-option",
  links: [
    linkByField("manufacturing-transfer-option-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-transfer-option-from-plant", "ManufacturingPlant", "plantId", "fromPlantId"),
    linkByField("manufacturing-transfer-option-to-plant", "ManufacturingPlant", "plantId", "toPlantId")
  ]
});

export const qmsQualityLotProvider = provider({
  id: "manufacturing.seed.quality-lots",
  objectTypeId: "ManufacturingQualityLot",
  dataSourceId: DATA_SOURCES.qms,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.qms,
  syncId: SYNCS.qms,
  primaryKey: "qualityLotId",
  displayField: "qualityLotId",
  fallbackIdPrefix: "manufacturing-quality-lot",
  displayName: (row) => display(row.qualityLotId, row.disposition, row.defectCode),
  links: [
    linkByProductionOrder("manufacturing-quality-lot-production-order"),
    linkByField("manufacturing-quality-lot-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-quality-lot-plant", "ManufacturingPlant", "plantId")
  ]
});

export const qmsInspectionProvider = provider({
  id: "manufacturing.seed.inspections",
  objectTypeId: "ManufacturingInspection",
  dataSourceId: DATA_SOURCES.qms,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.qms,
  syncId: SYNCS.qms,
  primaryKey: "inspectionId",
  displayField: "inspectionId",
  fallbackIdPrefix: "manufacturing-inspection",
  links: [
    linkByField("manufacturing-inspection-quality-lot", "ManufacturingQualityLot", "qualityLotId")
  ]
});

export const eamMachineHealthProvider = provider({
  id: "manufacturing.seed.machine-health",
  objectTypeId: "ManufacturingMachineHealth",
  dataSourceId: DATA_SOURCES.eam,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.eam,
  syncId: SYNCS.eam,
  primaryKey: "machineHealthId",
  displayField: "machineId",
  fallbackIdPrefix: "manufacturing-machine-health",
  objectId: (row) => machineHealthId(row),
  displayName: (row) => display(row.machineId, row.status, row.healthScore),
  links: [
    linkByField("manufacturing-machine-health-machine", "ManufacturingMachine", "machineId"),
    linkByField("manufacturing-machine-health-plant", "ManufacturingPlant", "plantId")
  ]
});

export const eamMaintenanceWorkOrderProvider = provider({
  id: "manufacturing.seed.maintenance-work-orders",
  objectTypeId: "ManufacturingMaintenanceWorkOrder",
  dataSourceId: DATA_SOURCES.eam,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.eam,
  syncId: SYNCS.eam,
  primaryKey: "workOrderId",
  displayField: "workOrderId",
  fallbackIdPrefix: "manufacturing-maintenance-work-order",
  links: [
    linkByField("manufacturing-maintenance-work-order-machine", "ManufacturingMachine", "machineId"),
    linkByField("manufacturing-maintenance-work-order-plant", "ManufacturingPlant", "plantId")
  ]
});

export const eamDowntimeEventProvider = provider({
  id: "manufacturing.seed.downtime-events",
  objectTypeId: "ManufacturingDowntimeEvent",
  dataSourceId: DATA_SOURCES.eam,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.eam,
  syncId: SYNCS.eam,
  primaryKey: "downtimeEventId",
  displayField: "eventId",
  fallbackIdPrefix: "manufacturing-downtime-event",
  objectId: (row) => downtimeEventId(row),
  links: [
    linkByField("manufacturing-downtime-event-machine", "ManufacturingMachine", "machineId"),
    linkByField("manufacturing-downtime-event-plant", "ManufacturingPlant", "plantId"),
    linkByProductionOrder("manufacturing-downtime-event-production-order")
  ]
});

export const iotSensorSampleProvider = provider({
  id: "manufacturing.seed.sensor-samples",
  objectTypeId: "ManufacturingSensorSample",
  dataSourceId: DATA_SOURCES.iot,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.iot,
  syncId: SYNCS.iot,
  primaryKey: "sampleId",
  displayField: "sampleId",
  fallbackIdPrefix: "manufacturing-sensor-sample",
  links: [
    linkByField("manufacturing-sensor-sample-machine", "ManufacturingMachine", "machineId"),
    linkByField("manufacturing-sensor-sample-plant", "ManufacturingPlant", "plantId")
  ]
});

export const supplierRiskProvider = provider({
  id: "manufacturing.seed.supplier-risks",
  objectTypeId: "ManufacturingSupplierRisk",
  dataSourceId: DATA_SOURCES.supplier,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.supplier,
  syncId: SYNCS.supplier,
  primaryKey: "supplierRiskId",
  displayField: "supplierId",
  fallbackIdPrefix: "manufacturing-supplier-risk",
  objectId: (row, index) => objectIdFromField(row, "supplierRiskId", `supplier-risk-${index + 1}`),
  displayName: (row) => display(row.supplierId, row.materialId, row.rating),
  links: [
    linkByField("manufacturing-supplier-risk-supplier", "ManufacturingSupplier", "supplierId"),
    linkByField("manufacturing-supplier-risk-material", "ManufacturingMaterial", "materialId")
  ]
});

export const supplierAsnProvider = provider({
  id: "manufacturing.seed.asns",
  objectTypeId: "ManufacturingAsn",
  dataSourceId: DATA_SOURCES.supplier,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.supplier,
  syncId: SYNCS.supplier,
  primaryKey: "asnId",
  displayField: "asnId",
  fallbackIdPrefix: "manufacturing-asn",
  links: [
    linkByField("manufacturing-asn-purchase-order", "ManufacturingPurchaseOrder", "poId"),
    linkByField("manufacturing-asn-supplier", "ManufacturingSupplier", "supplierId"),
    linkByField("manufacturing-asn-material", "ManufacturingMaterial", "materialId")
  ]
});

export const supplierAlternateProvider = provider({
  id: "manufacturing.seed.alternate-suppliers",
  objectTypeId: "ManufacturingAlternateSupplier",
  dataSourceId: DATA_SOURCES.supplier,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.supplier,
  syncId: SYNCS.supplier,
  primaryKey: "alternateSupplierLinkId",
  displayField: "alternateSupplierId",
  fallbackIdPrefix: "manufacturing-alternate-supplier",
  objectId: (row, index) => objectIdFromField(row, "alternateSupplierLinkId", `alternate-supplier-${index + 1}`),
  displayName: (row) => display(row.materialId, row.alternateSupplierId),
  links: [
    linkByField("manufacturing-alternate-supplier-material", "ManufacturingMaterial", "materialId"),
    linkByField("manufacturing-alternate-supplier-primary-supplier", "ManufacturingSupplier", "supplierId", "primarySupplierId"),
    linkByField("manufacturing-alternate-supplier-alternate-supplier", "ManufacturingSupplier", "supplierId", "alternateSupplierId")
  ]
});

export const eventScenarioProvider = provider({
  id: "manufacturing.seed.scenario-events",
  objectTypeId: "ManufacturingScenarioEvent",
  dataSourceId: DATA_SOURCES.event,
  dataConnectionSourceId: DATA_CONNECTION_SOURCES.event,
  syncId: SYNCS.event,
  primaryKey: "eventId",
  displayField: "summary",
  fallbackIdPrefix: "manufacturing-scenario-event",
  objectId: (row) => scenarioEventId(row),
  displayName: (row) => display(row.eventId, row.eventType, row.severity),
  links: [
    linkByScenarioTarget("manufacturing-scenario-event-sales-order-line", "SalesOrderLine", "ManufacturingSalesOrderLine"),
    linkByScenarioTarget("manufacturing-scenario-event-purchase-order", "PurchaseOrder", "ManufacturingPurchaseOrder"),
    linkByScenarioTarget("manufacturing-scenario-event-machine", "Machine", "ManufacturingMachine"),
    linkByScenarioTarget("manufacturing-scenario-event-quality-lot", "QualityLot", "ManufacturingQualityLot")
  ]
});

export const MANUFACTURING_SEED_OBJECT_PROVIDERS: Array<PlatformObjectProviderDefinition<JsonRecord>> = [
  erpCustomerProvider,
  erpSupplierProvider,
  erpMaterialProvider,
  erpSalesOrderProvider,
  erpSalesOrderLineProvider,
  erpPurchaseOrderProvider,
  mesPlantProvider,
  mesWorkCenterProvider,
  mesMachineProvider,
  mesShiftProvider,
  mesRouteProvider,
  mesRouteOperationProvider,
  mesProductionOrderProvider,
  mesProductionOperationProvider,
  wmsInventoryLotProvider,
  wmsReservationProvider,
  wmsTransferOptionProvider,
  qmsQualityLotProvider,
  qmsInspectionProvider,
  eamMachineHealthProvider,
  eamMaintenanceWorkOrderProvider,
  eamDowntimeEventProvider,
  iotSensorSampleProvider,
  supplierRiskProvider,
  supplierAsnProvider,
  supplierAlternateProvider,
  eventScenarioProvider
];
