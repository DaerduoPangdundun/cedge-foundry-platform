import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createSchoolKnowledgeConnectorAdapter } from "../data_connection/connectors/school_knowledge/adapter.js";

export const schoolKnowledgeConnectorPlugin: PlatformPluginDescriptor = {
  id: "school-knowledge-connector",
  title: {
    default: "School knowledge connector",
    translations: { "zh-CN": "学校知识连接器", "ja-JP": "学校ナレッジコネクター" }
  },
  description: {
    default: "Adds allowlisted, versioned and citation-ready education policy, fee, handbook and internal guide ingestion.",
    translations: {
      "zh-CN": "提供白名单化、版本化且可引用的教育政策、费用、手册和校内指南采集。",
      "ja-JP": "許可リスト、バージョン、引用証跡を備えた教育文書の取り込みを提供します。"
    }
  },
  sourceSystem: {
    id: "school-knowledge",
    name: { default: "School knowledge sources", translations: { "zh-CN": "学校知识来源", "ja-JP": "学校ナレッジソース" } }
  },
  dataConnectionConnectorAdapters: () => [createSchoolKnowledgeConnectorAdapter()]
};

export default schoolKnowledgeConnectorPlugin;
