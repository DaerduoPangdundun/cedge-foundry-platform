/** Textile project contract. Quantities are measured metres; money uses decimal strings. */
export const TEXTILE_APP_KEY = "textile-operations-v1";
export const TEXTILE_STATE_RESOURCE_ID = "textile-business-ledger";
export const TEXTILE_STATE_FILE = "textile-state.json";
export const TEXTILE_ROLES = ["development", "procurement", "production", "quality", "warehouse", "logistics", "sales", "design", "design_review", "finance", "cost", "hr", "manager"] as const;
export type TextileRole = typeof TEXTILE_ROLES[number];
export type TextileValue = string | number | boolean | null | TextileValue[] | { [key: string]: TextileValue };
export interface TextileRecord { id: string; name: string; [key: string]: TextileValue; }
export interface TextileAuditEvent {
  id: string; revision: number; commandId: string; command: string; actor: string;
  occurredAt: string; previousHash: string; hash: string; recordsHash: string; payload: Record<string, unknown>;
}
export interface TextileState {
  schemaVersion: 1; projectId: string; dataClass: "development" | "synthetic_acceptance";
  revision: number; records: Record<string, Record<string, TextileRecord>>;
  events: TextileAuditEvent[];
  idempotency: Record<string, { fingerprint: string; revision: number }>;
}
export interface TextileCommandRequest {
  commandId: string; expectedRevision: number; command: string; payload: Record<string, unknown>;
}
export interface TextileField { id: string; label: string; kind?: "text" | "decimal" | "date" | "select" | "json"; required?: boolean; options?: string[]; }
export interface TextileCommandDefinition { id: string; label: string; module: string; roles: TextileRole[]; fields: TextileField[]; }
export interface TextileEntityDefinition { id: string; label: string; module: string; properties: string[]; mode: "master" | "record" | "controlled" | "derived"; sensitive?: "finance" | "cost" | "hr"; }
export const TEXTILE_MODULES = [
  { id: "M01", name: "布料开发", summary: "开发、打样、确认规格与供应商编码" },
  { id: "M02", name: "采购与供应商", summary: "采购订单、分批到货与供应商跟进" },
  { id: "M03", name: "生产与质量", summary: "确认版本、领退料、完工与质检" },
  { id: "M04", name: "库存与仓库", summary: "卷号、实测米数、预留与盘点" },
  { id: "M05", name: "物流与交付", summary: "分批发货、运单与签收异常" },
  { id: "M06", name: "成本控制", summary: "预计、实际与已结算成本分别记录" },
  { id: "M07", name: "客户与销售跟进", summary: "跟进、寄样、展示与选花记录" },
  { id: "M08", name: "报价、PI与订单", summary: "报价版本与四条独立业务状态" },
  { id: "M09", name: "花型库与辅助审核", summary: "文件版本、标签建议与人工审核" },
  { id: "M10", name: "行政与人事", summary: "人员、岗位、绩效与交接记录" },
  { id: "M11", name: "财务与对账", summary: "到账证明、分次核销与应收余额" },
  { id: "M12", name: "任务与系统治理", summary: "任务、操作审计与审批记录" },
] as const;
function entity(id: string, label: string, module: string, mode: TextileEntityDefinition["mode"], properties: string[], sensitive?: TextileEntityDefinition["sensitive"]): TextileEntityDefinition {
  return { id, label, module, mode, properties: ["id", "name", ...properties], ...(sensitive ? { sensitive } : {}) };
}
export const TEXTILE_ENTITIES: TextileEntityDefinition[] = [
  entity("Customer", "客户", "M07", "master", ["contact", "country", "city", "owner", "requirements", "nextFollowUpAt"]),
  entity("Vendor", "供应商", "M02", "master", ["contact", "category", "paymentTerms", "supplierFabricCode"]),
  entity("FabricDevelopment", "开发需求", "M01", "record", ["use", "qualityRequirements", "targetCost", "owner", "dueAt", "status"]),
  entity("FabricSample", "打样记录", "M01", "record", ["fabricId", "round", "evidence", "testResult", "changeRequest", "physicalLocation"]),
  entity("Fabric", "布料资料", "M01", "controlled", ["composition", "width", "grammage", "process", "color", "specVersion", "status", "confirmationEvidence"]),
  entity("VendorQuote", "供应商报价", "M02", "record", ["vendorId", "fabricId", "supplierFabricCode", "currency", "unit", "unitPrice", "minimumQuantity", "validUntil", "leadTime"]),
  entity("PurchaseOrder", "采购订单", "M02", "controlled", ["vendorId", "fabricId", "specVersion", "quantityM", "receivedM", "status", "currency", "unitPrice", "dueAt", "warehouseId"]),
  entity("PurchaseReceipt", "到货记录", "M02", "controlled", ["purchaseId", "batchId", "quantityM", "rollIds", "evidence", "shortageM"]),
  entity("ProductionTask", "生产任务", "M03", "controlled", ["orderId", "fabricId", "designVersionId", "designSha256", "specVersion", "mode", "vendorId", "quantityM", "status", "issuedM", "returnedM", "consumedM", "outputM", "lossM", "dueAt"]),
  entity("MaterialMovement", "领退料记录", "M03", "controlled", ["taskId", "rollId", "direction", "quantityM"]),
  entity("QualityInspection", "质量检查", "M03", "controlled", ["rollId", "result", "evidence", "notes", "reviewer"]),
  entity("Warehouse", "仓库与库位", "M04", "master", ["zone", "location", "owner"]),
  entity("FabricRoll", "布卷", "M04", "controlled", ["fabricId", "designVersionId", "batchId", "sourceId", "warehouseId", "stockType", "measuredM", "onHandM", "reservedM", "availableM", "qualityState"]),
  entity("StockReservation", "库存预留", "M04", "controlled", ["orderId", "rollId", "quantityM", "status", "shipmentId"]),
  entity("StockMovement", "库存流水", "M04", "controlled", ["rollId", "direction", "quantityM", "sourceId", "warehouseId"]),
  entity("StockAdjustment", "盘点调整申请", "M04", "controlled", ["rollId", "bookM", "actualM", "reason", "status", "requestedBy", "approvedBy"]),
  entity("Shipment", "物流交付", "M05", "controlled", ["orderId", "quantityM", "reservationIds", "rollIds", "status", "carrier", "trackingNumber", "destination", "dueAt", "evidence", "exception"]),
  entity("CostEntry", "成本台账", "M06", "controlled", ["orderId", "stage", "component", "amount", "currency", "evidence", "allocated"], "cost"),
  entity("CostAllocation", "成本分摊", "M06", "controlled", ["costId", "orderId", "amount", "currency", "basis"], "cost"),
  entity("CustomerFollowUp", "客户跟进", "M07", "record", ["customerId", "summary", "owner", "occurredAt", "nextAction", "dueAt", "evidence"]),
  entity("CustomerSample", "寄样与反馈", "M07", "record", ["customerId", "fabricId", "designVersionId", "trackingNumber", "feedback", "evidence"]),
  entity("DesignInteraction", "展示与选花", "M07", "record", ["customerId", "designVersionId", "interaction", "occurredAt", "notes"]),
  entity("Quotation", "报价版本", "M08", "record", ["customerId", "fabricId", "designVersionId", "version", "quantityM", "unitPrice", "currency", "validUntil", "previousVersionId", "confirmationEvidence"]),
  entity("ProformaInvoice", "PI版本", "M08", "record", ["customerId", "quotationId", "version", "currency", "amount", "paymentTerms", "deliveryTerms", "confirmationEvidence"]),
  entity("SalesOrder", "销售订单", "M08", "controlled", ["customerId", "fabricId", "designVersionId", "designSha256", "specVersion", "quantityM", "unitPrice", "currency", "amount", "paidAmount", "balanceAmount", "shippedM", "confirmationState", "productionState", "shippingState", "paymentState", "dueAt", "confirmationEvidence"]),
  entity("Design", "花型", "M09", "master", ["designer", "series", "provenance", "exclusiveCustomerId", "usageRestrictions"]),
  entity("DesignVersion", "花型文件版本", "M09", "controlled", ["designId", "version", "colorway", "resourceId", "fileId", "sha256", "dimensions", "resolution", "colorMode", "classificationState", "publicationState", "suggestedTags", "confirmedTags", "aiError"]),
  entity("DesignReview", "人工审核", "M09", "controlled", ["designVersionId", "reviewer", "decision", "tags", "evidence"]),
  entity("Department", "部门与岗位", "M10", "master", ["manager", "description"], "hr"),
  entity("Employee", "员工资料", "M10", "master", ["departmentId", "position", "manager", "status", "platformUserId"], "hr"),
  entity("EmployeeHandover", "员工交接", "M10", "record", ["employeeId", "customerIds", "taskIds", "designIds", "recipient", "openItems", "deviceReturn", "evidence"], "hr"),
  entity("PerformanceReview", "绩效确认", "M10", "record", ["employeeId", "cycle", "qualityEvidence", "adoptionEvidence", "reviewer", "adjustment", "status"], "hr"),
  entity("PaymentClaim", "客户付款反馈", "M11", "controlled", ["orderId", "amount", "currency", "evidence", "verificationState"], "finance"),
  entity("Receipt", "财务到账记录", "M11", "controlled", ["customerId", "amount", "allocatedAmount", "currency", "bankReference", "evidence", "verifiedBy"], "finance"),
  entity("ReceiptAllocation", "收款核销", "M11", "controlled", ["receiptId", "orderId", "amount", "currency"], "finance"),
  entity("Payable", "应付业务记录", "M11", "record", ["vendorId", "purchaseId", "amount", "currency", "dueAt", "reconciliationEvidence", "status"], "finance"),
  entity("Expense", "费用与报销", "M11", "record", ["amount", "currency", "category", "claimant", "evidence", "status"], "finance"),
  entity("Task", "工作任务", "M12", "record", ["owner", "dueAt", "status", "sourceId", "notes"]),
];
const field = (id: string, label: string, kind: TextileField["kind"] = "text", required = true, options?: string[]): TextileField => ({ id, label, kind, required, ...(options ? { options } : {}) });
const id = field("id", "单据 / 记录编号");
const name = field("name", "名称");
const cmd = (commandId: string, label: string, module: string, roles: TextileRole[], fields: TextileField[]): TextileCommandDefinition => ({ id: commandId, label, module, roles, fields });
export const TEXTILE_COMMANDS: TextileCommandDefinition[] = [
  cmd("create_record", "新增基础资料或业务记录", "M12", ["manager"], [field("entity", "资料类型", "select", true, TEXTILE_ENTITIES.filter(e => ["master", "record"].includes(e.mode)).map(e => e.id)), field("record", "资料内容", "json")]),
  cmd("create_fabric", "建立布料资料", "M01", ["development"], [id, name, field("composition", "成分"), field("width", "幅宽及单位"), field("grammage", "克重及单位"), field("process", "工艺"), field("color", "颜色")]),
  cmd("confirm_fabric", "确认布料规格", "M01", ["development", "quality"], [field("fabricId", "布料编号"), field("specVersion", "确认规格版本"), field("evidence", "确认凭据")]),
  cmd("upload_design_version", "登记花型文件版本", "M09", ["design"], [id, name, field("designId", "花型编号"), field("version", "版本"), field("colorway", "配色"), field("resourceId", "文件资源编号"), field("fileId", "文件编号"), field("sha256", "文件 SHA-256"), field("dimensions", "尺寸及单位"), field("resolution", "分辨率"), field("colorMode", "色彩模式")]),
  cmd("suggest_design_tags", "保存标签建议 / 分类失败", "M09", ["design"], [field("designVersionId", "花型版本编号"), field("tags", "建议标签数组", "json"), field("error", "分类失败原因", "text", false)]),
  cmd("review_design", "人工确认花型与标签", "M09", ["design_review"], [field("designVersionId", "花型版本编号"), field("decision", "审核结果", "select", true, ["approved", "rejected"]), field("tags", "确认标签数组", "json"), field("evidence", "审核说明 / 凭据")]),
  cmd("publish_design", "启用已审核花型", "M09", ["design_review"], [field("designVersionId", "花型版本编号")]),
  cmd("create_order", "建立销售订单", "M08", ["sales"], [id, name, field("customerId", "客户编号"), field("fabricId", "布料编号"), field("designVersionId", "花型版本编号"), field("quantityM", "订单实测米数", "decimal"), field("unitPrice", "每米单价", "decimal"), field("currency", "币种代码"), field("dueAt", "交付日期", "date")]),
  cmd("confirm_order", "确认订单并锁定版本", "M08", ["sales"], [field("orderId", "订单编号"), field("evidence", "客户确认凭据")]),
  cmd("create_purchase", "下采购订单", "M02", ["procurement"], [id, name, field("vendorId", "供应商编号"), field("fabricId", "布料编号"), field("quantityM", "采购米数", "decimal"), field("unitPrice", "每米单价", "decimal"), field("currency", "币种代码"), field("warehouseId", "收货仓库"), field("dueAt", "交货日期", "date")]),
  cmd("approve_purchase", "审批采购订单", "M02", ["manager"], [field("purchaseId", "采购订单编号"), field("evidence", "采购审批凭据")]),
  cmd("receive_purchase", "记录分批到货与实测卷长", "M02", ["warehouse", "procurement"], [id, field("purchaseId", "采购订单编号"), field("batchId", "批次编号"), field("rolls", "布卷数组 [{id,lengthM}]", "json"), field("evidence", "收货凭据")]),
  cmd("inspect_roll", "登记布卷质量结果", "M03", ["quality"], [field("rollId", "卷号"), field("result", "质量状态", "select", true, ["passed", "quarantine", "rejected"]), field("evidence", "质检凭据"), field("notes", "问题与处置", "text", false)]),
  cmd("create_production", "创建生产任务并锁定文件", "M03", ["production"], [id, name, field("orderId", "订单编号"), field("quantityM", "计划产出米数", "decimal"), field("mode", "生产模式", "select", true, ["in_house", "outsourced"]), field("vendorId", "委外供应商编号", "text", false), field("dueAt", "计划完成日期", "date")]),
  cmd("issue_material", "按卷领料", "M03", ["warehouse"], [field("taskId", "生产任务编号"), field("rollId", "原料卷号"), field("quantityM", "领料米数", "decimal")]),
  cmd("return_material", "记录退料", "M03", ["warehouse"], [field("taskId", "生产任务编号"), field("rollId", "原料卷号"), field("quantityM", "退料米数", "decimal")]),
  cmd("complete_production", "记录实际用料、损耗及产出卷", "M03", ["production"], [field("taskId", "生产任务编号"), field("warehouseId", "成品入库仓库"), field("batchId", "成品批次"), field("consumedM", "实际用料米数", "decimal"), field("lossM", "其中损耗米数", "decimal"), field("rolls", "成品卷数组 [{id,lengthM}]", "json"), field("evidence", "完工凭据及差异说明")]),
  cmd("reserve_stock", "按卷预留订单库存", "M04", ["warehouse", "sales"], [id, field("orderId", "订单编号"), field("rollId", "成品卷号"), field("quantityM", "预留米数", "decimal")]),
  cmd("release_reservation", "释放尚未装运的预留", "M04", ["warehouse", "sales"], [field("reservationId", "预留编号")]),
  cmd("transfer_roll", "布卷转仓", "M04", ["warehouse"], [field("rollId", "卷号"), field("warehouseId", "目标仓库"), field("evidence", "调拨说明")]),
  cmd("propose_stock_count", "提出盘点调整", "M04", ["warehouse"], [id, field("rollId", "卷号"), field("actualM", "盘点实测米数", "decimal"), field("reason", "差异原因")]),
  cmd("approve_stock_count", "审批盘点调整", "M04", ["manager"], [field("adjustmentId", "调整申请编号"), field("evidence", "审批说明")]),
  cmd("plan_shipment", "建立分批发货计划", "M05", ["logistics"], [id, name, field("orderId", "订单编号"), field("reservationIds", "预留编号数组", "json"), field("carrier", "承运人"), field("trackingNumber", "运单编号"), field("destination", "收货地点"), field("dueAt", "预计交付日期", "date")]),
  cmd("dispatch_shipment", "确认出库发货", "M05", ["warehouse", "logistics"], [field("shipmentId", "发货单编号"), field("evidence", "出库凭据")]),
  cmd("update_delivery", "更新物流与签收", "M05", ["logistics"], [field("shipmentId", "发货单编号"), field("status", "交付状态", "select", true, ["in_transit", "signed", "exception"]), field("evidence", "签收 / 物流凭据"), field("exception", "异常情况", "text", false)]),
  cmd("record_payment_claim", "记录客户付款反馈", "M08", ["sales"], [id, field("orderId", "订单编号"), field("amount", "客户反馈金额", "decimal"), field("evidence", "客户反馈凭据")]),
  cmd("record_receipt", "财务确认实际到账", "M11", ["finance"], [id, name, field("customerId", "客户编号"), field("amount", "实际到账金额", "decimal"), field("currency", "币种代码"), field("bankReference", "银行 / 现金流水唯一编号"), field("evidence", "实际到账凭据")]),
  cmd("allocate_receipt", "收款核销订单", "M11", ["finance"], [id, field("receiptId", "到账记录编号"), field("orderId", "订单编号"), field("amount", "本次核销金额", "decimal")]),
  cmd("record_cost", "记录分阶段成本", "M06", ["cost", "finance"], [id, name, field("orderId", "关联订单（待分摊可留空）", "text", false), field("stage", "成本阶段", "select", true, ["estimated", "actual", "settled"]), field("component", "成本项目"), field("amount", "成本金额", "decimal"), field("currency", "币种代码"), field("evidence", "来源凭据")]),
  cmd("allocate_cost", "按明确金额分摊成本", "M06", ["cost", "finance"], [field("costId", "成本记录编号"), field("allocations", "分摊数组 [{orderId,amount}]", "json"), field("basis", "分摊依据")]),
];
export interface TextileWorkspaceResponse {
  ok: true; projectId: string; projectName: string; revision: number; dataClass: TextileState["dataClass"];
  roles: TextileRole[]; records: Record<string, TextileRecord[]>;
  events: Omit<TextileAuditEvent, "payload">[]; commands: TextileCommandDefinition[];
  modules: typeof TEXTILE_MODULES; entities: TextileEntityDefinition[];
}
