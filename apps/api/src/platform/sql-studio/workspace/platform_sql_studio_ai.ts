import { OpenAICompatibleChat, type ChatMessage } from "#agent";
import type {
  SqlStudioAiModelSelection,
  SqlStudioAiSuggestionRequest,
  SqlStudioAiSuggestionResponse,
  SqlStudioTable
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { createAipLlmProviderConfig, type AipCredentialActor } from "../../../aip_control/aip_control.js";
import {
  optionalStringValue,
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioRequestContext,
  type SqlStudioServiceOptions
} from "../support/platform_sql_studio_internal.js";

export async function generateSqlSuggestionWithModel(
  project: SqlStudioProjectContext,
  request: SqlStudioAiSuggestionRequest,
  options: SqlStudioServiceOptions,
  filters: SqlStudioRequestContext | undefined
): Promise<Pick<SqlStudioAiSuggestionResponse, "model" | "suggestion">> {
  const unresolvedModel = await resolveSqlStudioAiModel(options, filters);
  try {
    const resolution = await createAipLlmProviderConfig({
      appRoot: options.appRoot ?? process.cwd(),
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      enforceAccess: true,
      modelAccess: filters?.modelAccess ?? (
        filters?.principal && filters.actor && filters.organizationId && filters.spaceId && options.resolveModelPrincipal
          ? {
              actorId: filters.actor,
              organizationId: filters.organizationId,
              spaceId: filters.spaceId,
              principal: filters.principal,
              resolvePrincipal: options.resolveModelPrincipal
            }
          : undefined
      ),
      actor: sqlStudioCredentialActor(filters),
      tenant: filters ?? {}
    });
    const model: SqlStudioAiModelSelection = {
      id: resolution.selectedModel?.id ?? resolution.requestedModelId ?? null,
      label: resolution.selectedModel?.displayName ?? resolution.config.model,
      provider: String(resolution.selectedModel?.provider ?? resolution.config.name),
      model: resolution.config.model,
      source: "aip-control"
    };
    if (!resolution.config.apiKey && resolution.config.provider !== "local") {
      throw new SqlStudioServiceError(
        "The selected SQL assistant model has no configured credential.",
        503,
        { code: SQL_STUDIO_QUERY_ERROR_CODES.aiUnavailable, modelId: model.id },
        "SQL assistant model is unavailable."
      );
    }
    const client = new OpenAICompatibleChat({
      ...resolution.config,
      temperature: Math.min(resolution.config.temperature ?? 0.2, 0.3)
    });
    const content = await client.complete(sqlStudioAiMessages(project, request));
    return {
      model: { ...model, usedLlm: true },
      suggestion: parseSqlAiSuggestion(content, request.tables ?? [])
    };
  } catch (error) {
    if (error instanceof SqlStudioServiceError) throw error;
    throw new SqlStudioServiceError(
      "The SQL assistant model request failed.",
      503,
      {
        code: SQL_STUDIO_QUERY_ERROR_CODES.aiUnavailable,
        modelId: unresolvedModel.id,
        cause: error instanceof Error ? error.message : String(error)
      },
      "SQL assistant model is unavailable."
    );
  }
}

export async function resolveSqlStudioAiModel(
  options: SqlStudioServiceOptions,
  filters: SqlStudioRequestContext | undefined
): Promise<SqlStudioAiModelSelection> {
  try {
    const resolution = await createAipLlmProviderConfig({
      appRoot: options.appRoot ?? process.cwd(),
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      enforceAccess: false,
      actor: sqlStudioCredentialActor(filters),
      tenant: filters ?? {}
    });
    const model: SqlStudioAiModelSelection = {
      id: resolution.selectedModel?.id ?? resolution.requestedModelId ?? null,
      label: resolution.selectedModel?.displayName ?? resolution.config.model,
      provider: String(resolution.selectedModel?.provider ?? resolution.config.name),
      model: resolution.config.model,
      source: "aip-control"
    };
    if (!resolution.config.apiKey && resolution.config.provider !== "local") {
      return {
        ...model,
        source: "unavailable",
        error: "The selected SQL assistant model has no configured credential."
      };
    }
    return model;
  } catch (error) {
    return {
      id: null,
      label: "Runtime default model unavailable",
      source: "unavailable",
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

function sqlStudioAiLanguage(request: SqlStudioAiSuggestionRequest): { locale: string; name: string } {
  const locale = optionalStringValue(request.locale);
  if (locale === "zh-CN") return { locale, name: "Simplified Chinese" };
  if (locale === "ja-JP") return { locale, name: "Japanese" };
  if (locale === "de-DE") return { locale, name: "German" };
  return { locale: "en-US", name: "English" };
}

export function sqlStudioAuthoritativeAiRequest(
  request: SqlStudioAiSuggestionRequest,
  tables: SqlStudioTable[]
): SqlStudioAiSuggestionRequest {
  const sql = optionalStringValue(request.sql) ?? "";
  const ranked = tables
    .map((table, index) => ({
      table,
      index,
      referencePosition: sqlStudioTableReferencePosition(sql, table)
    }))
    .sort((left, right) => (
      left.referencePosition - right.referencePosition
      || left.index - right.index
    ));
  const referenced = ranked.filter((candidate) => Number.isFinite(candidate.referencePosition));
  const browsing = ranked
    .filter((candidate) => !Number.isFinite(candidate.referencePosition))
    .slice(0, Math.max(0, 12 - referenced.length));
  return {
    ...request,
    tables: [...referenced, ...browsing].map(({ table }) => ({
      id: table.id,
      name: table.name,
      path: table.path,
      columns: table.columns.map((column) => ({
        id: column.id,
        label: column.label,
        type: column.type
      }))
    }))
  };
}

function sqlStudioTableReferencePosition(sql: string, table: SqlStudioTable): number {
  const normalizedSql = sql.toLowerCase();
  const identifiers = [table.path, table.rid, table.id, table.name]
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  let position = Number.POSITIVE_INFINITY;
  for (const identifier of identifiers) {
    const quotedPosition = normalizedSql.indexOf(`\`${identifier}\``);
    if (quotedPosition >= 0) position = Math.min(position, quotedPosition);
  }
  const name = table.name.trim().toLowerCase();
  if (/^[a-z_][a-z0-9_]*$/u.test(name)) {
    const unquoted = new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(name)}(?:$|[^a-z0-9_])`, "u")
      .exec(normalizedSql);
    if (unquoted?.index !== undefined) position = Math.min(position, unquoted.index);
  }
  return position;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function sqlStudioAiMessages(
  project: SqlStudioProjectContext,
  request: SqlStudioAiSuggestionRequest
): ChatMessage[] {
  const question = optionalStringValue(request.question) ?? "Generate a useful SQL query for the current worksheet.";
  const currentSql = optionalStringValue(request.sql) ?? "";
  const sqlContext = optionalStringValue(request.sqlContext) === "selection"
    ? "selected editor SQL"
    : "entire worksheet SQL";
  const sourceMode = optionalStringValue(request.sourceMode) ?? "datasources";
  const language = sqlStudioAiLanguage(request);
  return [
    {
      role: "system",
      content: [
        "You are the SQL assistant inside SQL Studio.",
        "Generate, explain, or debug SQL using the editor contents and available table schema.",
        `Respond in ${language.name}.`,
        "Keep title, summary, and prompt strings in that language.",
        "Return only JSON with keys title, summary, sql, and prompt.",
        "The prompt value must be an array of short strings.",
        "The sql value must contain SQL only, without markdown fences.",
        "Every FROM or JOIN relation must use the exact backtick-quoted SQL reference supplied for that table.",
        "Never use a display name or internal table id as a relation when an SQL reference is supplied."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        `Project: ${project.path}`,
        `UI locale: ${language.locale}`,
        `SQL source mode: ${sourceMode}`,
        `Available tables:\n${sqlStudioRequestSchemaSummary(request)}`,
        `Recent SQL assistant conversation:\n${sqlStudioConversationHistorySummary(request)}`,
        `Current SQL context: ${sqlContext}`,
        currentSql ? `Current editor SQL:\n${currentSql}` : "Current editor SQL: empty",
        `User request:\n${question}`
      ].join("\n\n")
    }
  ];
}

function sqlStudioConversationHistorySummary(request: SqlStudioAiSuggestionRequest): string {
  const history = Array.isArray(request.history) ? request.history.slice(-4) : [];
  if (!history.length) return "No prior SQL assistant turns were supplied.";
  return history.map((item, index) => {
    const question = optionalStringValue(item.question) ?? "No user question recorded.";
    const summary = optionalStringValue(item.summary) ?? "No assistant summary recorded.";
    const sql = optionalStringValue(item.sql);
    return [
      `Turn ${index + 1}`,
      `User: ${question}`,
      `Assistant summary: ${summary}`,
      sql ? `Assistant SQL:\n${sql}` : "Assistant SQL: not supplied"
    ].join("\n");
  }).join("\n\n");
}

function sqlStudioRequestSchemaSummary(request: SqlStudioAiSuggestionRequest): string {
  const tables = Array.isArray(request.tables) ? request.tables : [];
  if (!tables.length) return "No table schema was supplied.";
  return tables.map((table) => {
    const name = optionalStringValue(table.name) ?? optionalStringValue(table.id) ?? "unknown_table";
    const path = optionalStringValue(table.path);
    const suppliedColumns = Array.isArray(table.columns) ? table.columns : [];
    const columns = suppliedColumns.length
      ? suppliedColumns.slice(0, 64).map((column) => {
          const label = optionalStringValue(column.label) ?? optionalStringValue(column.id) ?? "column";
          const type = optionalStringValue(column.type) ?? "unknown";
          return `${label}:${type}`;
        }).join(", ") + (
          suppliedColumns.length > 64
            ? `, ... (+${suppliedColumns.length - 64} more columns)`
            : ""
        )
      : "";
    return `- Display name: ${name}; SQL reference: \`${path ?? name}\`${columns ? `; columns: ${columns}` : ""}`;
  }).join("\n");
}

function parseSqlAiSuggestion(
  content: string,
  tables: SqlStudioAiSuggestionRequest["tables"]
): SqlStudioAiSuggestionResponse["suggestion"] {
  const parsed = parseJsonObject(content);
  if (!parsed) throw invalidSqlAiResponse();
  const sql = optionalStringValue(parsed.sql);
  const title = optionalStringValue(parsed.title);
  const summary = optionalStringValue(parsed.summary);
  const prompt = Array.isArray(parsed.prompt)
    ? parsed.prompt.map(optionalStringValue).filter((value): value is string => Boolean(value))
    : [];
  if (!sql || !title || !summary || !prompt.length) throw invalidSqlAiResponse();
  return {
    title,
    summary,
    prompt,
    sql: sqlStudioCanonicalizeAiSql(sql, tables ?? [])
  };
}

export function sqlStudioCanonicalizeAiSql(
  sql: string,
  tables: NonNullable<SqlStudioAiSuggestionRequest["tables"]>
): string {
  let canonicalSql = sql;
  for (const table of tables) {
    const path = optionalStringValue(table.path);
    if (!path) continue;
    const reference = `\`${path.replace(/`/gu, "``")}\``;
    const aliases = [table.name, table.id, table.path]
      .map(optionalStringValue)
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => right.length - left.length);
    for (const alias of aliases) {
      const escaped = escapeRegExp(alias);
      const quotedAliases = [
        `"${escaped}"`,
        `\\[${escaped}\\]`,
        `\`${escaped}\``
      ].join("|");
      const quotedRelation = new RegExp(
        `(\\b(?:FROM|JOIN)\\s+)(?:${quotedAliases})(?=\\s|$|[,;)])`,
        "giu"
      );
      canonicalSql = canonicalSql.replace(quotedRelation, (_match, prefix: string) => `${prefix}${reference}`);
      if (/^[a-z_][a-z0-9_]*$/iu.test(alias)) {
        const unquotedRelation = new RegExp(
          `(\\b(?:FROM|JOIN)\\s+)${escaped}(?=\\s|$|[,;)])`,
          "giu"
        );
        canonicalSql = canonicalSql.replace(unquotedRelation, (_match, prefix: string) => `${prefix}${reference}`);
      }
    }
  }
  return canonicalSql;
}

function invalidSqlAiResponse(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "The SQL assistant model returned an invalid structured response.",
    502,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.aiInvalidResponse },
    "SQL assistant returned an invalid response."
  );
}

function parseJsonObject(content: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(content);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function sqlStudioCredentialActor(
  filters: SqlStudioRequestContext | undefined
): AipCredentialActor | undefined {
  const actor = optionalStringValue(filters?.actor);
  return actor ? { userId: actor, username: actor } : undefined;
}
