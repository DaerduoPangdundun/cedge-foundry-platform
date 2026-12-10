import { randomUUID } from "node:crypto";
import type {
  SqlStudioBuildRecord,
  SqlStudioColumn,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import { assertSqlResultWithinHardLimit } from "../read/platform_sql_studio_execution_budget.js";
import { sqlAggregatePreviewTable } from "./platform_sql_studio_aggregate_sql.js";
import {
  sqlExpressionPreviewTable,
  sqlStandaloneExpressionPreviewTable
} from "./platform_sql_studio_expression_sql.js";
import { sqlWherePredicate } from "./platform_sql_studio_filter_sql.js";
import {
  sqlCteMainQuery,
  sqlCtePreviewTable,
  type SqlStudioDataQueryPreview
} from "./platform_sql_studio_cte_sql.js";
import { sqlJoinPreviewTable } from "./platform_sql_studio_join_sql.js";
import {
  sqlSetLimitQuery,
  sqlSetPreviewTable
} from "./platform_sql_studio_set_sql.js";
import { sqlSubqueryPreviewTable } from "./platform_sql_studio_subquery_sql.js";
import { sqlValuesPreviewTable } from "./platform_sql_studio_values_sql.js";
import { sqlWindowPreviewTable } from "./platform_sql_studio_window_sql.js";
import { sqlFunctionCatalogStatement } from "../catalog/platform_sql_studio_function_catalog.js";
import {
  executeSqlManagedWrite,
  sqlManagedWriteSpec
} from "../write/platform_sql_studio_write_sql.js";
import {
  executeSqlManagedMutation,
  sqlManagedMutationSpec
} from "../write/platform_sql_studio_mutation_sql.js";
import {
  executeSqlManagedAlter,
  sqlManagedAlterSpec
} from "../write/platform_sql_studio_alter_sql.js";
import {
  sqlCreateTableStatement,
  sqlValidateCreateTablePartitions,
  type SqlCreateTableStatement
} from "../write/platform_sql_studio_create_sql.js";
import {
  sqlReadOnlyWriteTargetError,
  sqlWriteTargetMatches
} from "../write/platform_sql_studio_write_support.js";
import {
  sqlStatements,
  sqlTransactionBlock,
  type SqlStudioTransactionBlock
} from "../write/platform_sql_studio_transaction_sql.js";
import {
  executeSqlVersionControl,
  sqlCommitTableSnapshot,
  sqlTimeTravelQuery,
  sqlVersionControlSpec
} from "./platform_sql_studio_version_sql.js";
import { sqlReferenceQualifiedQuery } from "../catalog/platform_sql_studio_reference_query.js";
import { sqlMetadataQuery } from "../catalog/platform_sql_studio_metadata_query.js";

export function executeSql(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  sql: string,
  worksheetId?: string,
  requestedRowLimit?: number,
  mirrorTables: SqlStudioTable[] = [],
  timing?: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const startedAtMs = timing?.startedAtMs ?? Date.now();
  const now = new Date(startedAtMs);
  const executableSql = sqlWithoutComments(sql);
  const transaction = sqlTransactionBlock(executableSql);
  if (transaction) {
    return executeSqlTransaction(
      project,
      state,
      sql,
      transaction,
      worksheetId,
      requestedRowLimit,
      mirrorTables,
      { startedAtMs, now: timing?.now }
    );
  }
  const versionSpec = sqlVersionControlSpec(executableSql);
  if (versionSpec) {
    return executeSqlVersionControl(
      state,
      sql,
      versionSpec,
      worksheetId,
      mirrorTables,
      { startedAtMs, now: timing?.now }
    );
  }
  const alterSpec = sqlManagedAlterSpec(executableSql);
  if (alterSpec) {
    const execution = executeSqlManagedAlter(
      state,
      sql,
      alterSpec,
      worksheetId,
      mirrorTables,
      { startedAtMs, now: timing?.now }
    );
    sqlCommitTableSnapshot(state, execution.savedTable!, "alter", execution.completedAt);
    return execution;
  }
  const mutationSpec = sqlManagedMutationSpec(executableSql);
  if (mutationSpec) {
    const execution = executeSqlManagedMutation(
      state,
      sql,
      mutationSpec,
      worksheetId,
      mirrorTables,
      { startedAtMs, now: timing?.now }
    );
    sqlCommitTableSnapshot(
      state,
      execution.savedTable!,
      mutationSpec.kind,
      execution.completedAt
    );
    return execution;
  }
  const writeSpec = sqlManagedWriteSpec(executableSql);
  if (writeSpec) {
    const execution = executeSqlManagedWrite(
      project,
      state,
      sql,
      writeSpec,
      worksheetId,
      mirrorTables,
      { startedAtMs, now: timing?.now },
      (querySql, rowLimit) => sqlDataQueryPreview(
        [...mirrorTables, ...state.savedResultTables],
        querySql,
        rowLimit,
        0,
        startedAtMs
      )
    );
    sqlCommitTableSnapshot(
      state,
      execution.savedTable!,
      writeSpec.kind === "insert" ? "insert" : writeSpec.replace ? "replace" : "create",
      execution.completedAt
    );
    return execution;
  }
  const functionCatalogStatement = sqlFunctionCatalogStatement(executableSql, now.toISOString());
  const createSpec = sqlCreateTableAsSelect(executableSql);
  const createsResultTable = Boolean(createSpec);
  if (!functionCatalogStatement) validateSqlStatement(executableSql, createsResultTable);
  if (createSpec) {
    const mirrorTarget = mirrorTables.find((table) => sqlWriteTargetMatches(
      table,
      createSpec.targetId,
      createSpec.targetName,
      createSpec.targetPath
    ));
    if (mirrorTarget) {
      throw sqlReadOnlyWriteTargetError(
        createSpec.targetName,
        mirrorTarget,
        `Table ${createSpec.targetName} is not a SQL Studio-managed write target.`
      );
    }
    const existing = state.savedResultTables.find((table) => sqlWriteTargetMatches(
      table,
      createSpec.targetId,
      createSpec.targetName,
      createSpec.targetPath
    ));
    if (existing && !createSpec.replace) {
      throw new SqlStudioServiceError(
        `Table ${createSpec.targetName} already exists. Use CREATE OR REPLACE TABLE to replace it.`,
        409,
        { code: SQL_STUDIO_QUERY_ERROR_CODES.writeConflict, tableId: existing.id }
      );
    }
  }
  const querySql = functionCatalogStatement?.querySql ?? createSpec?.selectSql ?? executableSql;
  const metadataQuery = sqlMetadataQuery(state, querySql);
  const referenceQuery = sqlReferenceQualifiedQuery(state, metadataQuery.sql);
  const timeTravelQuery = sqlTimeTravelQuery(state, referenceQuery.sql);
  const executableQuerySql = timeTravelQuery.sql;
  const rowLimitQuerySql = sqlSetLimitQuery(sqlCteMainQuery(executableQuerySql));
  const previewRowLimit = requestedRowLimit ?? 1000;
  const resultRowLimit = createsResultTable
    ? sqlLimitClauseValue(rowLimitQuerySql)
    : sqlPreviewRowLimit(rowLimitQuerySql, previewRowLimit);
  const availableTables = [
    ...(functionCatalogStatement ? [functionCatalogStatement.table] : []),
    ...metadataQuery.metadataTables,
    ...referenceQuery.snapshotTables,
    ...timeTravelQuery.snapshotTables,
    ...mirrorTables,
    ...state.savedResultTables
  ];
  const queryPreview = sqlDataQueryPreview(
    availableTables,
    executableQuerySql,
    resultRowLimit,
    0,
    startedAtMs
  );
  const table = queryPreview.primaryTable;
  const cachedResult = !/^\s*with\b|\b(?:join|union|intersect|except)\b|\bfrom\s*\(/iu.test(executableQuerySql)
    && !createsResultTable
    && !queryPreview.isStandalone
    && state.savedResultTables.some((candidate) => candidate.id === table.id)
    && state.historyItems.some((item) => item.resultTableId === table.id);
  const previewResult = queryPreview.result;
  const completedAtMs = Math.max(startedAtMs, (timing?.now ?? Date.now)());
  const durationMs = completedAtMs - startedAtMs;
  const completedAt = new Date(completedAtMs).toISOString();
  const startedAt = now.toISOString();

  let result = previewResult;
  let savedTable: SqlStudioTable | undefined;
  let savedBuild: SqlStudioBuildRecord | undefined;
  if (createSpec) {
    const previousResultTable = state.savedResultTables.find((candidate) => candidate.id === createSpec.targetId);
    const previousBuild = state.savedBuilds.find((candidate) => candidate.datasetId === createSpec.targetId);
    const savedResultTable = sqlMaterializedResultTable(
      project,
      createSpec,
      previewResult,
      queryPreview.inputTableIds,
      completedAt
    );
    state.savedResultTables = [
      savedResultTable,
      ...state.savedResultTables.filter((candidate) => candidate.id !== savedResultTable.id)
    ];
    sqlCommitTableSnapshot(
      state,
      savedResultTable,
      previousResultTable ? "replace" : "create",
      completedAt
    );
    savedTable = savedResultTable;
    result = savedResultTable;
    savedBuild = {
      id: `build-${savedResultTable.id}-${now.getTime()}-${state.historyItems.length + 1}`,
      datasetId: savedResultTable.id,
      datasetName: savedResultTable.name,
      status: "succeeded",
      startedAt,
      completedAt,
      durationMs,
      stages: [
        { id: "start", label: "Started job", status: "succeeded", durationMs: 0 },
        { id: "run", label: "Ran transform", status: "succeeded", durationMs },
        { id: "succeeded", label: "Succeeded", status: "succeeded", durationMs: 0 }
      ],
      ...(previousBuild && previousResultTable?.id === savedResultTable.id
        ? { comparison: sqlStudioBuildComparison(savedResultTable, previousResultTable, previousBuild, durationMs) }
        : {})
    };
    state.savedBuilds = [
      savedBuild,
      ...state.savedBuilds.filter((candidate) => candidate.datasetId !== savedResultTable.id)
    ];
  }

  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label: createsResultTable ? "Snapshot created" : "Query executed",
    status: "succeeded",
    durationMs,
    startedAt,
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    ...(queryPreview.isStandalone ? {} : { sourceTableId: table.id }),
    ...(savedTable
      ? { resultTableId: savedTable.id }
      : !queryPreview.isStandalone && table.folder === "analytics_tables"
        ? { resultTableId: table.id }
        : {}),
    ...(savedBuild ? { buildId: savedBuild.id } : {})
  };
  state.historyItems = [historyItem, ...state.historyItems];

  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs,
    startedAt,
    completedAt,
    rowLimit: resultRowLimit,
    cached: cachedResult,
    ...(savedTable ? { savedTable } : {}),
    ...(savedBuild ? { build: savedBuild } : {}),
    result
  };
}

