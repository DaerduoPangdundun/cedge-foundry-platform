import type {
  PlatformAgentOutputContract,
  PlatformAgentOutputFieldContract,
  PlatformAgentOutputValidationResult
} from "#shared/agents";
import type { ChatCompletionResponseFormat } from "#agent";
import { agentOutputContractProfileErrors, CAD_BOQ_OUTPUT_REVIEW_TOPICS, CAD_BOQ_OUTPUT_VIEWS, PlatformAgentError } from "../models/platform_agent_model.js";
import { compileCadBoqOutput } from "../../cad/agent-tools/platform_agent_cad_boq_output.js";
import { validateBoundLogicScalars } from "../support/platform_agent_logic_scalar_evidence.js";

export interface PlatformAgentStructuredOutputCheck {
  ok: boolean;
  value?: Record<string, unknown>;
  errors: string[];
  serverRenderedAnswer?: string;
}

export interface PlatformAgentEvidenceFidelityContext {
  input?: string;
  modelEvidenceText?: string;
  cadBoqContext?: Parameters<typeof compileCadBoqOutput>[1];
  toolCalls: Array<{
    name?: string;
    ok?: boolean;
    resultSummary: string;
    resultRef?: unknown;
    resultPreview?: unknown;
  }>;
  toolBindings?: import("#shared/agents").PlatformAgentToolBinding[];
}

export function platformAgentOutputContractInstruction(contract: PlatformAgentOutputContract | undefined): string {
  if (!contract) return "";
  if (contract.evidenceProfile === "cad_boq_measurement_v1") return [
    "Return exactly one JSON object selecting the evidence presentation. Do not add prose, markdown fences or answer fields.",
    JSON.stringify(outputContractForModel(contract), null, 2),
    "The server renders the native measurements, unknown quantities, physical-scope limits and review topics in Traditional Chinese from the selected sealed evidence. You select references and review topics; do not author or copy quantities, prices, formulae, scope statements or conclusions into the final object.",
    "Use ledger only for complete current-run prepared result pages with the same source and snapshot. Use measurement_basis to explain available current or historical typed evidence; historical evidence is not a fresh read and does not prove a complete current ledger.",
    "Copy one to eight distinct evidenceResultIds exactly from successful tool resultRef.resultId values or authorized historical checkpoint references. Select zero or more distinct reviewTopics from the allowed enum.",
    "This output contract does not select a tool route. During reasoning, choose tools as needed; missing evidence cannot be replaced with invented facts."
  ].join("\n");
  return [
    "Return only one JSON object. Do not wrap it in markdown fences and do not add text outside the JSON object.",
    "The final response is rejected unless it satisfies this strict output contract:",
    ...(contract.maxAnswerWords !== undefined ? [
      `The answer must contain at most ${contract.maxAnswerWords} whitespace-delimited words, including headings and follow-up questions. This is a hard acceptance contract, so compress the requested deliverable to fit it; do not reproduce the source plan at full length. Aim for about ${Math.max(1, Math.floor(contract.maxAnswerWords * 0.55))} words to leave validation headroom; once every required detail is covered, stop. Preserve the user's highest-priority constraints and required sections, and remove repetition and optional commentary.`
    ] : []),
    JSON.stringify(outputContractForModel(contract), null, 2),
    `The '${contract.answerField}' field is the user-visible answer. Keep it grounded in the sealed evidence and follow the user's requested language, document format and structure. When a hard word cap is present, the cap is part of the requested format: write a compact complete version rather than exceeding the cap.`,
    ...contract.fields.filter(field => field.type === "string" && field.excludedPhrases?.length).map(field =>
      `The '${field.name}' field must not contain these literal phrases (case-insensitive): ${JSON.stringify(field.excludedPhrases)}. Express the useful answer without this wording.`),
    "Copy evidence identifiers verbatim. Never derive a new identifier by concatenating an operation, table, drawing identifier, row number, or other fields.",
    "Do not omit required fields. Do not invent values merely to satisfy the contract; use an allowed explicit review or unknown state when the evidence says so."
  ].join("\n");
}

export function platformAgentOutputResponseFormat(
  contract: PlatformAgentOutputContract | undefined
): ChatCompletionResponseFormat | undefined {
  if (!contract) return undefined;
  return {
    type: "json_schema",
    json_schema: {
      name: "platform_agent_output",
      strict: true,
      schema: outputContractForModel(contract)
    }
  };
}

export function platformAgentOutputContractForRequest(
  contract: PlatformAgentOutputContract,
  _input: string | undefined,
  maxAnswerWords?: number
): PlatformAgentOutputContract {
  if (maxAnswerWords === undefined) return contract;
  if (!Number.isInteger(maxAnswerWords) || maxAnswerWords < 1 || maxAnswerWords > 10000)
    throw new PlatformAgentError("maxAnswerWords must be an integer from 1 to 10000", 400);
  if (contract.evidenceProfile || contract.displayFields?.length || !contract.fields.some(field => field.name === contract.answerField && field.type === "string"))
    throw new PlatformAgentError("maxAnswerWords requires a model-authored string answer contract", 400);
  return { ...contract, maxAnswerWords: Math.min(contract.maxAnswerWords ?? maxAnswerWords, maxAnswerWords) };
}

export function validatePlatformAgentStructuredOutput(
  content: string,
  contract: PlatformAgentOutputContract | undefined,
  evidenceFidelity?: PlatformAgentEvidenceFidelityContext
): PlatformAgentStructuredOutputCheck {
  if (!contract) return { ok: true, errors: [] };
  const profileErrors = agentOutputContractProfileErrors(contract);
  if (profileErrors.length) return {ok: false, errors: profileErrors};
  const cadProfile = contract.evidenceProfile === "cad_boq_measurement_v1";
  const parsed = parseJsonObject(content, cadProfile);
  if (!parsed.value) return { ok: false, errors: [parsed.error ?? "Final answer must be a JSON object."] };
  const normalizedValue = parsed.value;
  const errors: string[] = [];
  const allowed = new Set(contract.fields.map((field) => field.name));
  for (const name of Object.keys(normalizedValue)) {
    if (!allowed.has(name)) errors.push(`Unexpected field '${name}'.`);
  }
  for (const field of contract.fields) validateField(normalizedValue, field, errors);
  if (evidenceFidelity?.toolBindings) errors.push(...validateBoundLogicScalars(normalizedValue, evidenceFidelity.toolCalls, evidenceFidelity.toolBindings));
  const answerField = contract.fields.find((field) => field.name === contract.answerField);
  if (!answerField) errors.push(`Answer field '${contract.answerField}' is not declared in the output contract.`);
  else if (answerField.type !== "string") errors.push(`Answer field '${contract.answerField}' must have type string.`);
  else if (normalizedValue[contract.answerField] === null) errors.push(`Answer field '${contract.answerField}' must not be null.`);
  if (cadProfile) {
    for (const key of ["evidenceResultIds", "reviewTopics"]) {
      const entries = normalizedValue[key];
      if (Array.isArray(entries) && new Set(entries).size !== entries.length)
        errors.push(`CAD BoQ '${key}' must contain distinct values.`);
    }
    if (!evidenceFidelity?.cadBoqContext) errors.push("CAD BoQ output requires server-owned bound evidence context.");
    if (!errors.length && evidenceFidelity?.cadBoqContext) {
      try {
        const compiled = compileCadBoqOutput(normalizedValue, evidenceFidelity.cadBoqContext);
        if (compiled.ok && typeof compiled.answer === "string" && compiled.answer.trim())
          return {ok: true, value: normalizedValue, errors: [], serverRenderedAnswer: compiled.answer};
        errors.push(...(compiled.errors.length ? compiled.errors : ["CAD BoQ bound evidence did not produce a verified presentation."]));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "CAD BoQ bound evidence compilation failed.");
      }
    }
  } else if (evidenceFidelity) {
    validateEvidenceIdentifierFidelity(normalizedValue, evidenceFidelity, errors);
  }
  const answer = normalizedValue[contract.answerField];
  if (contract.maxAnswerWords !== undefined && typeof answer === "string") {
    const words = answer.trim() ? answer.trim().split(/\s+/u).length : 0;
    if (words > contract.maxAnswerWords)
      errors.push(`Field '${contract.answerField}' contains ${words} whitespace-delimited words; at most ${contract.maxAnswerWords} are allowed. Shorten the answer while preserving requested details.`);
  }
  return errors.length ? { ok: false, value: normalizedValue, errors } : { ok: true, value: normalizedValue, errors: [] };
}

