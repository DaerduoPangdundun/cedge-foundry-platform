import {
  truncateModelString, compactToolResultValueForModel, recordArrayForModel,
  jsonCharCount, fitToolCallResultToModelBudget, type ToolResultModelBudget
} from "../models/platform_agent_tool_result_model_support.js";
import { cadToolCallResultForModel } from "../../cad/agent-tools/platform_agent_cad_tool_result_projection.js";
import { priceToolCallResultForModel } from "../tools/platform_agent_price_tool_result_projection.js";
export { commonCadBoqLineFields } from "../../cad/agent-tools/platform_agent_cad_tool_result_projection.js";
import type { AgentToolCallPreview } from "./platform_agent_runtime_types.js";
import {
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "../awareness/platform_agent_awareness_tool_names.js";
import { recordValue, stringValue } from "./platform_agent_runtime_values.js";

function toolResultModelBudget(toolName: string): {
  maxPayloadChars: number;
  maxStringChars: number;
  maxArrayItems: number;
  maxObjectKeys: number;
  maxDepth: number;
} {
  if (toolName === "platform.ontology.objects.get.v1" || toolName === "platform.ontology.objects.traverse.v1") {
    // Governed operations wrap business records in data.value. Preserve the
    // source/target property maps without increasing the existing payload limit.
    return {maxPayloadChars: 3_000, maxStringChars: 800, maxArrayItems: 8, maxObjectKeys: 16, maxDepth: 6};
  }
  if (toolName === "agent.calculate_price") {
    return {maxPayloadChars: 32_000, maxStringChars: 4_096, maxArrayItems: 100, maxObjectKeys: 32, maxDepth: 6};
  }
  if (toolName === "agent.query_objects") {
    return {
      maxPayloadChars: 30_000,
      maxStringChars: 1_200,
      maxArrayItems: 100,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === "agent.cad") {
    return {
      maxPayloadChars: 64_000,
      maxStringChars: 1_500,
      maxArrayItems: 16,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME) {
    return {
      // The core runtime already produces an agent-facing, governed preview
      // bounded to 18,000 characters. Keep the message envelope above that
      // bound so the final serializer does not replace the whole preview with
      // an omission marker after the rows have already been compacted.
      maxPayloadChars: 24_000,
      maxStringChars: 1_500,
      maxArrayItems: 24,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME) {
    return {
      maxPayloadChars: 32_000,
      maxStringChars: 500,
      maxArrayItems: 24,
      maxObjectKeys: 20,
      maxDepth: 8
    };
  }
  if (toolName === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME || toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME) {
    return {
      maxPayloadChars: toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ? 4_000 : 32_000,
      maxStringChars: toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ? 1_200 : 24_000,
      maxArrayItems: 6,
      maxObjectKeys: 16,
      maxDepth: 3
    };
  }
  if (toolName === PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME || toolName === PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME) {
    return {
      maxPayloadChars: 4_000,
      maxStringChars: 900,
      maxArrayItems: 12,
      maxObjectKeys: 16,
      maxDepth: 3
    };
  }
  if (toolName === "agent.call_function") {
    return {
      maxPayloadChars: 3_000,
      maxStringChars: 700,
      maxArrayItems: 6,
      maxObjectKeys: 12,
      maxDepth: 3
    };
  }
  if (
    toolName === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
  ) {
    return {
      maxPayloadChars: 30_000,
      maxStringChars: 4_000,
      maxArrayItems: 80,
      maxObjectKeys: 36,
      maxDepth: 6
    };
  }
  if (
    toolName === PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME
  ) {
    return {
      maxPayloadChars: 4_000,
      maxStringChars: 700,
      maxArrayItems: 12,
      maxObjectKeys: 18,
      maxDepth: 4
    };
  }
  return {
    maxPayloadChars: 3_000,
    maxStringChars: 800,
    maxArrayItems: 8,
    maxObjectKeys: 16,
    maxDepth: 3
  };
}

function rowWindowMetaForModel(value: unknown): Record<string, unknown> {
  const rowWindow = recordValue(value);
  const { rows: _rows, ...metadata } = rowWindow;
  return metadata;
}

function spreadsheetSheetMetaForModel(value: unknown): Record<string, unknown> {
  const sheet = recordValue(value);
  return {
    name: sheet.name,
    source: sheet.source,
    headerCount: sheet.headerCount,
    headers: sheet.headers,
    rowCountEstimate: sheet.rowCountEstimate,
    keyValuePairCount: sheet.keyValuePairCount,
    rowWindow: rowWindowMetaForModel(sheet.rowWindow),
    focusFields: sheet.focusFields
  };
}

function compactSessionDocumentInspectionPreviewForModel(value: unknown, budget: ToolResultModelBudget): unknown {
  const result = recordValue(value);
  const inspection = recordValue(result.inspection);
  const structuredEvidence = recordValue(result.structuredEvidence);
  if (structuredEvidence.kind === "spreadsheet" || result.kind === "agent_session_excel_inspection") {
    const rowWindowRows = recordArrayForModel(structuredEvidence.rowWindowRows).length
      ? structuredEvidence.rowWindowRows
      : result.rowWindowRows;
    return compactToolResultValueForModel({
      ok: result.ok,
      kind: result.kind,
      sessionId: result.sessionId,
      file: result.file,
      extraction: result.extraction,
      structuredEvidence: {
        kind: stringValue(structuredEvidence.kind) ?? "spreadsheet",
        file: structuredEvidence.file ?? result.file,
        extraction: structuredEvidence.extraction ?? result.extraction,
        sheetCount: structuredEvidence.sheetCount ?? inspection.sheetCount,
        requestedRowWindow: structuredEvidence.requestedRowWindow ?? inspection.requestedRowWindow,
        sheets: recordArrayForModel(structuredEvidence.sheets ?? inspection.sheets).map(spreadsheetSheetMetaForModel),
        rowWindowRows
      },
      guidance: "Use structuredEvidence.rowWindowRows as the canonical spreadsheet evidence. Sheet rowWindow entries only describe the requested window and intentionally omit duplicate row payloads."
    }, budget);
  }
  if (structuredEvidence.kind === "pdf" || result.kind === "agent_session_pdf_inspection") {
    return compactToolResultValueForModel({
      ok: result.ok,
      kind: result.kind,
      sessionId: result.sessionId,
      file: result.file,
      extraction: result.extraction,
      structuredEvidence: {
        kind: stringValue(structuredEvidence.kind) ?? "pdf",
        file: structuredEvidence.file ?? result.file,
        extraction: structuredEvidence.extraction ?? result.extraction,
        pageCount: structuredEvidence.pageCount ?? inspection.pageCount,
        totalChars: structuredEvidence.totalChars ?? inspection.totalChars,
        pages: structuredEvidence.pages ?? inspection.pages,
        focusFields: structuredEvidence.focusFields ?? inspection.focusFields,
        fieldCoverage: structuredEvidence.fieldCoverage ?? inspection.fieldCoverage,
        queryMatches: structuredEvidence.queryMatches ?? result.queryMatches
      },
      guidance: "Use structuredEvidence pages and queryMatches as the canonical PDF evidence. Project files were not read."
    }, budget);
  }
  return compactToolResultValueForModel(value, budget);
}

function logicValueKind(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function logicValueShape(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { kind: "array", itemCount: value.length, rawChars: jsonCharCount(value) };
  if (value && typeof value === "object") return {
    kind: "object",
    keyCount: Object.keys(value as Record<string, unknown>).length,
    rawChars: jsonCharCount(value)
  };
  if (typeof value === "string") return { kind: "string", rawChars: value.length };
  return { kind: logicValueKind(value), rawChars: jsonCharCount(value) };
}

function compactLogicValueForModel(value: unknown, budget: ToolResultModelBudget): Record<string, unknown> {
  const valueBudget = {
    ...budget,
    maxStringChars: Math.min(budget.maxStringChars, 900),
    maxArrayItems: Math.min(budget.maxArrayItems, 6),
    maxObjectKeys: Math.min(budget.maxObjectKeys, 12),
    maxDepth: Math.min(budget.maxDepth, 3)
  };
  const preview = compactToolResultValueForModel(value, valueBudget);
  const rawChars = jsonCharCount(value);
  const previewChars = jsonCharCount(preview);
  return {
    ...logicValueShape(value),
    preview,
    previewChars,
    ...(previewChars < rawChars || rawChars > valueBudget.maxStringChars
      ? {
          truncated: true,
          guidance: "Bounded Logic output preview only. Use the stored raw tool result for audit; do not infer omitted values."
        }
      : {})
  };
}

function compactLogicOutputsForModel(outputs: unknown, budget: ToolResultModelBudget): unknown {
  const outputRecord = recordValue(outputs);
  if (!Object.keys(outputRecord).length) return compactLogicValueForModel(outputs, budget);
  const entries = Object.entries(outputRecord);
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of entries.slice(0, 8)) {
    compacted[key] = compactLogicValueForModel(value, budget);
  }
  if (entries.length > 8) compacted.__omittedOutputs = entries.length - 8;
  return compacted;
}

function scalarLogicOutputsForModel(outputs: unknown): Record<string, string | number | boolean | null> {
  const outputRecord = recordValue(outputs);
  const scalarOutputs: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(outputRecord).slice(0, 8)) {
    if (value === null || typeof value === "number" || typeof value === "boolean") scalarOutputs[key] = value;
    if (typeof value === "string" && value.length <= 200) scalarOutputs[key] = value;
  }
  return scalarOutputs;
}

function scalarBrokeredLogicOutputsForModel(outputs: unknown): Record<string, string | number | boolean | null> {
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(recordValue(outputs)).slice(0, 8)) {
    const wrapped = recordValue(value);
    if (wrapped.truncated === true) continue;
    if (wrapped.kind === "null" && wrapped.preview === null
      || ["string", "number", "boolean"].includes(String(wrapped.kind)) && typeof wrapped.preview === wrapped.kind) {
      values[key] = wrapped.preview;
    }
  }
  return scalarLogicOutputsForModel(values);
}

function compactLogicProblemForModel(value: unknown): Record<string, unknown> {
  const problem = recordValue(value);
  return {
    code: problem.code,
    message: typeof problem.message === "string" ? truncateModelString(problem.message, 500) : problem.message,
    blockId: problem.blockId,
    severity: problem.severity
  };
}

function compactLogicBlockForModel(value: unknown): Record<string, unknown> {
  const block = recordValue(value);
  return {
    blockId: block.blockId,
    kind: block.kind,
    status: block.status,
    label: block.label,
    outputKey: block.outputKey,
    durationMs: block.durationMs,
    summary: typeof block.summary === "string" ? truncateModelString(block.summary, 500) : block.summary,
    ...(block.tokenUsage ? { tokenUsage: block.tokenUsage } : {}),
    ...(Array.isArray(block.diagnostics)
      ? { diagnostics: block.diagnostics.slice(0, 3).map(compactLogicProblemForModel) }
      : {}),
    ...(block.outputPreview !== undefined
      ? { outputPreviewShape: logicValueShape(block.outputPreview) }
      : {})
  };
}

function compactLogicPreviewForModel(value: unknown, budget: ToolResultModelBudget): unknown {
  const result = recordValue(value);
  if (result.reused === true || result.preview === undefined) {
    return compactToolResultValueForModel(value, budget);
  }
  if (result.agentFacingPreview === true) {
    const bounded = recordValue(compactToolResultValueForModel(value, budget));
    const values = scalarBrokeredLogicOutputsForModel(recordValue(result.preview).outputs);
    if (!Object.keys(values).length) return bounded;
    // The broker has already bounded these outputs. Keep verified small scalar
    // values above the second compactor's depth limit; never promote a truncated
    // object or string preview to exact evidence.
    const { outputValues: _oldOutputValues, ...preview } = recordValue(bounded.preview);
    return { ...bounded, preview: { outputValues: values, ...preview } };
  }
  const preview = recordValue(result.preview);
  const run = recordValue(preview.run);
  const functionMeta = recordValue(result.function);
  const previewProblems = Array.isArray(preview.problems) ? preview.problems : [];
  const runProblems = Array.isArray(run.problems) ? run.problems : [];
  const runBlocks = Array.isArray(run.blocks) ? run.blocks : [];
  const outputs = Object.keys(run).length && run.outputs !== undefined
    ? run.outputs
    : preview.outputs !== undefined
      ? preview.outputs
      : preview.output;
  const outputValues = scalarLogicOutputsForModel(outputs);

  return {
    ok: result.ok,
    functionId: result.functionId,
    function: {
      id: functionMeta.id,
      title: functionMeta.title,
      status: functionMeta.status,
      version: functionMeta.version,
      inputCount: functionMeta.inputCount,
      outputCount: functionMeta.outputCount,
      objectTypeIds: Array.isArray(functionMeta.objectTypeIds) ? functionMeta.objectTypeIds.slice(0, 8) : functionMeta.objectTypeIds
    },
    preview: {
      kind: preview.kind,
      generatedAt: preview.generatedAt,
      status: run.status ?? preview.status,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(run.mode ? { mode: run.mode } : {}),
      ...(run.startedAt ? { startedAt: run.startedAt } : {}),
      ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      ...(outputs !== undefined ? { outputs: compactLogicOutputsForModel(outputs, budget) } : {}),
      ...(Object.keys(outputValues).length ? { outputValues } : {}),
      ...(runBlocks.length
        ? {
            blockCount: runBlocks.length,
            blocks: runBlocks.slice(0, 8).map(compactLogicBlockForModel),
            ...(runBlocks.length > 8 ? { omittedBlocks: runBlocks.length - 8 } : {})
          }
        : {}),
      problems: [...previewProblems, ...runProblems].slice(0, 6).map(compactLogicProblemForModel),
      ...(preview.metrics ? { metrics: compactToolResultValueForModel(preview.metrics, budget) } : {}),
      ...(run.audit ? { audit: run.audit } : {}),
      ...(Array.isArray(run.trace) ? { traceEventCount: run.trace.length } : {})
    },
    modelContextTruncated: true,
    guidance: "AIP Logic returned a bounded preview to the agent model. The full raw Logic result is stored as the tool result for audit and manual inspection."
  };
}

function compactResourceFileExtractionForModel(value: unknown): Record<string, unknown> {
  const extraction = recordValue(value);
  return {
    format: extraction.format,
    quality: extraction.quality,
    parser: extraction.parser,
    pages: extraction.pages,
    itemCount: extraction.itemCount,
    tableCount: extraction.tableCount,
    tableRowCount: extraction.tableRowCount,
    derivedTableCount: extraction.derivedTableCount,
    derivedColumnCount: extraction.derivedColumnCount,
    sourceEncoding: extraction.sourceEncoding,
    rawPreviewBytes: extraction.rawPreviewBytes,
    ...(Array.isArray(extraction.notes)
      ? { notes: extraction.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateModelString(note, 300) : note) }
      : {})
  };
}

function compactResourceFilePreviewForModel(value: unknown, budget: ToolResultModelBudget): Record<string, unknown> {
  const preview = recordValue(value);
  const file = recordValue(preview.file);
  const textPreview = typeof preview.textPreview === "string" ? preview.textPreview : undefined;
  const compactTextPreview = textPreview === undefined
    ? undefined
    : truncateModelString(textPreview, Math.min(budget.maxStringChars, Math.max(0, budget.maxPayloadChars - 2_000)));
  const textModelTruncated = textPreview !== undefined && compactTextPreview !== textPreview;
  const fileReaderTruncated = preview.truncated === true || preview.fileReaderTruncated === true;
  const modelContextTruncated = preview.modelContextTruncated === true || fileReaderTruncated || textModelTruncated;
  return {
    ok: preview.ok !== false,
    projectId: preview.projectId,
    resourceId: preview.resourceId,
    resourceType: preview.resourceType,
    file: {
      projectId: file.projectId,
      resourceId: file.resourceId,
      fileId: file.fileId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256
    },
    sizeBytes: preview.sizeBytes,
    previewBytes: preview.previewBytes,
    encoding: preview.encoding,
    fileReaderTruncated,
    ...(preview.extraction ? { extraction: compactResourceFileExtractionForModel(preview.extraction) } : {}),
    ...(compactTextPreview !== undefined
      ? {
          textPreview: compactTextPreview,
          rawTextPreviewChars: textPreview?.length,
          textPreviewChars: compactTextPreview.length
        }
      : {}),
    ...(Array.isArray(preview.notes)
      ? { notes: preview.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateModelString(note, 300) : note) }
      : {}),
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Bounded file evidence preview only. Use AIP Logic or structured extraction for row-level comparison; do not infer omitted values."
      : "Bounded file evidence packet supplied. Avoid row-level claims unless the value is present in this preview or returned by a structured tool."
  };
}

