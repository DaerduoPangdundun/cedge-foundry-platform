import { randomUUID } from "node:crypto";
import type {
  SqlStudioColumn,
  SqlStudioColumnType,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioPartitionField,
  SqlStudioSortField,
  SqlStudioTable,
  SqlStudioValue,
  SqlStudioWriteOrder
} from "#shared/sql-studio";
import type { SqlStudioServiceState } from "../support/platform_sql_studio_internal.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlNormalizedWriteIdentifier,
  sqlResolveManagedAlterTarget,
  sqlSplitTopLevel,
  sqlUnsupportedManagedWrite,
  sqlWriteSchemaMismatch
} from "./platform_sql_studio_write_support.js";
import {
  sqlPartitionColumnReference,
  sqlTableProperties,
  sqlValidateCreateTablePartitions
} from "./platform_sql_studio_create_sql.js";
import {
  sqlManagedColumn,
  sqlManagedColumnType
} from "./platform_sql_studio_write_sql.js";

type SqlManagedAlterAction =
  | { kind: "addColumns"; columns: SqlStudioColumn[] }
  | { kind: "dropColumns"; columnIds: string[] }
  | { kind: "renameColumn"; columnId: string; nextId: string }
  | { kind: "alterColumnType"; columnId: string; type: SqlStudioColumnType }
  | { kind: "alterColumnComment"; columnId: string; comment: string }
  | { kind: "setColumnNullable"; columnId: string; nullable: boolean }
  | { kind: "addPartitionField"; field: SqlStudioPartitionField }
  | { kind: "dropPartitionField"; expression: string }
  | { kind: "replacePartitionField"; expression: string; field: SqlStudioPartitionField }
  | { kind: "setTableProperties"; properties: Record<string, string> }
  | { kind: "unsetTableProperties"; keys: string[] }
  | { kind: "setWriteOrder"; order: SqlStudioWriteOrder }
  | { kind: "setIdentifierFields"; columnIds: string[] }
  | { kind: "dropIdentifierFields"; columnIds: string[] };

export interface SqlManagedAlterSpec {
  targetReference: string;
  action: SqlManagedAlterAction;
}

export function sqlManagedAlterSpec(sql: string): SqlManagedAlterSpec | null {
  if (!/^\s*alter\s+table\b/iu.test(sql)) return null;
  const prefix = new RegExp(
    String.raw`^\s*alter\s+table\s+(${SQL_WRITE_IDENTIFIER})\s+([\s\S]+?)\s*;?\s*$`,
    "iu"
  ).exec(sql);
  if (!prefix?.[1] || !prefix[2]?.trim()) {
    throw sqlUnsupportedManagedWrite("ALTER TABLE requires a target and an operation.");
  }
  const targetReference = sqlNormalizedWriteIdentifier(prefix[1]);
  return {
    targetReference,
    action: sqlManagedAlterAction(prefix[2].trim())
  };
}

export function executeSqlManagedAlter(
  state: SqlStudioServiceState,
  sql: string,
  spec: SqlManagedAlterSpec,
  worksheetId: string | undefined,
  mirrorTables: SqlStudioTable[],
  timing: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const target = sqlResolveManagedAlterTarget(
    spec.targetReference,
    state.savedResultTables,
    mirrorTables
  );
  const completedAtMs = Math.max(
    timing.startedAtMs,
    (timing.now ?? Date.now)()
  );
  const completedAt = new Date(completedAtMs).toISOString();
  const result = sqlAlteredManagedTable(target, spec.action, completedAt);
  state.savedResultTables = [
    result,
    ...state.savedResultTables.filter((table) => table.id !== result.id)
  ];
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label: "Table altered",
    status: "succeeded",
    durationMs: completedAtMs - timing.startedAtMs,
    startedAt: new Date(timing.startedAtMs).toISOString(),
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    sourceTableId: target.id,
    resultTableId: result.id
  };
  state.historyItems = [historyItem, ...state.historyItems];
  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs: historyItem.durationMs,
    startedAt: historyItem.startedAt,
    completedAt,
    rowLimit: 0,
    cached: false,
    savedTable: result,
    result
  };
}