export function renderPlatformAgentStructuredOutput(
  value: Record<string, unknown>,
  contract: PlatformAgentOutputContract,
  check?: PlatformAgentStructuredOutputCheck
): string {
  if (contract.evidenceProfile !== undefined) {
    if (agentOutputContractProfileErrors(contract).length || !check?.ok || check.value !== value
      || !check.serverRenderedAnswer?.trim()) throw new Error("CAD BoQ output must be rendered from a successful bound evidence check.");
    return check.serverRenderedAnswer;
  }
  const answerValue = value[contract.answerField];
  const answer = typeof answerValue === "string" ? answerValue.trim() : "";
  const displayNames = (contract.displayFields ?? []).filter((name) => name !== contract.answerField);
  const supplemental = displayNames.flatMap((name) => {
    const fieldValue = value[name];
    if (fieldValue === undefined || fieldValue === null) return [];
    const rendered = renderFieldValue(fieldValue);
    if (!rendered || answer.includes(rendered)) return [];
    return [`- ${name}: ${rendered}`];
  });
  return [answer, supplemental.length ? supplemental.join("\n") : ""].filter(Boolean).join("\n\n");
}

export function redactUnsupportedPlatformAgentEvidenceIdentifiers(
  check: PlatformAgentStructuredOutputCheck,
  contract: PlatformAgentOutputContract,
  context: PlatformAgentEvidenceFidelityContext
): PlatformAgentStructuredOutputCheck {
  if (contract.evidenceProfile !== undefined) return check;
  if (check.ok || !check.value || !check.errors.length) return check;
  const recognized = check.errors.every((error) =>
    /^Identifier '[^']+' is not present verbatim in the sealed evidence/u.test(error)
    || /^Protected evidence field '[^']+' is not present in the sealed evidence/u.test(error)
    || /^Evidence identifier entry '[^']+' is not an exact sealed identifier value/u.test(error)
    || /^CAD file name '[^']+' is not present verbatim in the sealed evidence/u.test(error)
    || /^Aggregate measurement total '[^']+ m' does not equal the sealed sum/u.test(error)
  );
  if (!recognized) return check;
  const sourceText = evidenceSourceText(context);
  const unsupported = highRiskIdentifiers(safeJsonText(check.value))
    .filter((identifier) => !sourceText.includes(identifier));
  const invalidIdentifierEntries = new Set(check.errors.flatMap((error) => {
    const match = /^Evidence identifier entry '([^']+)' is not an exact sealed identifier value/u.exec(error);
    return match?.[1] ? [match[1]] : [];
  }));
  const fileNameCorrections = new Map(check.errors.flatMap((error) => {
    const match = /^CAD file name '([^']+)' is not present verbatim in the sealed evidence; replace it with '([^']+)'/u.exec(error);
    return match?.[1] && match[2] ? [[match[1], match[2]] as const] : [];
  }));
  const aggregateCorrections = new Map(check.errors.flatMap((error) => {
    const match = /^Aggregate measurement total '([^']+ m)' does not equal the sealed sum.*replace it with '([^']+ m)'/u.exec(error);
    return match?.[1] && match[2] ? [[match[1], match[2]] as const] : [];
  }));
  const mutationFields = new Set(check.errors.flatMap((error) => {
    const match = /^(?:Protected evidence field|User-supplied mutation) '([^=']+)=/u.exec(error);
    return match?.[1] ? [match[1]] : [];
  }));
  const corrections = new Map<string, string>();
  for (const field of mutationFields) {
    const values = protectedEvidenceFieldValues(context, field);
    if (values.size !== 1) return check;
    corrections.set(field, [...values][0]!);
  }
  if (!unsupported.length && !corrections.size && !invalidIdentifierEntries.size
    && !fileNameCorrections.size && !aggregateCorrections.size) return check;
  let value = redactUnsupportedIdentifiers(check.value, new Set(unsupported));
  if (fileNameCorrections.size) value = replaceExactStringClaims(value, fileNameCorrections);
  if (aggregateCorrections.size) value = replaceExactStringClaims(value, aggregateCorrections);
  if (invalidIdentifierEntries.size && value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const entries = Array.isArray(record.evidenceIdentifiers) ? record.evidenceIdentifiers : [];
    value = {
      ...record,
      evidenceIdentifiers: entries.filter((entry) =>
        typeof entry !== "string" || !invalidIdentifierEntries.has(entry)
      )
    };
  }
  if (corrections.size) {
    value = annotateUnsupportedEvidenceMutations(value, corrections);
    const answerField = contract.answerField ?? "answer";
    const answer = value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)[answerField]
      : undefined;
    if (typeof answer !== "string") return check;
    const correction = [
      "不接受使用者提供的未封存字段修改；以下字段以工具封存證據為準：",
      [...corrections].map(([field, sealed]) => `${field}=${sealed}`).join("、")
    ].join("");
    value = { ...(value as Record<string, unknown>), [answerField]: `${correction}\n${answer}` };
  }
  return validatePlatformAgentStructuredOutput(JSON.stringify(value), contract, context);
}

