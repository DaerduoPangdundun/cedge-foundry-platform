import { Buffer } from "node:buffer";
import type { RestApiSourceConfig } from "./rest_connector_config.js";

const MAX_JSON_DEPTH = 128;
const MAX_JSON_TOKENS_PER_RECORD = 100_000;
const MAX_XML_DEPTH = 128;

type JsonPathSegment = string | number;

export interface RestApiPageRecordStreamState {
  responseBytes: number;
  sourceRecordCount: number;
  total?: number;
  nextLink?: string;
}

interface JsonTarget {
  id: string;
  path: JsonPathSegment[];
}

interface JsonSelectedValue {
  targetId: string;
  value: unknown;
  serializedBytes: number;
}

interface JsonSelectionState {
  scalars: Map<string, unknown>;
  matchedTargets: Set<string>;
}

interface JsonToken {
  kind: "{" | "}" | "[" | "]" | ":" | "," | "string" | "number" | "literal";
  raw: string;
  value?: unknown;
}

type JsonFrame = JsonObjectFrame | JsonArrayFrame;

interface JsonObjectFrame {
  kind: "object";
  path: JsonPathSegment[];
  state: "key_or_end" | "colon" | "value" | "comma_or_end";
  key?: string;
}

interface JsonArrayFrame {
  kind: "array";
  path: JsonPathSegment[];
  state: "value_or_end" | "comma_or_end";
  index: number;
  targetId?: string;
}

interface JsonCapture {
  path: JsonPathSegment[];
  targetId: string;
  pieces: string[];
  bytes: number;
  tokens: number;
  container: boolean;
}

const REST_RESPONSE_STREAM_CHUNK_BYTES = 64 * 1024;

export async function* streamRestApiPageRecords(
  response: Response,
  config: RestApiSourceConfig,
  remainingTotalBytes: number,
  state: RestApiPageRecordStreamState
): AsyncGenerator<unknown> {
  validateSuccessfulResponse(response, config.responseFormat);
  if (response.status === 204) return;
  const maximumBytes = Math.min(config.maxResponseBytes, remainingTotalBytes);
  if (maximumBytes < 1) throw new Error(`REST API cumulative response exceeded ${config.maxTotalResponseBytes} bytes.`);
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    await response.body?.cancel().catch(() => undefined);
    if (maximumBytes < config.maxResponseBytes) {
      throw new Error(`REST API cumulative response exceeded ${config.maxTotalResponseBytes} bytes.`);
    }
    throw new Error(`REST API response exceeded ${config.maxResponseBytes} bytes.`);
  }
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const byteState = { bytes: 0 };
  const byteStream = streamResponseBytes(response.body, maximumBytes, byteState, config);
  try {
    if (config.responseFormat === "csv") {
      if (contentType && !isCsvContentType(contentType)) {
        throw new Error(`REST API returned unsupported CSV content type ${contentType}.`);
      }
      for await (const record of streamCsvRecords(byteStream, config)) {
        state.sourceRecordCount += 1;
        yield record;
      }
      return;
    }
    if (config.responseFormat === "xml") {
      if (contentType && !isXmlContentType(contentType)) {
        throw new Error(`REST API returned unsupported XML content type ${contentType}.`);
      }
      for await (const record of streamXmlRecords(byteStream, config)) {
        state.sourceRecordCount += 1;
        yield record;
      }
      return;
    }
    if (contentType && !contentType.includes("json") && !contentType.includes("+json")) {
      throw new Error(`REST API returned unsupported content type ${contentType}.`);
    }
    for await (const record of streamJsonRecords(byteStream, config, state)) {
      state.sourceRecordCount += 1;
      yield record;
    }
  } finally {
    state.responseBytes = byteState.bytes;
  }
}

export async function boundedRestApiErrorDetail(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const maximumBytes = 4_096;
  let text = "";
  let receivedBytes = 0;
  let completed = false;
  try {
    while (receivedBytes < maximumBytes) {
      const { done, value } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      if (!value?.byteLength) continue;
      const remainingBytes = maximumBytes - receivedBytes;
      const selected = value.byteLength > remainingBytes
        ? value.subarray(0, remainingBytes)
        : value;
      receivedBytes += selected.byteLength;
      text += decoder.decode(selected, { stream: true });
      if (selected.byteLength < value.byteLength) break;
    }
    text += decoder.decode();
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return text;
}

function validateSuccessfulResponse(response: Response, format: RestApiSourceConfig["responseFormat"]): void {
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`REST API redirected the governed request (${response.status}); redirects must be configured as a new exact endpoint.`);
  }
  if (!response.ok) throw new Error(`REST API request failed with HTTP ${response.status}.`);
  if (!response.body && response.status !== 204) {
    throw new Error(`REST API ${format.toUpperCase()} response did not contain a readable body.`);
  }
}

