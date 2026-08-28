export const MANUFACTURING_DEMO_ONTOLOGY_DRAFT_TITLE = "Manufacturing Demo Ontology";

const DATA_SOURCES = {
  erp: "manufacturing-erp-seed",
  mes: "manufacturing-mes-seed",
  wms: "manufacturing-wms-seed",
  qms: "manufacturing-qms-seed",
  eam: "manufacturing-eam-seed",
  iot: "manufacturing-iot-seed",
  supplier: "manufacturing-supplier-seed",
  event: "manufacturing-event-seed"
};

function property(id, label, type = "string", required = false) {
  return { id, label, type, ...(required ? { required: true } : {}) };
}

function objectType(id, label, category, primaryKey, displayField, dataSources, properties, options = {}) {
  return {
    id,
    label,
    description: options.description ?? `${label} object type for the manufacturing demo.`,
    category,
    primaryKey,
    displayField,
    dataSources,
    properties,
    tools: [],
    ...(options.sampleCount !== undefined ? { sampleCount: options.sampleCount } : {}),
    ...(options.sampleIds ? { sampleIds: options.sampleIds } : {})
  };
}

function link(id, label, from, to, dataSources, cardinality = "many_to_one") {
  return {
    id,
    label,
    from,
    to,
    cardinality,
    description: `${label} relationship materialized from manufacturing demo seed data.`,
    dataSources,
    resolverTools: [],
    implemented: true
  };
}

function dataSource(id, label, file, system) {
  return {
    id,
    label,
    kind: "seed_file",
    status: "ready",
    description: `Synthetic ${system} seed records for the manufacturing demo.`,
    evidence: [`foundry_seed/manufacturing_demo/${file}`]
  };
}

