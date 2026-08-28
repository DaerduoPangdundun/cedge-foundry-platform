import type { DataConnectionSyncSnapshotsResponse } from "#shared/data-connection";
import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createWindchillConnectorAdapter } from "../data_connection/connectors/windchill/adapter.js";
import {
  materializeWindchillObjectsFromSyncSnapshots,
  windchillArtifactObjectProviderRegistry
} from "../data_connection/connectors/windchill/artifact_projection/windchill_connector_artifact_objects.js";
import { windchillArtifactOntologySlice } from "../data_connection/connectors/windchill/artifact_projection/windchill_connector_artifact_ontology.js";
import { windchillActionTypes, windchillRealWriteEnvironmentFlag } from "../data_connection/connectors/windchill/writeback/windchill_connector_actions.js";
import { createWindchillGovernedWriteExecutor } from "../data_connection/connectors/windchill/writeback/windchill_connector_write_executor.js";

const windchillRealWriteEnabled = () => process.env[windchillRealWriteEnvironmentFlag()] === "true";

export const windchillConnectorPlugin: PlatformPluginDescriptor = {
  id: "windchill-connector",
  title: {
    default: "Windchill connector",
    translations: {
      "zh-CN": "Windchill 连接",
      "ja-JP": "Windchill 接続"
    }
  },
  description: {
    default: "Contributes Windchill WRS/OData connector registration, artifact ontology, and Data Connection snapshot object projections.",
    translations: {
      "zh-CN": "提供 Windchill WRS/OData 连接注册、工件本体，以及数据连接快照的对象投影。",
      "ja-JP": "Windchill WRS/OData の外部情報接続登録、成果物の業務モデル、外部情報接続スナップショットからの対象投影を提供します。"
    }
  },
  sourceSystem: {
    id: "windchill",
    name: {
      default: "PTC Windchill",
      translations: {
        "zh-CN": "PTC Windchill",
        "ja-JP": "PTC Windchill"
      }
    }
  },
  dataConnectionConnectorAdapters: () => [
    createWindchillConnectorAdapter()
  ],
  actionContributions: () => windchillActionTypes(),
  governedWriteExecutorContributions: () => [{
    actionTypeIds: ["create_part", "update_document", "update_bom"],
    operations: ["create_part", "update_document", "update_bom"],
    executor: createWindchillGovernedWriteExecutor({
      realWriteEnabled: windchillRealWriteEnabled
    }),
    realWriteEnabled: windchillRealWriteEnabled
  }],
  ontologyContributions: () => [
    windchillArtifactOntologySlice()
  ],
  dataConnectionObjectRecordExtensions: () => [
    async ({ dataConnection, access }) => {
      if (!dataConnection?.listSyncSnapshots) return [];
      let response: DataConnectionSyncSnapshotsResponse;
      try {
        response = await dataConnection.listSyncSnapshots(50, {
          ...(access?.projectId ? { projectId: access.projectId } : {}),
          ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
          ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
          ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access?.spaceId ? { spaceId: access.spaceId } : {}),
          ...(access?.principal?.id ? { actor: access.principal.id } : {}),
          ...(access?.principal?.groups ? { actorGroups: access.principal.groups } : {}),
          sourceAccessMode: "read"
        });
      } catch {
        return [];
      }
      return materializeWindchillObjectsFromSyncSnapshots(response.items);
    }
  ],
  objectProviderRegistryExtensions: () => [
    () => windchillArtifactObjectProviderRegistry()
  ]
};

export default windchillConnectorPlugin;
