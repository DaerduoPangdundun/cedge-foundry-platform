import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {AgentConversationEvidenceCheckpoint, AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {authorizedCadConversationFactsForOutput} from "../../agents/context/platform_agent_conversation_evidence.js";
import {cadBoqMeasurementBasis, cadBoqUnitContract, type NativeSegmentSpecKind} from "../../../presets/core/platform_core_runtime_cad_boq_measurement_basis.js";

type Row = Record<string, unknown>;
type Evidence = {id: string; result: Row; historical: boolean; sourceRunId?: string};
const nativeUnitContract = cadBoqUnitContract([]);
const nativeQuantityUnits = nativeUnitContract.businessQuantity.bySpecKind;
const legacyQuantityUnits = {diameter_nominal: nativeQuantityUnits.diameter_nominal, section_size: nativeQuantityUnits.section_size};
const topics: Record<string, string> = {
  units: "以已知尺寸或正式單位宣告校準比例，核對原生單位來源，再重跑候選取量。",
  annotation_association: "對照原圖的規格文字、引線及連接位置，核對標註實際屬於哪一管段；距離較近只是一項候選證據。",
  segment_boundaries: "核對相鄰不同規格的分界位置、分支及重疊；中點分段規則仍需工程覆核。",
  physical_scope: "以圖例、設計說明及清單規則確認構件分類、材質、連接方式，以及管件、設備、保溫和安裝的涵蓋範圍。",
  unannotated_geometry: "另行核對阻斷目標、未標註幾何及未選取分段，保留未確定數量。",
  pricing: "演示價只用於選定的量測分段；正式計價前須核對計價單位、單價來源、工作內容及重複計量。",
  professional_review: "由具名覆核人確認來源、量測及工程範圍後，另行記錄審批；目前候選清單不能直接當作正式工程量。"
};
function requireFact(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`CAD BoQ evidence: ${message}`);
}
function row(value: unknown): Row {
  requireFact(value && typeof value === "object" && !Array.isArray(value), "expected typed object");
  return value as Row;
}
function label(value: unknown): string {
  requireFact(typeof value === "string" && value.length > 0 && value.length <= 8192, "invalid source label or identity");
  return value;
}
function count(value: unknown): number {
  requireFact(Number.isSafeInteger(value) && Number(value) >= 0, "invalid count"); return Number(value);
}
// Escape source labels as data; do not translate, interpret, linkify or execute them.
function cell(value: unknown): string {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#!|]/g, character => `&#${character.charCodeAt(0)};`).replace(/[\r\n\u2028\u2029]/g, "&#10;");
}
function sameFields(left: Row, right: Row, keys: readonly string[]): boolean {
  return keys.every(key => isDeepStrictEqual(left[key], right[key]));
}
function isNativeSpecKind(value: unknown): value is NativeSegmentSpecKind {
  return typeof value === "string" && Object.hasOwn(nativeQuantityUnits, value);
}
function interpretation(value: unknown): Row {
  const qi = row(value), units = row(qi.unitContract), source = row(units.sourceSpecificationUnit);
  const quantityUnits = row(row(units.businessQuantity).bySpecKind);
  requireFact(qi.unitCalibrationConfirmed === false && qi.annotationAssociationApproved === false,
    "unsupported approval state");
  requireFact(source.field === "spec_segments.unit" && source.role === "unit_of_specification_values"
    && units.sourceUnitIsNotBusinessQuantityUnit === true, "source and business unit roles missing");
  requireFact(row(units.normalizedLength).quantityUnit === nativeUnitContract.normalizedLength.quantityUnit
    && row(units.normalizedLateralArea).quantityUnit === nativeUnitContract.normalizedLateralArea.quantityUnit
    && (isDeepStrictEqual(quantityUnits, nativeQuantityUnits) || isDeepStrictEqual(quantityUnits, legacyQuantityUnits)),
    "unsupported measurement units");
  requireFact(Array.isArray(source.observedValues) && source.observedValues.every(value => typeof value === "string"), "invalid source unit observations");
  const unknown = row(qi.unknownQuantitySemantics), scope = row(qi.physicalComponentScope);
  requireFact(unknown.value === null && unknown.state === "unknown" && unknown.zeroEstablished === false
    && unknown.nonzeroEstablished === false, "unknown quantity semantics missing");
  requireFact(scope.status === "unconfirmed" && scope.includedComponentClasses === null && scope.excludedComponentClasses === null
    && scope.measurementMethodEstablishesComponentCoverage === false, "physical component scope is not established");
  requireFact(Array.isArray(qi.measurementBases) && qi.measurementBases.length > 0
    && qi.measurementBases.length <= Object.keys(quantityUnits).length, "measurement bases missing");
  const kinds = new Set<NativeSegmentSpecKind>();
  for (const value of qi.measurementBases) {
    const basis = row(value), kind = basis.specKind;
    requireFact(isNativeSpecKind(kind) && Object.hasOwn(quantityUnits, kind) && !kinds.has(kind), "unsupported or duplicate measurement basis");
    kinds.add(kind);
    const expected = cadBoqMeasurementBasis(kind);
    requireFact(sameFields(basis, expected, Object.keys(expected)), "measurement formula contract changed");
  }
  return qi;
}
function validateEvidence(e: Evidence): void {
  const r = e.result, prepared = r.operation === "prepare_boq";
  requireFact(prepared || r.operation === "boq_candidates", "unsupported operation");
  const source = e.historical ? row(r.source) : r;
  const sha = e.historical ? source.sha256 : source.sourceSha256;
  requireFact(typeof sha === "string" && /^[a-f0-9]{64}$/i.test(sha), "invalid source SHA256");
  const page = row(r.page), snapshot = label(source.snapshotId);
  requireFact(page.snapshotId === snapshot && page.sourceSha256 === sha, "page/source identity mismatch");
  const lines = e.historical ? r.lineFacts : r.lines;
  requireFact(Array.isArray(lines) && lines.length <= 200, "missing complete business page");
  const offset = count(page.offset), total = count(page.totalRows);
  requireFact(page.returnedRows === lines.length && offset + lines.length <= total
    && page.nextOffset === (offset + lines.length < total ? offset + lines.length : null), "inconsistent page coverage");
  const qi = interpretation(r.quantityInterpretation), blocked = row(r.blockedScope);
  requireFact(qi.scope === (prepared ? "selected_lines" : "complete_native_candidate_table"), "unsupported measurement scope");
  requireFact(blocked.countUnit === "target" && blocked.blockedQuantity === null && blocked.unannotatedQuantity === null
    && blocked.wholeLayerAbsenceEstablished === false, "blocked scope is not typed");
  count(blocked.blockedTargetCount);
  if (e.historical) {
    requireFact(r.schema === "cad-historical-native-segment-facts-v1" && source.table === "spec_segments"
      && row(r.reviewBoundary).historicalOnly === true && row(r.reviewBoundary).currentSourceRevalidated === false, "historical fact scope missing");
    return;
  }
  requireFact(r.ok === true && r.kind === "agent_cad" && r.sourceTable === "spec_segments"
    && r.schema === (prepared ? "cad-boq-segment-preparation-v1" : "cad-boq-segment-candidates-v1"), "unsupported native result schema");
  requireFact((prepared ? r.sourceReadComplete : r.sourceTableReadComplete) === true
    && r.drawingBoqComplete === false && r.automaticPromotionAllowed === false && r.approvedQuantity === null,
    "source read or review boundary missing");
  count(r.sourceRowsRead);
  for (const value of lines) requireFact(row(value).sourceSha256 === undefined || row(value).sourceSha256 === sha, "foreign line source");
  if (prepared) {
    label(r.sourceSnapshotId);
    requireFact(r.professionalQuantityApproval === false && r.classificationApproved === false
      && r.humanReviewPerformed === false && r.installedQuantity === null && r.projectBudget === null, "prepared approval boundary missing");
  }
}
function selectEvidence(ids: string[], context: {toolCalls: AgentToolCallPreview[]; historicalCheckpoints?: AgentConversationEvidenceCheckpoint[]}): Evidence[] {
  const historical = authorizedCadConversationFactsForOutput(context.historicalCheckpoints);
  return ids.map(id => {
    const matches = context.toolCalls.filter(call => call.resultRef?.resultId === id);
    requireFact(matches.length <= 1, "ambiguous current result ID");
    if (matches.length) {
      const call = matches[0]!, ref = call.resultRef!;
      requireFact(call.name === "agent.cad" && call.permission === "read" && call.ok === true, "reference is not a successful current CAD read");
      const result = row(call.resultPreview), bytes = Buffer.from(JSON.stringify(result));
      requireFact(bytes.length === ref.bytes && createHash("sha256").update(bytes).digest("hex") === ref.sha256, "sealed result bytes or SHA256 mismatch");
      return {id, result, historical: false};
    }
    const trusted = historical.filter(entry => entry.resultRef.resultId === id);
    requireFact(trusted.length === 1, "reference unavailable in current run or authorized history");
    return {id, result: trusted[0]!.facts, historical: true, sourceRunId: trusted[0]!.sourceRunId};
  });
}
function coherentSource(evidence: Evidence[]): void {
  const identity = (e: Evidence) => {
    const r = e.result, s = e.historical ? row(r.source) : r;
    return [e.historical ? s.sha256 : s.sourceSha256, s.sourceSnapshotId ?? s.snapshotId,
      e.historical ? s.drawingObjectRef : row(r.drawing).objectRef];
  };
  const expected = identity(evidence[0]!);
  requireFact(evidence.every(e => isDeepStrictEqual(identity(e), expected)), "cannot mix source drawings or native snapshots");
}
function money(value: unknown, minor: unknown): string {
  requireFact(typeof value === "string" && /^\d+\.\d{2}$/.test(value) && Number.isSafeInteger(minor)
    && Number(minor) >= 0 && BigInt(value.replace(".", "")) === BigInt(Number(minor)), "invalid sealed monetary amount");
  return value;
}
function ledger(evidence: Evidence[]): string {
  requireFact(evidence.every(e => !e.historical), "ledger requires current prepared pages; history contains no complete pricing facts");
  const pages = evidence.filter(e => e.result.operation === "prepare_boq").sort((a, b) => Number(row(a.result.page).offset) - Number(row(b.result.page).offset));
  requireFact(pages.length > 0, "ledger requires prepare_boq evidence");
  const first = pages[0]!, root = first.result.preparationRootResultId ?? first.id;
  requireFact(root === first.id && row(first.result.page).offset === 0, "ledger needs the original preparation root page");
  const measurementBases = row(first.result.quantityInterpretation).measurementBases as unknown[];
  const measuredKinds = new Set(measurementBases.map(value => row(value).specKind));
  let offset = 0;
  const lines: Row[] = [], identities = new Set(), segments = new Set();
  for (const e of pages) {
    const r = e.result, page = row(r.page);
    requireFact((r.preparationRootResultId ?? e.id) === root && page.offset === offset
      && sameFields(r, first.result, ["sourceSha256", "sourceSnapshotId", "snapshotId", "preparationBinding", "quantityInterpretation",
        "coverage", "blockedScope", "scenarioTotalMinor", "scenarioTotalMajor", "scenarioCurrency"])
      && page.totalRows === row(first.result.page).totalRows, "incomplete, overlapping or mixed preparation pages");
    for (const value of r.lines as unknown[]) {
      const line = row(value), id = label(line.sourceLineId), kind = line.specKind;
      requireFact(isNativeSpecKind(kind) && measuredKinds.has(kind), "line measurement basis missing");
      const unit = nativeQuantityUnits[kind];
      requireFact(!identities.has(id), "duplicate native business line"); identities.add(id);
      requireFact(line.sourceSha256 === r.sourceSha256 && line.unit === unit && line.quantityUnit === unit
        && typeof line.quantityDecimal === "string" && /^\d+\.\d{6}$/.test(line.quantityDecimal)
        && Number(line.quantityDecimal) === line.candidateQuantity, "invalid native quantity or unit");
      requireFact(line.approvedQuantity === null && line.installedQuantity === null && line.professionalQuantityApproval === false
        && line.installationScopeConfirmed === false, "line approval boundary missing");
      const scope = row(line.sourceMeasurementScope);
      requireFact(scope.authority === "server_verified_native_selection" && scope.quantityPopulation === "selected_native_segment_records"
        && scope.measurementBasisKey === line.specKind && scope.physicalComponentScopeConfirmed === false
        && scope.includedComponentClasses === null && scope.excludedComponentClasses === null, "line native scope missing");
      requireFact(Array.isArray(line.segmentIds) && line.segmentIds.length === count(scope.selectedSegmentCount), "line member count missing");
      for (const segment of line.segmentIds) {
        label(segment); requireFact(!segments.has(segment), "duplicate selected native segment"); segments.add(segment);
      }
      label(line.sourceLayer); label(line.specification); lines.push(line);
    }
    offset += count(page.returnedRows);
  }
  requireFact(offset === row(first.result.page).totalRows && row(pages.at(-1)!.result.page).nextOffset === null,
    "ledger pages do not cover every selected line");
  requireFact(segments.size === first.result.selectedSegmentRecordCount, "selected native membership incomplete");
  const table = ["| 圖層（原文） | 規格（原文） | 候選數量 | 單位 | 虛構單價 | 演示金額 |",
    "| --- | --- | ---: | --- | ---: | ---: |"];
  for (const line of lines) {
    const price = row(line.pricing);
    let unitPrice = "待定", amount = "待定";
    if (price.status === "fictional_demo_price_applied") {
      requireFact(price.priceType === "fictional_demo_only" && price.unit === line.quantityUnit && price.minorUnitsPerMajor === 100
        && price.rounding === "half_up_to_minor_unit", "unsupported pricing contract");
      const currency = label(price.currency);
      unitPrice = `${cell(currency)} ${money(price.unitPriceMajor, price.unitPriceMinor)}`;
      amount = `${cell(currency)} ${money(price.amountMajor, price.amountMinor)}`;
    } else requireFact(price.status === "unpriced" && price.unitPriceMinor === null && price.amountMinor === null, "unsupported unpriced state");
    table.push(`| ${cell(line.sourceLayer)} | ${cell(line.specification)} | ${line.quantityDecimal} | ${line.quantityUnit} | ${unitPrice} | ${amount} |`);
  }
  const r = first.result;
  const total = r.scenarioTotalMinor === null
    ? "工具未建立可用演示合計；待定價格保留待定。"
    : `工具演示合計：**${cell(label(r.scenarioCurrency))} ${money(r.scenarioTotalMajor, r.scenarioTotalMinor)}**。`;
  return [`本次選定原生規格分段的候選清單：${lines.length} 行，${segments.size} 個原生分段，已核對所選清單全部頁面。圖層與規格保留來源原文。`,
    table.join("\n"), total,
    "數量、單價、逐行金額及合計直接取自已封存工具結果。價格為虛構演示價，只對所選量測分段計價；各行實體構件及工作內容仍待確認，亦未獨立排除實體重疊。不同單位的工程量不相加。這份完整性僅指所選分段清單，整張圖及整個項目的 BoQ 仍未完成。"].join("\n\n");
}
function basis(e: Evidence): string {
  const r = e.result, qi = row(r.quantityInterpretation), units = row(qi.unitContract), blocked = row(r.blockedScope);
  const observed = row(units.sourceSpecificationUnit), rows = e.historical ? row(r.sourceRead) : r;
  const parts = [`證據 ${cell(e.id)}：${e.historical ? `沿用過往已封存結果（來源運行 ${cell(e.sourceRunId)}）；本輪未重新取量，亦未重驗來源或來源存取權限。` : "本輪工具結果；來源讀取與候選數量檢查由工具執行。"}`,
    `單位：規格欄位 spec_segments.unit 的觀察值為 ${Array.isArray(observed.observedValues) && observed.observedValues.length ? observed.observedValues.map(cell).join("、") : "待定"}；這是規格尺寸單位。分段長度採用 m，矩形截面側面展開面積採用 m²。單位比例仍未經獨立校準。`];
  const sources = qi.unitSources;
  if (Array.isArray(sources) && sources.length) parts.push(`原生單位來源記錄：${sources.map(cell).join("、")}。`);
  for (const value of qi.measurementBases as unknown[]) {
    const kind = row(value).specKind;
    parts.push(kind === "section_size"
      ? "矩形截面 m² 為側面展開面積候選：截面周長 2 ×（寬 mm ＋ 高 mm）÷ 1000，再乘對應原生路徑分段長度 m，逐段保留六位小數後匯總。受支援圓弧按原生路徑長度計量；此方法本身未確認實體構件分類或涵蓋範圍。"
      : `${kind === "diameter_external" ? "De（外徑）" : "DN"} 候選數量為原生路徑分段長度的合計。路徑可包含受支援圓弧；計量結果不能單憑欄位名稱視為直管構件。`);
  }
  parts.push(`工具在該次讀取中讀取 ${count(rows.sourceRowsRead)} 條原生來源記錄；這不表示模型逐一檢閱了全部成員。規格與管段的標註歸屬尚未批准。`);
  if (qi.boundaryRunFacts !== undefined) {
    const run = row(qi.boundaryRunFacts);
    parts.push(`分段證據：${count(run.singleRunSegmentRecordCount)} 條單一規格 run 記錄，${count(run.multipleRunSegmentRecordCount)} 條多個規格 run 記錄。中點是相鄰不同規格的分段規則；記錄數不等於實際切點數，實際中點切點數${run.actualMidpointCutCount === null ? "仍未確定" : `為 ${count(run.actualMidpointCutCount)}`}。`);
  }
  parts.push(`阻斷目標：${count(blocked.blockedTargetCount)} 個。阻斷目標數不能推論整個圖層沒有有效候選。阻斷及未標註幾何的工程量尚未確定，不能判為零，也不能判為非零。`);
  if (Array.isArray(blocked.bySourceLayer)) {
    for (const value of blocked.bySourceLayer) {
      const layer = row(value);
      if (count(layer.blockedTargetCount) > 0) parts.push(`原圖層「${cell(label(layer.sourceLayer))}」：${count(layer.blockedTargetCount)} 個阻斷目標；${count(layer.selectedLineCount ?? layer.candidateLineCount)} 行${r.operation === "prepare_boq" ? "已選取" : "可取得"}候選，${count(layer.selectedSegmentCount ?? layer.candidateSegmentCount)} 個分段。`);
    }
  }
  parts.push("目前尚未確認管件、彎頭、三通、設備、保溫及安裝等的包含或排除範圍。候選數量、實體分類、正式工程量及項目預算均未獲專業審批。");
  return parts.join("\n\n");
}