function compactProjectResourcePreviewForModel(value: unknown): unknown {
  const preview = recordValue(value);
  const projects = Array.isArray(preview.projects) ? preview.projects : [];
  return {
    scope: preview.scope,
    projectId: preview.projectId,
    projectCount: preview.projectCount,
    resourceCount: preview.resourceCount,
    filePreviewCount: preview.filePreviewCount,
    filterResourceType: preview.filterResourceType,
    projects: projects.slice(0, 2).map((projectValue) => {
      const project = recordValue(projectValue);
      const resources = Array.isArray(project.resources) ? project.resources : [];
      return {
        projectId: project.projectId,
        name: project.name,
        resourceCount: project.resourceCount,
        omittedResourceCount: Math.max(0, resources.length - 20),
        resources: resources.slice(0, 20).map((resourceValue) => {
          const resource = recordValue(resourceValue);
          const files = Array.isArray(resource.files) ? resource.files : [];
          return {
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            name: resource.name,
            resourceType: resource.resourceType,
            status: resource.status,
            fileTotal: resource.fileTotal,
            omittedFileCount: Math.max(0, files.length - 8),
            files: files.slice(0, 8).map((fileValue) => {
              const file = recordValue(fileValue);
              return {
                projectId: file.projectId,
                resourceId: file.resourceId,
                fileId: file.fileId,
                fileName: file.fileName,
                mimeType: file.mimeType,
                sizeBytes: file.sizeBytes
              };
            })
          };
        })
      };
    }),
    omittedProjectCount: Math.max(0, projects.length - 2),
    notes: preview.notes
  };
}

