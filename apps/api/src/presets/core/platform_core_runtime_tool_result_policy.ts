import {PLATFORM_AGENT_CAD_TOOL, PLATFORM_AGENT_CALL_FUNCTION_TOOL, PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL} from "./platform_core_runtime_seed.js";
import {recordValue, recordArray, stringArrayValue, stringValue} from "./platform_core_runtime_tool_helpers.js";

/** Bounded public previews and format-preservation rules, separate from execution and persistence. */
export function toolRunResultOk(result: unknown): boolean {
  const record = recordValue(result);
  return record.ok !== false;
}

export function toolRunResultError(result: unknown): string | undefined {
  const record = recordValue(result);
  return stringValue(record.error);
}

export function agentFacingToolResultPreview(toolName: string, result: unknown): unknown {
  if (toolName === PLATFORM_AGENT_CAD_TOOL.name) {
    const record = recordValue(result);
    const artifacts = Array.isArray(record.artifacts) ? record.artifacts : [];
    return {
      ...record,
      artifacts: artifacts.map((value) => {
        const artifact = recordValue(value);
        if (artifact.kind !== "cad_scene") return value;
        if (typeof artifact.data === "string" && artifact.data) {
          return { ...artifact, data: "", sealedResultRequired: true };
        }
        if (Buffer.isBuffer(artifact.payloadBytes)) {
          const { payloadBytes: _payloadBytes, ...metadata } = artifact;
          return { ...metadata, sealedResultRequired: true };
        }
        if (recordValue(artifact.payload).kind === "tool_result_artifact") {
          return { ...artifact, sealedResultRequired: true };
        }
        return value;
      })
    };
  }
  if (toolName === PLATFORM_AGENT_CALL_FUNCTION_TOOL.name) return compactAgentLogicFunctionResult(result);
  if (toolName === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL.name) return compactAgentResourceFileResult(result);
  if (toolName === PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL.name) return compactAgentDataConnectionRecordsResult(result);
  return result;
}

export function agentToolResultSerializationPolicy(toolName: string, result: unknown): {preserveRawResultJson: true} | undefined {
  const value = recordValue(result);
  if(toolName!=='agent.cad'||value.ok!==true||value.kind!=='agent_cad')return undefined;
  const segment=value.sourceTable==='spec_segments'&&((value.operation==='boq_candidates'&&value.schema==='cad-boq-segment-candidates-v1')
    ||(value.operation==='prepare_boq'&&value.schema==='cad-boq-segment-preparation-v1'));
  // JSONB may reorder object keys. Preserve the exact bytes used by the seal
  // for every typed CAD fact contract eligible for conversation reuse.
  const native=recordValue(value.sourceNativeText),drawing=recordValue(value.drawing);
  const nativeRead=value.operation==='inspect'&&native.schema==='cad-native-text-evidence-v1'&&native.sourceTable==='texts'
    &&native.sourceTableReadComplete===true&&typeof native.sourceSha256==='string'&&/^[a-f0-9]{64}$/u.test(native.sourceSha256)
    &&drawing.sourceSha256===native.sourceSha256;
  const typedSchemas=new Set(['cad-electrical-schematic-review-v1','cad-electrical-symbol-properties-review-v1','cad-electrical-unit-text-review-v1',
    'cad-electrical-text-annotation-review-v1','cad-electrical-panel-schedule-review-v1','cad-electrical-terminal-fields-review-v1',
    'eplan-source-parts-list-draft-v1','cad-text-source-parts-list-draft-v1']);
  const records=value.operation==='inspect'?[recordValue(value.sourceElectricalReview),recordValue(value.sourcePartsList)]
    :value.operation==='boq_candidates'?[value]:[];
  const electrical=records.some(record=>typedSchemas.has(String(record.schema))&&record.sourceTableReadComplete===true
    &&typeof record.sourceSha256==='string'&&/^[a-f0-9]{64}$/u.test(record.sourceSha256)
    &&(value.operation!=='inspect'||drawing.sourceSha256===record.sourceSha256));
  const page=recordValue(value.page),boundedSegments=value.operation==='query_evidence'&&value.table==='spec_segments'
    &&typeof page.sourceSha256==='string'&&/^[a-f0-9]{64}$/u.test(page.sourceSha256)
    &&typeof page.snapshotId==='string'&&Boolean(page.snapshotId);
  return segment||nativeRead||electrical||boundedSegments?{preserveRawResultJson:true}:undefined;
}

const AGENT_DATA_CONNECTION_PREVIEW_MAX_CHARS = 18_000;