function executeSqlTransaction(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  sql: string,
  transaction: SqlStudioTransactionBlock,
  worksheetId: string | undefined,
  requestedRowLimit: number | undefined,
  mirrorTables: SqlStudioTable[],
  timing: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const transactionState = structuredClone(state);
  const executions = transaction.statements.map((statement) => executeSql(
    project,
    transactionState,
    statement,
    worksheetId,
    requestedRowLimit,
    mirrorTables,
    timing
  ));
  const finalExecution = executions.at(-1);
  if (!finalExecution) {
    throw new SqlStudioServiceError("Transaction execution produced no statements.", 500);
  }
  const internalHistoryIds = new Set(executions.map((execution) => execution.id));
  const internalHistory = transactionState.historyItems
    .filter((item) => internalHistoryIds.has(item.id));
  const resultTableIds = [...new Set(internalHistory
    .map((item) => item.resultTableId)
    .filter((id): id is string => Boolean(id)))];
  const completedAtMs = Math.max(
    timing.startedAtMs,
    (timing.now ?? Date.now)(),
    ...executions.map((execution) => Date.parse(execution.completedAt))
  );
  const durationMs = completedAtMs - timing.startedAtMs;
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label: "Transaction committed",
    status: "succeeded",
    durationMs,
    startedAt: new Date(timing.startedAtMs).toISOString(),
    completedAt: new Date(completedAtMs).toISOString(),
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    ...(resultTableIds.at(-1) ? { resultTableId: resultTableIds.at(-1) } : {}),
    ...(finalExecution.build ? { buildId: finalExecution.build.id } : {})
  };
  transactionState.historyItems = [
    historyItem,
    ...transactionState.historyItems.filter((item) => !internalHistoryIds.has(item.id))
  ];
  state.savedWorksheets = transactionState.savedWorksheets;
  state.worksheetDrafts = transactionState.worksheetDrafts;
  state.savedResultTables = transactionState.savedResultTables;
  state.tableSnapshots = transactionState.tableSnapshots;
  state.tableReferences = transactionState.tableReferences;
  state.savedBuilds = transactionState.savedBuilds;
  state.historyItems = transactionState.historyItems;

  return {
    ...finalExecution,
    id: historyItem.id,
    sql,
    durationMs,
    startedAt: historyItem.startedAt,
    completedAt: historyItem.completedAt!,
    cached: false,
    transaction: {
      statementCount: transaction.statements.length,
      writeStatementCount: transaction.writeStatementCount,
      resultTableIds
    }
  };
}