function fileEvidenceCompletenessForModel(value: unknown): Record<string, unknown> | undefined {
  const preview = recordValue(value);
  const file = recordValue(preview.file);
  if (!Object.keys(preview).length && !Object.keys(file).length) return undefined;
  const truncatedForModel = preview.modelContextTruncated === true || preview.fileReaderTruncated === true || preview.truncated === true;
  return {
    fileName: file.fileName,
    sizeBytes: preview.sizeBytes,
    previewBytes: preview.previewBytes,
    rawTextPreviewChars: preview.rawTextPreviewChars,
    textPreviewChars: preview.textPreviewChars,
    truncated: truncatedForModel,
    guidance: truncatedForModel
      ? "Only a bounded file evidence preview was supplied to the model. Do not claim omitted file values were inspected."
      : "The supplied model evidence packet was not truncated."
  };
}

export function toolCallResultForModel(
  call: AgentToolCallPreview,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  if (call.name === "agent.cad")
    return cadToolCallResultForModel(call, toolResultModelBudget(call.name), sharedPayloadLimit);
  if (call.name === "agent.calculate_price")
    return priceToolCallResultForModel(call, toolResultModelBudget(call.name), sharedPayloadLimit);
  return compactToolCallResultForModel(call, sharedPayloadLimit);
}

