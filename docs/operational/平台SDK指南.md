# 平台 SDK

`@foundry-platform/sdk` 是用于平台集成的稳定 TypeScript 客户端接口。它将平台 API、质量工作流以及企业特定的 Windchill 配置保持在独立的客户端接口上。`FoundryPlatformClient` 和 `FoundryPlatformWindchillClient` 仍然作为兼容类别名保留；新代码应优先使用 `PlatformClient` 和 `WindchillClient`。

## 分层架构

- `PlatformClient`: 类型化的 API 客户端，涵盖健康检查、AI 蓝图、ActionType 注册表、本体注册表、数据连接注册表与操作记录、工具箱、记忆、文档内容提取/搜索/批处理任务、CAPA 数据包、场景运行以及写入提案。
- 来自 `@foundry-platform/sdk/windchill` 的 `WindchillClient`: Windchill 预设客户端，用于实时探针、BOM 辅助工具、CAD/变更关联关系、生命周期历史记录以及质量能力检查。
- `buildEvidencePackage`: `agent.evidence_package` 的通用包装器；在执行 CAPA、变更或写入提案工作流之前，使用它来创建一个只读的包含事实/假设/差距/受影响对象的数据包。
- `listActionTypes`、`actionTypeConfig`、`actionTypeRegistryValidation`、`getActionType` 和 `validateActionType`: 行为层辅助函数，用于在创建或推进写入提案之前，检查受控写入参数、证据要求、角色、标记 (markings)、影响 (effects)、执行器模式、注册表配置健康状态以及安全护栏 (guardrails)。
- `runCapaIntake`: 用于 `quality-capa-intake` 的高级工作流；它会运行该场景并创建 CAPA 证据包。
- `FoundryPlatformEnterpriseProfile`: 适配器契约，用于公司特定的质量上下文、CAPA 枚举、附件规则、关联规则以及写入策略。
- `buildEnterpriseProfileMemoryProposal`: 将已确认的企业画像事实转换为记忆提案。在这些事实成为固定的记忆之前，仍需要经过审批。

## 示例

```ts
import { PlatformClient, type PlatformEnterpriseProfile } from "@foundry-platform/sdk";
import { WindchillClient } from "@foundry-platform/sdk/windchill";

const profile: PlatformEnterpriseProfile = {
  profileId: "customer-quality-profile",
  name: "Customer Quality Profile",
  version: "2026-05-03",
  qualityContexts: [
    {
      key: "quality-main",
      displayName: "质量管理",
      windchillContext: "质量管理_神通",
      aliases: ["quality", "capa"]
    }
  ],
  capa: {
    defaultControllingAuthority: "FDA/CDRH",
    defaultQualityContext: "quality-main",
    defaultType: "CAPA请求",
    defaultSubjectType: "产品",
    problemSources: ["质量管理体系审核", "投诉", "生产异常", "监管召回"]
  },
  writePolicy: {
    requireApprovalSecret: true,
    realWritesAllowed: false,
    allowedExecutors: ["update_document"]
  }
};

const client = new PlatformClient({
  baseUrl: "http://127.0.0.1:8790",
  approvalSecret: process.env.PLATFORM_APPROVAL_SECRET
});
const windchill = new WindchillClient({
  baseUrl: "http://127.0.0.1:8790",
  approvalSecret: process.env.PLATFORM_APPROVAL_SECRET
});

const result = await client.runCapaIntake({
  enterpriseProfile: profile,
  payload: {
    name: "生产批次混批异常",
    problemSource: "生产异常",
    description: "批次记录显示两批物料混用，需要 CAPA 评估。"
  }
});

console.log(result.run.status, result.package?.status);

const content = await client.extractDocumentContent({
  documentNumber: "0000000030",
  maxBytes: 1048576
});
const batch = await client.batchDocumentContent({
  limit: 10,
  dryRun: true,
  includePdf: false
});
const hits = await client.searchDocumentContent("Herlea motor BOM", 5);
const partHistory = await windchill.partHistory("PLATFORM-ROB-OT-ACTUATOR");
const changeLinks = await windchill.changeLinks({ kind: "notices", limit: 5 });
const evidencePackageRun = await client.buildEvidencePackage({
  query: "Herlea motor supplier batch performance abnormality",
  intent: "quality_incident_review",
  requiredEvidence: ["supplier batch or lot traceability record", "BOM or part structure evidence"]
});
const evidencePackage = evidencePackageRun.resultRef
  ? await client.getEvidencePackageResult(evidencePackageRun.resultRef.resultId)
  : null;
const actionTypes = await client.listActionTypes();
const actionTypeConfig = await client.actionTypeConfig();
const actionTypeRegistryValidation = await client.actionTypeRegistryValidation();
const updateDocumentAction = await client.getActionType("update_document");
const actionValidation = await client.validateActionType("update_document", {
  phase: "proposal",
  target: "0000000021",
  parameters: {
    documentNumber: "0000000021",
    title: "reviewed metadata update"
  }
});
const approvalValidation = await client.validateActionType("update_document", {
  phase: "approval",
  target: "0000000021",
  parameters: {
    documentNumber: "0000000021",
    title: "reviewed metadata update"
  },
  actor: {
    user: "sdk-example-approver",
    roles: ["plm-approver"],
    markings: ["plm-write"]
  },
  objectMarkings: ["internal"]
});
console.log(content.summary.searchableRecords, batch.job.plan.length, partHistory.versions.length, changeLinks.linkRows, hits.results[0]?.documentNumber, evidencePackage?.record.result.summary.gapCount, actionTypes.summary.actionTypes, actionTypeConfig.configuration.configured, actionTypeRegistryValidation.validation.errors.length, updateDocumentAction.actionType.executionMode, actionValidation.ok, approvalValidation.ok);
```

## 验证

在 Foundry 平台服务监听 `127.0.0.1:8790` 时运行：

```powershell
npm run build
npm run sdk:smoke
```

冒烟测试会调用编译后的 SDK，并运行一个通用的 CAPA 录入流程。除非服务器显式配置为允许写入，否则真实的 Windchill 写入操作仍将保持禁用状态。