function sqlDataQueryPreview(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined,
  depth = 0,
  evaluationTimestampMs = Date.now()
): SqlStudioDataQueryPreview {
  if (depth > 8) throw unsupportedSqlQueryShape();
  const sqlLimit = sqlLimitClauseValue(sqlSetLimitQuery(sqlCteMainQuery(sql)));
  const effectiveRowLimit = sqlLimit === undefined
    ? rowLimit
    : rowLimit === undefined ? sqlLimit : Math.min(rowLimit, sqlLimit);
  const ctePreview = sqlCtePreviewTable(
    tables,
    sql,
    effectiveRowLimit,
    (scopedTables, scopedSql, scopedLimit) => sqlDataQueryPreview(
      scopedTables,
      scopedSql,
      scopedLimit,
      depth + 1,
      evaluationTimestampMs
    )
  );
  if (ctePreview) return ctePreview;

  const setPreview = sqlSetPreviewTable(
    tables,
    sql,
    effectiveRowLimit,
    (scopedTables, scopedSql, scopedLimit) => sqlDataQueryPreview(
      scopedTables,
      scopedSql,
      scopedLimit,
      depth + 1,
      evaluationTimestampMs
    )
  );
  if (setPreview) return setPreview;

  const valuesPreview = sqlValuesPreviewTable(
    tables,
    sql,
    effectiveRowLimit,
    (scopedTables, scopedSql, scopedLimit) => sqlDataQueryPreview(
      scopedTables,
      scopedSql,
      scopedLimit,
      depth + 1,
      evaluationTimestampMs
    )
  );
  if (valuesPreview) return valuesPreview;

  const subqueryPreview = sqlSubqueryPreviewTable(
    tables,
    sql,
    effectiveRowLimit,
    (scopedTables, scopedSql, scopedLimit) => sqlDataQueryPreview(
      scopedTables,
      scopedSql,
      scopedLimit,
      depth + 1,
      evaluationTimestampMs
    )
  );
  if (subqueryPreview) return subqueryPreview;

  const standalonePreview = sqlStandaloneExpressionPreviewTable(
    sql,
    effectiveRowLimit,
    { evaluationTimestampMs }
  );
  if (standalonePreview) {
    return {
      primaryTable: standalonePreview,
      result: standalonePreview,
      inputTableIds: [],
      isStandalone: true
    };
  }

  const joinPreview = sqlJoinPreviewTable(tables, sql, effectiveRowLimit);
  const table = joinPreview?.primaryTable ?? sqlTableForPrimaryFrom(sql, tables);
  if (!table) {
    throw new SqlStudioServiceError(
      "SQL Studio cannot resolve the data source referenced by this query.",
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource }
    );
  }
  validateSqlPreviewQueryShape(sql, false, Boolean(joinPreview));
  const result = joinPreview?.result ?? sqlPreviewTable(
    table,
    sql,
    effectiveRowLimit,
    evaluationTimestampMs
  );
  const inputTableIds = sqlExpandedQueryInputs(joinPreview?.result.inputs ?? [table.id], tables);
  return { primaryTable: table, result, inputTableIds };
}