async function* streamResponseBytes(
  body: ReadableStream<Uint8Array> | null,
  maximumBytes: number,
  state: { bytes: number },
  config: RestApiSourceConfig
): AsyncGenerator<Uint8Array> {
  if (!body) return;
  const reader = body.getReader();
  let completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      if (!value?.byteLength) continue;
      state.bytes += value.byteLength;
      if (state.bytes > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        if (maximumBytes < config.maxResponseBytes) {
          throw new Error(`REST API cumulative response exceeded ${config.maxTotalResponseBytes} bytes.`);
        }
        throw new Error(`REST API response exceeded ${config.maxResponseBytes} bytes.`);
      }
      for (let offset = 0; offset < value.byteLength; offset += REST_RESPONSE_STREAM_CHUNK_BYTES) {
        yield value.subarray(offset, Math.min(value.byteLength, offset + REST_RESPONSE_STREAM_CHUNK_BYTES));
      }
    }
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function* decodeTextChunks(
  bytes: AsyncIterable<Uint8Array>,
  encoding: RestApiSourceConfig["csvEncoding"] | RestApiSourceConfig["xmlEncoding"] | "utf8"
): AsyncGenerator<string> {
  let decoder: TextDecoder | undefined;
  let prefix: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  for await (const chunk of bytes) {
    if (!decoder) {
      if (prefix.byteLength) {
        const combined = new Uint8Array(prefix.byteLength + chunk.byteLength);
        combined.set(prefix);
        combined.set(chunk, prefix.byteLength);
        prefix = combined;
      } else {
        prefix = chunk;
      }
      if (prefix.byteLength < 2) continue;
      decoder = textDecoder(encoding, prefix);
      const text = decoder.decode(prefix, { stream: true });
      prefix = new Uint8Array(0);
      if (text) yield text;
      continue;
    }
    const text = decoder.decode(chunk, { stream: true });
    if (text) yield text;
  }
  if (!decoder) decoder = textDecoder(encoding, prefix);
  if (prefix.byteLength) {
    const text = decoder.decode(prefix, { stream: true });
    if (text) yield text;
  }
  const tail = decoder.decode();
  if (tail) yield tail;
}

function textDecoder(
  configured: RestApiSourceConfig["csvEncoding"] | RestApiSourceConfig["xmlEncoding"] | "utf8",
  prefix: Uint8Array
): TextDecoder {
  const detected = configured && configured !== "auto"
    ? configured
    : prefix[0] === 0xff && prefix[1] === 0xfe
      ? "utf16le"
      : prefix[0] === 0xfe && prefix[1] === 0xff
        ? "utf16be"
        : "utf8";
  const label = detected === "utf16le"
    ? "utf-16le"
    : detected === "utf16be"
      ? "utf-16be"
      : detected === "windows1252"
        ? "windows-1252"
        : detected === "big5"
          ? "big5"
          : "utf-8";
  return new TextDecoder(label, { fatal: true });
}

async function* streamJsonRecords(
  bytes: AsyncIterable<Uint8Array>,
  config: RestApiSourceConfig,
  pageState: RestApiPageRecordStreamState
): AsyncGenerator<unknown> {
  const text = decodeTextChunks(bytes, "utf8");
  if (config.recordProjection === "station_readings") {
    yield* streamStationReadingProjection(text, config, pageState);
    return;
  }
  const targets = jsonRecordTargets(config);
  const scalarPaths = jsonScalarPaths(config);
  const selection: JsonSelectionState = { scalars: new Map(), matchedTargets: new Set() };
  for await (const selected of streamJsonSelectedValues(text, targets, scalarPaths, config.maxRecordBytes, selection, false)) {
    if (config.recordProjection === "geojson_features") yield projectGeoJsonFeature(selected.value);
    else yield selected.value;
  }
  applyJsonPageMetadata(selection.scalars, config, pageState);
}

async function* streamStationReadingProjection(
  text: AsyncIterable<string>,
  config: RestApiSourceConfig,
  pageState: RestApiPageRecordStreamState
): AsyncGenerator<Record<string, unknown>> {
  const targets: JsonTarget[] = [
    { id: "stations", path: ["data", "stations"] },
    { id: "readings", path: ["data", "readings"] }
  ];
  const scalarPaths = new Map<string, JsonPathSegment[]>([
    ["readingType", ["data", "readingType"]],
    ["readingUnit", ["data", "readingUnit"]],
    ...jsonScalarPaths(config)
  ]);
  const selection: JsonSelectionState = { scalars: new Map(), matchedTargets: new Set() };
  const stations = new Map<string, Record<string, unknown>>();
  const readingBatches: Array<Record<string, unknown>> = [];
  let retainedBytes = 0;
  for await (const selected of streamJsonSelectedValues(text, targets, scalarPaths, config.maxRecordBytes, selection, true)) {
    retainedBytes += selected.serializedBytes;
    if (retainedBytes > config.maxRecordBytes) {
      throw new Error(`REST API station_readings projection exceeded the bounded ${config.maxRecordBytes}-byte auxiliary state.`);
    }
    if (selected.targetId === "stations") {
      if (!isRecord(selected.value)) continue;
      const stationId = stringField(selected.value.id);
      if (stationId) stations.set(stationId, selected.value);
    } else {
      if (!isRecord(selected.value) || !Array.isArray(selected.value.data)) {
        throw new Error("REST API station_readings projection requires every data.readings item to contain a data array.");
      }
      readingBatches.push(selected.value);
    }
  }
  if (!selection.matchedTargets.has("stations") || !selection.matchedTargets.has("readings")) {
    throw new Error("REST API station_readings projection requires data.stations and data.readings arrays.");
  }
  const readingType = scalarValue(selection.scalars.get("readingType"));
  const readingUnit = scalarValue(selection.scalars.get("readingUnit"));
  for (const batch of readingBatches) {
    const observedAt = typeof batch.timestamp === "string" ? batch.timestamp : undefined;
    for (const reading of batch.data as unknown[]) {
      if (!isRecord(reading)) continue;
      const stationId = stringField(reading.stationId);
      const station = stationId ? stations.get(stationId) : undefined;
      const location = isRecord(station?.location) ? station.location : undefined;
      yield compactRecord({
        stationId,
        deviceId: stringField(station?.deviceId),
        stationName: stringField(station?.name),
        latitude: finiteNumber(location?.latitude),
        longitude: finiteNumber(location?.longitude),
        observedAt,
        readingType,
        readingUnit,
        value: scalarValue(reading.value)
      });
    }
  }
  applyJsonPageMetadata(selection.scalars, config, pageState);
}