function sqlManagedAlterAction(value: string): SqlManagedAlterAction {
  const distributedOrder = /^write\s+distributed\s+by\s+partition(?:\s+locally\s+ordered\s+by\s+([\s\S]+))?$/iu.exec(value);
  if (distributedOrder) {
    return {
      kind: "setWriteOrder",
      order: {
        mode: "distributedByPartition",
        fields: distributedOrder[1] ? sqlSortFields(distributedOrder[1]) : []
      }
    };
  }

  const localOrder = /^write\s+locally\s+ordered\s+by\s+([\s\S]+)$/iu.exec(value);
  if (localOrder?.[1]) {
    return {
      kind: "setWriteOrder",
      order: { mode: "locallyOrdered", fields: sqlSortFields(localOrder[1]) }
    };
  }

  const globalOrder = /^write\s+ordered\s+by\s+([\s\S]+)$/iu.exec(value);
  if (globalOrder?.[1]) {
    return {
      kind: "setWriteOrder",
      order: { mode: "ordered", fields: sqlSortFields(globalOrder[1]) }
    };
  }

  if (/^write\s+unordered$/iu.test(value)) {
    return {
      kind: "setWriteOrder",
      order: { mode: "unordered", fields: [] }
    };
  }

  const setIdentifiers = /^set\s+identifier\s+fields\s+([\s\S]+)$/iu.exec(value);
  if (setIdentifiers?.[1]) {
    return {
      kind: "setIdentifierFields",
      columnIds: sqlIdentifierList(setIdentifiers[1])
    };
  }

  const dropIdentifiers = /^drop\s+identifier\s+fields\s+([\s\S]+)$/iu.exec(value);
  if (dropIdentifiers?.[1]) {
    return {
      kind: "dropIdentifierFields",
      columnIds: sqlIdentifierList(dropIdentifiers[1])
    };
  }

  const addPartition = /^add\s+partition\s+field\s+([\s\S]+)$/iu.exec(value);
  if (addPartition?.[1]) {
    return {
      kind: "addPartitionField",
      field: sqlPartitionField(addPartition[1])
    };
  }

  const dropPartition = /^drop\s+partition\s+field\s+([\s\S]+)$/iu.exec(value);
  if (dropPartition?.[1]) {
    return {
      kind: "dropPartitionField",
      expression: dropPartition[1].trim()
    };
  }

  const replacePartition = /^replace\s+partition\s+field\s+([\s\S]+?)\s+with\s+([\s\S]+)$/iu.exec(value);
  if (replacePartition?.[1] && replacePartition[2]) {
    return {
      kind: "replacePartitionField",
      expression: replacePartition[1].trim(),
      field: sqlPartitionField(replacePartition[2])
    };
  }

  const addColumns = /^add\s+columns\s*\(([\s\S]+)\)$/iu.exec(value);
  if (addColumns?.[1]) {
    return {
      kind: "addColumns",
      columns: sqlSplitTopLevel(addColumns[1], ",").map(sqlManagedColumn)
    };
  }

  const addColumn = /^add\s+column\s+([\s\S]+)$/iu.exec(value);
  if (addColumn?.[1]) {
    return { kind: "addColumns", columns: [sqlManagedColumn(addColumn[1])] };
  }

  const dropColumns = /^drop\s+columns\s*\(([\s\S]+)\)$/iu.exec(value);
  if (dropColumns?.[1]) {
    return {
      kind: "dropColumns",
      columnIds: sqlIdentifierList(dropColumns[1])
    };
  }

  const dropColumn = new RegExp(
    String.raw`^drop\s+column\s+(${SQL_WRITE_IDENTIFIER})$`,
    "iu"
  ).exec(value);
  if (dropColumn?.[1]) {
    return {
      kind: "dropColumns",
      columnIds: [sqlNormalizedWriteIdentifier(dropColumn[1])]
    };
  }

  const renameColumn = new RegExp(
    String.raw`^rename\s+column\s+(${SQL_WRITE_IDENTIFIER})\s+to\s+(${SQL_WRITE_IDENTIFIER})$`,
    "iu"
  ).exec(value);
  if (renameColumn?.[1] && renameColumn[2]) {
    return {
      kind: "renameColumn",
      columnId: sqlNormalizedWriteIdentifier(renameColumn[1]),
      nextId: sqlNormalizedWriteIdentifier(renameColumn[2])
    };
  }

  const alterType = new RegExp(
    String.raw`^alter\s+column\s+(${SQL_WRITE_IDENTIFIER})\s+type\s+([A-Za-z]+)(?:\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?$`,
    "iu"
  ).exec(value);
  if (alterType?.[1] && alterType[2]) {
    return {
      kind: "alterColumnType",
      columnId: sqlNormalizedWriteIdentifier(alterType[1]),
      type: sqlManagedColumnType(alterType[2])
    };
  }

  const alterComment = new RegExp(
    String.raw`^alter\s+column\s+(${SQL_WRITE_IDENTIFIER})\s+comment\s+'((?:''|[^'])*)'$`,
    "iu"
  ).exec(value);
  if (alterComment?.[1] && alterComment[2] !== undefined) {
    return {
      kind: "alterColumnComment",
      columnId: sqlNormalizedWriteIdentifier(alterComment[1]),
      comment: alterComment[2].replace(/''/gu, "'")
    };
  }

  const alterNullability = new RegExp(
    String.raw`^alter\s+column\s+(${SQL_WRITE_IDENTIFIER})\s+(set|drop)\s+not\s+null$`,
    "iu"
  ).exec(value);
  if (alterNullability?.[1] && alterNullability[2]) {
    return {
      kind: "setColumnNullable",
      columnId: sqlNormalizedWriteIdentifier(alterNullability[1]),
      nullable: alterNullability[2].toLowerCase() === "drop"
    };
  }

  const setProperties = /^set\s+tblproperties\s*\(([\s\S]+)\)$/iu.exec(value);
  if (setProperties?.[1]) {
    return {
      kind: "setTableProperties",
      properties: sqlTableProperties(setProperties[1])
    };
  }

  const unsetProperties = /^unset\s+tblproperties\s*\(([\s\S]+)\)$/iu.exec(value);
  if (unsetProperties?.[1]) {
    return {
      kind: "unsetTableProperties",
      keys: sqlPropertyKeys(unsetProperties[1])
    };
  }

  throw sqlUnsupportedManagedWrite(`Unsupported ALTER TABLE operation: ${value}`);
}

