import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createMicrosoftGraphEducationConnectorAdapter } from "../data_connection/connectors/microsoft_graph_education/adapter.js";

export const microsoftGraphEducationConnectorPlugin: PlatformPluginDescriptor = {
  id: "microsoft-graph-education-connector",
  title: {
    default: "Microsoft Graph school communications connector",
    translations: {
      "zh-CN": "Microsoft Graph 学校沟通连接器",
      "ja-JP": "Microsoft Graph 学校コミュニケーションコネクター"
    }
  },
  description: {
    default: "Adds governed Outlook message and Teams transcript ingestion for school communication workflows.",
    translations: {
      "zh-CN": "为学校沟通流程提供受治理的 Outlook 邮件和 Teams 会议转录接入。",
      "ja-JP": "学校コミュニケーション向けの Outlook メールと Teams 会議文字起こし取り込みを追加します。"
    }
  },
  sourceSystem: {
    id: "microsoft-graph-education",
    name: {
      default: "Microsoft Graph school communications",
      translations: { "zh-CN": "Microsoft Graph 学校沟通", "ja-JP": "Microsoft Graph 学校コミュニケーション" }
    }
  },
  dataConnectionConnectorAdapters: () => [createMicrosoftGraphEducationConnectorAdapter()]
};

export default microsoftGraphEducationConnectorPlugin;