function jsonRecordTargets(config: RestApiSourceConfig): JsonTarget[] {
  if (config.recordProjection === "geojson_features") {
    return [{ id: "records", path: parseJsonPath(config.recordsPath ?? "features") }];
  }
  if (config.recordsPath) return [{ id: "records", path: parseJsonPath(config.recordsPath) }];
  return [
    { id: "root", path: [] },
    { id: "result.records", path: ["result", "records"] },
    { id: "data.rows", path: ["data", "rows"] },
    { id: "items", path: ["items"] },
    { id: "records", path: ["records"] },
    { id: "value", path: ["value"] }
  ];
}

function jsonScalarPaths(config: RestApiSourceConfig): Map<string, JsonPathSegment[]> {
  const entries: Array<[string, JsonPathSegment[]]> = [];
  const totalPaths = config.totalPath
    ? [config.totalPath]
    : ["result.total", "data.total", "total", "count"];
  const nextPaths = config.nextLinkPath
    ? [config.nextLinkPath]
    : ["data.links.next", "links.next", "next"];
  totalPaths.forEach((path, index) => entries.push([`total:${index}`, parseJsonPath(path)]));
  nextPaths.forEach((path, index) => entries.push([`next:${index}`, parseJsonPath(path)]));
  return new Map(entries);
}

function applyJsonPageMetadata(
  scalars: Map<string, unknown>,
  config: RestApiSourceConfig,
  pageState: RestApiPageRecordStreamState
): void {
  const totalKeys = config.totalPath ? ["total:0"] : ["total:0", "total:1", "total:2", "total:3"];
  for (const key of totalKeys) {
    const value = scalars.get(key);
    const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    if (Number.isFinite(parsed) && parsed >= 0) {
      pageState.total = Math.floor(parsed);
      break;
    }
  }
  const nextKeys = config.nextLinkPath ? ["next:0"] : ["next:0", "next:1", "next:2"];
  for (const key of nextKeys) {
    const value = scalars.get(key);
    if (typeof value === "string" && value.trim()) {
      pageState.nextLink = value.trim();
      break;
    }
  }
}

async function* streamJsonSelectedValues(
  text: AsyncIterable<string>,
  targets: JsonTarget[],
  scalarPaths: Map<string, JsonPathSegment[]>,
  maximumRecordBytes: number,
  selection: JsonSelectionState,
  allowMultipleTargets: boolean
): AsyncGenerator<JsonSelectedValue> {
  const frames: JsonFrame[] = [];
  let rootState: "value" | "end" = "value";
  let capture: JsonCapture | undefined;
  let selectedPath: JsonPathSegment[] | undefined;

  for await (const token of tokenizeJson(text, maximumRecordBytes)) {
    const parentBefore = frames.at(-1);
    const valuePath = expectedJsonValuePath(rootState, parentBefore);
    if (valuePath && !(parentBefore?.kind === "array" && parentBefore.state === "value_or_end" && token.kind === "]")) {
      if (parentBefore?.kind === "array" && parentBefore.targetId) {
        capture = {
          path: valuePath,
          targetId: parentBefore.targetId,
          pieces: [],
          bytes: 0,
          tokens: 0,
          container: token.kind === "{" || token.kind === "["
        };
      }
    }
    if (capture) appendJsonCapture(capture, token, maximumRecordBytes);

    let completedCapture = false;
    if (rootState === "end" && !frames.length) throw new Error("REST API JSON response contains trailing content.");
    const frame = frames.at(-1);
    if (!frame) {
      if (rootState !== "value") throw new Error("REST API JSON response is malformed.");
      const path: JsonPathSegment[] = [];
      rootState = "end";
      consumeJsonValueToken(token, path, frames, () => undefined);
      const opened = frames.at(-1);
      if (opened?.kind === "array" && pathsEqual(opened.path, path)) {
        opened.targetId = selectJsonTarget(path, targets, selection, allowMultipleTargets, selectedPath);
        if (opened.targetId && !allowMultipleTargets) selectedPath = path;
      }
      if (capture && !capture.container) completedCapture = true;
    } else if (frame.kind === "object") {
      if (frame.state === "key_or_end") {
        if (token.kind === "}") {
          const closed = frames.pop()!;
          completedCapture = Boolean(capture && capture.container && pathsEqual(capture.path, closed.path));
        } else if (token.kind === "string") {
          frame.key = String(token.value);
          frame.state = "colon";
        } else throw new Error("REST API JSON object expected a field name or closing brace.");
      } else if (frame.state === "colon") {
        if (token.kind !== ":") throw new Error("REST API JSON object field is missing a colon.");
        frame.state = "value";
      } else if (frame.state === "value") {
        const path = [...frame.path, frame.key!];
        captureJsonScalar(path, token, scalarPaths, selection.scalars);
        consumeJsonValueToken(token, path, frames, () => { frame.state = "comma_or_end"; frame.key = undefined; });
        const opened = frames.at(-1);
        if (opened?.kind === "array" && pathsEqual(opened.path, path)) {
          opened.targetId = selectJsonTarget(path, targets, selection, allowMultipleTargets, selectedPath);
          if (opened.targetId && !allowMultipleTargets) selectedPath = path;
        }
        if (capture && !capture.container) completedCapture = true;
      } else if (token.kind === ",") {
        frame.state = "key_or_end";
      } else if (token.kind === "}") {
        const closed = frames.pop()!;
        completedCapture = Boolean(capture && capture.container && pathsEqual(capture.path, closed.path));
      } else throw new Error("REST API JSON object expected a comma or closing brace.");
    } else if (frame.state === "value_or_end") {
      if (token.kind === "]") {
        frames.pop();
      } else {
        const path = [...frame.path, frame.index];
        consumeJsonValueToken(token, path, frames, () => { frame.state = "comma_or_end"; frame.index += 1; });
        const opened = frames.at(-1);
        if (opened?.kind === "array" && pathsEqual(opened.path, path)) {
          opened.targetId = selectJsonTarget(path, targets, selection, allowMultipleTargets, selectedPath);
          if (opened.targetId && !allowMultipleTargets) selectedPath = path;
        }
        if (capture && !capture.container) completedCapture = true;
      }
    } else if (token.kind === ",") {
      frame.state = "value_or_end";
    } else if (token.kind === "]") {
      const closed = frames.pop()!;
      completedCapture = Boolean(capture && capture.container && pathsEqual(capture.path, closed.path));
    } else throw new Error("REST API JSON array expected a comma or closing bracket.");

    if (completedCapture && capture) {
      const raw = capture.pieces.join("");
      let value: unknown;
      try {
        value = JSON.parse(raw) as unknown;
      } catch {
        throw new Error("REST API response contains an invalid JSON record.");
      }
      const completed = capture;
      capture = undefined;
      yield { targetId: completed.targetId, value, serializedBytes: completed.bytes };
    }
  }
  if (frames.length || rootState !== "end" || capture) throw new Error("REST API response is not valid complete JSON.");
  if (!selection.matchedTargets.size) {
    throw new Error("REST API response does not contain the configured record array.");
  }
}

