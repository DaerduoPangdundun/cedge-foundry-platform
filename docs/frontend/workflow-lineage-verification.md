# 工作流关系 UI / Icon / API 验证矩阵

更新时间：2026-07-11

本文件记录 `Workflow Lineage / 工作流关系` 的可执行验证证据。目标不是确认页面“能显示”，而是逐项证明控件语义、图标、状态反馈、前端处理器、HTTP 契约和持久化链路一致。

状态说明：

- `PASS-RUNTIME`：已在 `127.0.0.1:5174` 登录会话中真实操作并观察到权威结果。
- `PASS-TEST`：由专门的路由、服务或持久化测试覆盖。
- `FIXED-PASS`：本轮发现缺口、修复后完成运行时或测试验证。
- `PENDING`：仍需浏览器点击或更强证据，不能视为完成。
- `BLOCKED-ENV`：实现可继续推进，但当前外部状态阻止某个验证器运行。

## 设计基线

以 Palantir 官方 Workflow Lineage 为主，并参考 Data Lineage 的图探索、着色与保存 / 分享契约：

- 图工具必须对应真实模式或动作，不展示无处理器的假按钮。
- 搜索、筛选、选择、属性、关系和预览应形成连续探索路径。
- 单节点选择显示资源属性；多节点选择显示属性分布，且支持 Ctrl/Cmd 追加选择与框选。
- 多个上游资源汇入同一数据集时只能绘制一个输出节点，避免视觉节点与真实资源身份不一致。
- 图默认自动布局，但必须允许用户手工调整；会话级探索状态在应用内往返时应恢复。
- 文本节点使用 Markdown，支持拖动、缩放和着色，不参与资源节点自动布局。
- 演示帧只能从已保存图创建，捕获节点位置、文本节点、着色模式与 zoom，不捕获左右侧栏和 Workshop 预览面板。
- 官方键盘语义保持一致：`Shift+L` 层级布局、`L` 重排选中节点、`,` / `.` 切换演示帧；输入控件必须隔离图快捷键。
- 聚焦或派生图与可编辑运行时图必须有清楚边界。
- 选中、告警、上下游、分支和保存状态必须持续可见。
- 失败反馈必须包含可操作的服务端原因，而不是统一“保存失败”。

官方参考：

- <https://www.palantir.com/docs/foundry/workflow-lineage/overview>
- <https://www.palantir.com/docs/foundry/workflow-lineage/getting-started>
- <https://www.palantir.com/docs/foundry/workflow-lineage/keyboard-shortcuts/>
- <https://www.palantir.com/docs/foundry/workflow-lineage/branching-workflow-lineage>
- <https://www.palantir.com/docs/foundry/data-lineage/save-share-graph/>
- <https://www.palantir.com/docs/foundry/data-lineage/node-coloring/>
- <https://www.palantir.com/docs/foundry/data-lineage/navigation>
- <https://www.palantir.com/docs/foundry/data-lineage/overview>
- <https://www.palantir.com/docs/foundry/data-lineage/elements-reference>
- <https://www.palantir.com/docs/foundry/data-lineage/explore-lineage/>
- <https://www.palantir.com/docs/foundry/pipeline-builder/navigation>

## 页面模式边界

| 模式 | 证据 | 状态 |
| --- | --- | --- |
| Data Connection 聚焦关系图 | 3 个前端注册表派生节点；后端拒绝这些节点作为自定义关系端点；现已移除节点“添加关系”动作，并在范围侧栏展示只读说明 | FIXED-PASS |
| 运行时依赖图 | 25 个后端节点；自定义关系新增、历史、删除均通过正式 UI 和 PostgreSQL | FIXED-PASS |
| Code Lineage 特殊图 | 从 SQL Studio 数据集预览进入时会清除 `sqlTable` 聚焦参数；候选改为当前项目 `/api/data-connection` 注册表投影，浏览器实测 `数据源 17`；无命中搜索明确显示 `0 个资源 / 没有匹配的数据源`；候选与图节点提供 `aria-pressed`，Esc 关闭后焦点返回常驻“添加顶点”；多数据源汇入时只绘制一个 `Windchill Parts` 输出节点；选中源显示属性、打开数据集和从图中移除动作；打开数据集再返回会按项目与数据集恢复当前会话图；移除教程占位源、假数据集类别和假输出 | FIXED-PASS |

