# Interfaces 官方 UI 收尾日志

日期：2026-07-28

## 结论

Ontology Manager 的 Interfaces 主要功能与 UI 调整已经结束。本轮按照
Palantir 官方界面层级、入口、创建与实现流程、Metadata 语义和 Interface
视觉语言完成收口，不再继续扩展主要功能。

官方参考：

- <https://www.palantir.com/docs/foundry/interfaces/interface-overview>
- <https://www.palantir.com/docs/foundry/interfaces/create-interface>
- <https://www.palantir.com/docs/foundry/interfaces/implement-interface>
- <https://www.palantir.com/docs/foundry/interfaces/edit-interface>
- <https://www.palantir.com/docs/foundry/interfaces/interface-link-types>
- <https://www.palantir.com/docs/foundry/interfaces/interface-action-type-constraints>
- <https://www.palantir.com/docs/foundry/interfaces/interface-metadata>

## 已完成范围

- Interface 目录、搜索、空状态、新建入口和详情入口已经接入 Ontology
  Manager。
- 详情页使用单层上下文左侧导航；进入 Interface 后不会同时保留第二套资源菜单。
- Interface 图标统一使用官方语义的虚线边框，与可实例化 Object Type 图标区分。
- 创建向导按官方顺序实现：
  1. Interface 说明；
  2. Display name、API name、Description、Icon；
  3. 本地属性与 Shared properties，以及 Required / Optional；
  4. 项目保存位置。
- Metadata 使用右侧编辑面板，支持 RID、Icon、Display name、Description、
  API name、Status、Searchable 和项目可见性。
- Status 支持 `active`、`experimental`、`example`、`deprecated`，默认遵循
  `experimental`。
- Searchable 默认启用；前端编辑、实施向导和后端发布校验共同执行官方限制：
  Searchable 最多 50 个实现，Non-searchable 最多 1,000 个实现。
- Properties、Interface extension、Link type constraints、Action type
  constraints、实现对象列表及现有实现编辑均已拆分为独立组件。
- Interface 实现按官方步骤完成对象类型选择、属性映射、Link 映射、Action
  映射及 Action 参数映射；Required 项未完成时失败关闭。
- Link 映射只列出方向、目标和 cardinality 兼容的真实 Link Type，并保留从
  映射流程创建新 Link Type 的入口。
- Permissions 读取真实项目和当前有效角色；History 只读取真实项目
  working-state 与不可变历史事件，不生成占位历史。
- `OntologyInterfacesWorkspace.tsx` 已从一千余行拆分为 159 行；Interface
  区域没有原生 `<button>` 控件，最长单文件仍低于 1,500 行门禁。

## 真实航运验收

本轮测试与浏览器验收只使用当前“新加坡航运”项目中的真实 Interface、Object
Type、项目绑定和 API 结果，没有创建 mock/fake/sample Interface、约束、历史、
审批或写回。

已核对的真实资源：

- `Singapore Maritime Resource`
  - API name：`singaporeMaritimeResource`
  - 151 个属性
  - 21 个真实实现对象类型
  - Metadata 面板显示 Searchable 已启用及 `21 / 50`
- `Singapore Maritime Governance Resource`
  - API name：`singaporeMaritimeGovernanceResource`
  - 12 个属性
  - 1 个真实实现对象类型
  - 所属项目：`新加坡航运`
  - 当前有效角色：`所有者`
- 实现映射使用真实 `PortCallReadinessLabel.dataClass`。
- History API 当前没有该 Governance Interface 的变更事件，页面如实显示空
  状态，没有补造事件。

浏览器验收期间没有点击 Ontology 顶部 Save，没有创建 Interface、约束、审批、
历史或业务写回；Metadata 编辑最后通过 Cancel 退出。

## 验证结果

- Interface 专项 Vitest：2 个文件、7 项测试全部通过。
- API workspace build 与 TypeScript compile：通过。
- Foundry Web production build：通过，5,728 modules transformed。
- 托管开发运行时：API、Web、Postgres、Redis、Milvus、Map PostGIS、Martin 和
  Nominatim 均处于健康状态。
- 登录态浏览器验收：Interface 目录、单层详情导航、虚线图标、21 个实现、
  Metadata 侧栏、Status、Searchable 和 `21 / 50` 限制均已实际确认。
- Interface 源码扫描：没有 mock/fake/sample Interface fixture，没有原生
  `<button>`。

全仓 TypeScript 检查仍存在与 Interfaces 无关的 Data Connection、Map 测试和
日文词条错误。Ontology frontend standards 全仓门禁仍由 auxiliary resource、
create object type、link detail 和 object detail 的既有原生控件/文件长度问题
阻塞；本轮 Interface 区域没有新增门禁错误。

## 明确边界

- 当前真实航运 Interface 没有 Link type constraint 或 Action type
  constraint，因此没有为了覆盖浏览器分支而伪造约束并保存。
- Link / Action 创建和映射路径已经实现并通过类型、构建与静态检查，但其真实
  状态变化验收应等待业务项目出现真实约束后再执行。
- 当前工作区改动尚未提交；本日志只记录收尾状态，不代表已经创建 Git commit。

## 后续重启条件

Interfaces 主要功能在此关闭。只有以下情况才重新打开：

1. 官方 Interface 设计或限制发生变化；
2. 当前系统出现真实 Link / Action constraint，可补状态变化验收；
3. 发现来自真实运行时、API 或发布校验的 Interface 缺陷；
4. 需要把当前未提交改动整理为正式提交。