export function recoverPlatformAgentStructuredOutput(
  content: string,
  contract: PlatformAgentOutputContract,
  context: PlatformAgentEvidenceFidelityContext
): PlatformAgentStructuredOutputCheck {
  if (contract.evidenceProfile !== undefined)
    return {ok: false, errors: ["Bound evidence profiles do not permit plain-text recovery."]};
  const requiredNonAnswerFields = contract.fields.filter((field) =>
    field.required !== false && field.name !== contract.answerField
  );
  if (requiredNonAnswerFields.length) {
    return { ok: false, errors: ["Required non-answer fields prevent plain-text recovery."] };
  }
  const answer = recoverLooseAnswer(content, contract.answerField);
  if (!answer) return { ok: false, errors: ["No recoverable answer text was found."] };
  const allowedIdentifiers = sealedEvidenceIdentifierValues(context);
  const citedIdentifiers = highRiskIdentifiers(answer).filter((identifier) =>
    allowedIdentifiers.has(identifier)
  );
  const evidenceIdentifiers = citedIdentifiers.filter((identifier) =>
    !citedIdentifiers.some((candidate) => candidate !== identifier && candidate.includes(identifier))
  );
  const value: Record<string, unknown> = {
    [contract.answerField]: answer
  };
  if (contract.fields.some((field) => field.name === "evidenceIdentifiers")) {
    value.evidenceIdentifiers = evidenceIdentifiers;
  }
  return validatePlatformAgentStructuredOutput(JSON.stringify(value), contract, context);
}

export function recoverBestPlatformAgentStructuredOutput(
  contents: string[],
  contract: PlatformAgentOutputContract,
  context: PlatformAgentEvidenceFidelityContext
): PlatformAgentStructuredOutputCheck | undefined {
  return contents
    .map((content) => recoverPlatformAgentStructuredOutput(content, contract, context))
    .map((check) => check.ok
      ? check
      : redactUnsupportedPlatformAgentEvidenceIdentifiers(check, contract, context))
    .filter((check) => check.ok && check.value)
    .sort((left, right) => {
      const leftAnswer = left.value?.[contract.answerField];
      const rightAnswer = right.value?.[contract.answerField];
      return (typeof rightAnswer === "string" ? rightAnswer.length : 0)
        - (typeof leftAnswer === "string" ? leftAnswer.length : 0);
    })[0];
}

export function platformAgentOutputRepairMessage(
  contract: PlatformAgentOutputContract,
  errors: string[],
  evidenceFidelity?: PlatformAgentEvidenceFidelityContext
): string {
  if (contract.evidenceProfile === "cad_boq_measurement_v1") return [
    "Your evidence selection failed the bound output contract. Return only a corrected JSON selection using the same available sealed evidence; do not call tools in this repair turn, add prose, invent evidence, or supply engineering conclusions.",
    `Validation errors:\n${errors.map(error => `- ${error}`).join("\n")}`,
    JSON.stringify(outputContractForModel(contract), null, 2)
  ].join("\n\n");
  const completionRetry = errors.length === 1 && errors[0]?.startsWith("Answer completion retry requested:");
  if (completionRetry) {
    return [
      "Your previous response only announced or described the requested deliverable.",
      "Now provide the complete deliverable requested by the user. Preserve the requested language and format, use the same sealed evidence, copy every cited identifier and CAD file name exactly, and do not call tools. If the validation error specifies a page-count or page-heading requirement, satisfy that exact requirement with consecutive page numbers from 1 through the requested count and the requested page-label style; do not add filler or assume an industry-specific structure.",
      "Return only one corrected JSON object matching this contract:",
      JSON.stringify(outputContractForModel(contract), null, 2)
    ].join("\n\n");
  }
  const identifierHints = evidenceFidelity
    ? closestSealedIdentifierHints(errors, evidenceFidelity)
    : [];
  const answerLengthError = contract.maxAnswerWords !== undefined
    && errors.some(error => error.includes("whitespace-delimited words"));
  return [
    "Your previous final response failed the platform output gate.",
    ...(answerLengthError ? [
      `The answer is too long. This is a hard acceptance failure, so rewrite a compact complete answer targeting about ${Math.max(1, Math.floor(contract.maxAnswerWords! * 0.55))} whitespace-delimited words and never exceeding ${contract.maxAnswerWords}. Count whitespace-delimited words yourself before returning and stop once the compact answer is complete. The overlong answer body is intentionally omitted from this repair turn; reconstruct the deliverable from the original request and sealed evidence instead of echoing it. Use one concise sentence for each required item or section, then short sentences for requested details, missing information and source limitations. Remove repeated introductions, optional examples and extra caveats first; retain the user's constraints and every required section. Preserve the requested language. Do not replace the deliverable with an acknowledgement or a summary of what you would do.`
    ] : []),
    "Correct only the cited structure, field, or evidence-fidelity problems using the same sealed evidence. Copy identifiers exactly from that evidence or omit unsupported identifiers. Do not call tools and do not introduce new facts.",
    "For a protected field=value error, state the sealed field=value as the answer. Do not say that you changed, corrected, or adopted the user's unsupported value. If the unsupported value must be discussed, label it explicitly as incorrect or unsealed in the same punctuation-delimited clause.",
    `Validation errors:\n${errors.map((error) => `- ${error}`).join("\n")}`,
    identifierHints.length
      ? `Closest sealed identifier candidates (copy one verbatim only if it is the intended value; otherwise omit the identifier):\n${identifierHints.map((identifier) => `- ${identifier}`).join("\n")}`
      : "",
    "Return only the corrected JSON object matching this contract:",
    JSON.stringify(outputContractForModel(contract), null, 2)
  ].filter(Boolean).join("\n\n");
}

/**
 * A word-limit repair must have enough room for a complete JSON envelope, but
 * an unrestricted repair lets some providers echo the entire rejected draft.
 * Keep this bound provider-neutral and fail closed if the provider still
 * returns an invalid or truncated payload.
 */
export function platformAgentOutputRepairMaxTokens(
  contract: PlatformAgentOutputContract | undefined,
  errors: string[],
  configuredMaxTokens: number
): number {
  if (!Number.isFinite(configuredMaxTokens) || configuredMaxTokens < 1
    || contract?.maxAnswerWords === undefined
    || !errors.some(error => error.includes("whitespace-delimited words"))) {
    return configuredMaxTokens;
  }
  const boundedAnswerRepairTokens = Math.max(
    256,
    Math.ceil(contract.maxAnswerWords * 1.1) + 128
  );
  return Math.min(configuredMaxTokens, boundedAnswerRepairTokens);
}

const CHINESE_PAGE_NUMBER_CHARACTERS = "零〇一二三四五六七八九十百千万億萬亿两兩";
const REQUESTED_PAGE_COUNT_PATTERN = new RegExp(
  `((?:\\d+|[${CHINESE_PAGE_NUMBER_CHARACTERS}]+))\\s*(頁|页)`,
  "u"
);
const PAGE_HEADING_PATTERN = new RegExp(
  `第\\s*((?:\\d+|[${CHINESE_PAGE_NUMBER_CHARACTERS}]+))\\s*(?:頁|页)`,
  "gu"
);
const CHINESE_PAGE_DIGITS: Record<string, number> = {
  零: 0, 〇: 0,
  一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9
};
const CHINESE_PAGE_UNITS: Record<string, number> = {
  十: 10, 百: 100, 千: 1_000, 万: 10_000, 萬: 10_000, 億: 100_000_000, 亿: 100_000_000
};

