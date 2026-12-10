import {createHash} from "node:crypto";
import type pg from "pg";
import type {PlatformPersistenceRecord, PlatformPersistenceRecordKey, PlatformPersistenceRecordQuery} from "../../platform_persistence_primitives.js";
import {decodePersistenceRecordCursor} from "../../platform_persistence_helpers.js";
import {PostgresPlatformResourceKernelPersistence} from "./platform_persistence_postgres_resource_kernel.js";
import {serializedPostgresJsonbValue} from "../platform_persistence_postgres_jsonb_batches.js";

/** Action reminders and acknowledgments are versioned project resources in the existing kernel. */
export class PostgresPlatformActionReminderPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;
  constructor(pool: pg.Pool, ready: () => Promise<void>,
    readonly withAdvisoryLock: <T>(key: string, task: () => Promise<T>) => Promise<T>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }
  private scope(key: {namespace: string; organizationId?: string; spaceId?: string; area: string; recordType?: string}) {
    const match = /^(project|acknowledgment):(.+)$/.exec(key.recordType ?? "");
    if (key.area !== "action-reminders" || !key.organizationId || !key.spaceId || !match) throw new Error("Invalid reminder storage scope");
    return {namespace:key.namespace,organizationId:key.organizationId,spaceId:key.spaceId,projectId:match[2]!,
      kindId:match[1] === "project" ? "platform.action-reminder" : "platform.action-reminder-acknowledgment"};
  }
  private id(key: PlatformPersistenceRecordKey) {
    return `action-reminder/${createHash("sha256").update(serializedPostgresJsonbValue([key.recordType,key.recordId], {valueLabel:"reminder identity"}).json).digest("hex")}`;
  }
  async getRecord<T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null> {
    const scope = this.scope(key);
    const resource = await this.resources.getResource<T>(key.namespace,this.id(key),scope);
    if (!resource || resource.kindId !== scope.kindId || resource.projectId !== scope.projectId) return null;
    return {...key,payload:resource.body,createdAt:resource.createdAt,updatedAt:resource.updatedAt};
  }
  async listRecords<T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> {
    const scope = this.scope(query), cursor = decodePersistenceRecordCursor(query.cursor);
    const page = await this.resources.listResources<T>({...scope,limit:query.limit ?? 50,
      ...(cursor ? {cursor:{updatedAt:cursor.updatedAt,resourceId:cursor.recordId}} : {})});
    return page.resources.map(resource=>({namespace:query.namespace,area:query.area,recordType:query.recordType!,recordId:resource.resourceId,
      organizationId:scope.organizationId,spaceId:scope.spaceId,payload:resource.body,createdAt:resource.createdAt,updatedAt:resource.updatedAt}));
  }
  async upsertRecord<T>(record: PlatformPersistenceRecord<T>): Promise<void> {
    const scope = this.scope(record);
    await this.resources.registerKind({...scope,displayName:scope.kindId,scope:"project",lifecycle:"versioned",currentSchemaVersion:1,
      description:"Durable Action reminder or per-principal acknowledgment",metadata:{owner:"platform-actions"}});
    const body = record.payload as {acknowledgedBy?:string;subject?:string};
    await this.resources.upsertResource({...scope,resourceId:this.id(record),name:body.subject || scope.kindId,schemaVersion:1,body:record.payload,
      changedAt:record.updatedAt,...(body.acknowledgedBy ? {changedBy:body.acknowledgedBy} : {})});
  }
}