function sqlAlteredManagedTable(
  table: SqlStudioTable,
  action: SqlManagedAlterAction,
  updatedAt: string
): SqlStudioTable {
  let columns = table.columns.map((column) => ({ ...column }));
  let rows = table.rows.map((row) => ({ ...row }));
  let partitionFields = sqlPartitionFields(table);
  let tableProperties = { ...(table.tableProperties ?? {}) };
  let writeOrder = table.writeOrder
    ? { ...table.writeOrder, fields: table.writeOrder.fields.map((field) => ({ ...field })) }
    : undefined;
  let identifierFields = [...(table.identifierFields ?? [])];

  if (action.kind === "addColumns") {
    sqlAssertColumnsAvailable(columns, action.columns);
    columns = [...columns, ...action.columns.map((column) => ({ ...column }))];
    rows = rows.map((row) => ({
      ...row,
      ...Object.fromEntries(action.columns.map((column) => [column.id, null]))
    }));
  } else if (action.kind === "dropColumns") {
    const resolved = action.columnIds.map((id) => sqlRequiredColumn(columns, id));
    if (columns.length - resolved.length < 1) {
      throw sqlWriteSchemaMismatch("ALTER TABLE cannot drop every column.");
    }
    for (const column of resolved) {
      if (partitionFields.some((field) =>
        sqlPartitionColumnReference(field.expression)?.toLowerCase() === column.id.toLowerCase()
      )) {
        throw sqlWriteSchemaMismatch(
          `Column ${column.id} is used by a partition field and cannot be dropped.`
        );
      }
      if (writeOrder?.fields.some((field) =>
        field.columnId.toLowerCase() === column.id.toLowerCase()
      )) {
        throw sqlWriteSchemaMismatch(
          `Column ${column.id} is used by the write order and cannot be dropped.`
        );
      }
      if (identifierFields.some((id) => id.toLowerCase() === column.id.toLowerCase())) {
        throw sqlWriteSchemaMismatch(
          `Column ${column.id} is an identifier field and cannot be dropped.`
        );
      }
    }
    const removed = new Set(resolved.map((column) => column.id.toLowerCase()));
    columns = columns.filter((column) => !removed.has(column.id.toLowerCase()));
    rows = rows.map((row) => Object.fromEntries(
      Object.entries(row).filter(([key]) => !removed.has(key.toLowerCase()))
    ));
  } else if (action.kind === "renameColumn") {
    const column = sqlRequiredColumn(columns, action.columnId);
    if (columns.some((candidate) =>
      candidate.id.toLowerCase() === action.nextId.toLowerCase()
      && candidate.id.toLowerCase() !== column.id.toLowerCase()
    )) {
      throw sqlWriteSchemaMismatch(`Column ${action.nextId} already exists.`);
    }
    columns = columns.map((candidate) => candidate.id === column.id
      ? { ...candidate, id: action.nextId, label: action.nextId }
      : candidate
    );
    rows = rows.map((row) => sqlRenamedRow(row, column.id, action.nextId));
    partitionFields = partitionFields.map((field) => ({
      ...field,
      expression: sqlRenamedPartitionExpression(
        field.expression,
        column.id,
        action.nextId
      )
    }));
    writeOrder = writeOrder
      ? {
          ...writeOrder,
          fields: writeOrder.fields.map((field) =>
            field.columnId.toLowerCase() === column.id.toLowerCase()
              ? { ...field, columnId: action.nextId }
              : field
          )
        }
      : undefined;
    identifierFields = identifierFields.map((id) =>
      id.toLowerCase() === column.id.toLowerCase() ? action.nextId : id
    );
  } else if (action.kind === "alterColumnType") {
    const column = sqlRequiredColumn(columns, action.columnId);
    if (!sqlCompatibleAlterType(column.type, action.type)) {
      throw sqlWriteSchemaMismatch(
        `ALTER COLUMN cannot change ${column.id} from ${column.type} to ${action.type}.`
      );
    }
    if (
      identifierFields.some((id) => id.toLowerCase() === column.id.toLowerCase())
      && !sqlIdentifierColumnTypeSupported(action.type)
    ) {
      throw sqlWriteSchemaMismatch(
        `Identifier field ${column.id} cannot use ${action.type}.`
      );
    }
    columns = columns.map((candidate) => candidate.id === column.id
      ? { ...candidate, type: action.type }
      : candidate
    );
  } else if (action.kind === "alterColumnComment") {
    const column = sqlRequiredColumn(columns, action.columnId);
    columns = columns.map((candidate) => candidate.id === column.id
      ? { ...candidate, comment: action.comment }
      : candidate
    );
  } else if (action.kind === "setColumnNullable") {
    const column = sqlRequiredColumn(columns, action.columnId);
    if (
      action.nullable
      && identifierFields.some((id) => id.toLowerCase() === column.id.toLowerCase())
    ) {
      throw sqlWriteSchemaMismatch(
        `Identifier field ${column.id} must remain NOT NULL.`
      );
    }
    if (!action.nullable && rows.some((row) => row[column.id] === null || row[column.id] === undefined)) {
      throw sqlWriteSchemaMismatch(
        `Column ${column.id} contains NULL values and cannot be set NOT NULL.`
      );
    }
    columns = columns.map((candidate) => candidate.id === column.id
      ? { ...candidate, nullable: action.nullable }
      : candidate
    );
  } else if (action.kind === "addPartitionField") {
    sqlValidateCreateTablePartitions([action.field.expression], columns);
    sqlAssertPartitionFieldAvailable(partitionFields, action.field);
    partitionFields = [...partitionFields, { ...action.field }];
  } else if (action.kind === "dropPartitionField") {
    const index = sqlPartitionFieldIndex(partitionFields, action.expression);
    if (index < 0) {
      throw sqlWriteSchemaMismatch(
        `Partition field ${action.expression} does not exist.`
      );
    }
    if (partitionFields.length === 1 && writeOrder?.mode === "distributedByPartition") {
      throw sqlWriteSchemaMismatch(
        "WRITE DISTRIBUTED BY PARTITION requires at least one partition field."
      );
    }
    partitionFields = partitionFields.filter((_, candidate) => candidate !== index);
  } else if (action.kind === "replacePartitionField") {
    const index = sqlPartitionFieldIndex(partitionFields, action.expression);
    if (index < 0) {
      throw sqlWriteSchemaMismatch(
        `Partition field ${action.expression} does not exist.`
      );
    }
    sqlValidateCreateTablePartitions([action.field.expression], columns);
    sqlAssertPartitionFieldAvailable(
      partitionFields.filter((_, candidate) => candidate !== index),
      action.field
    );
    partitionFields = partitionFields.map((field, candidate) =>
      candidate === index ? { ...action.field } : field
    );
  } else if (action.kind === "setTableProperties") {
    tableProperties = { ...tableProperties, ...action.properties };
  } else if (action.kind === "unsetTableProperties") {
    const missing = action.keys.filter((key) => !(key in tableProperties));
    if (missing.length) {
      throw sqlWriteSchemaMismatch(
        `Table properties do not exist: ${missing.join(", ")}.`
      );
    }
    for (const key of action.keys) delete tableProperties[key];
  } else if (action.kind === "setWriteOrder") {
    sqlValidateWriteOrder(action.order, columns, partitionFields);
    writeOrder = {
      ...action.order,
      fields: action.order.fields.map((field) => ({ ...field }))
    };
  } else if (action.kind === "setIdentifierFields") {
    const resolved = action.columnIds.map((id) => sqlRequiredColumn(columns, id));
    for (const column of resolved) sqlValidateIdentifierColumn(column);
    identifierFields = resolved.map((column) => column.id);
  } else {
    const current = new Map(identifierFields.map((id) => [id.toLowerCase(), id]));
    const missing = action.columnIds.filter((id) => !current.has(id.toLowerCase()));
    if (missing.length) {
      throw sqlWriteSchemaMismatch(
        `Identifier fields do not exist: ${missing.join(", ")}.`
      );
    }
    const removed = new Set(action.columnIds.map((id) => id.toLowerCase()));
    identifierFields = identifierFields.filter((id) => !removed.has(id.toLowerCase()));
  }

  return {
    ...table,
    columns,
    rows,
    partitionExpressions: partitionFields.map((field) => field.expression),
    partitionFields,
    tableProperties,
    ...(writeOrder ? { writeOrder } : {}),
    identifierFields,
    updatedAt,
    updatedVia: "SQL Studio ALTER TABLE"
  };
}