## 顶部上下文与主页

| 控件 / icon | 期望行为 | 当前证据 | 状态 |
| --- | --- | --- | --- |
| 重命名 / `edit` | PUT 工作流名称，显示结果 | 临时名称保存、刷新后保留、恢复原名；首页通知栏缺失已修复 | FIXED-PASS |
| 保存 / 取消 | 保存或放弃标题编辑 | 发现 1150px 视口下标题输入与产品导航重叠，点击取消实际命中“主页”；编辑态改为紧凑布局后，保存与取消均留在 `section=workflowLineage`，临时标题不保留 | FIXED-PASS |
| 预览 / `panel-table` | 展开或收起预览 | 顶部、图工具、侧栏入口均改变同一状态 | PASS-RUNTIME |
| 资源 / `cube` | 切换资源节点筛选 | 激活态与节点数量已验证 | PASS-RUNTIME |
| 需要评审 / `warning-sign` | 打开问题筛选与分支资源面板 | 2 个问题节点、通知和右侧资源面板同步出现 | FIXED-PASS |
| 重置选中 / `reset` | 恢复节点运行时坐标 | 拖拽后启用，点击后坐标恢复并再次禁用 | FIXED-PASS |
| 居中选中 / `locate` | 居中当前节点 | icon 已纠正；浏览器已验证居中处理器 | FIXED-PASS |
| 分支资源 / `git-branch` | 打开当前分支资源，不清空图 | 修复移除隐式 `branch` 筛选；25 节点保留、资源面板打开 | FIXED-PASS |
| 图操作 / `floppy-disk` | 保存项目级图配置，并提供打开、分享和 SVG 导出 | 保存内容包含节点坐标、viewport、筛选、着色、依赖范围、选中项和面板折叠状态；保存后可立即打开，`Ctrl/Cmd+S` 复用同一处理器；分享受剪贴板权限限制时展示可全选的完整链接；SVG 下载已由 Playwright 捕获 | FIXED-PASS |
| 主页依赖图 | 进入图视图 | 已验证 | PASS-RUNTIME |
| 主页历史 / `history` | 进入历史视图 | 原先错误进入图视图；修复后直接显示 3 条历史 | FIXED-PASS |
| 主页“最近” | 表示按更新时间排序，不伪装按钮 | 已按 `updatedAt` 排序并改为非交互 Tag；移除无数据支持的“最多查看” | FIXED-PASS |
| 主页搜索 Foundry | 按真实资源语义进入图并提交查询 | 输入 `Windchill` 回车后仅显示 4 个匹配节点；`问题` 类别显示 11 个真实问题节点；移除无对应能力的假 Foundry 类别 | FIXED-PASS |
| 主页市场产品 | 展开产品侧栏 | 产品侧栏标题、说明和“浏览工作流资源”可见；点击后进入 `资源 (16)` 图筛选 | PASS-RUNTIME |
| 主页资源卡 | 选择资源并进入对应节点 | 资源表选择 `Windchill Part` 后返回关系图并同步节点、预览与分支资源详情 | FIXED-PASS |

## 图导航、工具和节点