function sqlExpandedQueryInputs(inputTableIds: string[], tables: SqlStudioTable[]): string[] {
  const expanded: string[] = [];
  for (const inputTableId of inputTableIds) {
    const table = tables.find((candidate) => candidate.id === inputTableId);
    const inputs = table?.updatedVia === "SQL Studio CTE"
      || table?.updatedVia === "SQL Studio subquery"
      || table?.updatedVia === "SQL Studio VALUES"
      ? table.inputs ?? []
      : [inputTableId];
    for (const input of inputs) {
      if (!expanded.includes(input)) expanded.push(input);
    }
  }
  return expanded;
}

type SqlCreateTableAsSelectSpec = SqlCreateTableStatement & { selectSql: string };

function sqlCreateTableAsSelect(sql: string): SqlCreateTableAsSelectSpec | null {
  const statement = sqlCreateTableStatement(sql);
  return statement?.selectSql
    ? { ...statement, selectSql: statement.selectSql }
    : null;
}

function sqlMaterializedResultTable(
  project: SqlStudioProjectContext,
  spec: SqlCreateTableAsSelectSpec,
  result: SqlStudioTable,
  inputTableIds: string[],
  updatedAt: string
): SqlStudioTable {
  sqlValidateCreateTablePartitions(spec.partitionExpressions, result.columns);
  return {
    id: spec.targetId,
    name: spec.targetName,
    path: spec.targetPath ?? `${project.path}/analytics_tables/${spec.targetName}`,
    folder: "analytics_tables",
    rid: `ri.foundry.main.dataset.${spec.targetId}`,
    columns: result.columns.map((column) => ({ ...column })),
    rows: result.rows.map((row) => ({ ...row })),
    createdAt: updatedAt,
    updatedAt,
    rowCount: result.rows.length,
    sizeLabel: `${result.rows.length.toLocaleString()} rows`,
    tableFormat: spec.tableFormat,
    partitionExpressions: [...spec.partitionExpressions],
    partitionFields: spec.partitionExpressions.map((expression) => ({ expression })),
    tableProperties: { ...spec.tableProperties },
    inputs: inputTableIds,
    updatedVia: "SQL Studio materialization"
  };
}