export function compactAgentDataConnectionRecordsResult(value: unknown): Record<string, unknown> {
  const result = recordValue(value);
  const governance = recordValue(result.governance);
  const health = recordValue(governance.health);
  const previewFields = stringArrayValue(result.previewFields);
  const rawRows = recordArray(result.rows);
  const compactRows: unknown[] = [];
  let valueTruncated = false;
  for (const row of rawRows) {
    const compactPayload = compactAgentDataConnectionPayload(row.payload, previewFields);
    valueTruncated = valueTruncated || compactPayload.truncated;
    const compactRow = {
      rowId: row.rowId,
      sourcePrimaryKey: row.sourcePrimaryKey,
      payload: compactPayload.value,
      updatedAt: row.updatedAt
    };
    if (compactRows.length && jsonCharCount([...compactRows, compactRow]) > AGENT_DATA_CONNECTION_PREVIEW_MAX_CHARS) break;
    compactRows.push(compactRow);
  }
  const omittedRows = rawRows.length - compactRows.length;
  const modelContextTruncated = valueTruncated || omittedRows > 0;
  return {
    ok: result.ok,
    kind: result.kind,
    projectId: result.projectId,
    connectionId: result.connectionId,
    sourceId: result.sourceId,
    targetDatasetId: result.targetDatasetId,
    resourceId: result.resourceId,
    mode: result.mode,
    query: result.query,
    matched: result.matched,
    returnedRows: compactRows.length,
    omittedRows,
    previewFields,
    rows: compactRows,
    governance: {
      health: {
        status: health.status,
        staleAfterSeconds: health.staleAfterSeconds,
        reasons: health.reasons
      }
    },
    agentFacingPreview: true,
    rawResultStored: true,
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Use the returned rows directly. Some fields or rows were bounded for model context; state that limit and request a narrower search if more detail is needed. Do not repeat the identical query."
      : "The complete governed result rows are present in this preview. Use them directly and do not repeat the identical query.",
    ...(result.error ? { error: result.error } : {})
  };
}

function compactAgentDataConnectionPayload(
  value: unknown,
  previewFields: string[]
): { value: Record<string, unknown>; truncated: boolean } {
  const payload = recordValue(value);
  const selected = previewFields.length ? Object.fromEntries(previewFields
    .filter((field) => Object.prototype.hasOwnProperty.call(payload, field))
    .map((field) => [field, payload[field]])) : payload;
  const compacted = compactAgentDataConnectionValue(selected, 0);
  return {
    value: recordValue(compacted),
    truncated: jsonCharCount(compacted) < jsonCharCount(selected)
  };
}

function compactAgentDataConnectionValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return value.length <= 800 ? value : `${value.slice(0, 800)}\n[field truncated]`;
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[nested value omitted]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 8).map((item) => compactAgentDataConnectionValue(item, depth + 1));
    if (value.length > 8) items.push(`[${value.length - 8} more items omitted]`);
    return items;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const compacted = Object.fromEntries(entries.slice(0, 24)
      .map(([key, item]) => [key, compactAgentDataConnectionValue(item, depth + 1)]));
    if (entries.length > 24) compacted.__omittedKeys = entries.length - 24;
    return compacted;
  }
  return value;
}

function jsonCharCount(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return String(value).length;
  }
}

function truncateAgentLogicString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from Logic output preview]`;
}

function truncateAgentResourceFileString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from file evidence preview]`;
}

function compactAgentResourceFileExtraction(value: unknown): Record<string, unknown> {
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
      ? { notes: extraction.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateAgentResourceFileString(note, 300) : note) }
      : {})
  };
}

function compactAgentResourceFileResult(result: unknown): Record<string, unknown> {
  const record = recordValue(result);
  const file = recordValue(record.file);
  const textPreview = stringValue(record.textPreview);
  const compactTextPreview = textPreview === undefined ? undefined : truncateAgentResourceFileString(textPreview, 24_000);
  const fileReaderTruncated = record.truncated === true;
  const modelContextTruncated = fileReaderTruncated || compactTextPreview !== textPreview;
  return {
    ok: record.ok !== false,
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType,
    file: {
      projectId: file.projectId,
      resourceId: file.resourceId,
      fileId: file.fileId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256
    },
    sizeBytes: record.sizeBytes,
    previewBytes: record.previewBytes,
    encoding: record.encoding,
    fileReaderTruncated,
    ...(record.extraction ? { extraction: compactAgentResourceFileExtraction(record.extraction) } : {}),
    ...(compactTextPreview !== undefined
      ? {
          textPreview: compactTextPreview,
          rawTextPreviewChars: textPreview?.length,
          textPreviewChars: compactTextPreview.length
        }
      : {}),
    ...(Array.isArray(record.notes)
      ? { notes: record.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateAgentResourceFileString(note, 300) : note) }
      : {}),
    agentFacingPreview: true,
    rawResultStored: true,
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Bounded file evidence preview only. Use AIP Logic or structured extraction for row-level comparison; do not infer omitted values. The full raw file result is stored for audit and manual inspection."
      : "Bounded file evidence packet supplied to the agent. The raw file result is stored for audit and manual inspection."
  };
}

function logicPreviewShape(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { kind: "array", itemCount: value.length, rawChars: jsonCharCount(value) };
  if (value && typeof value === "object") {
    return {
      kind: "object",
      keyCount: Object.keys(value as Record<string, unknown>).length,
      rawChars: jsonCharCount(value)
    };
  }
  if (typeof value === "string") return { kind: "string", rawChars: value.length };
  if (value === null) return { kind: "null", rawChars: 4 };
  return { kind: typeof value, rawChars: jsonCharCount(value) };
}

function compactAgentLogicValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncateAgentLogicString(value, 900);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[nested Logic output preview truncated]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 6).map((item) => compactAgentLogicValue(item, depth + 1));
    if (value.length > 6) items.push(`[${value.length - 6} more item(s) omitted from Logic output preview]`);
    return items;
  }
  if (typeof value === "object") {
    const compacted: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [key, entryValue] of entries.slice(0, 12)) {
      compacted[key] = compactAgentLogicValue(entryValue, depth + 1);
    }
    if (entries.length > 12) compacted.__omittedKeys = entries.length - 12;
    return compacted;
  }
  return String(value);
}

function compactAgentLogicOutput(value: unknown): Record<string, unknown> {
  const preview = compactAgentLogicValue(value);
  const rawChars = jsonCharCount(value);
  const previewChars = jsonCharCount(preview);
  return {
    ...logicPreviewShape(value),
    preview,
    previewChars,
    ...(previewChars < rawChars || rawChars > 1_200
      ? {
          truncated: true,
          guidance: "Bounded Logic output preview only. Use the stored raw tool result for audit; do not infer omitted values."
        }
      : {})
  };
}

function compactAgentLogicOutputs(outputs: unknown): unknown {
  const outputRecord = recordValue(outputs);
  if (!Object.keys(outputRecord).length) return compactAgentLogicOutput(outputs);
  const entries = Object.entries(outputRecord);
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of entries.slice(0, 8)) {
    compacted[key] = compactAgentLogicOutput(value);
  }
  if (entries.length > 8) compacted.__omittedOutputs = entries.length - 8;
  return compacted;
}

function compactAgentLogicProblem(value: unknown): Record<string, unknown> {
  const problem = recordValue(value);
  return {
    code: problem.code,
    message: typeof problem.message === "string" ? truncateAgentLogicString(problem.message, 500) : problem.message,
    blockId: problem.blockId,
    severity: problem.severity
  };
}

function compactAgentLogicBlock(value: unknown): Record<string, unknown> {
  const block = recordValue(value);
  return {
    blockId: block.blockId,
    kind: block.kind,
    status: block.status,
    label: block.label,
    outputKey: block.outputKey,
    durationMs: block.durationMs,
    summary: typeof block.summary === "string" ? truncateAgentLogicString(block.summary, 500) : block.summary,
    ...(block.tokenUsage ? { tokenUsage: block.tokenUsage } : {}),
    ...(Array.isArray(block.diagnostics)
      ? { diagnostics: block.diagnostics.slice(0, 3).map(compactAgentLogicProblem) }
      : {}),
    ...(block.outputPreview !== undefined
      ? { outputPreviewShape: logicPreviewShape(block.outputPreview) }
      : {})
  };
}

function compactAgentLogicFunctionResult(result: unknown): unknown {
  const record = recordValue(result);
  const preview = recordValue(record.preview);
  const run = recordValue(preview.run);
  const functionMeta = recordValue(record.function);
  const outputs = run.outputs !== undefined
    ? run.outputs
    : preview.outputs !== undefined
      ? preview.outputs
      : preview.output;
  const blocks = Array.isArray(run.blocks) ? run.blocks : [];
  const previewProblems = Array.isArray(preview.problems) ? preview.problems : [];
  const runProblems = Array.isArray(run.problems) ? run.problems : [];
  return {
    ok: record.ok,
    functionId: record.functionId,
    function: {
      id: functionMeta.id,
      title: functionMeta.title,
      status: functionMeta.status,
      version: functionMeta.version,
      inputCount: functionMeta.inputCount,
      outputCount: functionMeta.outputCount,
      objectTypeIds: Array.isArray(functionMeta.objectTypeIds)
        ? functionMeta.objectTypeIds.slice(0, 8)
        : functionMeta.objectTypeIds
    },
    preview: {
      kind: preview.kind,
      generatedAt: preview.generatedAt,
      status: run.status ?? preview.status,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(run.mode ? { mode: run.mode } : {}),
      ...(run.startedAt ? { startedAt: run.startedAt } : {}),
      ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      ...(outputs !== undefined ? { outputs: compactAgentLogicOutputs(outputs) } : {}),
      ...(blocks.length
        ? {
            blockCount: blocks.length,
            blocks: blocks.slice(0, 8).map(compactAgentLogicBlock),
            ...(blocks.length > 8 ? { omittedBlocks: blocks.length - 8 } : {})
          }
        : {}),
      problems: [...previewProblems, ...runProblems].slice(0, 6).map(compactAgentLogicProblem),
      ...(preview.metrics ? { metrics: compactAgentLogicValue(preview.metrics) } : {}),
      ...(run.audit ? { audit: run.audit } : {}),
      ...(Array.isArray(run.trace) ? { traceEventCount: run.trace.length } : {})
    },
    agentFacingPreview: true,
    rawResultStored: true,
    guidance: "AIP Logic returned a bounded preview to the agent. The full raw Logic result is stored as the tool result for audit and manual inspection."
  };
}