| 控件 / icon | 当前证据 | 状态 |
| --- | --- | --- |
| 左栏依赖图 | 图 / 历史切换已验证 | PASS-RUNTIME |
| 左栏搜索 | 打开并自动聚焦搜索框，查询实时收敛节点 | PASS-RUNTIME |
| 左栏分支资源 | 与右侧资源面板状态绑定；不会残留不可见的筛选状态 | FIXED-PASS |
| 左栏资源表 | 从 `需要评审` 进入资源表时会重置筛选；`Windchill Part` 行可见且选择后回到图 | FIXED-PASS |
| 左栏历史 | 3 条运行时历史可见 | PASS-RUNTIME |
| 左栏范围 | 打开侧栏；聚焦图展示只读边界 | PASS-RUNTIME |
| 平移 / `move` | 模式激活态和空白拖动画布行为已验证 | PASS-RUNTIME |
| 选择 / `select` | 激活态、单选、Ctrl/Cmd 追加选择、选择模式框选与 Shift 临时框选均有真实处理器；框选过程中显示选择矩形 | FIXED-PASS |
| 适应视图 / `target` | 顶部与浮动工具入口均触发画布 fit；聚焦图稳定回到 125% | PASS-RUNTIME |
| 自动布局 / `layout-auto` | 通知、节点坐标状态和 viewport 更新已验证 | PASS-RUNTIME |
| 五种布局与官方快捷键 | 1440×900 自动化验证 `G / V / H / Shift+L / Alt+L`、`Ctrl/Cmd+A`、反选、单层 / 递归上下游选择、Esc、适应视图与 Workshop `I`；`L` 仅重排选中节点；工具栏搜索框内 `g` 与 `Ctrl+A` 不会触发图命令 | FIXED-PASS |
| 官方式关系线与磁吸布局 | 对照 Palantir 官方 Workflow Lineage 原图，默认关系统一为 1.5px 灰色实线；分支 / 变更继续由节点与上下文表达，不用彩色虚线制造第二套语义。连线改为圆角正交通道并按 24px 路由网格吸附，同列关系可共享视觉主干；层级布局列距扩大到 320px、画布扩展到 1600×1040。1790×1156 实测 22 条边均无虚线、17 条使用圆角正交通道、27/27 节点位于画布内且无页面横向溢出 | FIXED-PASS |
| 快捷键帮助 | 正常桌面打开完整帮助面板，显示图、选择、布局和演示帧分组；面板边界均在 1440×900 视口内 | FIXED-PASS |
| 重置布局 / `reset` | 自动布局后“重置选中项”启用；重置后通知为“已从运行时关系图恢复”，选中项重置再次禁用 | PASS-RUNTIME |
| 节点着色 / `tint` | 提供节点类型、状态、分支三种真实着色模式与计数图例；正常桌面实测状态模式左侧色条分别呈现就绪、部分就绪、阻塞和草稿颜色 | FIXED-PASS |
| 依赖范围 / `expand-all` | 完整图、直接依赖、全部上游、全部下游按当前选择收敛图；运行时 25 个节点选择分支节点后切到直接依赖为 4 个节点，恢复完整图后回到 25 | FIXED-PASS |
| 分支资源 / `flows` | 工具栏入口已单独点击，右侧 drawer 从 collapsed 变为展开并显示当前分支说明和 `Windchill Part` 资源卡 | PASS-RUNTIME |
| 搜索 / `search` | 展开、聚焦、清除和实时节点过滤已验证 | PASS-RUNTIME |
| 已移除资源搜索 / `search + plus` | 正常桌面可列出从图中移除的资源，支持单个恢复与“添加全部”；搜索词同时收敛当前图和已移除列表 | FIXED-PASS |
| 资源类型菜单 | 全部、资源、操作、问题、分支及计数可见；当前筛选持续显示 | PASS-RUNTIME |
| 0 计数筛选项 | `操作 (0)` 与 `分支 (0)` 已禁用，避免无意义空图 | FIXED-PASS |
| 节点选择 | 单选态、关联边与上下文菜单同步；多选时隐藏单节点菜单并显示节点类型 / 状态属性分布、复制名称和清除选择 | FIXED-PASS |
| 属性级 provenance | Ontology 节点按真实属性定义展示源字段、上游来源资源和来源契约；主键 / 显示字段等声明引用与下游 Logic、Workshop、Action payload 中的结构化引用分别标记 declared / derived，逐资源显示引用路径与使用次数；零使用属性保持可见，不伪造消费者 | FIXED-PASS |
| 从图中移除 / `trash` | 单节点菜单、多选面板与 Delete / Backspace 均只改变图成员关系，不删除资源本体；`Ctrl/Cmd+Z`、`Ctrl/Cmd+Y` / `Ctrl/Cmd+Shift+Z` 可撤销和重做 | FIXED-PASS |
| 删除资源 / `trash` | 多选对象类型、Action 类型或两者混合时显示真实资源删除入口；单一预检聚合对象、Action、link type、query pattern、对象记录与阻塞依赖，随提案一并删除的 Action 不再错误阻塞其对象；确认后只创建一个项目级 Foundry Config 删除提案并进入 Ontology 评审，不直接删除资源。提案发布后 Action Registry 以带发布时间的 tombstone 生效，较新的 Action 草稿仍可显式重建资源 | FIXED-PASS |
| 发布应用工作台应用 / `upload` | 后端关系图投影真实 Workshop 草稿、应用和草稿版本；多选 Workshop 节点后，发布对话框明确跳过已是最新发布版本的应用，只调用现有发布 API 写入用户勾选的未发布版本，并逐项保留成功或失败状态 | FIXED-PASS |
| 升级应用工作台函数 / `layout` | Workshop 组件保存函数 ID、固定版本与输入 / 输出接口快照；关系图对比 Logic Registry 最新版本并逐组件标记 compatible、breaking 或 unknown。多选 Workshop 后默认“全部升级或全部取消”，任何破坏性变更都会阻止提交；切换“仅升级兼容函数”后跳过破坏性绑定，只将兼容组件的新版本和接口快照写回各自真实 Workshop 草稿 | FIXED-PASS |
| 更新操作提交条件 / `form` | Action 节点携带真实 Foundry Config 来源草稿身份；多选受治理 Action Type 后可统一设置提交者范围和提交模式，为每个资源创建一个真实 `action_type` 草稿，保留原 payload 并替换旧的 scope / mode guardrail；发布前不改变运行时 | FIXED-PASS |
| 升级函数版本 / `function` | 后端对比 Action executor 当前绑定版本与 Logic Registry 最新发布版本；批量对话框跳过已是最新版本或自动升级项，仅为可升级 Action Type 创建治理草稿，并保留 executor 其他元数据 | FIXED-PASS |
| Logic 函数关系与跨应用入口 | 后端将真实 Logic Registry 函数投影为 AIP 节点，并按 Action executor 绑定绘制 Action -> Logic 关系；AIP Logic、Workshop、Ontology Manager 与 Pipeline Builder 中 `Ctrl/Cmd+I` 直接进入 Workflow Lineage，保留项目与资源焦点，自动选中、居中并展开目标详情；正常桌面 Playwright 验证通过 | FIXED-PASS |
| AIP Logic 批量替换模型 / `exchange` | 后端只为具有可写 Logic 草稿的 AIP 节点投影替换能力，并保留草稿、项目、资源、配置和输入身份；多选后从真实 Model Registry 仅列出已启用 chat 模型，逐函数把匹配的 `use_llm` 模型写回现有 Logic 草稿，其他模型和 block 保持不变；不会创建 Ontology 提案。正常桌面 Playwright 已验证两个草稿同时更新、非目标模型保留 | FIXED-PASS |
| AIP 使用指标 / `timeline-line-chart` | 从真实 Logic run history 聚合模型请求、token、成功、尝试、限流、运行数与 P95；图中新增独立模型节点、用量着色和底部时序分析面板。1537×1156 实测面板高 270px、画布高 808px、无横向溢出；无历史时明确显示空态，不伪造指标 | FIXED-PASS |
| 分支搜索与加图 | 右侧面板可搜索分支上的对象、操作、函数和接口；已从图中隐藏的分支资源可单个或批量恢复。1790×1156 实测面板与搜索框完整可见、无横向溢出 | FIXED-PASS |
| 批量安全角色授权 / `people` | 读取项目范围的活跃用户组；选定对象类型或 Action Type 后授予对应资源角色，提交前要求二次确认并明确授权不可撤回。后端持久化幂等授权、审计记录、对象可见性、Action 定义读取与执行权限均有路由 / 服务测试；平台管理员保留显式 bypass | FIXED-PASS |
| Marketplace 产品包检查 / `shop` | 首页 Marketplace 侧栏读取真实项目级 catalog，默认选择本地 store 并允许切换发布 store；逐产品对照 package content 与当前工作流节点，显示缺失对象 / Action / toolbox / scenario / template / datasource，并按当前项目安装值和默认值检查必填输入。产品包版本、完整 / 待处理状态及汇总计数同时可见；1440×900 Playwright 验证 store 切换、缺失资源、缺失输入和完整包状态 | FIXED-PASS |
| 文本节点 / `new-text-box` | 官方式顶部“文本”入口；双击进入 Markdown 编辑，标题、粗体与列表渲染已验证；支持拖动、右下角缩放、内容溢出滚动、右键着色和 Delete / Backspace 移除；自动布局不改变文本节点坐标；文本节点进入 SVG 导出 | FIXED-PASS |
| 演示帧 / `presentation` | 未保存图显示先保存提示；已保存图可“将当前状态保存为新帧”、默认命名、重命名和删除；帧持久化记录节点位置、文本节点、颜色模式与 viewport；进入演示时隐藏左右侧栏和预览，`,` / `.` 前后切换，Esc 退出并恢复面板 | FIXED-PASS |
| 右上图例命中区 | 1440×900 层级布局下发现静态颜色图例覆盖 Workshop 节点并吞掉点击；容器改为 click-through，仅资源筛选控件保留 pointer events；Workshop 节点与 `I` 预览切换复测通过 | FIXED-PASS |
| 单选操作命中区 | 原单选浮动菜单重复顶部 / 侧栏动作，并会覆盖相邻 Action 节点吞掉点击；按官方 Selection details + 工具栏交互移除该重复浮层，对象节点单选后仍可直接 Ctrl 多选相邻 Action，预览、居中、重置、关系、分支资源和从图中移除入口继续由现有工具栏 / 面板提供 | FIXED-PASS |
| 节点拖拽 | 坐标从 `528,22` 变为 `593.618,65.7451`，重置后恢复 | PASS-RUNTIME |
| 节点双击居中 | 双击 `Windchill WRS/OData` 后选中详情同步为该节点，`onDoubleClick -> centerNode` 路径无异常 | PASS-RUNTIME |
| 告警 / `warning-sign` | 读屏名称包含状态和首条诊断 | PASS-RUNTIME |
| 上游 / 下游 / 资源计数 | 每项具备 title 与 aria-label | PASS-RUNTIME |
| 选中动作菜单 | 文本始终显示；聚焦图不再出现无效“添加关系” | FIXED-PASS |
| 放大 / 缩小 / 适应图 | 发现聚焦图每次渲染都重复 fit、锁死 125%；稳定化可见节点集合后，实测 `125% -> 109% -> 125%` | FIXED-PASS |