function sqlPartitionField(value: string): SqlStudioPartitionField {
  const match = new RegExp(
    String.raw`^([\s\S]+?)(?:\s+as\s+(${SQL_WRITE_IDENTIFIER}))?$`,
    "iu"
  ).exec(value.trim());
  if (!match?.[1]) {
    throw sqlWriteSchemaMismatch("ALTER TABLE requires a partition expression.");
  }
  return {
    expression: match[1].trim(),
    ...(match[2] ? { alias: sqlNormalizedWriteIdentifier(match[2]) } : {})
  };
}

function sqlIdentifierList(value: string): string[] {
  const ids = sqlSplitTopLevel(value, ",").map((item) => {
    const match = new RegExp(String.raw`^${SQL_WRITE_IDENTIFIER}$`, "iu").exec(item);
    if (!match) {
      throw sqlWriteSchemaMismatch(`Invalid column identifier: ${item}`);
    }
    return sqlNormalizedWriteIdentifier(item);
  });
  if (!ids.length || new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) {
    throw sqlWriteSchemaMismatch("Column identifiers must be non-empty and unique.");
  }
  return ids;
}

function sqlSortFields(value: string): SqlStudioSortField[] {
  const fields = sqlSplitTopLevel(value, ",").map((item) => {
    const match = new RegExp(
      String.raw`^(${SQL_WRITE_IDENTIFIER})(?:\s+(asc|desc))?$`,
      "iu"
    ).exec(item.trim());
    if (!match?.[1]) {
      throw sqlWriteSchemaMismatch(`Invalid write order field: ${item.trim()}`);
    }
    return {
      columnId: sqlNormalizedWriteIdentifier(match[1]),
      direction: (match[2]?.toLowerCase() === "desc" ? "desc" : "asc") as "asc" | "desc"
    };
  });
  if (!fields.length || new Set(fields.map((field) => field.columnId.toLowerCase())).size !== fields.length) {
    throw sqlWriteSchemaMismatch("Write order fields must be non-empty and unique.");
  }
  return fields;
}

