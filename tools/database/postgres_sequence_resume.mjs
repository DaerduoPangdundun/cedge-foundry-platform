import { pathToFileURL } from "node:url";

const MAX_REPORT_BYTES = 1024 * 1024;
const MAX_RESTORED_SEQUENCES = 2000;
const PG_BIGINT_MIN = -9223372036854775808n;
const PG_BIGINT_MAX = 9223372036854775807n;
const DECIMAL_INTEGER_PATTERN = /^-?(?:0|[1-9][0-9]{0,18})$/u;
const IDENTIFIER_PATTERN = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,512}$/u;
const QUALIFIED_IDENTIFIER_PATTERN = /^(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")\.(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")$/u;
const PLATFORM_SEQUENCE_PREFIX = /^(?:public|"public")\."?platform_/u;

export function parseSequenceInteger(value) {
  if (typeof value !== "string" || !DECIMAL_INTEGER_PATTERN.test(value)) return undefined;
  const integer = BigInt(value);
  return integer >= PG_BIGINT_MIN && integer <= PG_BIGINT_MAX ? integer : undefined;
}

function validIdentifier(value) {
  return typeof value === "string" && IDENTIFIER_PATTERN.test(value) && value.trim() !== "";
}

export function validateSequenceResumeReport(report) {
  if (report?.status !== "verified" || !Array.isArray(report.sequences)) {
    throw new Error("PostgreSQL sequence resumability requires a verified restore report. Run restore verification with the current verifier.");
  }
  if (report.sequences.length === 0 || report.sequences.length > MAX_RESTORED_SEQUENCES) {
    throw new Error(`PostgreSQL sequence resumability requires at least one PostgreSQL sequence and at most ${MAX_RESTORED_SEQUENCES}.`);
  }
  const names = new Set();
  const sequences = Array.from(report.sequences, (row) => {
    if (!validIdentifier(row?.sequence) || !QUALIFIED_IDENTIFIER_PATTERN.test(row.sequence)
      || !PLATFORM_SEQUENCE_PREFIX.test(row.sequence)) {
      throw new Error("PostgreSQL sequence resumability requires a qualified public Platform sequence identifier.");
    }
    const { sequence, table, column, lastValue, isCalled, nextValue, requiredBeyond, resumeReady, reason } = row;
    if (names.has(sequence)) throw new Error(`PostgreSQL sequence ${sequence} appears more than once in restore evidence.`);
    names.add(sequence);
    if (resumeReady !== true || reason !== null) {
      const detail = typeof reason === "string" && /^[a-z][a-z_ -]{0,63}$/iu.test(reason) ? ` (${reason})` : "";
      throw new Error(`PostgreSQL sequence ${sequence} cannot resume${detail}.`);
    }
    if (!validIdentifier(table) || !QUALIFIED_IDENTIFIER_PATTERN.test(table) || !validIdentifier(column)) {
      throw new Error(`PostgreSQL sequence ${sequence} must name its owning table and column.`);
    }
    const last = parseSequenceInteger(lastValue);
    const next = parseSequenceInteger(nextValue);
    const beyond = requiredBeyond === null ? null : parseSequenceInteger(requiredBeyond);
    if (typeof isCalled !== "boolean" || last === undefined || next === undefined || beyond === undefined) {
      throw new Error(`PostgreSQL sequence ${sequence} has invalid boolean or bigint resume state.`);
    }
    if (isCalled ? next <= last : next !== last) {
      throw new Error(`PostgreSQL sequence ${sequence} has an inconsistent next value for its call state.`);
    }
    if (beyond !== null && next <= beyond) {
      throw new Error(`PostgreSQL sequence ${sequence} cannot resume beyond its owning column ${table}.${column}.`);
    }
    return Object.freeze({ sequence, table, column, lastValue, isCalled, nextValue, requiredBeyond, resumeReady, reason });
  });
  return Object.freeze({ status: "verified", sequences: Object.freeze(sequences) });
}

export function parseSequenceResumeJsonLines(input) {
  if (typeof input !== "string" || Buffer.byteLength(input, "utf8") > MAX_REPORT_BYTES) {
    throw new Error("PostgreSQL sequence output must be text within the restore evidence size limit.");
  }
  const text = input.trimEnd();
  const sequences = text === "" ? [] : text.split(/\r?\n/u).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`PostgreSQL sequence output has invalid JSON at line ${index + 1}.`);
    }
  });
  return validateSequenceResumeReport({ status: "verified", sequences });
}

async function readSequenceResumeStdin() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > MAX_REPORT_BYTES) throw new Error("PostgreSQL sequence output exceeds the restore evidence size limit.");
    chunks.push(chunk);
  }
  let input;
  try {
    input = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Error("PostgreSQL sequence output is not valid UTF-8.");
  }
  return parseSequenceResumeJsonLines(input);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] !== "--sequence-resume-stdin" || process.argv.length !== 3) {
      throw new Error("Usage: node postgres_sequence_resume.mjs --sequence-resume-stdin");
    }
    console.log(JSON.stringify(await readSequenceResumeStdin()));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