## 详情、关系与预览

| 控件 / API | 当前证据 | 状态 |
| --- | --- | --- |
| 侧栏预览按钮 | 收起后按钮改为“显示预览”，底栏保留选中节点与状态 | FIXED-PASS |
| 侧栏整体收起 | `workflow-lineage-scope-toggle` 收起后详情区消失且显示“展开范围”，再次点击恢复 `详情 7` | PASS-RUNTIME |
| 详情折叠标题 | `aria-expanded`、chevron 和内容可见性同步 | FIXED-PASS |
| 添加关系折叠标题 | 运行时图 `添加关系 24` 已完成收起 / 展开往返，展开后目标、类型和标签编辑器恢复 | PASS-RUNTIME |
| 关联折叠标题 | 聚焦图 `关联 1` 的 `aria-expanded`、内容和 chevron 已完成收起 / 展开往返 | PASS-RUNTIME |
| 分支资源 / 来源契约折叠标题 | 聚焦图 `分支上的资源 1`、`来源契约 1` 已逐项完成收起 / 展开往返 | PASS-RUNTIME |
| 右侧分支资源 drawer | 发现 official 样式把整个面板 `display:none`，导致“展开资源”不可见；改为浮动 drawer 后，展开、资源卡、收起和保留展开入口均通过浏览器验证 | FIXED-PASS |
| 桌面入口与紧凑桌面回归 | 主 UX 验收改为 1440×900；1200×800 保留图操作回归；1024×768 仅用于紧凑桌面回归。Files 数据集发现优先选择带 `dataset` 标签的镜像输出，再选择真实表格上传，避免把 PDF 上传误判为数据集 | FIXED-PASS |
| 关系历史折叠 / 内容 | Playwright 正式 UI 创建关系、点击历史、读取历史项、删除并轮询 API 确认无残留 | PASS-RUNTIME |
| PUT 自定义关系 | 运行时图创建临时关系成功，边数 20 -> 21 | FIXED-PASS |
| GET 关系历史 | 返回端点、类型、标签、操作者 Platform Admin 和时间 | PASS-RUNTIME |
| DELETE 自定义关系 | 临时关系删除成功，边数 21 -> 20，无残留 | PASS-RUNTIME |
| 聚焦图关系编辑 | 后端端点校验正确拒绝；UI 已改为只读 | FIXED-PASS |
| 预览 / 关联 Tab | Windchill 输出预览显示 12 / 25 行；关联 Tab 显示 1 条 `APPEND / data_connection_mirror_output / derived` 关系 | PASS-RUNTIME |
| SQL 控制台 | 生成 `SELECT * FROM ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts LIMIT 100`；跳转 SQL Studio 后 URL、资源树和编辑器表 ID 一致，实际运行返回 25 行且无错误 | PASS-RUNTIME |
| 预览资源按钮 | 从 `new resources on branch` 选择右侧资源卡后切换到 `Windchill Part`；预览区 `Windchill Part 草稿` 按钮复用同一选择 / 居中处理器并保持资源计数 1 | PASS-RUNTIME |

