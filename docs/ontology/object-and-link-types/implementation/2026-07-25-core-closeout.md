# Object and link types：核心能力收尾日志

日期：2026-07-25

## 今日范围

本轮以 Palantir 官方 Object types / Link types 口径为参考，只收口日常建模必须具备的核心能力。高级关系建模不在本轮继续扩张。

官方参考：

- https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/
- https://www.palantir.com/docs/foundry/object-link-types/create-link-type/
- https://www.palantir.com/docs/foundry/object-link-types/edit-link-types/

## 已完成

- Object Type 属性区按官方信息层级整理，保留属性类型、来源、显示、交互和依赖关系等核心配置。
- 数据源区域扩展可用宽度，支撑数据源、编辑策略和冲突解决不再挤在窄列中。
- Link Type 双侧显示名、复数名、API 名、可见性、基数和键映射进入同一可验证模型。
- 新建 Link Type 改为四步核心向导：
  1. Relationship type
  2. Link resources
  3. Link type names
  4. Save location
- Foreign key 关系只允许 one-to-one / many-to-one；目标键必须是目标对象主键，且两侧物理类型兼容。
- Dataset 关系只允许 many-to-many，并要求绑定已有支撑数据源。
- 创建操作只生成 Foundry Config 草稿；发布端再次执行端点、键、基数、数据源和双侧 API 名校验。
- 关系方法写入共享契约的 `joinMethod`，前端草稿与 API 发布校验采用同一语义。

## 验证

- Link Type 前端模型测试：23 / 23 通过。
- Ontology 发布校验测试：24 / 24 通过。
- Shared package build：通过。
- Foundry Web production build：通过，4,395 modules transformed。
- 浏览器从 New / Link type 走通四步向导至 Save location，并取消退出；未创建真实草稿。
- API 使用最新编译产物重启，`/api/health` 返回 200；Foundry Web 返回 200。
- 数据库就绪：schema baseline 71 / 71，critical indexes 113 / 113。
- `git diff --check`：通过。

全量检查仍有与本轮 Link Type 无关的既有问题：

- Foundry Web typecheck：Create Object Type 数组类型谓词、Function Branch 共享类型导出、Object Type 测试 fixture 缺少 `label`。
- API compile：`src/routes/projects.test.ts:303` 将 `resourceTypes` 视为 `unknown`。

这些问题没有通过伪造类型或放宽 Link Type 校验绕过。

## 明确延期

- 自动生成 join table。
- 更复杂的对象化关系、派生关系和高级物化能力。

后续若重启高级工作，应先补齐持久化契约和发布校验，再开放 UI；不能只做可点击但无法可靠发布的表面功能。

## 下次起点

先修复仓库现有全量 TypeScript 阻塞，再基于真实业务数据验证 Foreign key、dataset 和 backing object 三条路径。只有出现明确业务需求时，才重新评估生成式 join table。

## 当日晚间高级增量

在核心版之后，额外选择两个紧急能力推进：

1. 已有 Join Table 的列级映射。
   - 共享契约记录 datasource、左右连接列及两端主键。
   - 创建与编辑界面均可配置。
   - 发布端要求唯一支撑数据源、不同连接列及正确端点主键。
   - 项目文件 Dataset 运行时按连接行解析目标 Object ID；支撑数据不可访问时失败关闭。
2. Backing Object 关系。
   - 共享契约记录中间对象及分别指向两端的属性。
   - 创建与编辑界面只列出与端点主键物理类型兼容的属性。
   - 发布端拒绝缺失对象、重复属性、端点对象复用及类型不匹配。
   - Object Index 物化时通过中间对象记录解析目标 Object ID。

增量验证：

- Link Type 前端模型测试：24 / 24 通过。
- Ontology 发布校验测试：25 / 25 通过。
- 项目 Dataset Object Provider 运行时测试：12 / 12 通过。
- Shared package 与 Foundry Web production build 通过，Web 为 4,395 modules transformed。
- 浏览器验证了三种关系方法、Join Table 两列输入、Backing Object 空默认和兼容属性选择；未创建真实草稿。

## 第二批高级增量

继续推进两个生产链路缺口：

1. 自动生成 Join Table。
   - 创建向导可在已有数据集和自动生成之间选择。
   - 自动生成模式使用稳定的项目 Dataset 标识和两列 schema。
   - Ontology 发布事务原子创建空的 `upload-files` Dataset 资源；资源已存在时只接受完全一致的生成契约。
   - 空表不生成任何关系行，用户后续上传数据后才参与关系解析。
2. Pipeline 输出作为 Join Table。
   - 只读取成功部署的 Pipeline artifact，不读取草稿 preview。
   - 通过左右连接列唯一匹配输出；零个或多个匹配均失败关闭。
   - 继续受项目访问范围和 10,000 行上限约束。

第二批验证：

- 自动 Join Table 规划测试：3 / 3 通过。
- 项目 Dataset Object Provider 运行时测试：13 / 13 通过。
- Link Type 前端模型测试：25 / 25 通过。
- Ontology 发布校验测试：25 / 25 通过。
- Shared package 与 Foundry Web production build 通过，Web 为 4,399 modules transformed。

发布后的 Object Index 重建与启动恢复对账经核查已在现有主线实现，因此本批没有重复建设。

仍不包含任意外部连接器直读；外部关系数据需先进入受治理项目 Dataset 或成功部署的 Pipeline 输出。
