import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createGmailPersonalConnectorAdapter } from "../data_connection/connectors/gmail_personal/adapter.js";

export const gmailPersonalConnectorPlugin: PlatformPluginDescriptor = {
  id: "gmail-personal-connector",
  title: {
    default: "Personal Gmail connector",
    translations: { "zh-CN": "个人 Gmail 连接器", "ja-JP": "個人 Gmail コネクター" }
  },
  description: {
    default: "Adds governed personal Gmail message ingestion, history-based incremental sync, and approval-gated draft creation.",
    translations: {
      "zh-CN": "提供受治理的个人 Gmail 邮件摄取、基于历史游标的增量同步和审批门控的草稿创建。",
      "ja-JP": "個人 Gmail メールの管理された取り込み、履歴カーソルによる増分同期、承認制の下書き作成を追加します。"
    }
  },
  sourceSystem: {
    id: "gmail-personal",
    name: { default: "Personal Gmail", translations: { "zh-CN": "个人 Gmail", "ja-JP": "個人 Gmail" } }
  },
  dataConnectionConnectorAdapters: () => [createGmailPersonalConnectorAdapter()]
};

export default gmailPersonalConnectorPlugin;