## HTTP 与内部服务

| 端点 / 边界 | 当前证据 | 状态 |
| --- | --- | --- |
| `GET /api/workflow-lineage` | 页面加载 25 节点；路由项目访问测试通过 | PASS-RUNTIME |
| `GET /api/workflow-lineage/relationships` | 服务查询与分页测试通过 | PASS-TEST |
| `GET /relationships/:id/history` | 临时关系历史通过正式 UI 获取 | PASS-RUNTIME |
| `PUT /api/workflow-lineage/workflow` | `graph.version=3` 增加 `hiddenNodeIds` 图成员关系并保留文本节点与演示帧；服务端校验节点 ID 数量与内容、Markdown、几何、颜色、帧和 viewport；旧 `version=1/2` 自动迁移为空隐藏列表；graph-only 保存仍保留原工作流名称 | FIXED-PASS |
| `POST /api/foundry-config/drafts/object-types/delete/preflight` | 2–100 个对象类型进入统一服务端影响分析；去重关联 link type / query pattern / action / 阻塞依赖并返回能否创建提案 | FIXED-PASS |
| `POST /api/foundry-config/drafts/object-types/delete` | 一次请求创建一个包含全部 `deletedObjectTypes`、聚合删除影响和项目绑定的 Ontology 草稿；不是逐对象循环创建假批量结果 | FIXED-PASS |
| `POST /api/workshop/drafts/:draftId/publish` | Workflow Lineage 复用 Workshop 已验证发布契约；请求携带真实项目、资源与草稿身份，最新发布版本不发请求，成功后重新读取关系图 | FIXED-PASS |
| `PUT /api/workflow-lineage/relationships` | 正式 UI + PostgreSQL 写入通过 | PASS-RUNTIME |
| `DELETE /relationships/:id` | 正式 UI 删除并清理通过 | PASS-RUNTIME |
| 非法 body / query / limit | route model 专门测试通过 | PASS-TEST |
| 项目 scope / 非成员 / 无 projectId | 路由权限测试通过 | PASS-TEST |
| 401 / 403 真实权限脚本 | checker 已补动态项目 scope、双提交 CSRF、强随机临时身份；隔离服务实测匿名 401、operator 读取/历史、operator 写入 403、admin 写入和清理通过 | PASS-RUNTIME |
| 409 乐观并发 | API checker 在隔离服务上实测 stale update 与 stale delete 均返回 409，并完成有效更新 / 删除 / 历史清理 | PASS-RUNTIME |
| DatasetKernel 投影 / tenant 隔离 | 服务与 materialization 测试通过 | PASS-TEST |
| 关系分页 / 压缩 / keyset | 内存与 PostgreSQL 专门测试通过 | PASS-TEST |
| runtime summary 刷新 | 修复同语句 delete + insert 主键冲突，改为 `ON CONFLICT DO UPDATE` + 空摘要清理；正式 UI 写入通过 | FIXED-PASS |
| 历史本地化 | 服务端按 `locale` 生成叠加关系、评审、分支和快照历史；中文浏览器显示“评审视图已准备 / 分支资源已解析 / 关系快照已生成” | FIXED-PASS |

