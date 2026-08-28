# Code Repositories 官方对齐日志

日期：2026-07-28
状态：按用户要求停止本轮开发；本日志记录停止点，不代表整体对齐完成。

## 本轮边界

昨晚已经完成的核心 Git、PR、审批治理、受保护分支、Monaco 本地化等能力不重复计算为本轮新增。本轮只处理官方界面与操作逻辑的下一层差距。

官方依据：

- https://www.palantir.com/docs/foundry/code-repositories/navigation
- https://www.palantir.com/docs/foundry/code-repositories/branch-settings
- https://www.palantir.com/docs/foundry/code-repositories/repository-settings
- https://www.palantir.com/docs/foundry/code-repositories/admin-overview

## 本轮已写入代码

1. 设置页权限分层
   - 个人 Monaco 编辑器偏好对所有作者可用。
   - 仓库详情、分支策略、合并模式、回退分支和删除入口仅对当前项目 owner 显示。
   - owner 判定使用已登录用户/用户组与实时项目成员列表，不使用硬编码身份。
   - 服务端原有 owner-only 写入门禁继续保留，前端隐藏不是安全边界。

2. 个人编辑器偏好
   - 新增字号、自动换行、Minimap 设置。
   - 偏好保存在当前浏览器，并通过本地事件即时更新已挂载的 Monaco。
   - 仍保持单一本地 Monaco，不引入 CDN 或降级编辑器。

3. Commit message 官方行为
   - `CodeRepositorySettings` 新增 `autoGenerateCommitMessages`。
   - 服务端默认值和归一化逻辑已加入，旧仓库默认保持自动生成。
   - 关闭自动生成时，空提交信息会被前端禁用，并在 action 层再次拒绝。

4. Pull request 导航
   - PR 详情新增 `Overview`、`Commits`、`Files changed` 三个页签。
   - `Commits` 使用真实分支比较结果中的 commit 记录。
   - `Files changed` 保留真实分支 diff、文件切换和逐行评论。

5. 文案校正
   - 修正设置页仍声称高级审批、回退分支等“尚未实现”的过期文案。
   - 明确 Security approval 只有接入受治理的 Markings 权威后才显示，避免伪造安全能力。

## 主要文件

- `packages/shared/src/code.ts`
- `apps/api/src/code/providers/postgres_code.ts`
- `apps/foundry-web/src/features/code-repositories/workspace/CodeSettingsPage.tsx`
- `apps/foundry-web/src/features/code-repositories/workspace/CodePullRequestDetail.tsx`
- `apps/foundry-web/src/features/code-repositories/editor/CodeMonacoSurface.tsx`
- `apps/foundry-web/src/features/code-repositories/editor/codeEditorPreferences.ts`
- `apps/foundry-web/src/features/code-repositories/hooks/useCodeCommitActions.ts`
- `apps/foundry-web/src/features/code-repositories/hooks/useCodeRepositoriesControllerState.ts`
- `apps/foundry-web/src/features/code-repositories/hooks/useCodeRepositoriesDeliveryControllerActions.ts`

## 停止时的验证状态

已确认：

- `npm --prefix packages/shared run build`：通过。
- 设置页、PR 页和审批模型聚焦测试：最近一次为 3 个文件、5 项测试全部通过。

刚新增但尚未复跑：

- 非 owner 设置页只读测试。
- 编辑器偏好持久化与 Monaco 通知测试。

尚未完成最终验证：

- Shared 重新构建后尚未再次运行 API compile。
- 尚未运行完整 Code Repositories 前端聚焦测试集。
- 尚未运行 Web production build。
- 尚未重启运行态并执行 Playwright 浏览器全链路。

此前 API compile 曾因同一工作区中的 Tests Helper 契约在 shared 构建产物中尚未刷新而失败；随后 shared build 已通过，但停止前未再次确认 API compile，因此不能把该编译门禁记为通过。

## 下一次明确起点

依次执行：

```powershell
npm --prefix apps/api run compile
npx vitest run apps/foundry-web/src/features/code-repositories/editor/codeEditorPreferences.test.ts apps/foundry-web/src/features/code-repositories/workspace/CodeSettingsPage.test.tsx apps/foundry-web/src/features/code-repositories/workspace/CodePullRequestsPage.test.tsx apps/foundry-web/src/features/code-repositories/workspace/codePullRequestReviewModel.test.ts
npx tsx --test apps/api/src/code/providers/postgres_code.test.ts apps/api/src/code/foundry_code_proposal.test.ts apps/api/src/routes/code.test.ts
npm --prefix apps/foundry-web run build
```

通过后重启托管开发运行态，并运行：

```powershell
npx playwright test tests/foundry-code.spec.ts --reporter=line
```

## 仍未完成的官方差距

- Security approval 与停止 Markings 传播：缺少 Code Repository 可消费的真实 Markings 变更和审批权威契约，不能用模拟状态替代。
- PR 数据集影响审查仍未达到官方深度。
- Tests、Build、Docs、SQL Scratchpad 等 Helper 面板仍需逐项做操作逻辑验收。
- 任意深度嵌套的高级审批逻辑树尚未实现。
- Code Assist、Problems、自动保存状态等编辑器细节仍需继续对齐。
- 本轮新功能尚未完成生产构建和浏览器验收，因此整体目标保持未完成。