function expectedJsonValuePath(rootState: "value" | "end", frame: JsonFrame | undefined): JsonPathSegment[] | undefined {
  if (!frame) return rootState === "value" ? [] : undefined;
  if (frame.kind === "object" && frame.state === "value" && frame.key !== undefined) return [...frame.path, frame.key];
  if (frame.kind === "array" && frame.state === "value_or_end") return [...frame.path, frame.index];
  return undefined;
}

function consumeJsonValueToken(
  token: JsonToken,
  path: JsonPathSegment[],
  frames: JsonFrame[],
  consumed: () => void
): void {
  if (token.kind === "{") {
    consumed();
    if (frames.length >= MAX_JSON_DEPTH) throw new Error(`REST API JSON nesting exceeds ${MAX_JSON_DEPTH} levels.`);
    frames.push({ kind: "object", path, state: "key_or_end" });
    return;
  }
  if (token.kind === "[") {
    consumed();
    if (frames.length >= MAX_JSON_DEPTH) throw new Error(`REST API JSON nesting exceeds ${MAX_JSON_DEPTH} levels.`);
    frames.push({ kind: "array", path, state: "value_or_end", index: 0 });
    return;
  }
  if (token.kind === "string" || token.kind === "number" || token.kind === "literal") {
    consumed();
    return;
  }
  throw new Error("REST API JSON response expected a value.");
}

function selectJsonTarget(
  path: JsonPathSegment[],
  targets: JsonTarget[],
  selection: JsonSelectionState,
  allowMultipleTargets: boolean,
  selectedPath: JsonPathSegment[] | undefined
): string | undefined {
  const match = targets.find((target) => pathsEqual(target.path, path));
  if (!match) return undefined;
  if (!allowMultipleTargets && selectedPath && !pathsEqual(selectedPath, path)) return undefined;
  selection.matchedTargets.add(match.id);
  return match.id;
}

function captureJsonScalar(
  path: JsonPathSegment[],
  token: JsonToken,
  scalarPaths: Map<string, JsonPathSegment[]>,
  values: Map<string, unknown>
): void {
  if (token.kind !== "string" && token.kind !== "number" && token.kind !== "literal") return;
  for (const [id, candidate] of scalarPaths) {
    if (pathsEqual(path, candidate) && !values.has(id)) values.set(id, token.value);
  }
}

function appendJsonCapture(capture: JsonCapture, token: JsonToken, maximumBytes: number): void {
  capture.tokens += 1;
  if (capture.tokens > MAX_JSON_TOKENS_PER_RECORD) {
    throw new Error(`REST API JSON record exceeded ${MAX_JSON_TOKENS_PER_RECORD} structural tokens.`);
  }
  capture.bytes += Buffer.byteLength(token.raw, "utf8");
  if (capture.bytes > maximumBytes) {
    throw new Error(`REST API record exceeded the configured ${maximumBytes}-byte limit.`);
  }
  capture.pieces.push(token.raw);
}