## 当前验证结果

- 路由与 route model：11/11 通过。
- 服务与 materialization：21/21 通过。
- 内存 / PostgreSQL关系持久化：4/4 通过。
- PostgreSQL workflow lineage 专测：3/3 通过。
- PostgreSQL 批量 upsert：17/17 通过。
- 前端 WorkflowLineageModel 本轮聚焦：11/11 通过；上一轮 WorkflowLineageModel + DatasetPreview 合并回归：34/34 通过。
- Playwright Workflow Lineage：21/21 通过；新增覆盖不可撤回的资源角色授权确认、真实 AIP 请求 / token 用量图表、分支接口资源搜索与恢复，以及 Ontology Manager / Pipeline Builder `Ctrl/Cmd+I` 上下文保留。
- 独立 API checker：通过（含 409、404、历史与清理）；独立 permissions checker：通过（含 401 / 403）。
- API Workflow Lineage service 聚焦测试：23/23 通过，其中覆盖 `graph.version=3` 隐藏成员、文本 / 演示帧持久化、`version=1` 迁移、真实 Workshop 身份与函数接口兼容性、真实 Logic 函数节点与 Action 绑定边、可写 Logic 草稿及模型替换投影、Ontology 属性来源和下游结构化引用，以及 Action Type 来源草稿 / Logic 函数版本投影。
- 本轮删除治理聚焦组合：51/51 通过；覆盖混合对象 / Action 预检、项目级单提案路由、已发布 Action tombstone、较新 Action 草稿重建语义以及原 Workflow Lineage service 23 项回归。
- API 聚焦组合：56/56 通过；覆盖资源角色授权、Foundry Config、Action 路由、governed write、Ontology 路由和 Workflow Lineage service。
- API TypeScript：全量 `npm --prefix apps/api run typecheck` 通过。
- 前端 TypeScript：全量 `npm --prefix apps/foundry-web run typecheck` 通过。
- 前端生产构建：`npm --prefix apps/foundry-web run build` 通过（4603 modules，exit 0）。
- 架构边界检查：本轮最终复跑被并行 `#shared/notepad` 导出缺少 4 个 tsconfig path / 1 个 Vite alias 阻断；本切口 scoped `git diff --check` 通过。上一轮 3253 个 TypeScript 源文件扫描通过。