export function validateSqlStatement(sql: string, createsResultTable: boolean): void {
  const statements = sqlStatements(sql);
  const startsWithRead = /^\s*(?:select|with)\b/iu.test(sql);
  if (statements.length === 1 && (startsWithRead || createsResultTable)) return;
  throw new SqlStudioServiceError(
    "SQL Studio executes one supported statement at a time.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement }
  );
}

function validateSqlPreviewQueryShape(
  sql: string,
  allowMaterializedAnalyticsQuery: boolean,
  allowJoin = false
): void {
  if (allowMaterializedAnalyticsQuery) return;
  const normalized = sql.trim();
  const fromClause = /\bfrom\s+([\s\S]+?)(?=\s+\b(?:where|group\s+by|having|order\s+by|limit|offset|union|intersect|except)\b|;?\s*$)/iu.exec(normalized)?.[1] ?? "";
  const unsupported = /^(?:with)\b/iu.test(normalized)
    || (!allowJoin && /\bjoin\b/iu.test(normalized))
    || /\b(?:union|intersect|except)\b/iu.test(normalized)
    || /^\s*\(/u.test(fromClause)
    || fromClause.includes(",");
  if (!unsupported) return;
  throw new SqlStudioServiceError(
    "SQL Studio dataset preview cannot execute this composed query shape.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}

function unsupportedSqlQueryShape(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio dataset preview cannot execute this composed query shape.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}

function sqlStudioBuildComparison(
  current: SqlStudioTable,
  baseline: SqlStudioTable,
  baselineBuild: SqlStudioBuildRecord,
  durationMs: number
): NonNullable<SqlStudioBuildRecord["comparison"]> {
  const currentColumns = new Map(current.columns.map((column) => [column.id, column]));
  const baselineColumns = new Map(baseline.columns.map((column) => [column.id, column]));
  const columnIds = new Set([...currentColumns.keys(), ...baselineColumns.keys()]);
  const schemaChanges = [...columnIds].filter((columnId) => {
    const currentColumn = currentColumns.get(columnId);
    const baselineColumn = baselineColumns.get(columnId);
    return !currentColumn || !baselineColumn || currentColumn.type !== baselineColumn.type;
  }).length;
  const rowColumnIds = [...columnIds];
  const comparedRowCount = Math.max(current.rows.length, baseline.rows.length);
  let rowsChanged = 0;
  for (let index = 0; index < comparedRowCount; index += 1) {
    const currentRow = current.rows[index];
    const baselineRow = baseline.rows[index];
    if (!currentRow || !baselineRow || rowColumnIds.some((columnId) => currentRow[columnId] !== baselineRow[columnId])) {
      rowsChanged += 1;
    }
  }
  return {
    baselineBuildId: baselineBuild.id,
    durationDeltaMs: durationMs - baselineBuild.durationMs,
    rowsChanged,
    schemaChanges
  };
}

function sqlPreviewRowLimit(sql: string, fallback: number): number {
  const sqlLimit = sqlLimitClauseValue(sql);
  return sqlLimit === undefined ? fallback : Math.min(fallback, sqlLimit);
}

function sqlLimitClauseValue(sql: string): number | undefined {
  const match = /\blimit\s+([0-9]+)\b/iu.exec(sql);
  if (!match?.[1]) {
    if (/\blimit\b/iu.test(sql)) throw unsupportedSqlPagination();
    return undefined;
  }
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value) || value < 0) throw unsupportedSqlPagination();
  return value;
}

function sqlPreviewTable(
  table: SqlStudioTable,
  sql: string,
  rowLimit: number | undefined,
  evaluationTimestampMs: number
): SqlStudioTable {
  const predicate = sqlWherePredicate(sql, table);
  const filteredRows = table.rows.filter(predicate);
  const windowTable = sqlWindowPreviewTable(table, sql, filteredRows);
  const expressionTable = windowTable
    ? null
    : sqlExpressionPreviewTable(table, sql, filteredRows, { evaluationTimestampMs });
  const aggregateTable = windowTable || expressionTable ? null : sqlAggregatePreviewTable(table, sql, filteredRows);
  const sourceTable = windowTable ?? expressionTable ?? aggregateTable ?? table;
  const columns = windowTable?.columns
    ?? expressionTable?.columns
    ?? aggregateTable?.columns
    ?? sqlSelectedColumns(sql, table)
    ?? table.columns;
  const columnIds = new Set(columns.map((column) => column.id));
  const offset = sqlOffsetClauseValue(sql);
  const sourceRows = windowTable?.rows ?? expressionTable?.rows ?? aggregateTable?.rows ?? filteredRows;
  const projectedRows = sourceRows.map((row) => Object.fromEntries(
    Object.entries(row).filter(([key]) => columnIds.has(key))
  ));
  const isDistinct = /^\s*select\s+distinct\b/iu.test(sql);
  const orderedRows = isDistinct
    ? sqlOrderedRows(distinctSqlRows(projectedRows), sql, { ...sourceTable, columns })
    : sqlOrderedRows(sourceRows, sql, sourceTable);
  assertSqlResultWithinHardLimit(
    Math.max(0, orderedRows.length - offset),
    rowLimit,
    sqlLimitClauseValue(sql) !== undefined
  );
  const rows = orderedRows
    .slice(offset, rowLimit === undefined ? undefined : offset + rowLimit)
    .map((row) => isDistinct ? row : Object.fromEntries(
      Object.entries(row).filter(([key]) => columnIds.has(key))
    ));
  return {
    ...table,
    columns,
    rows,
    rowCount: rows.length
  };
}

function distinctSqlRows(
  rows: Array<Record<string, SqlStudioValue>>
): Array<Record<string, SqlStudioValue>> {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sqlOffsetClauseValue(sql: string): number {
  const match = /\boffset\s+([0-9]+)\b/iu.exec(sql);
  if (!match?.[1]) {
    if (/\boffset\b/iu.test(sql)) throw unsupportedSqlPagination();
    return 0;
  }
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value) || value < 0) throw unsupportedSqlPagination();
  return value;
}

