import { createHash } from "node:crypto";
import {
  TEXTILE_COMMANDS, TEXTILE_ENTITIES, TEXTILE_MODULES,
  type TextileCommandRequest, type TextileRecord, type TextileRole, type TextileState,
  type TextileWorkspaceResponse,
} from "#shared/textile";

export class TextileDomainError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
const zero = "0";
const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/u;
export function canonicalTextileJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalTextileJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalTextileJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
const hash = (value: unknown) => createHash("sha256").update(canonicalTextileJson(value)).digest("hex");
export function textileDecimal(value: unknown, scale: number, positive = false): bigint {
  if (typeof value !== "string" || !new RegExp(`^(0|[1-9][0-9]{0,11})(\\.[0-9]{1,${scale}})?$`, "u").test(value)) {
    throw new TextileDomainError(`数量 / 金额须为非负十进制字符串，最多 ${scale} 位小数。`);
  }
  const [whole, fraction = ""] = value.split(".");
  const result = BigInt(whole!) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, "0"));
  if (positive && result === 0n) throw new TextileDomainError("数量 / 金额必须大于零。");
  return result;
}
export function textileFormat(value: bigint, scale: number): string {
  if (value < 0n) throw new TextileDomainError("业务余额不可为负数。", 409);
  const divisor = 10n ** BigInt(scale);
  const fraction = (value % divisor).toString().padStart(scale, "0").replace(/0+$/u, "");
  return `${value / divisor}${fraction ? `.${fraction}` : ""}`;
}
const metres = (value: unknown, positive = false) => textileDecimal(value, 3, positive);
const money = (value: unknown, positive = false) => textileDecimal(value, 6, positive);
const m = (value: bigint) => textileFormat(value, 3);
const cash = (value: bigint) => textileFormat(value, 6);
const totalPrice = (quantity: unknown, price: unknown) => cash((metres(quantity, true) * money(price, true) + 500n) / 1000n);
function text(value: unknown, label = "字段", allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > 4000) throw new TextileDomainError(`${label}须为有效文字。`);
  return value.trim();
}
function id(value: unknown): string {
  const result = text(value, "编号");
  if (!identifier.test(result) || ["__proto__", "constructor", "prototype"].includes(result)) throw new TextileDomainError("编号只能使用字母、数字、点、冒号、下划线或连字符。");
  return result;
}
function currency(value: unknown): string {
  const result = text(value, "币种").toUpperCase();
  if (!/^[A-Z]{3}$/u.test(result)) throw new TextileDomainError("币种须为三字母代码；不同币种不能直接核销或合并。");
  return result;
}
function date(value: unknown): string {
  const result = text(value, "日期");
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/u.test(result) || !Number.isFinite(Date.parse(result))) throw new TextileDomainError("日期格式无效。");
  return result;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) throw new TextileDomainError("数组须包含 1 至 200 项。");
  return value;
}
function tags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50) throw new TextileDomainError("标签须为数组，最多 50 项。");
  return [...new Set(value.map(item => text(item, "标签")))];
}
function object(value: unknown, allowed?: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TextileDomainError("资料须为对象。");
  const result = value as Record<string, unknown>;
  if (allowed && Object.keys(result).some(key => !allowed.includes(key))) throw new TextileDomainError("资料包含未允许的字段。");
  return result;
}
function table(state: TextileState, entity: string): Record<string, TextileRecord> {
  if (!TEXTILE_ENTITIES.some(definition => definition.id === entity)) throw new TextileDomainError("未知业务资料类型。");
  return state.records[entity]!;
}
function get(state: TextileState, entity: string, recordId: unknown): TextileRecord {
  const result = table(state, entity)[id(recordId)];
  if (!result) throw new TextileDomainError(`${entity} 编号不存在。`, 404);
  return result;
}
function put(state: TextileState, entity: string, record: TextileRecord): TextileRecord {
  const recordId = id(record.id);
  if (Object.hasOwn(table(state, entity), recordId)) throw new TextileDomainError(`${entity} 编号已存在。`, 409);
  table(state, entity)[recordId] = record;
  return record;
}
const moduleRoles: Record<string, TextileRole[]> = {
  M01: ["development"], M02: ["procurement"], M03: ["production", "quality"], M04: ["warehouse"],
  M05: ["logistics"], M06: ["cost", "finance"], M07: ["sales"], M08: ["sales"],
  M09: ["design"], M10: ["hr"], M11: ["finance"], M12: ["manager"],
};
export function textileCommandAllowed(command: string, roles: TextileRole[], payload?: Record<string, unknown>): boolean {
  if (command === "create_record" && payload) {
    const entity = TEXTILE_ENTITIES.find(item => item.id === payload.entity);
    return Boolean(entity && ["master", "record"].includes(entity.mode) && (roles.includes("manager") || moduleRoles[entity.module]?.some(role => roles.includes(role))));
  }
  const definition = TEXTILE_COMMANDS.find(item => item.id === command);
  return Boolean(definition && (roles.includes("manager") || definition.roles.some(role => roles.includes(role))));
}
export function createTextileState(projectId: string, dataClass: TextileState["dataClass"] = "development"): TextileState {
  return { schemaVersion: 1, projectId, dataClass, revision: 0, records: Object.fromEntries(TEXTILE_ENTITIES.map(item => [item.id, {}])), events: [], idempotency: {} };
}
export function validateTextileState(value: unknown, projectId: string): TextileState {
  const state = object(value) as unknown as TextileState;
  if (state.schemaVersion !== 1 || state.projectId !== projectId || !Number.isSafeInteger(state.revision) || state.revision < 0 || !["development", "synthetic_acceptance"].includes(state.dataClass) || !Array.isArray(state.events) || state.events.length !== state.revision) throw new TextileDomainError("纺织台账版本或项目绑定无效。", 409);
  for (const entity of TEXTILE_ENTITIES) object(state.records?.[entity.id]);
  object(state.idempotency);
  let previousHash = "0".repeat(64);
  state.events.forEach((event, index) => {
    const { hash: eventHash, ...content } = event;
    if (event.revision !== index + 1 || event.previousHash !== previousHash || eventHash !== hash(content)) throw new TextileDomainError("台账审计链校验失败。", 409);
    previousHash = eventHash;
  });
  if (state.events.length && state.events.at(-1)!.recordsHash !== hash(state.records)) throw new TextileDomainError("业务资料与审计版本不一致。", 409);
  return state;
}
function rows(state: TextileState, entity: string): TextileRecord[] { return Object.values(table(state, entity)); }
function sumMetres(values: TextileRecord[], field: string): bigint { return values.reduce((sum, item) => sum + metres(item[field]), 0n); }
function activeReservations(state: TextileState, rollId: string) { return rows(state, "StockReservation").filter(item => item.rollId === rollId && item.status === "active"); }
function rollAvailable(state: TextileState, roll: TextileRecord): bigint {
  return roll.qualityState === "passed" ? metres(roll.onHandM) - sumMetres(activeReservations(state, roll.id), "quantityM") : 0n;
}
function refresh(state: TextileState): void {
  for (const roll of rows(state, "FabricRoll")) {
    roll.reservedM = m(sumMetres(activeReservations(state, roll.id), "quantityM"));
    roll.availableM = m(rollAvailable(state, roll));
    if (metres(roll.reservedM) > metres(roll.onHandM)) throw new TextileDomainError("库存预留超过实物库存。", 409);
  }
  for (const order of rows(state, "SalesOrder")) {
    const paid = rows(state, "ReceiptAllocation").filter(item => item.orderId === order.id).reduce((sum, item) => sum + money(item.amount), 0n);
    order.paidAmount = cash(paid);
    order.balanceAmount = cash(money(order.amount) - paid);
    order.paymentState = paid === 0n ? "unpaid" : paid === money(order.amount) ? "paid" : "partial";
    const shipments = rows(state, "Shipment").filter(item => item.orderId === order.id && item.status !== "planned");
    order.shippedM = m(sumMetres(shipments, "quantityM"));
    order.shippingState = metres(order.shippedM) === 0n ? "unshipped" : metres(order.shippedM) === metres(order.quantityM) ? "shipped" : "partial";
    const tasks = rows(state, "ProductionTask").filter(item => item.orderId === order.id);
    order.productionState = tasks.length === 0 ? "unplanned" : tasks.every(item => item.status === "completed") ? "completed" : tasks.some(item => item.status === "in_progress") ? "in_progress" : "planned";
  }
  for (const receipt of rows(state, "Receipt")) receipt.allocatedAmount = cash(rows(state, "ReceiptAllocation").filter(item => item.receiptId === receipt.id).reduce((sum, item) => sum + money(item.amount), 0n));
}
function confirmedOrder(state: TextileState, value: unknown): TextileRecord {
  const order = get(state, "SalesOrder", value);
  if (order.confirmationState !== "confirmed") throw new TextileDomainError("订单尚未获得客户确认。", 409);
  return order;
}
function movement(state: TextileState, roll: TextileRecord, commandId: string, direction: string, quantity: bigint, sourceId: string): void {
  put(state, "StockMovement", { id: `move:${commandId}:${roll.id}`, name: direction, rollId: roll.id, direction, quantityM: m(quantity), sourceId, warehouseId: roll.warehouseId! });
}
function rollInputs(value: unknown): { id: string; lengthM: string }[] {
  const result = list(value).map(item => {
    const record = object(item, ["id", "lengthM"]);
    return { id: id(record.id), lengthM: m(metres(record.lengthM, true)) };
  });
  if (new Set(result.map(item => item.id)).size !== result.length) throw new TextileDomainError("同批次包含重复卷号。", 409);
  return result;
}
function createRolls(state: TextileState, rolls: { id: string; lengthM: string }[], basis: Record<string, string>, commandId: string): bigint {
  let quantity = 0n;
  for (const roll of rolls) {
    const created = put(state, "FabricRoll", { ...basis, id: roll.id, name: roll.id, measuredM: roll.lengthM, onHandM: roll.lengthM, reservedM: zero, availableM: zero, qualityState: "quarantine" });
    quantity += metres(roll.lengthM);
    movement(state, created, commandId, "receipt", metres(roll.lengthM), basis.sourceId!);
  }
  return quantity;
}
function createBusinessRecord(state: TextileState, payload: Record<string, unknown>, actor: string): void {
  const entity = TEXTILE_ENTITIES.find(item => item.id === payload.entity);
  if (!entity || !["master", "record"].includes(entity.mode)) throw new TextileDomainError("受控单据必须通过专用业务操作建立。");
  const input = object(payload.record, entity.properties);
  const record: TextileRecord = { id: id(input.id), name: text(input.name, "名称") };
  for (const [key, value] of Object.entries(input)) if (!["id", "name"].includes(key)) record[key] = text(value, key, true);
  const foreignKeys: Record<string, string> = { customerId: "Customer", vendorId: "Vendor", fabricId: "Fabric", designId: "Design", designVersionId: "DesignVersion", employeeId: "Employee", departmentId: "Department", quotationId: "Quotation", purchaseId: "PurchaseOrder" };
  for (const [key, target] of Object.entries(foreignKeys)) if (record[key]) get(state, target, record[key]);
  if (entity.id === "DesignInteraction" && !["viewed", "selected"].includes(String(record.interaction))) throw new TextileDomainError("展示和选花只记录 viewed / selected；购买统计由确认订单计算。");
  if (["Payable", "Expense", "PerformanceReview", "EmployeeHandover"].includes(entity.id)) record.status = "draft";
  if (entity.id === "Employee") record.status = "active";
  for (const key of ["amount", "unitPrice", "targetCost"]) if (record[key]) record[key] = cash(money(record[key], true));
  if (record.currency) record.currency = currency(record.currency);
  if (record.dueAt) record.dueAt = date(record.dueAt);
  record.createdBy = actor;
  put(state, entity.id, record);
}
export function applyTextileCommand(source: TextileState, request: TextileCommandRequest, context: { projectId: string; actor: string; roles: TextileRole[]; occurredAt: string }): { state: TextileState; replayed: boolean } {
  validateTextileState(source, context.projectId);
  id(request.commandId);
  if (!textileCommandAllowed(request.command, context.roles, request.payload)) throw new TextileDomainError("当前岗位无权执行这项业务操作。", 403);
  const definition = TEXTILE_COMMANDS.find(item => item.id === request.command)!;
  const p = object(request.payload, definition.fields.map(item => item.id));
  for (const field of definition.fields) {
    if (field.required && (p[field.id] === undefined || p[field.id] === null || p[field.id] === "")) throw new TextileDomainError(`${field.label}不能为空。`);
    if (field.kind === "select" && p[field.id] !== undefined && !field.options?.includes(String(p[field.id]))) throw new TextileDomainError(`${field.label}选项无效。`);
  }
  const key = `${context.actor}:${request.commandId}`;
  const fingerprint = hash({ actor: context.actor, command: request.command, payload: p });
  const previous = source.idempotency[key];
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw new TextileDomainError("同一操作编号不能用于不同内容。", 409);
    return { state: source, replayed: true };
  }
  if (source.revision !== request.expectedRevision) throw new TextileDomainError("台账已更新，请刷新后重试。", 409);
  if (source.events.length >= 10000) throw new TextileDomainError("试点台账已达 10000 次操作，须迁移至分区事件存储后继续。", 409);
  const state = structuredClone(source);
  const commandId = request.commandId;
  switch (request.command) {
    case "create_record": createBusinessRecord(state, p, context.actor); break;
    case "create_fabric": {
      put(state, "Fabric", { id: id(p.id), name: text(p.name), composition: text(p.composition), width: text(p.width), grammage: text(p.grammage), process: text(p.process), color: text(p.color), specVersion: "", status: "unconfirmed", confirmationEvidence: "" }); break;
    }
    case "confirm_fabric": {
      const fabric = get(state, "Fabric", p.fabricId);
      if (fabric.status === "confirmed") throw new TextileDomainError("确认规格不可覆盖；变更须建立新布料规格编号。", 409);
      fabric.status = "confirmed"; fabric.specVersion = text(p.specVersion); fabric.confirmationEvidence = text(p.evidence); break;
    }
    case "upload_design_version": {
      get(state, "Design", p.designId);
      if (!/^[a-f0-9]{64}$/u.test(text(p.sha256))) throw new TextileDomainError("文件 SHA-256 无效。");
      if (rows(state, "DesignVersion").some(item => item.designId === p.designId && item.version === p.version && item.colorway === p.colorway)) throw new TextileDomainError("花型、版本与配色组合已存在。", 409);
      put(state, "DesignVersion", { id: id(p.id), name: text(p.name), designId: id(p.designId), version: text(p.version), colorway: text(p.colorway), resourceId: id(p.resourceId), fileId: id(p.fileId), sha256: text(p.sha256), dimensions: text(p.dimensions), resolution: text(p.resolution), colorMode: text(p.colorMode), classificationState: "pending", publicationState: "draft", suggestedTags: [], confirmedTags: [], aiError: "" }); break;
    }
    case "suggest_design_tags": {
      const version = get(state, "DesignVersion", p.designVersionId);
      if (version.classificationState === "approved") throw new TextileDomainError("人工确认后的标签不可由自动建议覆盖。", 409);
      version.suggestedTags = tags(p.tags); version.aiError = p.error ? text(p.error) : "";
      version.classificationState = p.error ? "manual_required" : "review_required"; break;
    }
    case "review_design": {
      const version = get(state, "DesignVersion", p.designVersionId);
      version.classificationState = text(p.decision); version.confirmedTags = tags(p.tags);
      if (p.decision === "rejected") version.publicationState = "draft";
      put(state, "DesignReview", { id: `review:${commandId}`, name: String(p.decision), designVersionId: version.id, reviewer: context.actor, decision: text(p.decision), tags: tags(p.tags), evidence: text(p.evidence) }); break;
    }
    case "publish_design": {
      const version = get(state, "DesignVersion", p.designVersionId);
      if (version.classificationState !== "approved") throw new TextileDomainError("花型必须经人工审核通过后启用。", 409);
      version.publicationState = "internal"; break;
    }
    case "create_order": {
      get(state, "Customer", p.customerId); get(state, "Fabric", p.fabricId); get(state, "DesignVersion", p.designVersionId);
      put(state, "SalesOrder", { id: id(p.id), name: text(p.name), customerId: id(p.customerId), fabricId: id(p.fabricId), designVersionId: id(p.designVersionId), quantityM: m(metres(p.quantityM, true)), unitPrice: cash(money(p.unitPrice, true)), currency: currency(p.currency), amount: totalPrice(p.quantityM, p.unitPrice), paidAmount: zero, balanceAmount: totalPrice(p.quantityM, p.unitPrice), shippedM: zero, confirmationState: "draft", productionState: "unplanned", shippingState: "unshipped", paymentState: "unpaid", dueAt: date(p.dueAt), confirmationEvidence: "", designSha256: "", specVersion: "" }); break;
    }
    case "confirm_order": {
      const order = get(state, "SalesOrder", p.orderId);
      if (order.confirmationState !== "draft") throw new TextileDomainError("订单已确认。", 409);
      const fabric = get(state, "Fabric", order.fabricId); const version = get(state, "DesignVersion", order.designVersionId);
      const design = get(state, "Design", version.designId);
      if (fabric.status !== "confirmed" || version.classificationState !== "approved" || version.publicationState !== "internal") throw new TextileDomainError("订单需要已确认布料规格与已启用的审核花型。", 409);
      if (design.exclusiveCustomerId && design.exclusiveCustomerId !== order.customerId) throw new TextileDomainError("客户无权使用这款专属花型。", 403);
      order.confirmationState = "confirmed"; order.confirmationEvidence = text(p.evidence);
      order.designSha256 = version.sha256!; order.specVersion = fabric.specVersion!; break;
    }
    case "create_purchase": {
      get(state, "Vendor", p.vendorId); get(state, "Warehouse", p.warehouseId);
      const fabric = get(state, "Fabric", p.fabricId);
      if (fabric.status !== "confirmed") throw new TextileDomainError("采购须引用已确认规格。", 409);
      put(state, "PurchaseOrder", { id: id(p.id), name: text(p.name), vendorId: id(p.vendorId), fabricId: fabric.id, specVersion: fabric.specVersion!, quantityM: m(metres(p.quantityM, true)), receivedM: zero, status: "draft", currency: currency(p.currency), unitPrice: cash(money(p.unitPrice, true)), dueAt: date(p.dueAt), warehouseId: id(p.warehouseId) }); break;
    }
    case "approve_purchase": {
      const purchase = get(state, "PurchaseOrder", p.purchaseId);
      if (purchase.status !== "draft") throw new TextileDomainError("采购单已审批。", 409);
      purchase.status = "ordered"; purchase.approvalEvidence = text(p.evidence); purchase.approvedBy = context.actor; break;
    }
    case "receive_purchase": {
      const purchase = get(state, "PurchaseOrder", p.purchaseId); const rolls = rollInputs(p.rolls);
      if (!["ordered", "partial"].includes(String(purchase.status))) throw new TextileDomainError("采购单尚未审批或已收齐。", 409);
      const quantity = rolls.reduce((sum, item) => sum + metres(item.lengthM), 0n);
      if (metres(purchase.receivedM) + quantity > metres(purchase.quantityM)) throw new TextileDomainError("实际到货超过订单余量，须先处理采购变更。", 409);
      createRolls(state, rolls, { fabricId: String(purchase.fabricId), designVersionId: "", batchId: id(p.batchId), sourceId: purchase.id, warehouseId: String(purchase.warehouseId), stockType: "raw" }, commandId);
      purchase.receivedM = m(metres(purchase.receivedM) + quantity); purchase.status = purchase.receivedM === purchase.quantityM ? "received" : "partial";
      put(state, "PurchaseReceipt", { id: id(p.id), name: id(p.id), purchaseId: purchase.id, batchId: id(p.batchId), quantityM: m(quantity), rollIds: rolls.map(item => item.id), evidence: text(p.evidence), shortageM: m(metres(purchase.quantityM) - metres(purchase.receivedM)) }); break;
    }
    case "inspect_roll": {
      const roll = get(state, "FabricRoll", p.rollId); roll.qualityState = text(p.result);
      put(state, "QualityInspection", { id: `qc:${commandId}`, name: text(p.result), rollId: roll.id, result: text(p.result), evidence: text(p.evidence), notes: p.notes ? text(p.notes) : "", reviewer: context.actor }); break;
    }
    case "create_production": {
      const order = confirmedOrder(state, p.orderId);
      if (p.mode === "outsourced") get(state, "Vendor", p.vendorId);
      const planned = sumMetres(rows(state, "ProductionTask").filter(item => item.orderId === order.id), "quantityM") + metres(p.quantityM, true);
      if (planned > metres(order.quantityM)) throw new TextileDomainError("生产计划超过订单数量，须单独建立补库 / 补产订单。", 409);
      put(state, "ProductionTask", { id: id(p.id), name: text(p.name), orderId: order.id, fabricId: order.fabricId!, designVersionId: order.designVersionId!, designSha256: order.designSha256!, specVersion: order.specVersion!, mode: text(p.mode), vendorId: p.vendorId ? id(p.vendorId) : "", quantityM: m(metres(p.quantityM, true)), status: "planned", issuedM: zero, returnedM: zero, consumedM: zero, outputM: zero, lossM: zero, dueAt: date(p.dueAt) }); break;
    }
    case "issue_material": case "return_material": {
      const task = get(state, "ProductionTask", p.taskId); const roll = get(state, "FabricRoll", p.rollId); const quantity = metres(p.quantityM, true);
      if (task.status === "completed" || roll.stockType !== "raw" || roll.fabricId !== task.fabricId) throw new TextileDomainError("生产任务或原料卷不允许这项领退料操作。", 409);
      const returning = request.command === "return_material";
      if (returning) {
        const movements = rows(state, "MaterialMovement").filter(item => item.taskId === task.id && item.rollId === roll.id);
        const outstanding = movements.reduce((sum, item) => sum + (item.direction === "issue" ? metres(item.quantityM) : -metres(item.quantityM)), 0n);
        if (quantity > outstanding) throw new TextileDomainError("退料超过该任务从该卷领用的余量。", 409);
        roll.onHandM = m(metres(roll.onHandM) + quantity); task.returnedM = m(metres(task.returnedM) + quantity);
      } else {
        if (quantity > rollAvailable(state, roll)) throw new TextileDomainError("可用原料不足或尚未通过质检。", 409);
        roll.onHandM = m(metres(roll.onHandM) - quantity); task.issuedM = m(metres(task.issuedM) + quantity); task.status = "in_progress";
      }
      put(state, "MaterialMovement", { id: `material:${commandId}`, name: returning ? "return" : "issue", taskId: task.id, rollId: roll.id, direction: returning ? "return" : "issue", quantityM: m(quantity) });
      movement(state, roll, commandId, returning ? "return" : "issue", quantity, task.id); break;
    }
    case "complete_production": {
      const task = get(state, "ProductionTask", p.taskId); get(state, "Warehouse", p.warehouseId);
      if (task.status !== "in_progress") throw new TextileDomainError("只能完成已领料且尚未完工的任务。", 409);
      const consumed = metres(p.consumedM, true); const loss = metres(p.lossM); const rolls = rollInputs(p.rolls);
      if (consumed !== metres(task.issuedM) - metres(task.returnedM) || loss > consumed) throw new TextileDomainError("实际用料须与领料减退料一致，损耗不能超过用料。", 409);
      const output = createRolls(state, rolls, { fabricId: String(task.fabricId), designVersionId: String(task.designVersionId), batchId: id(p.batchId), sourceId: task.id, warehouseId: id(p.warehouseId), stockType: "finished" }, commandId);
      task.consumedM = m(consumed); task.lossM = m(loss); task.outputM = m(output); task.status = "completed"; task.completionEvidence = text(p.evidence);
      // Input and output metres are measured separately; shrinkage/stretch is not a fixed conversion.
      task.yieldDifferenceM = m(output < consumed ? consumed - output : output - consumed); task.yieldDifferenceDirection = output < consumed ? "shrinkage" : "stretch"; break;
    }
    case "reserve_stock": {
      const order = confirmedOrder(state, p.orderId); const roll = get(state, "FabricRoll", p.rollId); const quantity = metres(p.quantityM, true);
      const reserved = sumMetres(rows(state, "StockReservation").filter(item => item.orderId === order.id && item.status === "active"), "quantityM");
      if (roll.stockType !== "finished" || roll.fabricId !== order.fabricId || roll.designVersionId !== order.designVersionId || quantity > rollAvailable(state, roll) || quantity + reserved + metres(order.shippedM) > metres(order.quantityM)) throw new TextileDomainError("成品规格 / 花型版本不匹配，或可预留数量不足。", 409);
      put(state, "StockReservation", { id: id(p.id), name: id(p.id), orderId: order.id, rollId: roll.id, quantityM: m(quantity), status: "active", shipmentId: "" }); break;
    }
    case "release_reservation": {
      const reservation = get(state, "StockReservation", p.reservationId);
      if (reservation.status !== "active" || reservation.shipmentId) throw new TextileDomainError("只有尚未装运的有效预留可以释放。", 409);
      reservation.status = "released"; break;
    }
    case "transfer_roll": {
      const roll = get(state, "FabricRoll", p.rollId); get(state, "Warehouse", p.warehouseId);
      if (activeReservations(state, roll.id).some(item => item.shipmentId)) throw new TextileDomainError("已进入装运计划的布卷不能转仓。", 409);
      roll.warehouseId = id(p.warehouseId); movement(state, roll, commandId, "transfer", metres(roll.onHandM), text(p.evidence)); break;
    }
    case "propose_stock_count": {
      const roll = get(state, "FabricRoll", p.rollId);
      put(state, "StockAdjustment", { id: id(p.id), name: id(p.id), rollId: roll.id, bookM: String(roll.onHandM), actualM: m(metres(p.actualM)), reason: text(p.reason), status: "pending", requestedBy: context.actor, approvedBy: "" }); break;
    }
    case "approve_stock_count": {
      const adjustment = get(state, "StockAdjustment", p.adjustmentId); const roll = get(state, "FabricRoll", adjustment.rollId);
      if (adjustment.status !== "pending" || adjustment.requestedBy === context.actor) throw new TextileDomainError("盘点调整需要另一名管理人员审批。", 403);
      if (roll.onHandM !== adjustment.bookM || metres(adjustment.actualM) < sumMetres(activeReservations(state, roll.id), "quantityM")) throw new TextileDomainError("盘点基准已变化，或调整会侵占已预留库存。", 409);
      const oldQuantity = metres(roll.onHandM); const actual = metres(adjustment.actualM);
      roll.onHandM = m(actual); adjustment.status = "approved"; adjustment.approvedBy = context.actor; adjustment.approvalEvidence = text(p.evidence);
      movement(state, roll, commandId, actual >= oldQuantity ? "adjust_in" : "adjust_out", actual >= oldQuantity ? actual - oldQuantity : oldQuantity - actual, adjustment.id); break;
    }
    case "plan_shipment": {
      const order = confirmedOrder(state, p.orderId); const reservationIds = list(p.reservationIds).map(id);
      if (new Set(reservationIds).size !== reservationIds.length) throw new TextileDomainError("装运预留编号重复。", 409);
      const reservations = reservationIds.map(value => get(state, "StockReservation", value));
      const warehouses = new Set(reservations.map(item => get(state, "FabricRoll", item.rollId).warehouseId));
      if (warehouses.size !== 1 || reservations.some(item => item.orderId !== order.id || item.status !== "active" || item.shipmentId)) throw new TextileDomainError("装运须使用同一订单、同一仓库且尚未装运的有效预留。", 409);
      const shipment = put(state, "Shipment", { id: id(p.id), name: text(p.name), orderId: order.id, quantityM: m(sumMetres(reservations, "quantityM")), reservationIds, rollIds: reservations.map(item => String(item.rollId)), status: "planned", carrier: text(p.carrier), trackingNumber: text(p.trackingNumber), destination: text(p.destination), dueAt: date(p.dueAt), evidence: "", exception: "" });
      for (const reservation of reservations) reservation.shipmentId = shipment.id; break;
    }
    case "dispatch_shipment": {
      const shipment = get(state, "Shipment", p.shipmentId);
      if (shipment.status !== "planned") throw new TextileDomainError("发货单已出库。", 409);
      for (const value of shipment.reservationIds as string[]) {
        const reservation = get(state, "StockReservation", value); const roll = get(state, "FabricRoll", reservation.rollId); const quantity = metres(reservation.quantityM, true);
        if (reservation.status !== "active" || reservation.shipmentId !== shipment.id || roll.qualityState !== "passed" || metres(roll.onHandM) < quantity) throw new TextileDomainError("装运库存预留或质检状态已变化。", 409);
        roll.onHandM = m(metres(roll.onHandM) - quantity); reservation.status = "shipped";
        // Multiple reservations may refer to one roll, so movement identity includes reservation ID.
        movement(state, roll, `${commandId}:${reservation.id}`, "shipment", quantity, shipment.id);
      }
      shipment.status = "dispatched"; shipment.evidence = text(p.evidence); break;
    }
    case "update_delivery": {
      const shipment = get(state, "Shipment", p.shipmentId);
      if (!["dispatched", "in_transit", "exception"].includes(String(shipment.status))) throw new TextileDomainError("发货单尚未出库或已签收。", 409);
      if (p.status === "exception" && !p.exception) throw new TextileDomainError("须填写物流异常情况。");
      shipment.status = text(p.status); shipment.evidence = text(p.evidence); shipment.exception = p.exception ? text(p.exception) : ""; break;
    }
    case "record_payment_claim": {
      const order = confirmedOrder(state, p.orderId);
      put(state, "PaymentClaim", { id: id(p.id), name: id(p.id), orderId: order.id, amount: cash(money(p.amount, true)), currency: order.currency!, evidence: text(p.evidence), verificationState: "unverified" }); break;
    }
    case "record_receipt": {
      get(state, "Customer", p.customerId);
      if (rows(state, "Receipt").some(item => item.bankReference === text(p.bankReference))) throw new TextileDomainError("这笔银行 / 现金流水已经登记。", 409);
      put(state, "Receipt", { id: id(p.id), name: text(p.name), customerId: id(p.customerId), amount: cash(money(p.amount, true)), allocatedAmount: zero, currency: currency(p.currency), bankReference: text(p.bankReference), evidence: text(p.evidence), verifiedBy: context.actor }); break;
    }
    case "allocate_receipt": {
      const receipt = get(state, "Receipt", p.receiptId); const order = confirmedOrder(state, p.orderId); const amount = money(p.amount, true);
      if (receipt.customerId !== order.customerId || receipt.currency !== order.currency || amount > money(receipt.amount) - money(receipt.allocatedAmount) || amount > money(order.balanceAmount)) throw new TextileDomainError("核销客户 / 币种不一致，或金额超过可核销余量。", 409);
      put(state, "ReceiptAllocation", { id: id(p.id), name: id(p.id), receiptId: receipt.id, orderId: order.id, amount: cash(amount), currency: order.currency! }); break;
    }
    case "record_cost": {
      if (p.orderId) {
        const order = get(state, "SalesOrder", p.orderId);
        if (order.currency !== currency(p.currency)) throw new TextileDomainError("订单成本币种不同，须先记录独立汇率换算凭据。", 409);
      }
      put(state, "CostEntry", { id: id(p.id), name: text(p.name), orderId: p.orderId ? id(p.orderId) : "", stage: text(p.stage), component: text(p.component), amount: cash(money(p.amount, true)), currency: currency(p.currency), evidence: text(p.evidence), allocated: false }); break;
    }
    case "allocate_cost": {
      const cost = get(state, "CostEntry", p.costId);
      if (cost.allocated || cost.orderId) throw new TextileDomainError("已分摊或直接归属订单的成本不能重复分摊。", 409);
      const allocations = list(p.allocations).map(value => object(value, ["orderId", "amount"]));
      if (new Set(allocations.map(item => id(item.orderId))).size !== allocations.length || allocations.reduce((sum, item) => sum + money(item.amount, true), 0n) !== money(cost.amount)) throw new TextileDomainError("分摊订单不能重复，金额合计须严格等于成本金额。", 409);
      allocations.forEach((item, index) => {
        const order = get(state, "SalesOrder", item.orderId);
        if (order.currency !== cost.currency) throw new TextileDomainError("跨币种成本不能直接分摊。", 409);
        put(state, "CostAllocation", { id: `cost:${commandId}:${index}`, name: cost.name, costId: cost.id, orderId: order.id, amount: cash(money(item.amount)), currency: cost.currency!, basis: text(p.basis) });
      });
      cost.allocated = true; break;
    }
    default: throw new TextileDomainError("未知纺织业务操作。");
  }
  refresh(state);
  state.revision += 1;
  const content = { id: `event:${state.revision}`, revision: state.revision, commandId, command: request.command, actor: context.actor, occurredAt: date(context.occurredAt), previousHash: state.events.at(-1)?.hash ?? "0".repeat(64), recordsHash: hash(state.records), payload: structuredClone(p) };
  state.events.push({ ...content, hash: hash(content) });
  state.idempotency[key] = { fingerprint, revision: state.revision };
  return { state, replayed: false };
}
export function textileWorkspace(state: TextileState, roles: TextileRole[], projectName: string): TextileWorkspaceResponse {
  const allowedEntities = TEXTILE_ENTITIES.filter(entity => roles.includes("manager") || !entity.sensitive || entity.sensitive === "finance" && roles.includes("finance") || entity.sensitive === "cost" && (roles.includes("cost") || roles.includes("finance")) || entity.sensitive === "hr" && roles.includes("hr"));
  const records = Object.fromEntries(allowedEntities.map(entity => [entity.id, rows(state, entity.id).map(item => ({ ...item }))]));
  // Sales sees the order's verified balance but never bank details or personnel/cost records.
  return { ok: true, projectId: state.projectId, projectName, revision: state.revision, dataClass: state.dataClass, roles,
    records, events: roles.includes("manager") ? state.events.slice(-100).map(({ payload: _payload, ...event }) => event) : [],
    commands: TEXTILE_COMMANDS.filter(command => command.id === "create_record" || textileCommandAllowed(command.id, roles)), modules: TEXTILE_MODULES, entities: allowedEntities };
}