function compactToolCallResultForModel(
  call: AgentToolCallPreview,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  const baseBudget = toolResultModelBudget(call.name);
  const budget = {
    ...baseBudget,
    maxPayloadChars: sharedPayloadLimit === undefined
      ? baseBudget.maxPayloadChars
      : Math.max(1_800, Math.min(baseBudget.maxPayloadChars, Math.floor(sharedPayloadLimit)))
  };
  const resultPreview = call.name === PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME
    ? compactProjectResourcePreviewForModel(call.resultPreview)
    : call.name === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME
      ? compactResourceFilePreviewForModel(call.resultPreview, budget)
    : call.name === "agent.call_function"
      ? compactLogicPreviewForModel(call.resultPreview, budget)
    : call.name === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
      call.name === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
      ? compactSessionDocumentInspectionPreviewForModel(call.resultPreview, budget)
    : compactToolResultValueForModel(call.resultPreview, budget);
  const payload = {
    ok: call.ok !== false,
    name: call.name,
    resultSummary: truncateModelString(call.resultSummary, 800),
    ...(call.resultRef ? { resultRef: call.resultRef } : {}),
    ...(call.name === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME
      ? { evidenceCompleteness: fileEvidenceCompletenessForModel(resultPreview) }
      : {}),
    resultPreview,
    error: call.error ? truncateModelString(call.error, 1_000) : call.error
  };
  return fitToolCallResultToModelBudget(payload, budget);
}

export function toolCallResultsForModelWithinTotalBudget(
  calls: AgentToolCallPreview[],
  totalPayloadChars: number
): Record<string, unknown>[] {
  if (!calls.length) return [];
  const envelopeReserve = Math.min(2_000, Math.max(800, Math.floor(totalPayloadChars * 0.04)));
  const sharedPayloadLimit = Math.floor((totalPayloadChars - envelopeReserve) / calls.length);
  return calls.map((call) => toolCallResultForModel(call, sharedPayloadLimit));
}

export function toolResultMessagePayload(call: AgentToolCallPreview): string {
  const budget = toolResultModelBudget(call.name);
  const payload = toolCallResultForModel(call);
  const rendered = JSON.stringify(payload);
  if (rendered.length <= budget.maxPayloadChars) return rendered;
  return JSON.stringify({
    ok: payload.ok,
    name: payload.name,
    resultSummary: payload.resultSummary,
    ...(payload.resultRef ? { resultRef: payload.resultRef } : {}),
    resultPreview: "[tool result preview omitted after model context budget cap]",
    resultPreviewTruncated: true,
    modelContextBudget: {
      maxPayloadChars: budget.maxPayloadChars
    },
    error: payload.error
  });
}