function sqlOrderedRows(
  rows: Array<Record<string, SqlStudioValue>>,
  sql: string,
  table: SqlStudioTable
): Array<Record<string, SqlStudioValue>> {
  const clause = sqlTopLevelClause(sql, "order by", ["limit", "offset"]);
  if (!clause) {
    if (sqlTopLevelPhraseIndex(sql, "order by") >= 0) throw unsupportedSqlOrdering();
    return rows;
  }
  const terms = clause.split(",").map((rawTerm) => {
    const term = /^(.+?)(?:\s+(asc|desc))?(?:\s+nulls\s+(first|last))?$/iu.exec(rawTerm.trim());
    if (!term?.[1]) throw unsupportedSqlOrdering();
    const column = sqlDatasetColumn(term[1], table, unsupportedSqlOrdering);
    return {
      column,
      direction: term[2]?.toLowerCase() === "desc" ? -1 : 1,
      nulls: term[3]?.toLowerCase() ?? (term[2]?.toLowerCase() === "desc" ? "first" : "last")
    };
  });
  if (!terms.length) throw unsupportedSqlOrdering();
  return [...rows].sort((left, right) => {
    for (const term of terms) {
      const leftValue = left[term.column.id];
      const rightValue = right[term.column.id];
      if (leftValue === rightValue) continue;
      if (leftValue === null) return term.nulls === "first" ? -1 : 1;
      if (rightValue === null) return term.nulls === "first" ? 1 : -1;
      const comparison = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue));
      if (comparison !== 0) return comparison * term.direction;
    }
    return 0;
  });
}