## 已知验证器问题

1. `tools/quality/check_workflow_lineage_settings.mjs` 与 `tools/quality/check_workflow_lineage_permissions.mjs` 原先缺少 `X-Requested-With`，已修复。
2. `tests/foundry-helpers.ts` 的非法 UTF-8 / 未终止中文字符串已恢复；共享认证失败现在包含 HTTP 状态和服务端原因；并发 bootstrap 返回 409 时会重试正式登录，避免首轮上下文竞态。
3. Playwright 已改为动态发现项目、携带项目 scope 与 CSRF 令牌；数据集发现优先选择文件页真实展示的 `dataset` 镜像资源，再选择表格上传；隔离服务使用显式本地管理员 bypass 与一次性强密码。图用例会等待异步节点出现，避免把画布先挂载误判为空图。
4. 两个独立 API checker 已同步项目 scope、CSRF 和隔离认证，并在 8791 临时内存服务上通过；PostgreSQL 证据由专门持久化测试和正式 UI 链路提供。
5. 1200px 桌面曾出现保存成功提示覆盖“依赖范围”按钮；已将通知下移到工具栏下方，完整图操作用例复跑通过。
6. Workflow Lineage 新增的英 / 中 / 日 / 德模型替换词条已通过本功能词汇清理；当前全量 i18n 检查只被并行 Notepad 的 `notepad.ribbon.group.content` 既有日文词条阻断。
7. Workflow Lineage 生产前端构建通过；API 聚焦组合 56/56、Workflow Lineage Playwright 21/21 通过；API 与前端全量 TypeScript 检查均通过。

## 下一轮入口

当前正常桌面多选矩阵、节点着色、依赖范围、项目级图保存 / 打开 / 分享 / 导出、官方键盘快捷键、撤销 / 重做、资源从图中移除 / 搜索恢复、Marketplace 产品包完整性、对象与 Action 的单一受治理批量删除提案、Workshop 真实版本批量发布与函数兼容升级、Action submission criteria 治理草稿、函数版本升级、AIP Logic 真实草稿批量替换模型、真实 AIP 使用指标、项目级安全角色授权、四类应用上下文入口、分支资源搜索、Markdown 文本节点、演示帧、Code Lineage 多顶点 / 属性 / 会话恢复，以及正常桌面与紧凑桌面入口均已有运行时与自动化证据。图成员隐藏继续保持为画布编辑，绝不冒充资源级修改。