function sqlValidateWriteOrder(
  order: SqlStudioWriteOrder,
  columns: SqlStudioColumn[],
  partitionFields: SqlStudioPartitionField[]
): void {
  if (order.mode === "distributedByPartition" && !partitionFields.length) {
    throw sqlWriteSchemaMismatch(
      "WRITE DISTRIBUTED BY PARTITION requires at least one partition field."
    );
  }
  for (const field of order.fields) {
    const column = sqlRequiredColumn(columns, field.columnId);
    field.columnId = column.id;
  }
}

function sqlValidateIdentifierColumn(column: SqlStudioColumn): void {
  if (column.nullable !== false) {
    throw sqlWriteSchemaMismatch(
      `Identifier field ${column.id} must be NOT NULL.`
    );
  }
  if (!sqlIdentifierColumnTypeSupported(column.type)) {
    throw sqlWriteSchemaMismatch(
      `Identifier field ${column.id} must use a primitive non-floating type.`
    );
  }
}

function sqlIdentifierColumnTypeSupported(type: SqlStudioColumnType): boolean {
  return type === "string"
    || type === "boolean"
    || type === "long"
    || type === "date"
    || type === "timestamp";
}

function sqlPropertyKeys(value: string): string[] {
  const keys = sqlSplitTopLevel(value, ",").map((item) => {
    const match = /^\s*'((?:''|[^'])+)'\s*$/u.exec(item);
    if (!match?.[1]) {
      throw sqlWriteSchemaMismatch(`Invalid table property key: ${item.trim()}`);
    }
    return match[1].replace(/''/gu, "'");
  });
  if (!keys.length || new Set(keys).size !== keys.length) {
    throw sqlWriteSchemaMismatch("Table property keys must be non-empty and unique.");
  }
  return keys;
}