function sqlTopLevelClause(sql: string, phrase: string, stops: string[]): string | null {
  const start = sqlTopLevelPhraseIndex(sql, phrase);
  if (start < 0) return null;
  const phraseLength = sql.slice(start).match(new RegExp(`^${phrase.replace(" ", "\\s+")}\\b`, "iu"))?.[0].length;
  if (!phraseLength) return null;
  let end = sql.length;
  for (const stop of stops) {
    const index = sqlTopLevelPhraseIndex(sql, stop, start + phraseLength);
    if (index >= 0) end = Math.min(end, index);
  }
  return sql.slice(start + phraseLength, end).replace(/;\s*$/u, "").trim() || null;
}

function sqlTopLevelPhraseIndex(sql: string, phrase: string, from = 0): number {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  const expression = new RegExp(`^${phrase.replace(" ", "\\s+")}\\b`, "iu");
  for (let index = from; index < sql.length; index += 1) {
    const character = sql[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    const startsAtBoundary = index === 0 || !/[\w$]/u.test(sql[index - 1] ?? "");
    if (depth === 0 && startsAtBoundary && expression.test(sql.slice(index))) return index;
  }
  return -1;
}

function sqlDatasetColumn(
  value: string,
  table: SqlStudioTable,
  invalidExpression: () => SqlStudioServiceError
): SqlStudioColumn {
  const id = sqlSelectedColumnId(value);
  if (!id) throw invalidExpression();
  const column = id ? table.columns.find((candidate) => candidate.id === id || sqlIdentifier(candidate.label) === id) : undefined;
  if (!column) {
    throw new SqlStudioServiceError(
      `Unknown SQL filter field: ${id ?? value.trim()}`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: id ?? value.trim() }
    );
  }
  return column;
}

function unsupportedSqlOrdering(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this ORDER BY clause.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedOrdering }
  );
}

function unsupportedSqlPagination(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview requires non-negative integer LIMIT and OFFSET values.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedPagination }
  );
}