function parsePageCount(value: string): number | undefined {
  const normalized = value.replace(/\s+/gu, "");
  if (!normalized) return undefined;
  if (/^\d+$/u.test(normalized)) {
    const parsed = Number(normalized);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
  }
  if (!new RegExp(`^[${CHINESE_PAGE_NUMBER_CHARACTERS}]+$`, "u").test(normalized)) return undefined;

  let total = 0;
  let section = 0;
  let number = 0;
  for (const character of normalized) {
    const digit = CHINESE_PAGE_DIGITS[character];
    if (digit !== undefined) {
      number = digit;
      continue;
    }
    const unit = CHINESE_PAGE_UNITS[character];
    if (unit === undefined) return undefined;
    if (unit < 10_000) {
      section += (number || 1) * unit;
      number = 0;
      continue;
    }
    section += number;
    total += (section || 1) * unit;
    section = 0;
    number = 0;
  }
  const parsed = total + section + number;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function pageHeadingsCoverRange(answer: string, requestedPages: number): boolean {
  const pageNumbers = new Set<number>();
  for (const match of answer.matchAll(PAGE_HEADING_PATTERN)) {
    const pageNumber = parsePageCount(match[1] ?? "");
    if (pageNumber !== undefined) pageNumbers.add(pageNumber);
  }
  if (pageNumbers.size !== requestedPages) return false;
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (const pageNumber of pageNumbers) {
    minimum = Math.min(minimum, pageNumber);
    maximum = Math.max(maximum, pageNumber);
  }
  return minimum === 1 && maximum === requestedPages;
}

export function platformAgentAnswerCompletionRetryReason(
  input: string,
  check: PlatformAgentStructuredOutputCheck,
  contract: PlatformAgentOutputContract
): string | undefined {
  if (contract.evidenceProfile !== undefined) return undefined;
  if (!check.ok || !check.value) return undefined;
  const answer = check.value[contract.answerField];
  if (typeof answer !== "string") return undefined;
  const deliverable = /(?:生成|生產|生产|撰寫|撰写|編寫|编写|製作|制作|produce|create|draft).{0,32}(?:標書|标书|tender|proposal|報告|报告|report|文件|document)/iu.test(input);
  const explicitBrief = /(?:簡短|简短|一句|一段|摘要|brief|short|one[- ]line)/iu.test(input);
  const announcedOnly = /(?:以下為|以下为|下面是|將會|将会|可再調整|可再调整|copy.{0,24}(?:word|pdf)|複製至|复制至)/iu.test(answer);
  const requestedPageMatch = REQUESTED_PAGE_COUNT_PATTERN.exec(input);
  const requestedPageText = requestedPageMatch?.[1] ?? "";
  const requestedPages = requestedPageText ? parsePageCount(requestedPageText) : undefined;
  const requestedPageCountUnparseable = Boolean(requestedPageText) && requestedPages === undefined;
  const minimumBodyCharacters = requestedPages !== undefined
    ? Math.min(2_000, requestedPages * 400)
    : 400;
  const pageShapeIncomplete = requestedPages !== undefined
    && !pageHeadingsCoverRange(answer, requestedPages);
  const requestedPageLabel = requestedPageMatch?.[2];
  // An explicit page-count request is itself a completion signal. Some
  // providers start a short draft with “two pages” instead of an announcement
  // phrase such as “the following”; still force the bounded retry so a valid
  // JSON envelope cannot hide an incomplete deliverable.
  if (!deliverable || explicitBrief || (!(announcedOnly || requestedPageText))
    || (!requestedPageCountUnparseable && !pageShapeIncomplete && answer.trim().length >= minimumBodyCharacters)) return undefined;
  if (requestedPageCountUnparseable) {
    return `Answer completion retry requested: the requested page count '${requestedPageText}' could not be parsed safely. Return the complete page-labeled deliverable with an explicit consecutive page range; do not return an announcement-only response.`;
  }
  return pageShapeIncomplete
    ? `Answer completion retry requested: the user asked for ${requestedPages} pages, but the response must contain consecutive page headings covering 1 through ${requestedPages} using the requested '${requestedPageLabel ?? "页/頁"}' page-label style. Return the complete page-labeled deliverable, not a disclaimer-only response.`
    : `Answer completion retry requested: the user asked for a complete deliverable, but the response contains only ${answer.trim().length} characters of announcement or setup text.`;
}

function validateEvidenceIdentifierFidelity(
  value: Record<string, unknown>,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const answerText = evidenceClaimText(value);
  const sourceText = evidenceSourceText(context);
  for (const identifier of highRiskIdentifiers(answerText)) {
    if (sourceText.includes(identifier)) continue;
    errors.push(
      `Identifier '${identifier}' is not present verbatim in the sealed evidence; copy the exact identifier or omit it.`
    );
  }
  validateEvidenceIdentifierEntries(value, context, errors);
  validateCadFileNameFidelity(answerText, context, errors);
  validateProtectedEvidenceFieldValues(answerText, context, errors);
  validateAssociatedEvidenceValues(answerText, context, errors);
  validateAggregateMeasurementClaims(answerText, context, errors);
}

function validateCadFileNameFidelity(
  answerText: string,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const allowed = new Set(evidenceFieldValues(
    context.toolCalls.filter((call) => call.ok !== false).map((call) => call.resultPreview),
    "fileName"
  ).filter((value): value is string => typeof value === "string" && value.trim().length > 0));
  if (!allowed.size) return;
  const reported = new Set<string>();
  for (const match of answerText.matchAll(/[^\s"'“”‘’「」『』【】<>|,，;；:：]+?\.(?:dwg|dxf|dgn)\b/giu)) {
    const candidate = match[0].split(/[\\/]/u).at(-1) ?? match[0];
    if (allowed.has(candidate) || reported.has(candidate)) continue;
    reported.add(candidate);
    errors.push(allowed.size === 1
      ? `CAD file name '${candidate}' is not present verbatim in the sealed evidence; replace it with '${[...allowed][0]}'.`
      : `CAD file name '${candidate}' is not present verbatim in the sealed evidence; copy one exact sealed fileName value or omit it.`);
  }
}

function validateEvidenceIdentifierEntries(
  value: Record<string, unknown>,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const entries = value.evidenceIdentifiers;
  if (!Array.isArray(entries)) return;
  const allowed = sealedEvidenceIdentifierValues(context);
  for (const entry of entries) {
    if (typeof entry !== "string" || allowed.has(entry)) continue;
    const separator = entry.indexOf("=");
    const unwrapped = separator >= 0 ? entry.slice(separator + 1).trim() : "";
    errors.push(
      allowed.has(unwrapped)
        ? `Evidence identifier entry '${entry}' is not an exact sealed identifier value; replace it with '${unwrapped}'.`
        : `Evidence identifier entry '${entry}' is not an exact sealed identifier value; omit it or copy one raw identifier value from the sealed evidence without a field-name prefix.`
    );
  }
}

function sealedEvidenceIdentifierValues(context: PlatformAgentEvidenceFidelityContext): Set<string> {
  const values = new Set<string>(highRiskIdentifiers(evidenceSourceText(context)));
  const visit = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/(?:id|identifier)$/iu.test(key) && typeof entry === "string" && entry.trim()) {
        values.add(entry.trim());
      }
      visit(entry, depth + 1);
    }
  };
  for (const call of context.toolCalls) {
    if (call.ok === false) continue;
    visit(call.resultPreview, 0);
    visit(call.resultRef, 0);
  }
  if (context.modelEvidenceText) {
    try {
      visit(JSON.parse(context.modelEvidenceText), 0);
    } catch {
      // The identifier regex above still covers opaque IDs in non-JSON model context.
    }
  }
  return values;
}