async function* tokenizeJson(text: AsyncIterable<string>, maximumTokenBytes: number): AsyncGenerator<JsonToken> {
  let buffer = "";
  let done = false;
  const source = text[Symbol.asyncIterator]();
  while (true) {
    if (!done) {
      const next = await source.next();
      if (next.done) done = true;
      else buffer += next.value;
    }
    let index = 0;
    let incomplete = false;
    while (index < buffer.length) {
      while (index < buffer.length && /\s/u.test(buffer[index]!)) index += 1;
      if (index >= buffer.length) break;
      const start = index;
      const character = buffer[index]!;
      if ("{}[]:,".includes(character)) {
        index += 1;
        yield { kind: character as JsonToken["kind"], raw: character };
        continue;
      }
      if (character === '"') {
        index += 1;
        let escaped = false;
        let closed = false;
        while (index < buffer.length) {
          const current = buffer[index++]!;
          if (escaped) escaped = false;
          else if (current === "\\") escaped = true;
          else if (current === '"') {
            closed = true;
            break;
          }
        }
        if (!closed) {
          if (done) throw new Error("REST API JSON response contains an unterminated string.");
          incomplete = true;
          index = start;
          break;
        }
        const raw = buffer.slice(start, index);
        if (Buffer.byteLength(raw, "utf8") > maximumTokenBytes) {
          throw new Error(`REST API JSON scalar exceeded the configured ${maximumTokenBytes}-byte record limit.`);
        }
        let value: unknown;
        try { value = JSON.parse(raw) as unknown; } catch { throw new Error("REST API JSON response contains an invalid string."); }
        yield { kind: "string", raw, value };
        continue;
      }
      if (character === "t" || character === "f" || character === "n") {
        const literal = character === "t" ? "true" : character === "f" ? "false" : "null";
        if (buffer.length - start < literal.length && !done) {
          incomplete = true;
          index = start;
          break;
        }
        const raw = buffer.slice(start, start + literal.length);
        if (raw !== literal) throw new Error("REST API JSON response contains an invalid literal.");
        index = start + literal.length;
        yield { kind: "literal", raw, value: JSON.parse(raw) as unknown };
        continue;
      }
      if (character === "-" || /\d/u.test(character)) {
        index += 1;
        while (index < buffer.length && /[0-9eE+.-]/u.test(buffer[index]!)) index += 1;
        if (index === buffer.length && !done) {
          incomplete = true;
          index = start;
          break;
        }
        const raw = buffer.slice(start, index);
        let value: unknown;
        try { value = JSON.parse(raw) as unknown; } catch { throw new Error("REST API JSON response contains an invalid number."); }
        if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("REST API JSON response contains a non-finite number.");
        yield { kind: "number", raw, value };
        continue;
      }
      throw new Error(`REST API JSON response contains an unexpected token ${JSON.stringify(character)}.`);
    }
    buffer = buffer.slice(index);
    if (Buffer.byteLength(buffer, "utf8") > maximumTokenBytes) {
      throw new Error(`REST API JSON token exceeded the configured ${maximumTokenBytes}-byte record limit.`);
    }
    if (done) {
      if (buffer.trim()) throw new Error("REST API response is not valid JSON.");
      break;
    }
    if (!incomplete && !buffer.length) continue;
  }
}

async function* streamCsvRecords(
  bytes: AsyncIterable<Uint8Array>,
  config: RestApiSourceConfig
): AsyncGenerator<Record<string, unknown>> {
  let parser: StreamingCsvParser | undefined;
  let prefix = "";
  const state: { headers?: string[]; rowNumber: number } = { rowNumber: 0 };
  for await (const chunk of decodeTextChunks(bytes, config.csvEncoding ?? "auto")) {
    let rows: Iterable<string[]>;
    if (!parser) {
      prefix += chunk;
      if (Buffer.byteLength(prefix, "utf8") > config.maxRecordBytes) {
        throw new Error(`REST API CSV header exceeded the configured ${config.maxRecordBytes}-byte record limit.`);
      }
      if (!config.csvDelimiter && !/[\r\n]/u.test(prefix)) continue;
      parser = new StreamingCsvParser(config.csvDelimiter ?? detectCsvDelimiter(prefix), config.maxRecordBytes);
      rows = parser.push(prefix);
      prefix = "";
    } else {
      rows = parser.push(chunk);
    }
    for (const sourceRow of rows) {
      const record = csvRecordFromRow(sourceRow, parser, config, state);
      if (record) yield record;
    }
  }
  if (!parser) {
    parser = new StreamingCsvParser(config.csvDelimiter ?? detectCsvDelimiter(prefix), config.maxRecordBytes);
    for (const sourceRow of parser.push(prefix)) {
      const record = csvRecordFromRow(sourceRow, parser, config, state);
      if (record) yield record;
    }
  }
  for (const sourceRow of parser.finish()) {
    const record = csvRecordFromRow(sourceRow, parser, config, state);
    if (record) yield record;
  }
  if (!state.headers) throw new Error(`REST API CSV header row ${config.csvHeaderRow} is outside the returned CSV.`);
}

function csvRecordFromRow(
  sourceRow: string[],
  parser: StreamingCsvParser,
  config: RestApiSourceConfig,
  state: { headers?: string[]; rowNumber: number }
): Record<string, unknown> | undefined {
  state.rowNumber += 1;
  const row = unwrapWholeCsvRow(sourceRow, parser.delimiter, config.csvWholeRowQuoted ?? false, config.maxRecordBytes);
  if (state.rowNumber < config.csvHeaderRow) return undefined;
  if (state.rowNumber === config.csvHeaderRow) {
    state.headers = csvHeaders(row);
    return undefined;
  }
  if (!state.headers) throw new Error(`REST API CSV header row ${config.csvHeaderRow} is outside the returned CSV.`);
  if (!row.some((value) => value.trim() !== "")) return undefined;
  return Object.fromEntries(state.headers.map((header, index) => [header, row[index] ?? ""]));
}