function sqlSelectedColumns(sql: string, table: SqlStudioTable): SqlStudioColumn[] | null {
  const match = /^\s*select\s+(?:distinct\s+)?([\s\S]+?)\s+from\s+/iu.exec(sql);
  if (!match?.[1]) return null;
  const selectList = match[1].trim();
  if (!selectList) return null;
  if (/^(?:[`"\[]?[^`"\].]+[`"\]]?\.)?\*$/u.test(selectList)) return null;
  if (selectList.includes("*")) {
    throw new SqlStudioServiceError(
      "SQL Studio preview does not support mixing wildcard and named field projections.",
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection }
    );
  }
  const columnsById = new Map(table.columns.flatMap((column) => [
    [column.id, column] as const,
    [sqlIdentifier(column.label), column] as const
  ]));
  const columns: SqlStudioColumn[] = [];
  for (const item of selectList.split(",")) {
    const id = sqlSelectedColumnId(item);
    if (!id) {
      throw new SqlStudioServiceError(
        "SQL Studio preview supports wildcard or named field projections for dataset queries.",
        400,
        { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection }
      );
    }
    const column = columnsById.get(id);
    if (!column) {
      throw new SqlStudioServiceError(
        `Unknown selected SQL field: ${id}`,
        400,
        { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: id }
      );
    }
    if (!columns.some((candidate) => candidate.id === column.id)) columns.push(column);
  }
  return columns.length ? columns : null;
}

function sqlSelectedColumnId(value: string): string | null {
  const trimmed = value.trim();
  const explicitAlias = /^([\s\S]+?)\s+as\s+(?:[A-Za-z_][\w$]*|`[^`]+`|"[^"]+"|\[[^\]]+\])\s*$/iu.exec(trimmed);
  const implicitAlias = /^((?:[A-Za-z_][\w$]*|`[^`]+`|"[^"]+"|\[[^\]]+\])(?:\.(?:[A-Za-z_][\w$]*|`[^`]+`|"[^"]+"|\[[^\]]+\]))?)\s+(?:[A-Za-z_][\w$]*|`[^`]+`|"[^"]+"|\[[^\]]+\])\s*$/u.exec(trimmed);
  const normalized = (explicitAlias?.[1] ?? implicitAlias?.[1] ?? trimmed).trim();
  if (!normalized || /[()]/u.test(normalized)) return null;
  const lastSegment = normalized.split(".").pop()?.trim() ?? normalized;
  const unquoted = lastSegment.replace(/^[`"\[]|[`"\]]$/gu, "");
  return sqlIdentifier(unquoted);
}

export function sqlTableForPrimaryFrom(sql: string, tables: SqlStudioTable[]): SqlStudioTable | null {
  const identifier = sqlPrimaryFromIdentifier(sql);
  if (!identifier) return null;
  return tables.find((table) => [table.id, table.name, table.path, table.rid]
    .some((candidate) => candidate.trim().toLowerCase() === identifier)) ?? null;
}

function sqlPrimaryFromIdentifier(sql: string): string | null {
  const token = /\bfrom\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s,;()]+)/iu.exec(sql)?.[1]?.trim();
  if (!token) return null;
  return token.replace(/^[`"\[]|[`"\]]$/gu, "").trim().toLowerCase() || null;
}

export function sqlWithoutComments(sql: string): string {
  let result = "";
  let quote: "'" | "\"" | "`" | "]" | null = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const current = sql[index] ?? "";
    const next = sql[index + 1] ?? "";
    if (lineComment) {
      if (current === "\n" || current === "\r") {
        lineComment = false;
        result += current;
      } else {
        result += " ";
      }
      continue;
    }
    if (blockComment) {
      if (current === "*" && next === "/") {
        blockComment = false;
        result += "  ";
        index += 1;
      } else {
        result += current === "\n" || current === "\r" ? current : " ";
      }
      continue;
    }
    if (quote) {
      result += current;
      if (quote === "]") {
        if (current === "]") quote = null;
      } else if (current === quote) {
        if (next === quote) {
          result += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (current === "-" && next === "-") {
      lineComment = true;
      result += "  ";
      index += 1;
      continue;
    }
    if (current === "/" && next === "*") {
      blockComment = true;
      result += "  ";
      index += 1;
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "[") quote = "]";
    result += current;
  }
  return result;
}

export function isObjectModeRunnableSql(sql: string): boolean {
  const normalized = sql.trim().toLowerCase();
  return /^(select|with|declare)\b/u.test(normalized) && isObjectModeSql(normalized);
}

export function isObjectModeSql(sql: string): boolean {
  const normalized = sql.trim().toLowerCase();
  return normalized.includes("object_type(") || normalized.includes("ri.ontology");
}