/** Server-owned current calls and authorized checkpoints are the only fact inputs.
 * No tool fetching, geometry, pricing calculation, routing or model prose belongs here. */
export function compileCadBoqOutput(value: Row, context: {
  toolCalls: AgentToolCallPreview[]; historicalCheckpoints?: AgentConversationEvidenceCheckpoint[];
}): {ok: boolean; errors: string[]; answer?: string} {
  try {
    requireFact(Object.keys(value).length === 3 && Object.keys(value).every(key => ["evidenceView", "evidenceResultIds", "reviewTopics"].includes(key)), "only presentation selectors are allowed");
    requireFact(value.evidenceView === "ledger" || value.evidenceView === "measurement_basis", "unknown presentation view");
    const ids = value.evidenceResultIds, selectedTopics = value.reviewTopics;
    requireFact(Array.isArray(ids) && ids.length > 0 && ids.length <= 8 && new Set(ids).size === ids.length
      && ids.every(id => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)), "invalid exact result IDs");
    requireFact(Array.isArray(selectedTopics) && selectedTopics.length <= 7 && new Set(selectedTopics).size === selectedTopics.length
      && selectedTopics.every(topic => typeof topic === "string" && Object.hasOwn(topics, topic)), "unknown review topic");
    const evidence = selectEvidence(ids as string[], context);
    evidence.forEach(validateEvidence); coherentSource(evidence);
    const parts: string[] = [];
    if (value.evidenceView === "ledger") parts.push(ledger(evidence));
    // Keep selected scopes distinct. Do not merge historical/selected/full-table counts.
    parts.push(...evidence.map(basis));
    if (selectedTopics.length) parts.push("後續覆核：\n\n" + selectedTopics.map(topic => `- ${topics[String(topic)]}`).join("\n"));
    return {ok: true, errors: [], answer: parts.join("\n\n")};
  } catch (error) {
    return {ok: false, errors: [error instanceof Error ? error.message : "CAD BoQ evidence could not be compiled"]};
  }
}