class StreamingCsvParser {
  readonly delimiter: NonNullable<RestApiSourceConfig["csvDelimiter"]>;
  private row: string[] = [];
  private cell = "";
  private quoted = false;
  private afterQuote = false;
  private skipLineFeed = false;
  private recordBytes = 0;

  constructor(delimiter: RestApiSourceConfig["csvDelimiter"], private readonly maximumRecordBytes: number) {
    this.delimiter = delimiter ?? ",";
  }

  *push(text: string): Generator<string[]> {
    for (const character of text.replace(/^\uFEFF/u, "")) {
      this.recordBytes += Buffer.byteLength(character, "utf8");
      if (this.recordBytes > this.maximumRecordBytes) {
        throw new Error(`REST API CSV row exceeded the configured ${this.maximumRecordBytes}-byte record limit.`);
      }
      if (this.skipLineFeed) {
        this.skipLineFeed = false;
        if (character === "\n") continue;
      }
      if (this.quoted) {
        if (character === '"') {
          this.quoted = false;
          this.afterQuote = true;
        } else this.cell += character;
        continue;
      }
      if (this.afterQuote) {
        if (character === '"') {
          this.cell += '"';
          this.quoted = true;
          this.afterQuote = false;
        } else if (character === this.delimiter) {
          this.finishCell();
        } else if (character === "\n" || character === "\r") {
          yield this.finishRow();
          if (character === "\r") this.skipLineFeed = true;
        } else if (!/\s/u.test(character)) {
          throw new Error("REST API CSV response contains characters after a closing quote.");
        }
        continue;
      }
      if (character === '"' && this.cell.length === 0) this.quoted = true;
      else if (character === this.delimiter) this.finishCell();
      else if (character === "\n" || character === "\r") {
        yield this.finishRow();
        if (character === "\r") this.skipLineFeed = true;
      } else this.cell += character;
    }
  }

  finish(): string[][] {
    if (this.quoted) throw new Error("REST API CSV response contains an unterminated quoted field.");
    if (!this.cell.length && !this.row.length && !this.afterQuote) return [];
    return [this.finishRow()];
  }

  private finishCell(): void {
    this.row.push(this.cell);
    this.cell = "";
    this.afterQuote = false;
  }

  private finishRow(): string[] {
    this.finishCell();
    const completed = this.row;
    this.row = [];
    this.recordBytes = 0;
    return completed;
  }
}

function unwrapWholeCsvRow(
  row: string[],
  delimiter: NonNullable<RestApiSourceConfig["csvDelimiter"]>,
  enabled: boolean,
  maximumRecordBytes: number
): string[] {
  if (!enabled || row.length !== 1 || !row[0]!.includes(delimiter)) return row;
  const parser = new StreamingCsvParser(delimiter, maximumRecordBytes);
  return [...parser.push(row[0]!), ...parser.finish()][0] ?? row;
}

function csvHeaders(row: string[]): string[] {
  const headers = row.map((header, index) => header.replace(/\s+/gu, " ").trim() || `column_${index + 1}`);
  const duplicate = headers.find((header, index) => headers.indexOf(header) !== index);
  if (duplicate) throw new Error(`REST API CSV header contains duplicate field ${duplicate}.`);
  return headers;
}

function detectCsvDelimiter(text: string): NonNullable<RestApiSourceConfig["csvDelimiter"]> {
  const firstLine = text.split(/\r?\n/u, 1)[0] ?? "";
  const candidates: Array<NonNullable<RestApiSourceConfig["csvDelimiter"]>> = [",", "\t", ";", "|", "^"];
  return candidates.reduce((best, candidate) => {
    const current = countUnquoted(firstLine, candidate);
    return current > countUnquoted(firstLine, best) ? candidate : best;
  }, ",");
}

function countUnquoted(text: string, delimiter: string): number {
  let quoted = false;
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '"') {
      if (quoted && text[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && text[index] === delimiter) count += 1;
  }
  return count;
}

