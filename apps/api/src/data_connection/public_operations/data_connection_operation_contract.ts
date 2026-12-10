export const DATA_CONNECTION_OPERATIONS = {sources: "sources.list", source: "source.inspect", schema: "source.schema", preview: "source.preview",
  syncs: "syncs.list", plan: "sync.plan", run: "sync.run", runs: "runs.list", snapshots: "snapshots.list", check: "source.check", schedules: "schedules.list",
  control: "schedule.control", status: "run.status"} as const;
export type ConnectionAction = keyof typeof DATA_CONNECTION_OPERATIONS;
export const connectionMutation = (action: ConnectionAction) => ["run", "check", "control"].includes(action);
const id = {type: "string", minLength: 1, maxLength: 200}, limit = {type: "integer", minimum: 1, maximum: 100};
export function connectionInput(action: ConnectionAction) {
  const properties = action === "sources" ? {limit, cursor: {type: "string", maxLength: 8192}}
    : action === "source" || action === "schema" ? {sourceId: id}
    : action === "preview" ? {sourceId: id, limit, offset: {type: "integer", minimum: 0, maximum: 100000}, expectedSnapshotId: id,
      fieldNames: {type: "array", maxItems: 100, items: id}, filters: {type: "object", maxProperties: 64, additionalProperties: {anyOf: [id, {type: "array", maxItems: 100, items: id}]}}}
    : action === "plan" || action === "run" ? {sourceId: id, syncId: id, ...(action === "run" ? {idempotencyKey: id} : {})}
    : action === "status" ? {sourceId: id, runId: id} : action === "check" ? {sourceId: id, idempotencyKey: id}
    : action === "control" ? {sourceId: id, scheduleId: id, status: {enum: ["active", "paused"]}, idempotencyKey: id}
    : {sourceId: id, limit, cursor: {type: "string", maxLength: 8192}};
  const required = action === "sources" ? [] : action === "run" ? ["sourceId", "syncId", "idempotencyKey"] : action === "plan" ? ["sourceId", "syncId"]
    : action === "check" ? ["sourceId", "idempotencyKey"] : action === "status" ? ["sourceId", "runId"] : action === "control" ? ["sourceId", "scheduleId", "status", "idempotencyKey"] : ["sourceId"];
  return {type: "object", additionalProperties: false, properties, required};
}
export function connectionOutput(action: ConnectionAction) {
  const command = connectionMutation(action), text = {type: "string", maxLength: 10000}, date = {type: "string", format: "date-time"};
  const shape = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
  const array = (items: unknown, maxItems = 100) => ({type: "array", maxItems, items});
  const page = shape({limit, nextCursor: {type: ["string", "null"], maxLength: 8192}});
  const source = shape({sourceId: id, name: text, kind: id, status: {enum: ["ready", "partial", "blocked", "planned"]}, configured: {type: "boolean"}, syncIds: array(id, 1000)});
  const sync = shape({syncId: id, sourceId: id, name: text, mode: id, status: id, transactionType: id}, ["syncId", "sourceId", "name", "mode", "status"]);
  const field = shape({name: text, type: text, nullable: {type: "boolean"}}, ["name", "type"]);
  const run = shape({runId: id, sourceId: id, syncId: id, status: id, mode: id, dryRun: {type: "boolean"}, rows: {type: "integer", minimum: 0},
    startedAt: date, finishedAt: date, snapshotId: id}, ["runId", "sourceId", "syncId", "status", "mode", "dryRun", "startedAt", "finishedAt"]);
  const schedule = shape({scheduleId: id, sourceId: id, syncId: id, status: id, intervalMs: {type: "integer", minimum: 1}, nextRunAt: date, updatedAt: date, dryRun: {type: "boolean"}});
  const value = action === "source" ? source : action === "sources" ? shape({items: array(source), page})
    : action === "syncs" ? shape({items: array(sync)}) : action === "runs" || action === "snapshots" ? shape({items: array(run), page})
    : action === "run" || action === "status" ? run : action === "schedules" ? shape({items: array(schedule), page}) : action === "control" ? schedule
    : action === "check" ? shape({sourceId: id, operationId: id, status: id, finishedAt: date})
    : action === "plan" ? shape({sourceId: id, plans: array(shape({syncId: id, sourceId: id, mode: id, transactionType: id}, ["syncId", "sourceId", "mode"]))})
    : action === "schema" ? shape({sourceId: id, fields: array(field, 2000), rowCount: {type: "integer", minimum: 0}, actionable: {type: "boolean"}, snapshotId: id}, ["sourceId", "fields", "actionable"])
    : shape({sourceId: id, fields: array(field, 2000), rows: array(array(text, 2000)), rowCount: {type: "integer", minimum: 0}, masked: {type: "boolean"}, actionable: {type: "boolean"}, snapshotId: id,
      page: shape({offset: {type: "integer", minimum: 0}, returnedRows: {type: "integer", minimum: 0, maximum: 100}, totalRows: {type: "integer", minimum: 0},
        nextOffset: {type: ["integer", "null"], minimum: 0}, snapshotId: id, sourceSha256: {type: "string", pattern: "^[a-f0-9]{64}$"}}, ["offset", "returnedRows", "totalRows", "nextOffset", "snapshotId"])},
    ["sourceId", "fields", "rows", "rowCount", "masked", "actionable"]);
  return {type: "object", additionalProperties: false, required: ["authorityFingerprint", "value", ...(command ? ["command"] : [])], properties: {
    authorityFingerprint: {type: "string", pattern: "^[a-f0-9]{64}$"}, value, ...(command ? {command: {type: "object", additionalProperties: false,
      required: ["provider", "action", "receiptId", "status", "occurredAt"], properties: {provider: id, action: id, receiptId: id, status: id, occurredAt: {type: "string", format: "date-time"}}}} : {})}};
}
