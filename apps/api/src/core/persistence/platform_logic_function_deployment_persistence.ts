import { createHash } from "node:crypto";
import type { LogicFunctionDeploymentRecord } from "#shared/logic";
import type {
  PlatformPersistenceAppendEventOperation,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordWriteExpectation,
  PlatformPersistenceUpsertRecordOperation
} from "./platform_persistence_primitives.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

const LOGIC_AREA = "logic";
const DEPLOYMENT_RECORD_TYPE = "function-deployment";

export function platformLogicFunctionDeploymentRecordId(repositoryId: string): string {
  return createHash("sha256").update(repositoryId).digest("hex");
}

export interface PlatformLogicFunctionDeploymentPersistence {
  getDeployment(
    namespace: string,
    repositoryId: string,
    tenant: PlatformTenantScope
  ): Promise<LogicFunctionDeploymentRecord | null>;
  upsertDeployment(
    namespace: string,
    tenant: PlatformTenantScope,
    deployment: LogicFunctionDeploymentRecord,
    expectedUpdatedAt?: string
  ): Promise<void>;
}

interface PlatformLogicFunctionDeploymentPrimitiveStore {
  getRecord<T>(key: {
    namespace: string;
    area: string;
    recordType: string;
    recordId: string;
    organizationId?: string;
    spaceId?: string;
  }): Promise<PlatformPersistenceRecord<T> | null>;
  writeBatch(
    operations: Array<PlatformPersistenceUpsertRecordOperation | PlatformPersistenceAppendEventOperation>
  ): Promise<void>;
}

export function createPlatformLogicFunctionDeploymentPersistence(
  store: PlatformLogicFunctionDeploymentPrimitiveStore,
  recordIdForRepository: (repositoryId: string) => string
): PlatformLogicFunctionDeploymentPersistence {
  return {
    getDeployment: async (namespace, repositoryId, tenant) => (await store.getRecord<LogicFunctionDeploymentRecord>({
      namespace,
      area: LOGIC_AREA,
      recordType: DEPLOYMENT_RECORD_TYPE,
      recordId: recordIdForRepository(repositoryId),
      ...tenant
    }))?.payload ?? null,
    upsertDeployment: async (namespace, tenant, deployment, expectedUpdatedAt) => {
      const record: PlatformPersistenceRecord<LogicFunctionDeploymentRecord> = {
        namespace,
        area: LOGIC_AREA,
        recordType: DEPLOYMENT_RECORD_TYPE,
        recordId: recordIdForRepository(deployment.repositoryId),
        payload: deployment,
        createdAt: deployment.createdAt,
        updatedAt: deployment.updatedAt,
        ...tenant
      };
      const recordOperation: PlatformPersistenceUpsertRecordOperation<LogicFunctionDeploymentRecord> = {
        kind: "record.upsert",
        record,
        ...(expectedUpdatedAt ? { expected: { updatedAt: expectedUpdatedAt } satisfies PlatformPersistenceRecordWriteExpectation } : {})
      };
      const event: PlatformPersistenceAppendEventOperation = {
        kind: "event.append",
        event: {
          namespace,
          area: LOGIC_AREA,
          eventType: `logic.function.deployment.${deployment.observedState}`,
          recordId: deployment.deploymentId,
          payload: {
            deploymentId: deployment.deploymentId,
            repositoryId: deployment.repositoryId,
            buildId: deployment.buildId,
            artifactSha256: deployment.artifactSha256,
            functionVersions: deployment.functionVersions,
            desiredState: deployment.desiredState,
            observedState: deployment.observedState,
            revision: deployment.revision,
            cpuCores: deployment.configuration.cpuCores,
            gpuCount: deployment.configuration.gpuCount,
            memoryMb: deployment.configuration.memoryMb,
            minReplicas: deployment.configuration.minReplicas,
            maxReplicas: deployment.configuration.maxReplicas,
            environmentNames: deployment.configuration.environment.map((entry) => entry.name),
            updatedBy: deployment.updatedBy,
            ...(deployment.failureCode ? { failureCode: deployment.failureCode } : {})
          },
          ...tenant
        }
      };
      await store.writeBatch([recordOperation, event]);
    }
  };
}