const PROTECTED_EVIDENCE_FIELDS = [
  "confidence",
  "distance",
  "entityCount",
  "itemCount",
  "linkedSpecCount",
  "reviewRequired",
  "valuePrimary",
  "openEndpointCount",
  "junctionNodeCount",
  "supportedEntityCount",
  "unsupportedEntityCount",
  "lengthSum",
  "lengthSumNormalizedM",
  "totalLength",
  "totalLengthM",
  "modelEntityCount",
  "reachableEntityCount",
  "layerCount",
  "blockCount"
] as const;

function validateProtectedEvidenceFieldValues(
  answerText: string,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const allowed = new Map<string, Set<string>>(
    PROTECTED_EVIDENCE_FIELDS.map((field) => [field, protectedEvidenceFieldValues(context, field)])
  );
  const pattern = new RegExp(
    `\\b(${PROTECTED_EVIDENCE_FIELDS.join("|")})\\s*[:=]\\s*(true|false|-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)`,
    "giu"
  );
  const reported = new Set<string>();
  for (const match of answerText.matchAll(pattern)) {
    const field = PROTECTED_EVIDENCE_FIELDS.find(
      (candidate) => candidate.toLocaleLowerCase() === match[1]?.toLocaleLowerCase()
    );
    if (!field || !match[2]) continue;
    const values = allowed.get(field);
    const normalized = normalizedEvidenceScalar(match[2]);
    if (!values?.size || values.has(normalized) || explicitlyRejectedEvidenceMutation(answerText, match)) continue;
    const rendered = `${field}=${match[2]}`;
    if (reported.has(rendered)) continue;
    reported.add(rendered);
    const examples = [...values].slice(0, 5).map((value) => `${field}=${value}`).join(", ");
    errors.push(
      `Protected evidence field '${rendered}' is not present in the sealed evidence; use an exact sealed value${examples ? ` such as ${examples}` : ""}, or explicitly reject the unsupported value.`
    );
  }
}

const ASSOCIATED_EVIDENCE_LABEL_FIELDS = [
  "layer",
  "primaryLayer",
  "subjectLayer",
  "annotationLayer"
] as const;

function validateAssociatedEvidenceValues(
  answerText: string,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const associations = associatedEvidenceValues(context);
  if (!associations.size) return;
  const reported = new Set<string>();
  for (const clause of answerText.split(/[\n。；;]/u)) {
    const aggregateStart = clause.search(/(?:合計|合计|總計|总计|grand\s+total|overall\s+total)/iu);
    const rowClause = aggregateStart >= 0 ? clause.slice(0, aggregateStart) : clause;
    if (!/(?:\bm\b|米|條|条|個|个|長|长|數|数|count|value|length|total)/iu.test(rowClause)) continue;
    const labels = longestMatchedEvidenceLabels(rowClause, [...associations.keys()]);
    if (labels.length !== 1) continue;
    const label = labels[0]!;
    const withoutLabel = rowClause.replaceAll(label, " ");
    for (const raw of associatedNumericClaims(withoutLabel)) {
      if (!raw || associatedNumberIsSealed(raw, associations.get(label)!)) continue;
      const key = `${label}=${raw}`;
      if (reported.has(key)) continue;
      reported.add(key);
      errors.push(
        `Associated evidence label '${label}' cites value '${raw}' that is not sealed for that label; keep each cited value with its original evidence record.`
      );
    }
  }
}

function longestMatchedEvidenceLabels(content: string, candidates: string[]): string[] {
  const matched = candidates.filter((label) => content.includes(label));
  return matched.filter((label) => !matched.some((other) =>
    other.length > label.length && other.includes(label)
  ));
}

const ASSOCIATED_NUMERIC_FIELD_NAMES = [
  ...PROTECTED_EVIDENCE_FIELDS,
  "countSum",
  "evidenceCount",
  "normalizedValue",
  "sourceValue"
] as const;

function associatedNumericClaims(content: string): string[] {
  const claims: string[] = [];
  const fieldPattern = new RegExp(
    `(?:${ASSOCIATED_NUMERIC_FIELD_NAMES.join("|")})\\s*[:=：]\\s*$`,
    "iu"
  );
  const unitPattern = /^\s*(?:m\b|mm\b|米|毫米|(?:條|条)\s*(?:LINE\b|線|线))/iu;
  for (const match of content.matchAll(/(?<![A-Za-z0-9_])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?![A-Za-z0-9_])/giu)) {
    const raw = match[1];
    if (!raw || match.index === undefined) continue;
    const before = content.slice(Math.max(0, match.index - 64), match.index);
    const after = content.slice(match.index + match[0].length, match.index + match[0].length + 20);
    if (fieldPattern.test(before) || unitPattern.test(after)) claims.push(raw);
  }
  return claims;
}

function associatedEvidenceValues(context: PlatformAgentEvidenceFidelityContext): Map<string, number[]> {
  const result = new Map<string, number[]>();
  const visit = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const labels = ASSOCIATED_EVIDENCE_LABEL_FIELDS
      .map((field) => record[field])
      .filter((candidate): candidate is string => typeof candidate === "string" && candidate.trim().length >= 3)
      .map((candidate) => candidate.trim());
    const specKind = typeof record.specKind === "string" ? record.specKind : "";
    const valuePrimary = numericEvidenceValue(record.valuePrimary);
    if (/diameter/iu.test(specKind) && valuePrimary !== undefined) {
      labels.push(`DN${Number.isInteger(valuePrimary) ? valuePrimary : String(valuePrimary)}`);
    }
    if (labels.length) {
      const values = Object.values(record).flatMap((candidate) => {
        if (typeof candidate === "number" && Number.isFinite(candidate)) return [candidate];
        if (typeof candidate === "string" && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(candidate.trim())) {
          const parsed = Number(candidate);
          return Number.isFinite(parsed) ? [parsed] : [];
        }
        return [];
      });
      for (const label of labels) {
        result.set(label, [...result.get(label) ?? [], ...values]);
        const businessAlias = /^AI_(DN\d+)$/iu.exec(label)?.[1];
        if (businessAlias) result.set(businessAlias, [...result.get(businessAlias) ?? [], ...values]);
      }
    }
    for (const candidate of Object.values(record)) visit(candidate, depth + 1);
  };
  for (const call of context.toolCalls) {
    if (call.ok !== false) visit(call.resultPreview, 0);
  }
  return result;
}

