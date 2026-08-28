import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createOpenApplyConnectorAdapter } from "../data_connection/connectors/openapply/adapter.js";
import { openApplyProfileActionTypes } from "../data_connection/connectors/openapply/actions.js";

export const openApplyConnectorPlugin: PlatformPluginDescriptor = {
  id: "openapply-connector",
  title: {
    default: "OpenApply connector",
    translations: {
      "zh-CN": "OpenApply 连接器",
      "ja-JP": "OpenApply コネクター"
    }
  },
  description: {
    default: "Adds governed OpenApply Public API discovery, snapshot synchronization, and proposal-gated profile updates.",
    translations: {
      "zh-CN": "提供受治理的 OpenApply Public API 发现、快照同步和经审批的档案更新。",
      "ja-JP": "OpenApply Public API の探索、スナップショット同期、承認済みプロフィール更新を追加します。"
    }
  },
  sourceSystem: {
    id: "openapply",
    name: {
      default: "OpenApply",
      translations: { "zh-CN": "OpenApply", "ja-JP": "OpenApply" }
    }
  },
  dataConnectionConnectorAdapters: () => [createOpenApplyConnectorAdapter()],
  actionContributions: () => openApplyProfileActionTypes()
};

export default openApplyConnectorPlugin;
