import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const GENERATED_AT = "2026-05-23T08:00:00.000Z";
const BASE_TIME = Date.parse(GENERATED_AT);
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const random = createRandom(260523);

function pick(values) {
  return values[Math.floor(random() * values.length)];
}

function pad(value, size = 4) {
  return String(value).padStart(size, "0");
}

function iso(offsetMs) {
  return new Date(BASE_TIME + offsetMs).toISOString();
}

function round(value, decimals = 2) {
  return Number(value.toFixed(decimals));
}

function int(min, max) {
  return Math.floor(random() * (max - min + 1)) + min;
}

function money(value) {
  return round(value, 2);
}

function writeJson(path, value) {
  return writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

const root = resolve(process.cwd(), "..", "foundry_seed", "manufacturing_demo");

const plants = [
  { plantId: "PLANT-NORTH", name: "North Assembly Plant", city: "Tianjin", timezone: "Asia/Shanghai" },
  { plantId: "PLANT-SOUTH", name: "South Precision Plant", city: "Suzhou", timezone: "Asia/Shanghai" }
];

const suppliers = [
  { supplierId: "SUP-ACME", name: "Acme Motion Components", riskTier: "low", region: "CN-East" },
  { supplierId: "SUP-ORION", name: "Orion Sensor Systems", riskTier: "medium", region: "CN-North" },
  { supplierId: "SUP-KITE", name: "Kite Industrial Metals", riskTier: "medium", region: "CN-South" },
  { supplierId: "SUP-NOVA", name: "Nova Electronics", riskTier: "high", region: "APAC" },
  { supplierId: "SUP-HARBOR", name: "Harbor Fasteners", riskTier: "low", region: "CN-East" },
  { supplierId: "SUP-PULSE", name: "Pulse Power Modules", riskTier: "medium", region: "APAC" }
];

const customers = [
  { customerId: "CUST-APEX", name: "Apex Mobility", segment: "Strategic", serviceLevel: "premium" },
  { customerId: "CUST-METRO", name: "Metro Transit Systems", segment: "Strategic", serviceLevel: "premium" },
  { customerId: "CUST-NIMBUS", name: "Nimbus Robotics", segment: "Growth", serviceLevel: "standard" },
  { customerId: "CUST-QUANTA", name: "Quanta Energy", segment: "Growth", serviceLevel: "standard" },
  { customerId: "CUST-RIDGE", name: "Ridge Equipment", segment: "Base", serviceLevel: "standard" },
  { customerId: "CUST-VECTOR", name: "Vector Automation", segment: "Base", serviceLevel: "standard" }
];

const materials = [
  { materialId: "FG-ACT-900", type: "finished_good", name: "Actuator Assembly 900", uom: "EA", standardCost: 2180, leadTimeDays: 5, abcClass: "A" },
  { materialId: "FG-DRV-420", type: "finished_good", name: "Drive Controller 420", uom: "EA", standardCost: 1560, leadTimeDays: 4, abcClass: "A" },
  { materialId: "FG-PMP-210", type: "finished_good", name: "Hydraulic Pump 210", uom: "EA", standardCost: 980, leadTimeDays: 3, abcClass: "B" },
  { materialId: "FG-SEN-100", type: "finished_good", name: "Sensor Hub 100", uom: "EA", standardCost: 420, leadTimeDays: 2, abcClass: "B" },
  { materialId: "SA-GEAR-77", type: "subassembly", name: "Precision Gear Pack", uom: "EA", standardCost: 420, leadTimeDays: 3, abcClass: "A" },
  { materialId: "SA-PCBA-42", type: "subassembly", name: "Controller PCBA", uom: "EA", standardCost: 310, leadTimeDays: 4, abcClass: "A" },
  { materialId: "MAT-M104", type: "raw_material", name: "High Torque Motor M104", uom: "EA", standardCost: 680, leadTimeDays: 10, abcClass: "A", constrained: true },
  { materialId: "MAT-BRG-31", type: "raw_material", name: "Bearing Set 31", uom: "EA", standardCost: 54, leadTimeDays: 6, abcClass: "B" },
  { materialId: "MAT-ALU-88", type: "raw_material", name: "Aluminum Housing 88", uom: "EA", standardCost: 120, leadTimeDays: 8, abcClass: "B" },
  { materialId: "MAT-IC-204", type: "raw_material", name: "Control IC 204", uom: "EA", standardCost: 42, leadTimeDays: 12, abcClass: "A" },
  { materialId: "MAT-SEAL-17", type: "raw_material", name: "Seal Kit 17", uom: "EA", standardCost: 12, leadTimeDays: 5, abcClass: "C" },
  { materialId: "MAT-SCREW-09", type: "raw_material", name: "Screw Pack 09", uom: "PACK", standardCost: 4, leadTimeDays: 2, abcClass: "C" }
];

const productMaterials = {
  "FG-ACT-900": ["SA-GEAR-77", "MAT-M104", "MAT-BRG-31", "MAT-ALU-88", "MAT-SEAL-17", "MAT-SCREW-09"],
  "FG-DRV-420": ["SA-PCBA-42", "MAT-IC-204", "MAT-ALU-88", "MAT-SCREW-09"],
  "FG-PMP-210": ["MAT-M104", "MAT-BRG-31", "MAT-ALU-88", "MAT-SEAL-17"],
  "FG-SEN-100": ["SA-PCBA-42", "MAT-IC-204", "MAT-SCREW-09"]
};

const workCenters = [
  { workCenterId: "WC-CNC-N1", plantId: "PLANT-NORTH", name: "North CNC Cell 1", capacityHoursPerShift: 18 },
  { workCenterId: "WC-ASM-N1", plantId: "PLANT-NORTH", name: "North Final Assembly", capacityHoursPerShift: 22 },
  { workCenterId: "WC-TEST-N1", plantId: "PLANT-NORTH", name: "North Test Cell", capacityHoursPerShift: 16 },
  { workCenterId: "WC-CNC-S1", plantId: "PLANT-SOUTH", name: "South CNC Cell 1", capacityHoursPerShift: 20 },
  { workCenterId: "WC-ASM-S1", plantId: "PLANT-SOUTH", name: "South Final Assembly", capacityHoursPerShift: 24 },
  { workCenterId: "WC-TEST-S1", plantId: "PLANT-SOUTH", name: "South Test Cell", capacityHoursPerShift: 18 }
];

const machines = [];
for (const wc of workCenters) {
  for (let i = 1; i <= (wc.workCenterId.includes("ASM") ? 5 : wc.workCenterId.includes("CNC") ? 4 : 3); i += 1) {
    const machineId = `MC-${wc.workCenterId.split("-")[1]}-${wc.workCenterId.split("-")[2]}-${pad(i, 2)}`;
    machines.push({
      machineId,
      workCenterId: wc.workCenterId,
      plantId: wc.plantId,
      name: `${wc.name} Machine ${i}`,
      machineType: wc.workCenterId.includes("CNC") ? "cnc" : wc.workCenterId.includes("ASM") ? "assembly" : "test",
      commissionedAt: iso(-DAY * int(500, 2200)),
      status: "available",
      healthScore: int(76, 98),
      downtimeRisk: round(random() * 0.18, 3)
    });
  }
}

const atRiskMachine = machines.find((machine) => machine.machineId === "MC-CNC-N1-02") ?? machines[0];
atRiskMachine.status = "degraded";
atRiskMachine.healthScore = 54;
atRiskMachine.downtimeRisk = 0.72;

const shifts = [];
for (const plant of plants) {
  for (let day = 0; day < 10; day += 1) {
    shifts.push({ shiftId: `${plant.plantId}-D${day + 1}-A`, plantId: plant.plantId, startsAt: iso(day * DAY), endsAt: iso(day * DAY + 8 * HOUR), crew: "A" });
    shifts.push({ shiftId: `${plant.plantId}-D${day + 1}-B`, plantId: plant.plantId, startsAt: iso(day * DAY + 8 * HOUR), endsAt: iso(day * DAY + 16 * HOUR), crew: "B" });
  }
}

const routes = [
  { routeId: "ROUTE-ACT-900", materialId: "FG-ACT-900", revision: "A", status: "released" },
  { routeId: "ROUTE-DRV-420", materialId: "FG-DRV-420", revision: "B", status: "released" },
  { routeId: "ROUTE-PMP-210", materialId: "FG-PMP-210", revision: "A", status: "released" },
  { routeId: "ROUTE-SEN-100", materialId: "FG-SEN-100", revision: "C", status: "released" }
];

const routeOperations = routes.flatMap((route) => [
  { routeId: route.routeId, operationSeq: 10, operationName: "Machine housing", workCenterFamily: "CNC", setupMin: 40, runMinPerUnit: route.materialId === "FG-SEN-100" ? 0.6 : 1.2 },
  { routeId: route.routeId, operationSeq: 20, operationName: "Subassembly", workCenterFamily: "ASM", setupMin: 35, runMinPerUnit: route.materialId === "FG-SEN-100" ? 0.8 : 1.6 },
  { routeId: route.routeId, operationSeq: 30, operationName: "Functional test", workCenterFamily: "TEST", setupMin: 25, runMinPerUnit: route.materialId === "FG-SEN-100" ? 0.45 : 0.9 }
]);

const salesOrders = [];
const salesOrderLines = [];
const customerProducts = ["FG-ACT-900", "FG-DRV-420", "FG-PMP-210", "FG-SEN-100"];

for (let i = 1; i <= 200; i += 1) {
  const customer = pick(customers);
  const orderId = `SO-260523-${pad(i)}`;
  const requestedAt = iso(-DAY * int(1, 12) - HOUR * int(0, 16));
  const dueAt = iso(DAY * int(1, 14) + HOUR * int(0, 10));
  const priority = customer.segment === "Strategic" && random() > 0.55 ? "expedite" : random() > 0.88 ? "critical" : "standard";
  salesOrders.push({
    orderId,
    customerId: customer.customerId,
    requestedAt,
    dueAt,
    priority,
    status: "open",
    promiseConfidence: round(0.68 + random() * 0.29, 3)
  });
  const lineCount = random() > 0.72 ? 2 : 1;
  for (let line = 1; line <= lineCount; line += 1) {
    const material = pick(customerProducts);
    const quantity = material === "FG-SEN-100" ? int(120, 900) : int(40, 320);
    const unitPrice = materials.find((item) => item.materialId === material).standardCost * (1.22 + random() * 0.18);
    salesOrderLines.push({
      lineId: `${orderId}-${pad(line, 2)}`,
      orderId,
      customerId: customer.customerId,
      materialId: material,
      quantity,
      dueAt,
      priority,
      plantId: pick(plants).plantId,
      status: "open",
      revenueUsd: money(quantity * unitPrice)
    });
  }
}

const hotOrder = salesOrders.find((order) => order.orderId === "SO-260523-0042");
if (hotOrder) {
  Object.assign(hotOrder, {
    customerId: "CUST-APEX",
    dueAt: "2026-05-25T18:00:00.000Z",
    priority: "critical",
    status: "open",
    promiseConfidence: 0.41
  });
}
const hotLine = salesOrderLines.find((line) => line.orderId === "SO-260523-0042") ?? salesOrderLines[0];
Object.assign(hotLine, {
  lineId: "SO-260523-0042-01",
  orderId: "SO-260523-0042",
  customerId: "CUST-APEX",
  materialId: "FG-ACT-900",
  quantity: 480,
  dueAt: "2026-05-25T18:00:00.000Z",
  priority: "critical",
  plantId: "PLANT-NORTH",
  status: "open",
  revenueUsd: 1255680
});

const purchaseOrders = [];
for (let i = 1; i <= 120; i += 1) {
  const material = pick(materials.filter((item) => item.type !== "finished_good"));
  const supplier = pick(suppliers);
  const promisedAt = iso(DAY * int(0, 12));
  const risk = round(random() * (supplier.riskTier === "high" ? 0.55 : 0.32), 3);
  purchaseOrders.push({
    poId: `PO-260523-${pad(i)}`,
    supplierId: supplier.supplierId,
    materialId: material.materialId,
    quantity: int(100, 2500),
    promisedAt,
    etaAt: iso(Date.parse(promisedAt) - BASE_TIME + (risk > 0.35 ? DAY * int(1, 4) : 0)),
    status: risk > 0.45 ? "at_risk" : "confirmed",
    delayRisk: risk
  });
}
purchaseOrders[106] = {
  poId: "PO-260523-0107",
  supplierId: "SUP-PULSE",
  materialId: "MAT-M104",
  quantity: 700,
  promisedAt: "2026-05-24T16:00:00.000Z",
  etaAt: "2026-05-27T09:00:00.000Z",
  status: "delayed",
  delayRisk: 0.86
};

const productionOrders = [];
const productionOperations = [];
let prodIndex = 1;
for (const line of salesOrderLines.slice(0, 300)) {
  const route = routes.find((item) => item.materialId === line.materialId);
  const productionOrderId = `MO-260523-${pad(prodIndex)}`;
  const startOffset = DAY * int(0, 7) + HOUR * int(0, 10);
  const status = Date.parse(line.dueAt) - BASE_TIME < DAY * 3 ? "released" : "planned";
  productionOrders.push({
    productionOrderId,
    salesOrderLineId: line.lineId,
    materialId: line.materialId,
    quantity: line.quantity,
    plantId: line.plantId,
    routeId: route.routeId,
    scheduledStart: iso(startOffset),
    scheduledEnd: iso(startOffset + HOUR * int(12, 52)),
    status,
    priority: line.priority,
    latenessRisk: round(line.priority === "critical" ? 0.55 + random() * 0.25 : random() * 0.35, 3)
  });
  for (const op of routeOperations.filter((item) => item.routeId === route.routeId)) {
    const wc = workCenters.find((item) => item.plantId === line.plantId && item.workCenterId.includes(op.workCenterFamily)) ?? pick(workCenters);
    const machinePool = machines.filter((machine) => machine.workCenterId === wc.workCenterId);
    const machine = productionOrderId === "MO-260523-0042" && op.workCenterFamily === "CNC" ? atRiskMachine : pick(machinePool);
    const opStart = startOffset + (op.operationSeq / 10 - 1) * 9 * HOUR;
    productionOperations.push({
      operationId: `${productionOrderId}-OP${op.operationSeq}`,
      productionOrderId,
      operationSeq: op.operationSeq,
      operationName: op.operationName,
      workCenterId: wc.workCenterId,
      machineId: machine.machineId,
      scheduledStart: iso(opStart),
      scheduledEnd: iso(opStart + HOUR * Math.max(2, Math.ceil((op.setupMin + op.runMinPerUnit * line.quantity) / 60))),
      setupMin: op.setupMin,
      runMin: round(op.runMinPerUnit * line.quantity, 1),
      status: status === "released" && random() > 0.55 ? "in_progress" : "queued",
      remainingQty: line.quantity
    });
  }
  prodIndex += 1;
}
const hotMo = productionOrders.find((order) => order.salesOrderLineId === "SO-260523-0042-01");
if (hotMo) {
  const previousProductionOrderId = hotMo.productionOrderId;
  Object.assign(hotMo, {
    productionOrderId: "MO-260523-0042",
    scheduledStart: "2026-05-24T08:00:00.000Z",
    scheduledEnd: "2026-05-25T15:00:00.000Z",
    status: "released",
    priority: "critical",
    latenessRisk: 0.78
  });
  for (const op of productionOperations.filter((item) => item.productionOrderId === previousProductionOrderId)) {
    op.productionOrderId = "MO-260523-0042";
  }
}

const inventoryLots = [];
const reservations = [];
let lotIndex = 1;
for (const material of materials.filter((item) => item.type !== "finished_good")) {
  for (const plant of plants) {
    for (let i = 0; i < 5; i += 1) {
      const baseQty = material.materialId === "MAT-M104" && plant.plantId === "PLANT-NORTH" ? int(20, 90) : int(100, 900);
      const lotId = `LOT-${material.materialId}-${pad(lotIndex)}`;
      inventoryLots.push({
        lotId,
        materialId: material.materialId,
        plantId: plant.plantId,
        locationId: `${plant.plantId}-WH-${int(1, 4)}`,
        quantity: baseQty,
        reservedQty: material.materialId === "MAT-M104" && plant.plantId === "PLANT-NORTH" ? int(10, 60) : int(0, Math.floor(baseQty * 0.4)),
        qualityStatus: random() > 0.08 ? "available" : "inspection_hold",
        receivedAt: iso(-DAY * int(1, 45))
      });
      lotIndex += 1;
    }
  }
}
inventoryLots.push({
  lotId: "LOT-MAT-M104-RISK-01",
  materialId: "MAT-M104",
  plantId: "PLANT-NORTH",
  locationId: "PLANT-NORTH-WH-1",
  quantity: 84,
  reservedQty: 72,
  qualityStatus: "available",
  receivedAt: "2026-05-18T10:00:00.000Z"
});
reservations.push({
  reservationId: "RES-SO-0042-M104",
  salesOrderLineId: "SO-260523-0042-01",
  materialId: "MAT-M104",
  plantId: "PLANT-NORTH",
  requiredQty: 480,
  reservedQty: 72,
  shortageQty: 408,
  status: "short"
});
for (let i = 1; i <= 180; i += 1) {
  const line = pick(salesOrderLines);
  const material = pick(productMaterials[line.materialId] ?? ["MAT-SCREW-09"]);
  const requiredQty = line.quantity;
  const reservedQty = Math.max(0, Math.floor(requiredQty * (0.45 + random() * 0.6)));
  reservations.push({
    reservationId: `RES-260523-${pad(i)}`,
    salesOrderLineId: line.lineId,
    materialId: material,
    plantId: line.plantId,
    requiredQty,
    reservedQty: Math.min(requiredQty, reservedQty),
    shortageQty: Math.max(0, requiredQty - reservedQty),
    status: reservedQty >= requiredQty ? "covered" : "short"
  });
}

const transferOptions = [
  {
    transferId: "TRF-M104-SOUTH-NORTH",
    materialId: "MAT-M104",
    fromPlantId: "PLANT-SOUTH",
    toPlantId: "PLANT-NORTH",
    availableQty: 360,
    transitHours: 18,
    status: "available",
    risk: 0.18
  }
];

const qualityLots = [];
const inspections = [];
const defects = ["dimension_out_of_spec", "torque_low", "surface_scratch", "functional_test_fail", "leakage"];
for (let i = 1; i <= 100; i += 1) {
  const material = pick(materials.filter((item) => item.type !== "raw_material"));
  const yieldPct = round(92 + random() * 7.8, 2);
  const lotId = `QL-260523-${pad(i)}`;
  qualityLots.push({
    qualityLotId: lotId,
    materialId: material.materialId,
    plantId: pick(plants).plantId,
    productionOrderId: pick(productionOrders).productionOrderId,
    inspectionAt: iso(-DAY * int(0, 5) + HOUR * int(0, 20)),
    sampleSize: int(12, 64),
    yieldPct,
    defectRatePct: round(100 - yieldPct, 2),
    disposition: yieldPct > 96 ? "accepted" : yieldPct > 93 ? "review" : "hold",
    defectCode: yieldPct > 96 ? "" : pick(defects)
  });
  inspections.push({
    inspectionId: `INSP-260523-${pad(i)}`,
    qualityLotId: lotId,
    result: yieldPct > 93 ? "pass" : "fail",
    inspector: `quality.engineer.${int(1, 8)}`,
    measurementMean: round(10 + random() * 0.25, 3),
    cpk: round(1.05 + random() * 0.85, 2)
  });
}
qualityLots[18] = {
  qualityLotId: "QL-260523-0019",
  materialId: "SA-GEAR-77",
  plantId: "PLANT-NORTH",
  productionOrderId: "MO-260523-0042",
  inspectionAt: "2026-05-23T06:30:00.000Z",
  sampleSize: 48,
  yieldPct: 87.4,
  defectRatePct: 12.6,
  disposition: "hold",
  defectCode: "torque_low"
};

const maintenanceWorkOrders = [];
const machineHealth = machines.map((machine) => ({
  machineId: machine.machineId,
  plantId: machine.plantId,
  observedAt: GENERATED_AT,
  healthScore: machine.healthScore,
  downtimeRisk: machine.downtimeRisk,
  status: machine.status,
  nextMaintenanceDueAt: iso(DAY * int(1, 21)),
  bottleneck: machine.machineId === atRiskMachine.machineId
}));

for (let i = 1; i <= 30; i += 1) {
  const machine = i === 1 ? atRiskMachine : pick(machines);
  maintenanceWorkOrders.push({
    workOrderId: `MWO-260523-${pad(i)}`,
    machineId: machine.machineId,
    plantId: machine.plantId,
    priority: i === 1 ? "urgent" : random() > 0.7 ? "high" : "normal",
    status: i === 1 ? "proposed" : pick(["planned", "released", "closed"]),
    plannedStart: i === 1 ? "2026-05-24T02:00:00.000Z" : iso(DAY * int(0, 15) + HOUR * int(0, 20)),
    plannedEnd: i === 1 ? "2026-05-24T05:30:00.000Z" : iso(DAY * int(0, 15) + HOUR * int(4, 26)),
    reason: i === 1 ? "High vibration and torque instability on critical order route" : pick(["preventive", "calibration", "spindle inspection", "fixture replacement"])
  });
}

const downtimeEvents = [
  {
    eventId: "DT-260523-0001",
    machineId: atRiskMachine.machineId,
    plantId: atRiskMachine.plantId,
    startedAt: "2026-05-22T22:10:00.000Z",
    endedAt: "2026-05-22T23:25:00.000Z",
    minutes: 75,
    reason: "vibration alarm reset",
    productionOrderId: "MO-260523-0042"
  }
];

const sensorSamples = [];
let sample = 1;
for (const machine of machines) {
  for (let t = -24; t <= 24; t += 2) {
    const hot = machine.machineId === atRiskMachine.machineId;
    const drift = hot ? Math.max(0, (t + 24) / 48) : random() * 0.1;
    sensorSamples.push({
      sampleId: `IOT-260523-${pad(sample, 5)}`,
      machineId: machine.machineId,
      plantId: machine.plantId,
      sampledAt: iso(t * HOUR),
      airTempK: round(298 + random() * 4 + drift * 3, 2),
      processTempK: round(309 + random() * 8 + drift * 9, 2),
      rpm: int(1320, 1680) - (hot ? Math.floor(drift * 80) : 0),
      torqueNm: round(34 + random() * 17 + (hot ? drift * 12 : 0), 2),
      vibrationMmS: round(1.1 + random() * 1.6 + (hot ? drift * 4.2 : 0), 2),
      toolWearMin: int(40, 190) + (hot ? Math.floor(drift * 90) : 0),
      alarm: hot && t >= 14 ? "vibration_high" : "",
      failureMode: hot && t >= 20 ? "bearing_wear_risk" : ""
    });
    sample += 1;
  }
}

const supplierRisks = suppliers.flatMap((supplier) =>
  materials
    .filter((material) => material.type !== "finished_good")
    .slice(0, 7)
    .map((material) => ({
      supplierId: supplier.supplierId,
      materialId: material.materialId,
      rating: round(3.4 + random() * 1.5, 2),
      onTimeDeliveryPct: round(82 + random() * 17, 2),
      qualityPpm: int(45, 720),
      capacityAvailableQty: int(200, 2600),
      riskScore: round(random() * (supplier.riskTier === "high" ? 0.7 : 0.38), 3)
    }))
);
supplierRisks.push({
  supplierId: "SUP-PULSE",
  materialId: "MAT-M104",
  rating: 3.1,
  onTimeDeliveryPct: 76.2,
  qualityPpm: 680,
  capacityAvailableQty: 120,
  riskScore: 0.82
});

const asns = purchaseOrders.slice(0, 80).map((po, index) => ({
  asnId: `ASN-260523-${pad(index + 1)}`,
  poId: po.poId,
  supplierId: po.supplierId,
  materialId: po.materialId,
  shippedQty: Math.floor(po.quantity * (0.55 + random() * 0.45)),
  etaAt: po.etaAt,
  carrier: pick(["SF Freight", "DHL", "JD Logistics", "RoadRunner"]),
  status: po.status === "delayed" ? "delayed" : "in_transit"
}));
asns.push({
  asnId: "ASN-M104-DELAY",
  poId: "PO-260523-0107",
  supplierId: "SUP-PULSE",
  materialId: "MAT-M104",
  shippedQty: 700,
  etaAt: "2026-05-27T09:00:00.000Z",
  carrier: "DHL",
  status: "delayed"
});

const alternateSuppliers = [
  { materialId: "MAT-M104", primarySupplierId: "SUP-PULSE", alternateSupplierId: "SUP-ACME", availableQty: 220, expediteCostPct: 14, leadTimeHours: 28 },
  { materialId: "MAT-M104", primarySupplierId: "SUP-PULSE", alternateSupplierId: "SUP-KITE", availableQty: 180, expediteCostPct: 9, leadTimeHours: 36 },
  { materialId: "MAT-IC-204", primarySupplierId: "SUP-NOVA", alternateSupplierId: "SUP-ORION", availableQty: 1200, expediteCostPct: 11, leadTimeHours: 40 }
];

const scenarioEvents = [
  {
    eventId: "EVT-260523-001",
    eventType: "customer_expedite",
    severity: "critical",
    detectedAt: "2026-05-23T08:00:00.000Z",
    objectType: "SalesOrderLine",
    objectId: "SO-260523-0042-01",
    summary: "Apex Mobility requested confirmed delivery for 480 Actuator Assembly 900 units by 2026-05-25 18:00."
  },
  {
    eventId: "EVT-260523-002",
    eventType: "supplier_delay",
    severity: "high",
    detectedAt: "2026-05-23T08:05:00.000Z",
    objectType: "PurchaseOrder",
    objectId: "PO-260523-0107",
    summary: "MAT-M104 supplier shipment ETA moved from 2026-05-24 to 2026-05-27."
  },
  {
    eventId: "EVT-260523-003",
    eventType: "machine_health",
    severity: "high",
    detectedAt: "2026-05-23T08:10:00.000Z",
    objectType: "Machine",
    objectId: atRiskMachine.machineId,
    summary: "Critical CNC machine health score dropped to 54 with high vibration trend."
  },
  {
    eventId: "EVT-260523-004",
    eventType: "quality_yield",
    severity: "medium",
    detectedAt: "2026-05-23T08:15:00.000Z",
    objectType: "QualityLot",
    objectId: "QL-260523-0019",
    summary: "SA-GEAR-77 lot for MO-260523-0042 is on hold after 87.4% yield and torque_low defects."
  }
];

const manifest = {
  datasetId: "manufacturing-demo-v1",
  generatedAt: GENERATED_AT,
  title: "Synthetic manufacturing enterprise seed",
  description: "Coherent ERP, MES, WMS, QMS, EAM, IoT, and supplier-portal demo data for production exception and rescheduling scenarios.",
  scenario: "Customer expedite plus material delay, machine risk, and quality hold for SO-260523-0042.",
  sources: [
    { sourceId: "source-manufacturing-erp-seed", file: "erp.json", system: "ERP" },
    { sourceId: "source-manufacturing-mes-seed", file: "mes.json", system: "MES" },
    { sourceId: "source-manufacturing-wms-seed", file: "wms.json", system: "WMS" },
    { sourceId: "source-manufacturing-qms-seed", file: "qms.json", system: "QMS" },
    { sourceId: "source-manufacturing-eam-seed", file: "eam.json", system: "EAM/CMMS" },
    { sourceId: "source-manufacturing-iot-seed", file: "iot.json", system: "IoT/SCADA" },
    { sourceId: "source-manufacturing-supplier-seed", file: "supplier_portal.json", system: "Supplier Portal" },
    { sourceId: "source-manufacturing-event-seed", file: "scenario_events.json", system: "Manufacturing Event Feed" }
  ],
  counts: {
    customers: customers.length,
    suppliers: suppliers.length,
    materials: materials.length,
    salesOrders: salesOrders.length,
    salesOrderLines: salesOrderLines.length,
    purchaseOrders: purchaseOrders.length,
    plants: plants.length,
    workCenters: workCenters.length,
    machines: machines.length,
    productionOrders: productionOrders.length,
    productionOperations: productionOperations.length,
    inventoryLots: inventoryLots.length,
    reservations: reservations.length,
    qualityLots: qualityLots.length,
    maintenanceWorkOrders: maintenanceWorkOrders.length,
    sensorSamples: sensorSamples.length
  },
  highlightedObjects: {
    salesOrderLineId: "SO-260523-0042-01",
    productionOrderId: "MO-260523-0042",
    materialId: "MAT-M104",
    purchaseOrderId: "PO-260523-0107",
    machineId: atRiskMachine.machineId,
    qualityLotId: "QL-260523-0019"
  }
};

const readme = `# Manufacturing Demo Seed

Generated at: ${GENERATED_AT}

This folder contains synthetic but coherent manufacturing data for the production exception demo:

- ERP: customers, materials, sales orders, sales order lines, purchase orders, suppliers.
- MES: plants, work centers, machines, shifts, routes, production orders, production operations.
- WMS: inventory lots, reservations, transfer options.
- QMS: quality lots and inspections.
- EAM/CMMS: machine health, maintenance work orders, downtime events.
- IoT/SCADA: machine sensor samples.
- Supplier Portal: supplier risk, ASNs, alternate supplier options.

Primary scenario:

1. Sales order line SO-260523-0042-01 is a critical Apex Mobility expedite order.
2. MAT-M104 is short at PLANT-NORTH and PO-260523-0107 is delayed.
3. Machine ${atRiskMachine.machineId} is degraded with high vibration.
4. Quality lot QL-260523-0019 is on hold due to low yield.

Regenerate with:

\`\`\`powershell
cd D:\\windchill\\foundry_platform
npm run manufacturing:seed
\`\`\`
`;

await mkdir(root, { recursive: true });
await Promise.all([
  writeJson(resolve(root, "manifest.json"), manifest),
  writeJson(resolve(root, "erp.json"), {
    generatedAt: GENERATED_AT,
    system: "ERP",
    customers,
    suppliers,
    materials,
    salesOrders,
    salesOrderLines,
    purchaseOrders
  }),
  writeJson(resolve(root, "mes.json"), {
    generatedAt: GENERATED_AT,
    system: "MES",
    plants,
    workCenters,
    machines,
    shifts,
    routes,
    routeOperations,
    productionOrders,
    productionOperations
  }),
  writeJson(resolve(root, "wms.json"), {
    generatedAt: GENERATED_AT,
    system: "WMS",
    inventoryLots,
    reservations,
    transferOptions
  }),
  writeJson(resolve(root, "qms.json"), {
    generatedAt: GENERATED_AT,
    system: "QMS",
    qualityLots,
    inspections
  }),
  writeJson(resolve(root, "eam.json"), {
    generatedAt: GENERATED_AT,
    system: "EAM/CMMS",
    machineHealth,
    maintenanceWorkOrders,
    downtimeEvents
  }),
  writeJson(resolve(root, "iot.json"), {
    generatedAt: GENERATED_AT,
    system: "IoT/SCADA",
    sensorSamples
  }),
  writeJson(resolve(root, "supplier_portal.json"), {
    generatedAt: GENERATED_AT,
    system: "Supplier Portal",
    supplierRisks,
    asns,
    alternateSuppliers
  }),
  writeJson(resolve(root, "scenario_events.json"), {
    generatedAt: GENERATED_AT,
    system: "Manufacturing Event Feed",
    scenarioEvents
  }),
  writeFile(resolve(root, "README.md"), readme, "utf8")
]);

console.log(`Manufacturing seed generated at ${root}`);
console.log(JSON.stringify(manifest.counts, null, 2));