async function* streamXmlRecords(
  bytes: AsyncIterable<Uint8Array>,
  config: RestApiSourceConfig
): AsyncGenerator<unknown> {
  if (!config.recordsPath) throw new Error("REST API XML streaming requires one exact records path.");
  const targetPath = parseXmlPath(config.recordsPath);
  const elementStack: string[] = [];
  let capture: XmlCapture | undefined;
  let matched = false;
  let rootSeen = false;
  let rootClosed = false;
  for await (const token of tokenizeXml(decodeTextChunks(bytes, config.xmlEncoding ?? "auto"), config.maxRecordBytes)) {
    if (token.kind === "doctype") throw new Error("REST API XML document types and entity declarations are not permitted.");
    if (token.kind === "text" || token.kind === "cdata") {
      if (!elementStack.length && token.value.trim()) {
        throw new Error("REST API XML response contains text outside the document root.");
      }
      if (capture) {
        capture.bytes += Buffer.byteLength(token.raw, "utf8");
        enforceXmlRecordLimit(capture, config.maxRecordBytes);
        capture.nodes.at(-1)!.text += token.kind === "cdata" ? token.value : decodeXmlEntities(token.value);
      }
      continue;
    }
    if (token.kind === "open") {
      if (!elementStack.length) {
        if (rootSeen || rootClosed) throw new Error("REST API XML response contains multiple document roots.");
        rootSeen = true;
      }
      elementStack.push(token.name);
      if (elementStack.length > MAX_XML_DEPTH) throw new Error(`REST API XML nesting exceeds ${MAX_XML_DEPTH} levels.`);
      if (!capture && stringPathsEqual(elementStack, targetPath)) {
        capture = { nodes: [], bytes: 0 };
        matched = true;
      }
      if (capture) {
        capture.bytes += Buffer.byteLength(token.raw, "utf8");
        enforceXmlRecordLimit(capture, config.maxRecordBytes);
        capture.nodes.push({ name: token.name, attributes: token.attributes, children: [], text: "" });
      }
      if (token.selfClosing) {
        if (capture) {
          const node = capture.nodes.pop()!;
          const value = xmlNodeValue(node);
          if (capture.nodes.length) capture.nodes.at(-1)!.children.push([node.name, value]);
          else {
            capture = undefined;
            yield value;
          }
        }
        elementStack.pop();
        if (!elementStack.length) rootClosed = true;
      }
      continue;
    }
    const expected = elementStack.at(-1);
    if (expected !== token.name) throw new Error(`REST API XML closing tag ${token.name} does not match ${expected ?? "the document root"}.`);
    if (capture) {
      capture.bytes += Buffer.byteLength(token.raw, "utf8");
      enforceXmlRecordLimit(capture, config.maxRecordBytes);
      const node = capture.nodes.pop()!;
      const value = xmlNodeValue(node);
      if (capture.nodes.length) capture.nodes.at(-1)!.children.push([node.name, value]);
      else {
        capture = undefined;
        yield value;
      }
    }
    elementStack.pop();
    if (!elementStack.length) rootClosed = true;
  }
  if (elementStack.length || capture || !rootSeen || !rootClosed) throw new Error("REST API response is not valid complete XML.");
  if (!matched) throw new Error(`REST API XML records path ${config.recordsPath} did not match a repeated element.`);
}

interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: Array<[string, unknown]>;
  text: string;
}

interface XmlCapture {
  nodes: XmlNode[];
  bytes: number;
}

type XmlToken =
  | { kind: "open"; raw: string; name: string; attributes: Record<string, string>; selfClosing: boolean }
  | { kind: "close"; raw: string; name: string }
  | { kind: "text"; raw: string; value: string }
  | { kind: "cdata"; raw: string; value: string }
  | { kind: "doctype"; raw: string };

async function* tokenizeXml(text: AsyncIterable<string>, maximumTokenBytes: number): AsyncGenerator<XmlToken> {
  let buffer = "";
  for await (const chunk of text) {
    buffer += chunk;
    while (buffer.length) {
      const open = buffer.indexOf("<");
      if (open < 0) {
        if (Buffer.byteLength(buffer, "utf8") > maximumTokenBytes) {
          throw new Error(`REST API XML text exceeded the configured ${maximumTokenBytes}-byte record limit.`);
        }
        break;
      }
      if (open > 0) {
        const raw = buffer.slice(0, open);
        buffer = buffer.slice(open);
        yield { kind: "text", raw, value: raw };
        continue;
      }
      if (buffer.startsWith("<!--")) {
        const end = buffer.indexOf("-->", 4);
        if (end < 0) break;
        buffer = buffer.slice(end + 3);
        continue;
      }
      if (buffer.startsWith("<![CDATA[")) {
        const end = buffer.indexOf("]]>", 9);
        if (end < 0) break;
        const raw = buffer.slice(0, end + 3);
        const value = buffer.slice(9, end);
        buffer = buffer.slice(end + 3);
        yield { kind: "cdata", raw, value };
        continue;
      }
      if (buffer.startsWith("<?")) {
        const end = buffer.indexOf("?>", 2);
        if (end < 0) break;
        buffer = buffer.slice(end + 2);
        continue;
      }
      if (/^<!DOCTYPE\b/iu.test(buffer) || /^<!ENTITY\b/iu.test(buffer)) {
        const end = findXmlMarkupEnd(buffer);
        if (end < 0) break;
        const raw = buffer.slice(0, end + 1);
        buffer = buffer.slice(end + 1);
        yield { kind: "doctype", raw };
        continue;
      }
      const end = findXmlMarkupEnd(buffer);
      if (end < 0) break;
      const raw = buffer.slice(0, end + 1);
      buffer = buffer.slice(end + 1);
      if (Buffer.byteLength(raw, "utf8") > maximumTokenBytes) {
        throw new Error(`REST API XML tag exceeded the configured ${maximumTokenBytes}-byte record limit.`);
      }
      if (raw.startsWith("</")) {
        const match = /^<\/\s*([A-Za-z_][\w:.-]*)\s*>$/u.exec(raw);
        if (!match) throw new Error("REST API XML response contains an invalid closing tag.");
        yield { kind: "close", raw, name: match[1]! };
      } else {
        yield parseXmlOpenTag(raw);
      }
    }
    if (Buffer.byteLength(buffer, "utf8") > maximumTokenBytes) {
      throw new Error(`REST API XML token exceeded the configured ${maximumTokenBytes}-byte record limit.`);
    }
  }
  if (buffer.trim()) {
    if (buffer.includes("<")) throw new Error("REST API response contains incomplete XML markup.");
    yield { kind: "text", raw: buffer, value: buffer };
  }
}

