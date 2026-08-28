import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createCodebeamerConnectorAdapter } from "../data_connection/connectors/codebeamer/adapter.js";

export const codebeamerConnectorPlugin: PlatformPluginDescriptor = {
  id: "codebeamer-connector",
  title: {
    default: "Codebeamer connector",
    translations: {
      "zh-CN": "Codebeamer 连接",
      "ja-JP": "Codebeamer 接続"
    }
  },
  description: {
    default: "Contributes Codebeamer ALM REST Data Connection registration and fixture-backed preview snapshots.",
    translations: {
      "zh-CN": "提供 Codebeamer ALM REST 数据连接注册，以及基于样例数据的预览快照。",
      "ja-JP": "Codebeamer ALM REST の外部情報接続登録と、見本データに基づく確認用スナップショットを提供します。"
    }
  },
  sourceSystem: {
    id: "codebeamer",
    name: {
      default: "PTC Codebeamer",
      translations: {
        "zh-CN": "PTC Codebeamer",
        "ja-JP": "PTC Codebeamer"
      }
    }
  },
  dataConnectionConnectorAdapters: () => [
    createCodebeamerConnectorAdapter({ appRoot: process.env.PLATFORM_APP_ROOT ?? process.cwd() })
  ]
};

export default codebeamerConnectorPlugin;