function sqlRequiredColumn(columns: SqlStudioColumn[], id: string): SqlStudioColumn {
  const column = columns.find((candidate) =>
    candidate.id.toLowerCase() === id.toLowerCase()
  );
  if (!column) throw sqlWriteSchemaMismatch(`Column ${id} does not exist.`);
  return column;
}

function sqlAssertColumnsAvailable(
  columns: SqlStudioColumn[],
  additions: SqlStudioColumn[]
): void {
  const ids = [...columns, ...additions].map((column) => column.id.toLowerCase());
  if (new Set(ids).size !== ids.length) {
    throw sqlWriteSchemaMismatch("ALTER TABLE column names must be unique.");
  }
}

function sqlPartitionFields(table: SqlStudioTable): SqlStudioPartitionField[] {
  return table.partitionFields?.map((field) => ({ ...field }))
    ?? (table.partitionExpressions ?? []).map((expression) => ({ expression }));
}

function sqlAssertPartitionFieldAvailable(
  fields: SqlStudioPartitionField[],
  addition: SqlStudioPartitionField
): void {
  if (fields.length >= 32) {
    throw sqlWriteSchemaMismatch("Iceberg tables support at most 32 partition fields.");
  }
  const duplicateExpression = fields.some((field) =>
    sqlNormalizedExpression(field.expression) === sqlNormalizedExpression(addition.expression)
  );
  const duplicateAlias = addition.alias && fields.some((field) =>
    field.alias?.toLowerCase() === addition.alias?.toLowerCase()
  );
  if (duplicateExpression || duplicateAlias) {
    throw sqlWriteSchemaMismatch("Partition expressions and aliases must be unique.");
  }
}

function sqlPartitionFieldIndex(
  fields: SqlStudioPartitionField[],
  expression: string
): number {
  const normalized = sqlNormalizedExpression(expression);
  return fields.findIndex((field) =>
    sqlNormalizedExpression(field.expression) === normalized
  );
}

function sqlNormalizedExpression(value: string): string {
  return value.replace(/\s+/gu, "").toLowerCase();
}

function sqlRenamedPartitionExpression(
  expression: string,
  previousId: string,
  nextId: string
): string {
  if (sqlPartitionColumnReference(expression)?.toLowerCase() !== previousId.toLowerCase()) {
    return expression;
  }
  const direct = new RegExp(String.raw`^\s*${SQL_WRITE_IDENTIFIER}\s*$`, "iu").test(expression);
  if (direct) return nextId;
  return expression.replace(
    new RegExp(String.raw`(${escapeRegExp(previousId)})(?=\s*\)\s*$)`, "iu"),
    nextId
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function sqlRenamedRow(
  row: Record<string, SqlStudioValue>,
  previousId: string,
  nextId: string
): Record<string, SqlStudioValue> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) =>
    key === previousId ? [nextId, value] : [key, value]
  ));
}

function sqlCompatibleAlterType(
  previous: SqlStudioColumnType,
  next: SqlStudioColumnType
): boolean {
  return previous === next || (previous === "long" && next === "double");
}