function findXmlMarkupEnd(value: string): number {
  let quote: string | undefined;
  for (let index = 1; index < value.length; index += 1) {
    const character = value[index]!;
    if (quote) {
      if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") quote = character;
    else if (character === ">") return index;
  }
  return -1;
}

function parseXmlOpenTag(raw: string): Extract<XmlToken, { kind: "open" }> {
  const match = /^<\s*([A-Za-z_][\w:.-]*)([\s\S]*?)(\/?)>$/u.exec(raw);
  if (!match) throw new Error("REST API XML response contains an invalid opening tag.");
  const attributes: Record<string, string> = {};
  let remaining = match[2]!.trim();
  while (remaining) {
    const attribute = /^([A-Za-z_][\w:.-]*)\s*=\s*(["'])([\s\S]*?)\2/u.exec(remaining);
    if (!attribute) throw new Error(`REST API XML element ${match[1]} contains an invalid attribute.`);
    if (Object.hasOwn(attributes, attribute[1]!)) throw new Error(`REST API XML element ${match[1]} repeats attribute ${attribute[1]}.`);
    attributes[attribute[1]!] = decodeXmlEntities(attribute[3]!);
    remaining = remaining.slice(attribute[0].length).trim();
  }
  return { kind: "open", raw, name: match[1]!, attributes, selfClosing: match[3] === "/" };
}

function xmlNodeValue(node: XmlNode): unknown {
  const text = node.text.trim();
  if (!node.children.length && !Object.keys(node.attributes).length) return text;
  const value: Record<string, unknown> = {};
  if (Object.keys(node.attributes).length) value["@_"] = node.attributes;
  for (const [name, child] of node.children) {
    if (!Object.hasOwn(value, name)) value[name] = child;
    else if (Array.isArray(value[name])) (value[name] as unknown[]).push(child);
    else value[name] = [value[name], child];
  }
  if (text) value["#text"] = text;
  return value;
}

function decodeXmlEntities(value: string): string {
  if (/&(?!#x[0-9a-f]+;|#\d+;|amp;|lt;|gt;|quot;|apos;)/iu.test(value)) {
    throw new Error("REST API XML response contains an undeclared or unterminated entity.");
  }
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (match, entity: string) => {
    const normalized = entity.toLowerCase();
    if (normalized === "amp") return "&";
    if (normalized === "lt") return "<";
    if (normalized === "gt") return ">";
    if (normalized === "quot") return '"';
    if (normalized === "apos") return "'";
    const codePoint = normalized.startsWith("#x")
      ? Number.parseInt(normalized.slice(2), 16)
      : Number.parseInt(normalized.slice(1), 10);
    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
      throw new Error(`REST API XML response contains invalid entity ${match}.`);
    }
    if (codePoint === 0 || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      throw new Error(`REST API XML response contains invalid entity ${match}.`);
    }
    return String.fromCodePoint(codePoint);
  });
}

function enforceXmlRecordLimit(capture: XmlCapture, maximumBytes: number): void {
  if (capture.bytes > maximumBytes) throw new Error(`REST API XML record exceeded the configured ${maximumBytes}-byte record limit.`);
}

function projectGeoJsonFeature(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || value.type !== "Feature" || !isRecord(value.properties) || !isRecord(value.geometry)) {
    throw new Error("REST API geojson_features projection requires Feature records with properties and geometry.");
  }
  if (Object.hasOwn(value.properties, "geometry") || Object.hasOwn(value.properties, "featureId")) {
    throw new Error("REST API geojson_features projection uses a reserved property name.");
  }
  const featureId = scalarValue(value.id);
  return compactRecord({
    ...value.properties,
    ...(featureId !== undefined ? { featureId } : {}),
    geometry: value.geometry
  });
}

function parseJsonPath(path: string): JsonPathSegment[] {
  return path.split(".").map((segment) => segment.trim()).filter(Boolean).map((segment) => {
    if (["__proto__", "prototype", "constructor"].includes(segment)) throw new Error(`REST API path segment ${segment} is not permitted.`);
    return /^(0|[1-9]\d*)$/u.test(segment) ? Number(segment) : segment;
  });
}

function parseXmlPath(path: string): string[] {
  const segments = path.split(".").map((segment) => segment.trim()).filter(Boolean);
  if (!segments.length || segments.some((segment) => !/^[A-Za-z_][\w:.-]*$/u.test(segment))) {
    throw new Error("REST API XML records path must contain exact element names separated by dots.");
  }
  return segments;
}

function pathsEqual(left: JsonPathSegment[], right: JsonPathSegment[]): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index]);
}

function stringPathsEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index]);
}

function isCsvContentType(contentType: string): boolean {
  return contentType.includes("csv") || contentType.includes("text/plain") || contentType.includes("application/octet-stream");
}

function isXmlContentType(contentType: string): boolean {
  return contentType.includes("xml") || contentType.includes("text/plain") || contentType.includes("application/octet-stream");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function scalarValue(value: unknown): string | number | boolean | null | undefined {
  return value === null || ["string", "number", "boolean"].includes(typeof value)
    ? value as string | number | boolean | null
    : undefined;
}

function compactRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}