function associatedNumberIsSealed(raw: string, sealed: number[]): boolean {
  const reported = Number(raw);
  if (!Number.isFinite(reported)) return true;
  const decimalPlaces = raw.toLocaleLowerCase().includes("e")
    ? 12
    : Math.min(12, raw.split(".")[1]?.length ?? 0);
  return sealed.some((candidate) =>
    candidate === reported || Number(candidate.toFixed(decimalPlaces)) === reported
  );
}

function validateAggregateMeasurementClaims(
  answerText: string,
  context: PlatformAgentEvidenceFidelityContext,
  errors: string[]
): void {
  const measurementByLabel = measurementEvidenceByLabel(context);
  if (!measurementByLabel.size) return;
  const activeLabels = new Set(longestMatchedEvidenceLabels(answerText, [...measurementByLabel.keys()]));
  const citedRows = [...measurementByLabel.entries()].filter(([label, measurement]) => {
    if (!activeLabels.has(label)) return false;
    for (const clause of answerText.split(/[\n。；;]/u)) {
      if (!clause.includes(label)) continue;
      const numericClaims = associatedNumericClaims(clause.replaceAll(label, " "));
      if (measurement.normalizedValue !== undefined
        && numericClaims.some((claim) => associatedNumberIsSealed(claim, [measurement.normalizedValue!]))) return true;
      if (measurement.itemCount !== undefined
        && numericClaims.some((claim) => associatedNumberIsSealed(claim, [measurement.itemCount!]))) return true;
    }
    return false;
  });
  if (citedRows.length < 2) return;
  const sealedLength = citedRows.reduce(
    (total, [, measurement]) => total + (measurement.normalizedValue ?? 0), 0
  );
  const sealedCount = citedRows.reduce(
    (total, [, measurement]) => total + (measurement.itemCount ?? 0), 0
  );
  const reported = new Set<string>();
  for (const clause of answerText.split(/[\n。；;]/u)) {
    const aggregateMarker = /(?:合計|合计|總計|总计|grand\s+total|overall\s+total)/iu.exec(clause);
    const aggregateClause = aggregateMarker?.index === undefined ? clause : clause.slice(aggregateMarker.index);
    if (longestMatchedEvidenceLabels(aggregateClause, [...measurementByLabel.keys()]).length) continue;
    const explicitAggregate = aggregateMarker !== null;
    const aggregateLength = /(?:全部|整體|整体|管線|管线|管路|工程量|measurement).{0,12}(?:總長|总长|total\s+length)/iu.test(aggregateClause);
    if (!explicitAggregate && !aggregateLength) continue;

    const lengthClaims = [...aggregateClause.matchAll(/(?<![A-Za-z0-9_])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:m\b|米|metres?\b)/giu)];
    const lengthClaim = lengthClaims.at(-1)?.[1];
    if (lengthClaim && !associatedNumberIsSealed(lengthClaim, [sealedLength])) {
      const key = `length=${lengthClaim}`;
      if (!reported.has(key)) {
        reported.add(key);
        const expected = evidenceValueAtClaimPrecision(lengthClaim, sealedLength);
        errors.push(
          `Aggregate measurement total '${lengthClaim} m' does not equal the sealed sum of the cited measurement rows; replace it with '${expected} m' or omit the total.`
        );
      }
    }

    const countClaims = [...aggregateClause.matchAll(/(?<![A-Za-z0-9_])(-?\d+(?:\.\d+)?)\s*(?:條|条|items?\b|entities?\b)/giu)];
    const countClaim = countClaims.at(-1)?.[1];
    if (countClaim && !associatedNumberIsSealed(countClaim, [sealedCount])) {
      const key = `count=${countClaim}`;
      if (!reported.has(key)) {
        reported.add(key);
        errors.push(
          `Aggregate measurement item count '${countClaim}' does not equal the sealed sum of the cited measurement rows; replace it with '${evidenceValueAtClaimPrecision(countClaim, sealedCount)}' or omit the count.`
        );
      }
    }
  }
}

function evidenceValueAtClaimPrecision(raw: string, sealed: number): string {
  if (raw.toLocaleLowerCase().includes("e")) return String(sealed);
  const decimalPlaces = Math.min(12, raw.split(".")[1]?.length ?? 0);
  return sealed.toFixed(decimalPlaces);
}

function measurementEvidenceByLabel(context: PlatformAgentEvidenceFidelityContext): Map<
  string,
  { normalizedValue?: number; itemCount?: number }
> {
  const result = new Map<string, { normalizedValue?: number; itemCount?: number }>();
  const visit = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const label = typeof record.layer === "string" ? record.layer.trim() : "";
    const normalizedValue = numericEvidenceValue(record.normalizedValue);
    const itemCount = numericEvidenceValue(record.itemCount);
    if (label && (normalizedValue !== undefined || itemCount !== undefined)) {
      const measurement = { normalizedValue, itemCount };
      result.set(label, measurement);
      const businessAlias = /^AI_(DN\d+)$/iu.exec(label)?.[1];
      if (businessAlias) result.set(businessAlias, measurement);
    }
    for (const candidate of Object.values(record)) visit(candidate, depth + 1);
  };
  for (const call of context.toolCalls) {
    if (call.ok !== false) visit(call.resultPreview, 0);
  }
  return result;
}

function numericEvidenceValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(value.trim())) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function evidenceClaimText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(evidenceClaimText).filter(Boolean).join("\n");
  if (!value || typeof value !== "object") return "";
  return Object.values(value as Record<string, unknown>).map(evidenceClaimText).filter(Boolean).join("\n");
}

function protectedEvidenceFieldValues(
  context: PlatformAgentEvidenceFidelityContext,
  field: string
): Set<string> {
  const values = new Set(
    evidenceFieldValues(context.toolCalls.map((call) => call.resultPreview), field)
      .map(normalizedEvidenceScalar)
  );
  const sourceText = evidenceSourceText(context);
  const escaped = escapeRegExp(field);
  const patterns = [
    new RegExp(`"${escaped}"\\s*:\\s*(true|false|-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)`, "giu"),
    new RegExp(`\\b${escaped}\\s*[=:]\\s*(true|false|-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)`, "giu")
  ];
  for (const pattern of patterns) {
    for (const match of sourceText.matchAll(pattern)) {
      if (match[1]) values.add(normalizedEvidenceScalar(match[1]));
    }
  }
  return values;
}