export function manufacturingDemoOntologyBundle() {
  return {
    objectTypes: [
      objectType("ManufacturingCustomer", "Manufacturing Customer", "manufacturing.erp", "customerId", "name", [DATA_SOURCES.erp], [
        property("customerId", "Customer ID", "string", true),
        property("name", "Name", "string", true),
        property("segment", "Segment"),
        property("serviceLevel", "Service level")
      ], { sampleCount: 6 }),
      objectType("ManufacturingSupplier", "Manufacturing Supplier", "manufacturing.erp", "supplierId", "name", [DATA_SOURCES.erp], [
        property("supplierId", "Supplier ID", "string", true),
        property("name", "Name", "string", true),
        property("riskTier", "Risk tier"),
        property("region", "Region")
      ], { sampleCount: 6 }),
      objectType("ManufacturingMaterial", "Manufacturing Material", "manufacturing.erp", "materialId", "name", [DATA_SOURCES.erp], [
        property("materialId", "Material ID", "string", true),
        property("type", "Type"),
        property("name", "Name", "string", true),
        property("uom", "Unit of measure"),
        property("standardCost", "Standard cost", "number"),
        property("leadTimeDays", "Lead time days", "number"),
        property("abcClass", "ABC class")
      ], { sampleCount: 12, sampleIds: ["MAT-M104"] }),
      objectType("ManufacturingSalesOrder", "Manufacturing Sales Order", "manufacturing.erp", "orderId", "orderId", [DATA_SOURCES.erp], [
        property("orderId", "Order ID", "string", true),
        property("customerId", "Customer ID"),
        property("requestedAt", "Requested at", "datetime"),
        property("dueAt", "Due at", "datetime"),
        property("priority", "Priority"),
        property("status", "Status"),
        property("promiseConfidence", "Promise confidence", "number")
      ], { sampleCount: 200 }),
      objectType("ManufacturingSalesOrderLine", "Manufacturing Sales Order Line", "manufacturing.erp", "lineId", "lineId", [DATA_SOURCES.erp], [
        property("lineId", "Line ID", "string", true),
        property("orderId", "Order ID"),
        property("customerId", "Customer ID"),
        property("materialId", "Material ID"),
        property("quantity", "Quantity", "number"),
        property("dueAt", "Due at", "datetime"),
        property("priority", "Priority"),
        property("plantId", "Plant ID"),
        property("status", "Status"),
        property("revenueUsd", "Revenue USD", "number")
      ], { sampleCount: 268, sampleIds: ["SO-260523-0042-01"] }),
      objectType("ManufacturingPurchaseOrder", "Manufacturing Purchase Order", "manufacturing.erp", "poId", "poId", [DATA_SOURCES.erp], [
        property("poId", "Purchase order ID", "string", true),
        property("supplierId", "Supplier ID"),
        property("materialId", "Material ID"),
        property("quantity", "Quantity", "number"),
        property("promisedAt", "Promised at", "datetime"),
        property("etaAt", "ETA at", "datetime"),
        property("status", "Status"),
        property("delayRisk", "Delay risk", "number")
      ], { sampleCount: 120, sampleIds: ["PO-260523-0107"] }),
      objectType("ManufacturingPlant", "Manufacturing Plant", "manufacturing.mes", "plantId", "name", [DATA_SOURCES.mes], [
        property("plantId", "Plant ID", "string", true),
        property("name", "Name", "string", true),
        property("city", "City"),
        property("timezone", "Timezone")
      ], { sampleCount: 2 }),
      objectType("ManufacturingWorkCenter", "Manufacturing Work Center", "manufacturing.mes", "workCenterId", "name", [DATA_SOURCES.mes], [
        property("workCenterId", "Work center ID", "string", true),
        property("plantId", "Plant ID"),
        property("name", "Name", "string", true),
        property("capacityHoursPerShift", "Capacity hours per shift", "number")
      ], { sampleCount: 6 }),
      objectType("ManufacturingMachine", "Manufacturing Machine", "manufacturing.mes", "machineId", "name", [DATA_SOURCES.mes], [
        property("machineId", "Machine ID", "string", true),
        property("workCenterId", "Work center ID"),
        property("plantId", "Plant ID"),
        property("name", "Name", "string", true),
        property("machineType", "Machine type"),
        property("commissionedAt", "Commissioned at", "datetime"),
        property("status", "Status"),
        property("healthScore", "Health score", "number"),
        property("downtimeRisk", "Downtime risk", "number")
      ], { sampleCount: 24, sampleIds: ["MC-CNC-N1-02"] }),
      objectType("ManufacturingShift", "Manufacturing Shift", "manufacturing.mes", "shiftId", "shiftId", [DATA_SOURCES.mes], [
        property("shiftId", "Shift ID", "string", true),
        property("plantId", "Plant ID"),
        property("startsAt", "Starts at", "datetime"),
        property("endsAt", "Ends at", "datetime"),
        property("crew", "Crew")
      ], { sampleCount: 40 }),
      objectType("ManufacturingRoute", "Manufacturing Route", "manufacturing.mes", "routeId", "routeId", [DATA_SOURCES.mes], [
        property("routeId", "Route ID", "string", true),
        property("materialId", "Material ID"),
        property("revision", "Revision"),
        property("status", "Status")
      ], { sampleCount: 4 }),
      objectType("ManufacturingRouteOperation", "Manufacturing Route Operation", "manufacturing.mes", "routeOperationId", "operationName", [DATA_SOURCES.mes], [
        property("routeOperationId", "Route operation ID", "string", true),
        property("routeId", "Route ID"),
        property("operationSeq", "Operation sequence", "number"),
        property("operationName", "Operation name"),
        property("workCenterFamily", "Work center family"),
        property("setupMin", "Setup minutes", "number"),
        property("runMinPerUnit", "Run minutes per unit", "number")
      ], { sampleCount: 12 }),
      objectType("ManufacturingProductionOrder", "Manufacturing Production Order", "manufacturing.mes", "productionOrderObjectId", "productionOrderId", [DATA_SOURCES.mes], [
        property("productionOrderObjectId", "Production order object ID", "string", true),
        property("productionOrderId", "Production order ID", "string", true),
        property("salesOrderLineId", "Sales order line ID"),
        property("materialId", "Material ID"),
        property("quantity", "Quantity", "number"),
        property("plantId", "Plant ID"),
        property("routeId", "Route ID"),
        property("scheduledStart", "Scheduled start", "datetime"),
        property("scheduledEnd", "Scheduled end", "datetime"),
        property("status", "Status"),
        property("priority", "Priority"),
        property("latenessRisk", "Lateness risk", "number")
      ], { sampleCount: 268, sampleIds: ["MO-260523-0042"] }),
      objectType("ManufacturingProductionOperation", "Manufacturing Production Operation", "manufacturing.mes", "operationId", "operationName", [DATA_SOURCES.mes], [
        property("operationId", "Operation ID", "string", true),
        property("productionOrderId", "Production order ID"),
        property("operationSeq", "Operation sequence", "number"),
        property("operationName", "Operation name"),
        property("workCenterId", "Work center ID"),
        property("machineId", "Machine ID"),
        property("scheduledStart", "Scheduled start", "datetime"),
        property("scheduledEnd", "Scheduled end", "datetime"),
        property("setupMin", "Setup minutes", "number"),
        property("runMin", "Run minutes", "number"),
        property("status", "Status"),
        property("remainingQty", "Remaining quantity", "number")
      ], { sampleCount: 804 }),
      objectType("ManufacturingInventoryLot", "Manufacturing Inventory Lot", "manufacturing.wms", "lotId", "lotId", [DATA_SOURCES.wms], [
        property("lotId", "Lot ID", "string", true),
        property("materialId", "Material ID"),
        property("plantId", "Plant ID"),
        property("locationId", "Location ID"),
        property("quantity", "Quantity", "number"),
        property("reservedQty", "Reserved quantity", "number"),
        property("qualityStatus", "Quality status"),
        property("receivedAt", "Received at", "datetime")
      ], { sampleCount: 81 }),
      objectType("ManufacturingReservation", "Manufacturing Reservation", "manufacturing.wms", "reservationId", "reservationId", [DATA_SOURCES.wms], [
        property("reservationId", "Reservation ID", "string", true),
        property("salesOrderLineId", "Sales order line ID"),
        property("materialId", "Material ID"),
        property("plantId", "Plant ID"),
        property("requiredQty", "Required quantity", "number"),
        property("reservedQty", "Reserved quantity", "number"),
        property("shortageQty", "Shortage quantity", "number"),
        property("status", "Status")
      ], { sampleCount: 181 }),
      objectType("ManufacturingTransferOption", "Manufacturing Transfer Option", "manufacturing.wms", "transferId", "transferId", [DATA_SOURCES.wms], [
        property("transferId", "Transfer ID", "string", true),
        property("materialId", "Material ID"),
        property("fromPlantId", "From plant ID"),
        property("toPlantId", "To plant ID"),
        property("availableQty", "Available quantity", "number"),
        property("transitHours", "Transit hours", "number"),
        property("status", "Status"),
        property("risk", "Risk", "number")
      ], { sampleCount: 1 }),
      objectType("ManufacturingQualityLot", "Manufacturing Quality Lot", "manufacturing.qms", "qualityLotId", "qualityLotId", [DATA_SOURCES.qms], [
        property("qualityLotId", "Quality lot ID", "string", true),
        property("materialId", "Material ID"),
        property("plantId", "Plant ID"),
        property("productionOrderId", "Production order ID"),
        property("inspectionAt", "Inspection at", "datetime"),
        property("sampleSize", "Sample size", "number"),
        property("yieldPct", "Yield percent", "number"),
        property("defectRatePct", "Defect rate percent", "number"),
        property("disposition", "Disposition"),
        property("defectCode", "Defect code")
      ], { sampleCount: 100, sampleIds: ["QL-260523-0019"] }),
      objectType("ManufacturingInspection", "Manufacturing Inspection", "manufacturing.qms", "inspectionId", "inspectionId", [DATA_SOURCES.qms], [
        property("inspectionId", "Inspection ID", "string", true),
        property("qualityLotId", "Quality lot ID"),
        property("result", "Result"),
        property("inspector", "Inspector"),
        property("measurementMean", "Measurement mean", "number"),
        property("cpk", "CPK", "number")
      ], { sampleCount: 100 }),
      objectType("ManufacturingMachineHealth", "Manufacturing Machine Health", "manufacturing.eam", "machineHealthId", "machineId", [DATA_SOURCES.eam], [
        property("machineHealthId", "Machine health ID", "string", true),
        property("machineId", "Machine ID"),
        property("plantId", "Plant ID"),
        property("observedAt", "Observed at", "datetime"),
        property("healthScore", "Health score", "number"),
        property("downtimeRisk", "Downtime risk", "number"),
        property("status", "Status"),
        property("nextMaintenanceDueAt", "Next maintenance due at", "datetime"),
        property("bottleneck", "Bottleneck", "boolean")
      ], { sampleCount: 24 }),
      objectType("ManufacturingMaintenanceWorkOrder", "Manufacturing Maintenance Work Order", "manufacturing.eam", "workOrderId", "workOrderId", [DATA_SOURCES.eam], [
        property("workOrderId", "Work order ID", "string", true),
        property("machineId", "Machine ID"),
        property("plantId", "Plant ID"),
        property("priority", "Priority"),
        property("status", "Status"),
        property("plannedStart", "Planned start", "datetime"),
        property("plannedEnd", "Planned end", "datetime"),
        property("reason", "Reason")
      ], { sampleCount: 30 }),
      objectType("ManufacturingDowntimeEvent", "Manufacturing Downtime Event", "manufacturing.eam", "downtimeEventId", "eventId", [DATA_SOURCES.eam], [
        property("downtimeEventId", "Downtime event ID", "string", true),
        property("eventId", "Event ID"),
        property("machineId", "Machine ID"),
        property("plantId", "Plant ID"),
        property("startedAt", "Started at", "datetime"),
        property("endedAt", "Ended at", "datetime"),
        property("minutes", "Minutes", "number"),
        property("reason", "Reason"),
        property("productionOrderId", "Production order ID")
      ], { sampleCount: 1 }),
      objectType("ManufacturingSensorSample", "Manufacturing Sensor Sample", "manufacturing.iot", "sampleId", "sampleId", [DATA_SOURCES.iot], [
        property("sampleId", "Sample ID", "string", true),
        property("machineId", "Machine ID"),
        property("plantId", "Plant ID"),
        property("sampledAt", "Sampled at", "datetime"),
        property("airTempK", "Air temp K", "number"),
        property("processTempK", "Process temp K", "number"),
        property("rpm", "RPM", "number"),
        property("torqueNm", "Torque Nm", "number"),
        property("vibrationMmS", "Vibration mm/s", "number"),
        property("toolWearMin", "Tool wear minutes", "number"),
        property("alarm", "Alarm"),
        property("failureMode", "Failure mode")
      ], { sampleCount: 600 }),
      objectType("ManufacturingSupplierRisk", "Manufacturing Supplier Risk", "manufacturing.supplier", "supplierRiskId", "supplierId", [DATA_SOURCES.supplier], [
        property("supplierRiskId", "Supplier risk ID", "string", true),
        property("supplierId", "Supplier ID"),
        property("materialId", "Material ID"),
        property("rating", "Rating"),
        property("onTimeDeliveryPct", "On-time delivery percent", "number"),
        property("qualityPpm", "Quality PPM", "number"),
        property("capacityAvailableQty", "Capacity available quantity", "number"),
        property("riskScore", "Risk score", "number")
      ], { sampleCount: 43 }),
      objectType("ManufacturingAsn", "Manufacturing ASN", "manufacturing.supplier", "asnId", "asnId", [DATA_SOURCES.supplier], [
        property("asnId", "ASN ID", "string", true),
        property("poId", "Purchase order ID"),
        property("supplierId", "Supplier ID"),
        property("materialId", "Material ID"),
        property("shippedQty", "Shipped quantity", "number"),
        property("etaAt", "ETA at", "datetime"),
        property("carrier", "Carrier"),
        property("status", "Status")
      ], { sampleCount: 81 }),
      objectType("ManufacturingAlternateSupplier", "Manufacturing Alternate Supplier", "manufacturing.supplier", "alternateSupplierLinkId", "alternateSupplierId", [DATA_SOURCES.supplier], [
        property("alternateSupplierLinkId", "Alternate supplier link ID", "string", true),
        property("materialId", "Material ID"),
        property("primarySupplierId", "Primary supplier ID"),
        property("alternateSupplierId", "Alternate supplier ID"),
        property("availableQty", "Available quantity", "number"),
        property("expediteCostPct", "Expedite cost percent", "number"),
        property("leadTimeHours", "Lead time hours", "number")
      ], { sampleCount: 3 }),
      objectType("ManufacturingScenarioEvent", "Manufacturing Scenario Event", "manufacturing.event", "eventId", "summary", [DATA_SOURCES.event], [
        property("eventId", "Event ID", "string", true),
        property("eventType", "Event type"),
        property("severity", "Severity"),
        property("detectedAt", "Detected at", "datetime"),
        property("objectType", "Object type"),
        property("objectId", "Object ID"),
        property("summary", "Summary")
      ], { sampleCount: 4 })
    ],
    links: [
      link("manufacturing-sales-order-customer", "Sales order customer", "ManufacturingSalesOrder", "ManufacturingCustomer", [DATA_SOURCES.erp]),
      link("manufacturing-sales-order-line-order", "Sales order line order", "ManufacturingSalesOrderLine", "ManufacturingSalesOrder", [DATA_SOURCES.erp]),
      link("manufacturing-sales-order-line-customer", "Sales order line customer", "ManufacturingSalesOrderLine", "ManufacturingCustomer", [DATA_SOURCES.erp]),
      link("manufacturing-sales-order-line-material", "Sales order line material", "ManufacturingSalesOrderLine", "ManufacturingMaterial", [DATA_SOURCES.erp]),
      link("manufacturing-sales-order-line-plant", "Sales order line plant", "ManufacturingSalesOrderLine", "ManufacturingPlant", [DATA_SOURCES.erp]),
      link("manufacturing-purchase-order-supplier", "Purchase order supplier", "ManufacturingPurchaseOrder", "ManufacturingSupplier", [DATA_SOURCES.erp]),
      link("manufacturing-purchase-order-material", "Purchase order material", "ManufacturingPurchaseOrder", "ManufacturingMaterial", [DATA_SOURCES.erp]),
      link("manufacturing-work-center-plant", "Work center plant", "ManufacturingWorkCenter", "ManufacturingPlant", [DATA_SOURCES.mes]),
      link("manufacturing-machine-work-center", "Machine work center", "ManufacturingMachine", "ManufacturingWorkCenter", [DATA_SOURCES.mes]),
      link("manufacturing-machine-plant", "Machine plant", "ManufacturingMachine", "ManufacturingPlant", [DATA_SOURCES.mes]),
      link("manufacturing-shift-plant", "Shift plant", "ManufacturingShift", "ManufacturingPlant", [DATA_SOURCES.mes]),
      link("manufacturing-route-material", "Route material", "ManufacturingRoute", "ManufacturingMaterial", [DATA_SOURCES.mes]),
      link("manufacturing-route-operation-route", "Route operation route", "ManufacturingRouteOperation", "ManufacturingRoute", [DATA_SOURCES.mes]),
      link("manufacturing-production-order-sales-order-line", "Production order sales order line", "ManufacturingProductionOrder", "ManufacturingSalesOrderLine", [DATA_SOURCES.mes]),
      link("manufacturing-production-order-material", "Production order material", "ManufacturingProductionOrder", "ManufacturingMaterial", [DATA_SOURCES.mes]),
      link("manufacturing-production-order-plant", "Production order plant", "ManufacturingProductionOrder", "ManufacturingPlant", [DATA_SOURCES.mes]),
      link("manufacturing-production-order-route", "Production order route", "ManufacturingProductionOrder", "ManufacturingRoute", [DATA_SOURCES.mes]),
      link("manufacturing-production-operation-production-order", "Production operation production order", "ManufacturingProductionOperation", "ManufacturingProductionOrder", [DATA_SOURCES.mes]),
      link("manufacturing-production-operation-work-center", "Production operation work center", "ManufacturingProductionOperation", "ManufacturingWorkCenter", [DATA_SOURCES.mes]),
      link("manufacturing-production-operation-machine", "Production operation machine", "ManufacturingProductionOperation", "ManufacturingMachine", [DATA_SOURCES.mes]),
      link("manufacturing-inventory-lot-material", "Inventory lot material", "ManufacturingInventoryLot", "ManufacturingMaterial", [DATA_SOURCES.wms]),
      link("manufacturing-inventory-lot-plant", "Inventory lot plant", "ManufacturingInventoryLot", "ManufacturingPlant", [DATA_SOURCES.wms]),
      link("manufacturing-reservation-sales-order-line", "Reservation sales order line", "ManufacturingReservation", "ManufacturingSalesOrderLine", [DATA_SOURCES.wms]),
      link("manufacturing-reservation-material", "Reservation material", "ManufacturingReservation", "ManufacturingMaterial", [DATA_SOURCES.wms]),
      link("manufacturing-reservation-plant", "Reservation plant", "ManufacturingReservation", "ManufacturingPlant", [DATA_SOURCES.wms]),
      link("manufacturing-transfer-option-material", "Transfer option material", "ManufacturingTransferOption", "ManufacturingMaterial", [DATA_SOURCES.wms]),
      link("manufacturing-transfer-option-from-plant", "Transfer option from plant", "ManufacturingTransferOption", "ManufacturingPlant", [DATA_SOURCES.wms]),
      link("manufacturing-transfer-option-to-plant", "Transfer option to plant", "ManufacturingTransferOption", "ManufacturingPlant", [DATA_SOURCES.wms]),
      link("manufacturing-quality-lot-production-order", "Quality lot production order", "ManufacturingQualityLot", "ManufacturingProductionOrder", [DATA_SOURCES.qms]),
      link("manufacturing-quality-lot-material", "Quality lot material", "ManufacturingQualityLot", "ManufacturingMaterial", [DATA_SOURCES.qms]),
      link("manufacturing-quality-lot-plant", "Quality lot plant", "ManufacturingQualityLot", "ManufacturingPlant", [DATA_SOURCES.qms]),
      link("manufacturing-inspection-quality-lot", "Inspection quality lot", "ManufacturingInspection", "ManufacturingQualityLot", [DATA_SOURCES.qms]),
      link("manufacturing-machine-health-machine", "Machine health machine", "ManufacturingMachineHealth", "ManufacturingMachine", [DATA_SOURCES.eam]),
      link("manufacturing-machine-health-plant", "Machine health plant", "ManufacturingMachineHealth", "ManufacturingPlant", [DATA_SOURCES.eam]),
      link("manufacturing-maintenance-work-order-machine", "Maintenance work order machine", "ManufacturingMaintenanceWorkOrder", "ManufacturingMachine", [DATA_SOURCES.eam]),
      link("manufacturing-maintenance-work-order-plant", "Maintenance work order plant", "ManufacturingMaintenanceWorkOrder", "ManufacturingPlant", [DATA_SOURCES.eam]),
      link("manufacturing-downtime-event-machine", "Downtime event machine", "ManufacturingDowntimeEvent", "ManufacturingMachine", [DATA_SOURCES.eam]),
      link("manufacturing-downtime-event-plant", "Downtime event plant", "ManufacturingDowntimeEvent", "ManufacturingPlant", [DATA_SOURCES.eam]),
      link("manufacturing-downtime-event-production-order", "Downtime event production order", "ManufacturingDowntimeEvent", "ManufacturingProductionOrder", [DATA_SOURCES.eam]),
      link("manufacturing-sensor-sample-machine", "Sensor sample machine", "ManufacturingSensorSample", "ManufacturingMachine", [DATA_SOURCES.iot]),
      link("manufacturing-sensor-sample-plant", "Sensor sample plant", "ManufacturingSensorSample", "ManufacturingPlant", [DATA_SOURCES.iot]),
      link("manufacturing-supplier-risk-supplier", "Supplier risk supplier", "ManufacturingSupplierRisk", "ManufacturingSupplier", [DATA_SOURCES.supplier]),
      link("manufacturing-supplier-risk-material", "Supplier risk material", "ManufacturingSupplierRisk", "ManufacturingMaterial", [DATA_SOURCES.supplier]),
      link("manufacturing-asn-purchase-order", "ASN purchase order", "ManufacturingAsn", "ManufacturingPurchaseOrder", [DATA_SOURCES.supplier]),
      link("manufacturing-asn-supplier", "ASN supplier", "ManufacturingAsn", "ManufacturingSupplier", [DATA_SOURCES.supplier]),
      link("manufacturing-asn-material", "ASN material", "ManufacturingAsn", "ManufacturingMaterial", [DATA_SOURCES.supplier]),
      link("manufacturing-alternate-supplier-material", "Alternate supplier material", "ManufacturingAlternateSupplier", "ManufacturingMaterial", [DATA_SOURCES.supplier]),
      link("manufacturing-alternate-supplier-primary-supplier", "Alternate supplier primary supplier", "ManufacturingAlternateSupplier", "ManufacturingSupplier", [DATA_SOURCES.supplier]),
      link("manufacturing-alternate-supplier-alternate-supplier", "Alternate supplier alternate supplier", "ManufacturingAlternateSupplier", "ManufacturingSupplier", [DATA_SOURCES.supplier]),
      link("manufacturing-scenario-event-sales-order-line", "Scenario event sales order line", "ManufacturingScenarioEvent", "ManufacturingSalesOrderLine", [DATA_SOURCES.event]),
      link("manufacturing-scenario-event-purchase-order", "Scenario event purchase order", "ManufacturingScenarioEvent", "ManufacturingPurchaseOrder", [DATA_SOURCES.event]),
      link("manufacturing-scenario-event-machine", "Scenario event machine", "ManufacturingScenarioEvent", "ManufacturingMachine", [DATA_SOURCES.event]),
      link("manufacturing-scenario-event-quality-lot", "Scenario event quality lot", "ManufacturingScenarioEvent", "ManufacturingQualityLot", [DATA_SOURCES.event])
    ],
    dataSources: [
      dataSource(DATA_SOURCES.erp, "Manufacturing ERP Seed", "erp.json", "ERP"),
      dataSource(DATA_SOURCES.mes, "Manufacturing MES Seed", "mes.json", "MES"),
      dataSource(DATA_SOURCES.wms, "Manufacturing WMS Seed", "wms.json", "WMS"),
      dataSource(DATA_SOURCES.qms, "Manufacturing QMS Seed", "qms.json", "QMS"),
      dataSource(DATA_SOURCES.eam, "Manufacturing EAM Seed", "eam.json", "EAM/CMMS"),
      dataSource(DATA_SOURCES.iot, "Manufacturing IoT Seed", "iot.json", "IoT/SCADA"),
      dataSource(DATA_SOURCES.supplier, "Manufacturing Supplier Seed", "supplier_portal.json", "Supplier Portal"),
      dataSource(DATA_SOURCES.event, "Manufacturing Event Seed", "scenario_events.json", "Manufacturing Event Feed")
    ],
    queryPatterns: [
      {
        id: "manufacturing-expedite-impact",
        label: "Manufacturing expedite impact",
        description: "Trace a customer expedite from sales order line through production, inventory, purchase orders, supplier risk, quality, and machine constraints.",
        startTypes: ["ManufacturingSalesOrderLine"],
        traverses: [
          "manufacturing-sales-order-line-order",
          "manufacturing-sales-order-line-customer",
          "manufacturing-sales-order-line-material",
          "manufacturing-production-order-sales-order-line",
          "manufacturing-production-operation-production-order",
          "manufacturing-reservation-sales-order-line",
          "manufacturing-quality-lot-production-order",
          "manufacturing-scenario-event-sales-order-line"
        ],
        tools: [],
        scenarioIds: ["manufacturing-expedite-demo"],
        status: "ready"
      },
      {
        id: "manufacturing-machine-risk-impact",
        label: "Manufacturing machine risk impact",
        description: "Trace a degraded machine through telemetry, maintenance, downtime, and affected production operations.",
        startTypes: ["ManufacturingMachine"],
        traverses: [
          "manufacturing-machine-health-machine",
          "manufacturing-sensor-sample-machine",
          "manufacturing-maintenance-work-order-machine",
          "manufacturing-downtime-event-machine",
          "manufacturing-production-operation-machine",
          "manufacturing-scenario-event-machine"
        ],
        tools: [],
        scenarioIds: ["manufacturing-expedite-demo"],
        status: "ready"
      },
      {
        id: "manufacturing-material-shortage-response",
        label: "Manufacturing material shortage response",
        description: "Review material demand, inventory lots, reservations, purchase orders, ASN status, and alternate suppliers.",
        startTypes: ["ManufacturingMaterial"],
        traverses: [
          "manufacturing-sales-order-line-material",
          "manufacturing-purchase-order-material",
          "manufacturing-inventory-lot-material",
          "manufacturing-reservation-material",
          "manufacturing-supplier-risk-material",
          "manufacturing-asn-material",
          "manufacturing-alternate-supplier-material"
        ],
        tools: [],
        scenarioIds: ["manufacturing-expedite-demo"],
        status: "ready"
      }
    ]
  };
}
