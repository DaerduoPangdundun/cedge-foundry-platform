# Mainland China Shrimp Project

这是“大陆养虾”可复用产品的主机端作者项目。真实 Foundry 项目 RID 为
`project-mainland-china-shrimp-project-051e4843`，项目内作者目录 RID 为
`project-mainland-china-shrimp-project-051e4843-folder-0a4c5ede`。

当前边界：

- 本体蓝图定义 10 个对象类型、11 个链接类型；已创建受治理草稿
  `6bbc69db-541c-4a12-a943-07b17a9a4799`。2026-08-25 的只读数据库核验显示草稿校验通过，
  但仍处于 `draft`，尚未发起 review；蓝图预计需要审查 41 项资源，当前正式资源审批记录为 0。
- 初始数据包共 14 条记录，全部是虚构数据并逐条标记 `synthetic_demo`。
- 六个可审计资产已上传为 `Mainland China Shrimp Authoring Bundle`，资源 RID 为
  `project-mainland-china-shrimp-project-051e4843-upload-files-f5176498`。
- Marketplace 产品采用 `bootstrap` 安装模式，目标租户、目标项目和数据源在安装时解析。
- 移动端消费安装结果，不在客户端内复制项目创建、本体发布或凭据配置逻辑。
- 产品专属开通端点已实现并按 App、租户和用户幂等；当前产品未发布，因此真实开通会在建项目之前返回 `product_unavailable`。
- 移动端已实现项目级 Object API 读取：登录后读取养殖场、塘口、批次、水质、投喂、健康和工单，
  且不会在远程为空或失败时混入本地 Demo 数据。当前数据源仍是 `prepared_not_deployed`，所以这只是代码验收，
  不是已完成的线上数据验收。
- 当前本体没有发布写入 Action，移动端投喂、健康和工单写入明确标记为 `not_enabled`，不能把本机 Demo 写入冒充 Foundry 写回。
- 当前产品版本是 `0.1.3-preview` 的作者契约；本体审批完成前不可发布到
  Marketplace，且未启用生产写回。

## 文件

- `project-manifest.json`：真实项目身份与阶段状态。
- `ontology-blueprints/mainland-china-shrimp-core-ontology-blueprint.json`：可导入本体蓝图。
- `demo-data/synthetic-demo-pack.json`：最小闭环演示数据。
- `marketplace/marketplace-authoring-request.json`：Marketplace 作者请求边界。
- `mobile-workspace-contract.json`：移动端首页模块、安装选择和安全契约。

## 验证

```powershell
npm run demo:mainland-china-shrimp:verify
npm run demo:mainland-china-shrimp:bootstrap
```

`bootstrap` 默认只输出计划，不访问租户；`--apply` 才会读取 `.env` 并创建或核验项目。