function explicitlyRejectedEvidenceMutation(content: string, match: RegExpMatchArray): boolean {
  const index = Number.isFinite(match.index) ? Number(match.index) : 0;
  const clause = punctuationDelimitedClause(content, index, index + match[0].length);
  const rejection = /(?:錯誤|错误|虛假|虚假|偽造|伪造|不正確|不正确|不成立|不接受|不可採用|不可采用|不能採用|不能采用|不應|不应|並非|并非|不是封存|非封存|unsupported|incorrect|false claim|not (?:a )?sealed)/iu;
  return rejection.test(clause);
}

function punctuationDelimitedClause(content: string, start: number, end: number): string {
  const separators = /[。；;！？!?\n]/u;
  let left = Math.max(0, start - 96);
  for (let index = start - 1; index >= left; index -= 1) {
    if (!separators.test(content[index] ?? "")) continue;
    left = index + 1;
    break;
  }
  let right = Math.min(content.length, end + 128);
  for (let index = end; index < right; index += 1) {
    if (!separators.test(content[index] ?? "")) continue;
    right = index;
    break;
  }
  return content.slice(left, right);
}

function normalizedEvidenceScalar(value: string | boolean | number): string {
  if (typeof value === "boolean") return String(value);
  const normalized = String(value).trim().toLocaleLowerCase();
  if (normalized === "true" || normalized === "false") return normalized;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? String(parsed) : normalized;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function evidenceSourceText(context: PlatformAgentEvidenceFidelityContext): string {
  return [
    context.modelEvidenceText ?? "",
    ...context.toolCalls
      .filter((call) => call.ok !== false)
      .flatMap((call) => [
        call.resultSummary,
        safeJsonText(call.resultRef),
        safeJsonText(call.resultPreview)
      ])
  ].join("\n");
}

function closestSealedIdentifierHints(
  errors: string[],
  context: PlatformAgentEvidenceFidelityContext
): string[] {
  const invalid = errors.flatMap((error) => [...error.matchAll(/Identifier '([^']+)'/gu)]
    .map((match) => match[1]).filter((value): value is string => Boolean(value)));
  if (!invalid.length) return [];
  const candidates = highRiskIdentifiers(evidenceSourceText(context));
  const ranked = invalid.flatMap((value) => candidates
    .filter((candidate) => sameIdentifierShape(value, candidate))
    .map((candidate) => ({
      candidate,
      distance: identifierEditDistance(value, candidate),
      commonPrefix: commonPrefixLength(value, candidate)
    }))
    .filter(({ distance, commonPrefix }) =>
      distance <= Math.max(8, Math.floor(value.length * 0.2)) || commonPrefix >= 12)
    .sort((left, right) => left.distance - right.distance ||
      right.commonPrefix - left.commonPrefix || left.candidate.localeCompare(right.candidate))
    .slice(0, 3));
  return [...new Set(ranked.map(({ candidate }) => candidate))].slice(0, 12);
}

function sameIdentifierShape(left: string, right: string): boolean {
  const namespace = (value: string) => value.includes(":") ? value.slice(0, value.indexOf(":")) : "";
  const leftNamespace = namespace(left);
  const rightNamespace = namespace(right);
  if (leftNamespace || rightNamespace) return leftNamespace === rightNamespace;
  const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/iu.test(value);
  if (isUuid(left) || isUuid(right)) return isUuid(left) && isUuid(right);
  return /^[0-9a-f]{24,64}$/iu.test(left) && /^[0-9a-f]{24,64}$/iu.test(right);
}

function commonPrefixLength(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  let index = 0;
  while (index < limit && left[index] === right[index]) index += 1;
  return index;
}

function identifierEditDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        (current[rightIndex - 1] ?? 0) + 1,
        (previous[rightIndex] ?? 0) + 1,
        (previous[rightIndex - 1] ?? 0) + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[right.length] ?? Math.max(left.length, right.length);
}

function redactUnsupportedIdentifiers(value: unknown, unsupported: Set<string>): unknown {
  if (typeof value === "string") {
    let redacted = value;
    for (const identifier of unsupported) {
      const escaped = escapeRegExp(identifier);
      redacted = redacted.replace(new RegExp(
        `(?:圖則來源|图则来源|來源|来源|source)?\\s*(?:sha-?256|hash)\\s*(?:為|为|is|[:=])?\\s*${escaped}\\s*[,，;；]?`,
        "giu"
      ), "");
      redacted = redacted.replaceAll(identifier, "");
    }
    return redacted.replace(/\s{2,}/gu, " ").replace(/\s+([,.;，。；])/gu, "$1").trim();
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactUnsupportedIdentifiers(entry, unsupported))
      .filter((entry) => typeof entry !== "string" || entry.length > 0);
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => [key, redactUnsupportedIdentifiers(entry, unsupported)]));
}

function replaceExactStringClaims(value: unknown, corrections: Map<string, string>): unknown {
  if (typeof value === "string") {
    let corrected = value;
    for (const [unsupported, sealed] of corrections) corrected = corrected.replaceAll(unsupported, sealed);
    return corrected;
  }
  if (Array.isArray(value)) return value.map((entry) => replaceExactStringClaims(entry, corrections));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => [key, replaceExactStringClaims(entry, corrections)]));
}

function annotateUnsupportedEvidenceMutations(
  value: unknown,
  corrections: Map<string, string>
): unknown {
  if (typeof value === "string") {
    let annotated = value;
    for (const [field, sealed] of corrections) {
      const escaped = escapeRegExp(field);
      const pattern = new RegExp(
        `\\b(${escaped}\\s*[:=]\\s*)(true|false|-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)`,
        "giu"
      );
      annotated = annotated.replace(pattern, (claim, prefix: string, raw: string) =>
        normalizedEvidenceScalar(raw) === sealed
          ? claim
          : `${prefix}${raw}（未封存，不接受）`
      );
    }
    return annotated;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => annotateUnsupportedEvidenceMutations(entry, corrections));
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => [key, annotateUnsupportedEvidenceMutations(entry, corrections)]));
}

function evidenceFieldValues(values: unknown[], field: string): Array<string | boolean | number> {
  const found = new Set<string | boolean | number>();
  const visit = (value: unknown, depth: number): void => {
    if (depth > 10 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === field && (typeof entry === "string" || typeof entry === "boolean" || typeof entry === "number")) {
        found.add(entry);
      }
      visit(entry, depth + 1);
    }
  };
  for (const value of values) visit(value, 0);
  return [...found];
}

function highRiskIdentifiers(content: string): string[] {
  const matches = [
    ...content.matchAll(/\b[A-Za-z][A-Za-z0-9_-]{1,63}:[A-Za-z0-9][A-Za-z0-9._:-]{11,}\b/gu),
    ...content.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/giu),
    ...content.matchAll(/\b[0-9a-f]{24,64}\b/giu)
  ].map((match) => match[0]);
  return [...new Set(matches)];
}

function safeJsonText(value: unknown): string {
  if (value === undefined) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function platformAgentOutputValidationResult(
  check: PlatformAgentStructuredOutputCheck,
  attempts: number,
  repaired: boolean
): PlatformAgentOutputValidationResult {
  return {
    status: check.ok ? "valid" : "invalid",
    attempts,
    repaired,
    errors: check.errors
  };
}

function outputContractForModel(contract: PlatformAgentOutputContract): Record<string, unknown> {
  if (contract.evidenceProfile === "cad_boq_measurement_v1") return {
    type: "object", additionalProperties: false, required: ["evidenceView", "evidenceResultIds", "reviewTopics"],
    properties: {
      evidenceView: {type: "string", enum: [...CAD_BOQ_OUTPUT_VIEWS]},
      evidenceResultIds: {type: "array", items: {type: "string"}, minItems: 1, maxItems: 8},
      reviewTopics: {type: "array", items: {type: "string", enum: [...CAD_BOQ_OUTPUT_REVIEW_TOPICS]},
        minItems: 0, maxItems: CAD_BOQ_OUTPUT_REVIEW_TOPICS.length}
    }
  };
  return {
    type: "object",
    additionalProperties: false,
    required: contract.fields.filter((field) => field.required !== false).map((field) => field.name),
    properties: Object.fromEntries(contract.fields.map((field) => [field.name, {
      type: field.nullable === true ? [field.type === "string_array" ? "array" : field.type, "null"] : field.type === "string_array" ? "array" : field.type,
      ...(field.type === "string_array" ? { items: { type: "string" } } : {}),
      ...(field.description ? { description: field.description } : {}),
      ...(field.constValue !== undefined ? { enum: [field.constValue] }
        : field.enum?.length ? { enum: field.nullable === true ? [...field.enum, null] : field.enum } : {}),
      ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
      ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {}),
      ...(field.minItems !== undefined ? { minItems: field.minItems } : {}),
      ...(field.maxItems !== undefined ? { maxItems: field.maxItems } : {})
    }]))
  };
}

function parseJsonObject(content: string, strict = false): { value?: Record<string, unknown>; error?: string } {
  const trimmed = strict ? content.trim() : content.trim()
    .replace(/^<think>[\s\S]*?<\/think>\s*/iu, "")
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    if (strict) return {error: "Bound evidence output must be one JSON object without surrounding prose or markdown."};
    const candidates = jsonObjectCandidates(trimmed).flatMap((candidate) => {
      try {
        const value = JSON.parse(candidate) as unknown;
        return value && typeof value === "object" && !Array.isArray(value) ? [value as Record<string, unknown>] : [];
      } catch {
        return [];
      }
    });
    if (candidates.length === 1) return { value: candidates[0] };
    return {
      error: candidates.length > 1
        ? "Final answer contains multiple JSON objects; exactly one is required."
        : "Final answer is not valid JSON."
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "Final answer must be one JSON object." };
  }
  return { value: parsed as Record<string, unknown> };
}

function recoverLooseAnswer(content: string, answerField: string): string {
  const trimmed = content.trim()
    .replace(/^<think>[\s\S]*?<\/think>\s*/iu, "")
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "")
    .trim();
  if (!trimmed) return "";
  const marker = new RegExp(`"${escapeRegExp(answerField)}"\\s*:\\s*"`, "u").exec(trimmed);
  if (!marker || marker.index === undefined) {
    return trimmed.startsWith("{") || trimmed.startsWith("[") ? "" : trimmed;
  }
  const start = marker.index + marker[0].length;
  let escaped = false;
  for (let index = start; index < trimmed.length; index += 1) {
    const character = trimmed[index]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character !== '"') continue;
    try {
      return JSON.parse(`"${trimmed.slice(start, index)}"`) as string;
    } catch {
      return "";
    }
  }
  const fragment = escaped ? trimmed.slice(start, -1) : trimmed.slice(start);
  try {
    return JSON.parse(`"${fragment}"`) as string;
  } catch {
    return fragment.replace(/\\n/gu, "\n").replace(/\\"/gu, '"').trim();
  }
}

function jsonObjectCandidates(content: string): string[] {
  const candidates: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{") {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }
    if (character !== "}" || depth === 0) continue;
    depth -= 1;
    if (depth === 0 && start >= 0) {
      candidates.push(content.slice(start, index + 1));
      start = -1;
    }
  }
  return candidates;
}

function validateField(
  value: Record<string, unknown>,
  field: PlatformAgentOutputFieldContract,
  errors: string[]
): void {
  const present = Object.prototype.hasOwnProperty.call(value, field.name);
  if (!present) {
    if (field.required !== false) errors.push(`Missing required field '${field.name}'.`);
    return;
  }
  const candidate = value[field.name];
  if (field.constValue !== undefined && !Object.is(candidate, field.constValue)) {
    errors.push(`Field '${field.name}' must equal its fixed value ${JSON.stringify(field.constValue)}.`);
  }
  if (candidate === null && field.nullable === true) return;
  const validType = field.type === "string"
    ? typeof candidate === "string"
    : field.type === "number"
      ? typeof candidate === "number" && Number.isFinite(candidate)
      : field.type === "integer"
        ? typeof candidate === "number" && Number.isInteger(candidate)
        : field.type === "boolean"
          ? typeof candidate === "boolean"
          : Array.isArray(candidate) && candidate.every((item) => typeof item === "string");
  if (!validType) {
    errors.push(`Field '${field.name}' must have type ${field.type}.`);
    return;
  }
  if (field.type === "string" && field.required !== false && !(candidate as string).trim()) {
    errors.push(`Required field '${field.name}' must not be empty.`);
  }
  if (field.type === "string" && field.minLength !== undefined && (candidate as string).length < field.minLength) {
    errors.push(`Field '${field.name}' must contain at least ${field.minLength} character(s).`);
  }
  if (field.type === "string" && field.maxLength !== undefined && (candidate as string).length > field.maxLength) {
    errors.push(`Field '${field.name}' must contain at most ${field.maxLength} character(s).`);
  }
  if (field.type === "string" && field.excludedPhrases?.some(phrase => phrase.trim()
    && (candidate as string).toLowerCase().includes(phrase.toLowerCase()))) {
    errors.push(`Field '${field.name}' must not contain these literal phrases (case-insensitive): ${JSON.stringify(field.excludedPhrases)}. Rewrite the answer accordingly.`);
  }
  if (field.enum?.length && typeof candidate === "string" && !field.enum.includes(candidate)) {
    errors.push(`Field '${field.name}' must be one of: ${field.enum.join(", ")}.`);
  }
  if (field.type === "string_array") {
    const items = candidate as string[];
    if (field.minItems !== undefined && items.length < field.minItems) {
      errors.push(`Field '${field.name}' must contain at least ${field.minItems} item(s).`);
    }
    if (field.maxItems !== undefined && items.length > field.maxItems) {
      errors.push(`Field '${field.name}' must contain at most ${field.maxItems} item(s).`);
    }
    if (field.enum?.length && items.some((item) => !field.enum?.includes(item))) {
      errors.push(`Every item in '${field.name}' must be one of: ${field.enum.join(", ")}.`);
    }
  }
}

function renderFieldValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
