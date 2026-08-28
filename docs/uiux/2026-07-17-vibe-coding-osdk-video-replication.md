# Vibe Coding Your First OSDK App：逐 10 秒复刻台账

## 目标与证据

- 视频源：`movie/Vibe Coding Your First OSDK App.mp4`
- 逐秒帧：`movie/vibe_coding_first_osdk_app_frames_1s/frame_0000.png` 至 `frame_1335.png`
- 10 秒联系表：`movie/vibe_coding_first_osdk_app_analysis/group_0001.jpg` 至 `group_0134.jpg`
- 分组规则：`group_0001` 对应 `00:00–00:09`，后续每组顺延 10 秒；最后一组不足 10 秒。
- 执行顺序：严格从第一秒向后推进，不因后续功能更显眼而跳组。

## 复刻判定

每组都记录五项：画面事实、UX 结构、现有实现映射、代码影响、验证结果。

- 平台 UI：尽量保持官方的信息层级、布局密度、间距、字体层级、颜色、控件状态和交互路径。
- 平台级能力：如果画面属于独立工作台或全局能力，新增平台应用或平台路由，不塞进不相关页面。
- 样例业务应用：先识别它验证的 OSDK 能力，再决定是新增样例应用还是补充通用平台能力。
- 讲师、片头和宣传转场：作为视觉基准记录，不混入产品界面。
- 无法从静态帧确认的交互：标记为待后续连续帧或实际操作验证，不凭空补全。

## 逐组进度

### 0001 · 00:00–00:09

- 状态：已核对，无产品代码变更。
- 证据：`movie/vibe_coding_first_osdk_app_analysis/group_0001.jpg`；`frame_0000.png` 至 `frame_0009.png`。
- 画面事实：
  - `00:00–00:03` 为讲师中景，左下角姓名条显示 `Gena Coblentz`、`Data Scientist, Foundry Instructor`、`Ontologize`。
  - 姓名条使用细长青绿色竖线作为锚点；主名字号明显大于两行身份信息。
  - `00:04–00:09` 切换为左上角三行课程标题 `Vibe Coding / Your First / OSDK App.`。
  - 标题上方为短青绿色横线，末尾有青绿色圆点；白色粗体文字带轻微阴影，背景仍为讲师实拍画面。
- UX 结构：这是课程身份与主题建立段，不包含平台导航、工作区、表单或可操作控件。
- 现有实现映射：无。它只提供官方视频的品牌节奏与青绿色强调色参考。
- 代码影响：不将讲师姓名条或视频标题覆盖层加入 Foundry 产品 UI。
- 验证：逐秒帧和 10 秒联系表一致，组内没有隐藏的平台界面。

### 0002 · 00:10–00:19

- 状态：已核对，无产品代码变更。
- 证据：`movie/vibe_coding_first_osdk_app_analysis/group_0002.jpg`；`frame_0010.png` 至 `frame_0019.png`。
- 画面事实：讲师中景持续，左上角课程标题、青绿色短横线和句末圆点保持稳定；画面变化仅来自人物动作。
- UX 结构：持续片头讲解，没有产品 UI、交互状态或新的视觉组件。
- 现有实现映射：无。
- 代码影响：无。
- 验证：10 个逐秒画面均未出现平台界面；沿用 0001 的品牌视觉基准，不重复实现视频覆盖层。

### 0003 · 00:20–00:29

- 状态：已核对，无产品代码变更。
- 证据：`movie/vibe_coding_first_osdk_app_analysis/group_0003.jpg`；`frame_0020.png` 至 `frame_0029.png`。
- 画面事实：
  - 前半段延续讲师中景和左上角课程标题。
  - 中段以深蓝、青绿和黄色横向色带完成全屏擦除转场。
  - 后半段进入白底品牌动画：极淡点阵背景、青绿色图形、蓝色圆形、紫色菱形与黄色轨迹线依次组合。
  - 动画内容依次出现人物视频卡片、`Unlock` 标签、`FOUNDRY & AIP` 柱状图和 `LIVE` 状态标签。
- UX 结构：属于课程宣传转场；虽借用了锁、状态标签和图表等产品隐喻，但不是实际软件界面，也没有稳定的布局或可操作控件。
- 现有实现映射：无直接页面映射。可将其作为品牌动效参考，尤其是白底、低对比点阵和青绿/蓝/黄强调色的组合。
- 代码影响：不把宣传动画中的装饰性图表或 `LIVE` 标签复制到平台壳层。
- 验证：逐秒帧确认平台 UI 尚未出现；转场边界已与下一组分离。

### 0004 · 00:30–00:39

- 状态：已核对，无产品代码变更、无本地 UI 点击。
- 证据：`movie/vibe_coding_first_osdk_app_analysis/group_0004.jpg`；`frame_0030.png` 至 `frame_0039.png`。
- 画面事实：白底点阵品牌动画持续，依次出现 `LIVE Instructor led training`、讲师头像网络、Palantir Training 认证牌和客户标识墙。
- UX 结构：这是培训能力宣传动画，不是软件工作区；虚线连接、圆形头像和认证牌均为叙事图形，不代表可点击控件。
- 现有实现映射：无。
- 代码影响：无；不把宣传页元素复制进 Foundry 壳层或开发者控制台。
- 点击验证：本组没有产品 UI，也没有可以在本地页面复现的点击动作。

### 0005 · 00:40–00:49

- 状态：已逐秒核对；这是目标效果预览，不提前实现、不执行本地点击。
- 证据：`movie/vibe_coding_first_osdk_app_analysis/group_0005.jpg`；`frame_0040.png` 至 `frame_0049.png`。
- 画面事实：前半段结束 Ontologize 品牌动画；约 `00:47` 首次出现深色 `COFFEE OPERATING PICTURE / SUPPLY CHAIN MONITOR`，包含库存状态带、逾期/今日到期计数和 14 行交付登记表。
- UX 结构：这是课程开场展示的最终业务效果，不是这一秒创建出来的界面，也不是 Foundry 平台级工作台。
- 代码影响：无。Coffee 页面应在后续真实创建流程推进到对应成果时再实现，不能从开发者控制台示例卡片提前进入。
- 点击验证：本组只有成品画面与指针展示，没有出现创建入口或可确认的导航点击。

### 0006 · 00:50–00:59

- 状态：已逐秒核对；仍为目标效果预览，无产品创建步骤。
- 证据：`frame_0050.png` 至 `frame_0059.png`。
- 画面事实：交付表保持不变；顶部库存带连续横向滚动，指针在表头和 `Chai Concentrate` 行附近移动，没有打开详情或改变状态。
- 代码影响：无。滚动库存带属于最终 Coffee 应用效果，留到真实创建过程完成相应界面时再实现。
- 点击验证：本组没有可确认点击。

### 0007 · 01:00–01:09

- 状态：已逐秒核对，无创建步骤、无本地产品代码变更。
- 逐秒证据：
  - `01:00–01:01`：指针停留在 `Chai Concentrate` 行附近，表格无状态变化。
  - `01:02–01:03`：指针移动到表头右侧空白区域，未点击列头或状态。
  - `01:04–01:08`：指针移至 `EXPECTED DATE` 列并在 `Mar 6, 2026` 附近停留；没有弹层、选中态或详情页。
  - `01:09`：画面保持同一交付表，库存带继续滚动。
- UX 判定：仍是课程开场的最终成果预览，而不是创建过程。
- 代码影响：无；不提前实现 Coffee 页面。
- 现场验证：撤销提前实现后，本地浏览器已恢复为“开发者控制台”，不存在 Coffee 样例入口或页面残留。

### 0008 · 01:10–01:19

- 状态：已逐秒核对，无创建步骤、无本地产品代码变更。
- 逐秒证据：
  - `01:10`：交付表保持原状，指针位于 `EXPECTED DATE` 列。
  - `01:11`：指针移动到第一行日期右侧，无点击反馈。
  - `01:12`：指针下移至 `Almond Milk` 行左中部，无选中态。
  - `01:13–01:14`：指针移至 `RECEIVED QTY` 与 `DUE TODAY` 附近，未打开详情。
  - `01:15–01:17`：指针沿 `OVERDUE / RECEIVED / SCHEDULED` 状态标签向下移动；标签、行和页面均未变化。
  - `01:18–01:19`：指针回到表头 `RECEIVED DATE / EXPECTED QTY` 区域，仍无排序或筛选。
- UX 判定：仍是 Coffee 最终成果演示；青绿色圆环是录屏指针强调，不是产品组件。
- 代码影响：无；不提前实现成果页，不把录屏指针圆环做进产品。

### 0009 · 01:20–01:29

- 状态：已逐秒核对，无创建步骤、无本地产品代码变更。
- 逐秒证据：
  - `01:20–01:21`：青绿色指针强调环位于 `EXPECTED QTY` 表头附近；没有列排序或表头状态变化。
  - `01:22–01:23`：强调环消失，普通指针停在表格上方空白处；页面保持原状。
  - `01:24–01:26`：普通指针停在第一行 `EXPECTED QTY` 单元格附近；没有选中、详情或写回动作。
  - `01:27–01:29`：指针回到 `Mar 6, 2026` 日期附近；库存带继续滚动，交付表内容不变。
- UX 判定：仍是 Coffee 最终成果的连续展示，没有进入 Foundry 或创建流程。
- 代码影响：无。

### 0010 · 01:30–01:39

- 状态：已逐秒核对，无创建步骤、无本地产品代码变更。
- 逐秒证据：
  - `01:30–01:34`：普通指针持续停留在 `Mar 6, 2026` 日期附近；表格与状态不变。
  - `01:35–01:36`：青绿色录屏强调环出现在 `EXPECTED QTY` 列的 `10` 附近；没有按下、编辑或选中反馈。
  - `01:37`：强调环消失，普通指针保持在相同区域。
  - `01:38–01:39`：强调环移动至 `Espresso Beans / Half and Half` 行附近；页面无变化。
- UX 判定：仍为 Coffee 成品连续展示，没有 Foundry 导航或创建流程。
- 代码影响：无。

### 0011 · 01:40–01:49

- 状态：已逐秒核对；`01:48` 首次从 Coffee 成品预览切回 Foundry 首页，但本组尚未出现可确认的 UI 点击，因此无本地产品代码变更。
- 逐秒证据：
  - `01:40–01:44`：青绿色录屏强调环与普通指针交替停留在 `Espresso Beans` 等表格行附近；交付登记表没有选中、展开或写回反馈。
  - `01:45`：普通指针位于表格中部，页面状态不变。
  - `01:46–01:47`：Coffee 成品页继续显示；顶部库存状态带水平滚动，表格内容与状态保持不变。
  - `01:48`：画面直接切换至 Foundry Home，出现 `Welcome back, Gena`、全局搜索框、三栏入门卡片、Recent 文件列表与 Recommended applications；这是视频剪辑切换，不是本组中可见指针点击的结果。
  - `01:49`：仍为同一 Foundry Home，画面上覆盖多块黑色视频遮挡层；遮挡层不属于产品 UI。
- UX 判定：真实创建流程从 Foundry Home 上下文开始出现，但必须等后续单秒帧显示实际指针操作后，才在本地执行对应 UI 点击。
- 代码影响：无；不根据首页静态画面提前推演导航动作。

### 0012 · 01:50–01:59

- 状态：已逐秒核对；Foundry Home 全程保持不变，没有可确认的导航、按钮点击或本地产品代码变更。
- 逐秒证据：
  - `01:50`：完整显示 Foundry Home；普通指针位于欢迎区左侧背景，未落在控件上。
  - `01:51`：同一首页出现大面积黑色视频遮挡层；底层页面结构未改变。
  - `01:52`：遮挡消失，欢迎标题、全局搜索、三栏入门卡片、Recent 列表和推荐应用恢复完整显示。
  - `01:53`：黑色视频遮挡再次出现，未观察到页面跳转。
  - `01:54–01:55`：青绿色录屏强调环位于欢迎卡片左侧的背景空白处；没有控件按下或状态反馈。
  - `01:56`：强调环消失，普通指针仍在相同背景区域，页面不变。
  - `01:57`：黑色视频遮挡再次覆盖部分首页；底层布局未变化。
  - `01:58`：完整首页恢复，普通指针仍位于左侧背景。
  - `01:59`：强调环移动至更靠左的背景空白处；仍未命中侧栏图标或首页控件，页面无变化。
- UX 判定：本组用于介绍 Foundry Home 上下文；录屏强调环与遮挡层均不属于应复刻的产品组件。
- 代码影响：无；没有真实 UI 操作，因此不执行本地点击。

### 0013 · 02:00–02:09

- 状态：已逐秒核对并开始复刻；本组确认 `Data Lineage` 是独立平台级应用，现有 `workflowLineage` 平台路由已对齐为“数据血缘”，并新增官方空图起始工作区。
- 逐秒证据：
  - `02:00`：Foundry Home 上打开深色全局 Quicksearch，显示筛选标签与最近搜索。
  - `02:01–02:02`：在搜索框输入 `data lineage`；结果从 `Data Lineage / Data Lifetime` 收敛为 `Data Lineage` 平台应用。
  - `02:03`：指针落在 `Data Lineage` 结果行，行进入高亮状态并显示 `Open`。
  - `02:04`：点击结果后进入 `LOADING...` 页面。
  - `02:05–02:06`：数据血缘工作台加载完成，中央显示 `YOUR GRAPH IS EMPTY`，提供 `Add resources` 与 `Open graph`；顶部有图工具栏、分支、资源概览，右侧有纵向工具，底部有构建时间线与数据健康入口。
  - `02:07`：画面出现黑色视频遮挡；底层仍为同一空图工作台。
  - `02:08`：点击 `Add resources` 后，右侧展开资源浏览器，包含 `Basic / Advanced`、全局资源搜索与 `Object types` 等分类。
  - `02:09`：进入 `Object types` 分类，搜索框变为 `Search by name` 并获得焦点，下面显示对象类型加载骨架。
- 产品映射：复用现有独立 `workflowLineage` 平台能力，不创建重复底层；将平台名称与搜索别名对齐为“数据血缘 / Data Lineage”，并通过 `workflowLineageMode=data-lineage` 提供视频一致的空图入口。
- 代码影响：新增 `DataLineageStart.tsx/.css`；扩展顶部 Quicksearch 的 Data Lineage 命令与真实导航；离开应用时清理入口模式参数；更新中英文名称、描述与 `data-lineage` 路由别名。

### 0014 · 02:10–02:19

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `02:20` 之后的帧。
- 逐秒证据：
  - `02:10`：对象类型列表完成加载。
  - `02:11–02:12`：搜索框依次输入 `os`、`[osdk]`，面包屑追加 `Search results`，输入过程中显示加载骨架。
  - `02:13`：结果收敛为 `[OSDK] Supplier`、`[OSDK] Delivery Log`、`[OSDK] Ingredient`。
  - `02:14`：点击 Supplier；画布加入第一个节点，资源概览变为 `Object type (1)`。
  - `02:15`：点击 Delivery Log；画布加入第二个节点，资源概览变为 `Object type (2)`。
  - `02:16`：点击 Ingredient；画布加入第三个节点，资源概览变为 `Object type (3)`。
  - `02:17`：资源抽屉自动收起，三个节点保持交叠态，右下角显示 `Loading graph…`。
  - `02:18–02:19`：图自动重排，最终以 Supplier 为选中中心节点，分别连接 Ingredient 与 Delivery Log；两条边均显示关系计数 `1`。
- 代码影响：`DataLineageStart` 新增对象类型加载/搜索、三条教程对象结果、逐项加入、节点选中、资源计数、抽屉自动收起、加载态和三节点关系布局；同时修正原有中文界面的乱码文本。
- 点击验证：在本地页面依次执行“添加资源 → 对象类型 → 输入 `[osdk]` → Supplier → Delivery Log → Ingredient”；即时 DOM 确认抽屉关闭、`对象类型 (3)`、三节点和“正在加载图…”，1.5 秒后确认加载态消失且 Supplier 为选中节点。
- 自动验证：`DataLineageStart.test.tsx` 3/3 通过；`npm --prefix apps/foundry-web run typecheck` 通过。

### 0015 · 02:20–02:29

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `02:30` 之后的帧。
- 逐秒证据：
  - `02:20`：三节点图已完成布局，Supplier 保持选中，指针位于画布空白处。
  - `02:21`：指针移动到 Supplier，图状态不变。
  - `02:22–02:26`：指针移动并停留在 Delivery Log；Delivery Log 临时进入橙色高亮，同时 Supplier 仍保持选中，右下角仍为 `1 node selected`，证明这是悬停预览而非选中切换。
  - `02:27`：指针离开 Delivery Log 后，其临时高亮消失，Supplier 继续保持选中。
  - `02:28`：点击 Ingredient；橙色选中边框持久切换到 Ingredient，Supplier 与 Delivery Log 降低透明度。
  - `02:29`：指针移至画布空白处后，Ingredient 仍保持选中；Ingredient—Supplier 关系线保持橙色，Supplier—Delivery Log 关系线变灰。
- 代码影响：节点新增悬停高亮、点击切换选中、键盘选择和可访问按钮语义；关系线会根据当前选中对象切换活动色与弱化色。
- 点击验证：本地浏览器重建三节点图后，通过真实节点按钮点击 `[OSDK] Ingredient`；点击前节点无 `is-selected`，点击后持久获得 `is-selected`，并确认关系图恰有一条 `is-muted` 连线。
- 自动验证：组件测试覆盖 Delivery Log 悬停不改变 Supplier 选中态、离开恢复、点击 Ingredient 切换选中与关系线弱化；`DataLineageStart.test.tsx` 3/3 通过，TypeScript 类型检查通过。

### 0016 · 02:30–02:39

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `02:40` 之后的帧。
- 逐秒证据：
  - `02:30–02:34`：Ingredient 保持唯一选中节点，Supplier 与 Delivery Log 降低透明度；仅有 Ingredient—Supplier 关系线保持橙色。
  - `02:35`：指针移动到 Delivery Log，节点临时高亮，但 Ingredient 仍保持选中。
  - `02:36`：点击 Delivery Log 后，唯一选中态切换到 Delivery Log；Ingredient 降低透明度，活动关系线切换为 Supplier—Delivery Log。
  - `02:37–02:38`：Delivery Log 继续保持选中，图布局不变。
  - `02:39`：触发 Supplier 左侧关系展开入口；Supplier 上方出现紧凑关系路径预览，内容为 `[OSDK] Supplier`、关系图标和 `[OSDK] Ingredient`，Delivery Log 的选中态不受影响。
- 代码影响：节点底部拆分为左侧关系展开、对象标签选择和右侧关系展开三个交互区；Supplier 左侧入口新增官方风格的紧凑关系路径预览，打开预览不会隐式切换当前选中节点。
- 点击验证：真实浏览器中先点击 Ingredient，再点击 Delivery Log，确认 Delivery Log 获得 `is-selected`、Ingredient 取消选中且恰有一条弱化边；随后点击“展开上游关系 [OSDK] Supplier”，确认预览包含 Supplier 与 Ingredient，并确认 Delivery Log 仍保持选中。
- 自动验证：`DataLineageStart.test.tsx` 3/3 通过，TypeScript 类型检查通过。

### 0017 · 02:40–02:49

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `02:50` 之后的帧。
- 逐秒证据：
  - `02:40`：Supplier 关系路径预览关闭，Delivery Log 仍保持唯一选中，说明关闭预览不会改变图选择状态。
  - `02:41`：点击 Supplier；选中态由 Delivery Log 切换到 Supplier，Ingredient 与 Delivery Log 降低透明度，两条 Supplier 关系线均恢复橙色。
  - `02:42–02:49`：Supplier 持续保持选中；指针在左下角缩放工具和画布空白区域移动，没有新的按钮、弹层或状态变化。
- 代码影响：对象关系图画布支持点击空白区域关闭关系路径预览，同时保留当前节点选择；随后点击对象标签仍按既有逻辑切换唯一选中节点。
- 点击验证：本地开发运行时恢复健康后，浏览器中重建 Delivery Log 选中与 Supplier 关系预览状态；点击图画布后确认预览数量为 0、Delivery Log 仍有 `is-selected`；再点击 Supplier，确认 Supplier 获得 `is-selected`、Delivery Log 取消选中且弱化关系线数量为 0。
- 运行时证据：`npm run runtime:dev:start` 成功，API PID `27248`、Web PID `29440`，基础设施容器健康；`http://127.0.0.1:5174/foundry/` 返回 HTTP 200。
- 自动验证：`DataLineageStart.test.tsx` 3/3 通过，TypeScript 类型检查通过。

### 0018 · 02:50–02:59

- 状态：已逐秒核对并通过真实 UI 点击复演；没有查看 `03:00` 及之后的帧。
- 逐秒证据：
  - `02:50–02:57`：Supplier 持续保持唯一选中，两条关系线均为橙色；Ingredient 与 Delivery Log 保持降低透明度，只有指针在画布空白区域移动，没有新的 UI 状态变化。
  - `02:58`：点击顶部全局搜索入口，打开深色 Quicksearch 浮层；底层仍保留 Supplier 已选中的三节点关系图。
  - `02:59`：在 Quicksearch 输入 `devel`；跳转结果首项为平台应用 `Developer Console`，其下同时出现 Foundry Branching 和相关代码仓库文件。本地遵循既定中文命名，首项显示为“开发者控制台”。
- 代码影响：本组无需新增产品代码；全局 Quicksearch 的输入、搜索结果筛选与“开发者控制台”平台应用命令已由前序实现覆盖。本组没有提前点击搜索结果，也没有提前进入应用创建流程。
- 点击验证：由于浏览器标签会话已失效，先在新标签页通过真实 UI 依次执行“添加资源 → 对象类型 → 输入 `[osdk]` → Supplier → Delivery Log → Ingredient → 点击 Supplier”，恢复视频底层状态；随后点击顶部全局搜索框并输入 `devel`。DOM 确认浮层标题为“打开功能”、输入值为 `devel`、首个跳转结果为“开发者控制台 OSDK 应用、OAuth 客户端、托管与权限”，底层仍显示三节点图且“已选择 1 个节点”。
- 验证边界：停在 `02:59` 的搜索结果界面；未点击“开发者控制台”，下一组从 `03:00` 继续逐秒确认真实动作。

### 0019 · 03:00–03:09

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `03:10` 及之后的帧。
- 逐秒证据：
  - `03:00`：搜索词由 `devel` 继续输入为 `develp`，结果收敛为 Developer Console 与 Foundry Branching 两个应用。
  - `03:01`：搜索词继续输入到 `developer c`，Developer Console 保持首项并出现相关代码仓库结果。
  - `03:02`：搜索词完成为 `developer console`，结果只保留平台应用与两个相关仓库文件。
  - `03:03–03:04`：指针悬停 Developer Console，结果行高亮、右侧出现 `Open`，浏览器状态栏显示 `/workspace/developer-console`。
  - `03:05`：点击首项后 Quicksearch 关闭，底层 Supplier 图谱短暂重新显露，导航尚未完成。
  - `03:06–03:07`：进入独立 Developer Console 总览；出现顶部环境条、深色左侧平台轨、应用标题栏、欢迎区、文档入口、两个入门卡片、右上角 `New application`，应用表格处于骨架加载态。
  - `03:08–03:09`：表格加载完成，显示 `sample coffee app` 与 `TEst Task Master`；筛选计数为 Recents (2)、Favorites (0)、All (2)，OAuth clients 为 Recents (0)、All (2)，随后页面保持不变。
- 平台级判断：Developer Console 是独立平台应用，但本地平台壳遵循现有 Foundry Platform 设计语言：全局导航位于顶部 `ProductTopBar`，不复制视频里的蓝色环境条和深色左侧工具轨，也不在品牌区或内容区重复显示 Developer Console 图标与标题。当前应用由顶部应用标签表达；组织菜单和绿色“新建应用”属于页面级操作，进入平台顶部操作区。
- 代码影响：`DeveloperConsole.tsx/.css` 新增 650ms 应用列表骨架态、两条视频示例应用、协作者计数及两个 OAuth 客户端；`developer-console-shell-mode` 保留通用 ProductTopBar，让平台级内容占满其下方空间；顶部栏将上下文身份与上下文操作解耦，通过 `ProductContextActions` 保留组织菜单和“新建应用”，同时移除项目文件夹、重复应用命名、页面内部环境条、左侧导航、标题栏和导航回调。
- 点击验证：在本地页面通过真实 UI 重新执行“添加三种 OSDK 对象 → 选择 Supplier → 打开全局搜索 → 输入 `developer console` → 点击开发者控制台”。URL 进入 `section=developerConsole`；实时 DOM 确认平台原生顶部导航、欢迎区、“新建应用”、最近（2）/全部（2）、两条应用和 OAuth 全部（2）。视频内容区的信息层级保留，但壳层按本地产品规则收敛。
- 自动验证：`DeveloperConsole.test.ts` 3/3 通过；TypeScript 类型检查通过；生产构建成功，3970 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击“新建应用”，也没有实现或检查 `03:10` 后的向导画面。

### 0020 · 03:10–03:19

- 状态：已逐秒核对；本组没有点击、页面切换或产品代码变更，也没有查看 `03:20` 及之后的帧。
- 逐秒证据：
  - `03:10`：开发者控制台保持上一组加载完成后的总览，指针停在入门区空白位置。
  - `03:11–03:13`：指针移动到应用表格的“最后编辑者”列附近；没有行高亮、选中态、弹层或排序变化。
  - `03:14–03:18`：指针停留在应用表格中部，总览、应用列表、筛选计数与 OAuth clients 区域均保持不变。
  - `03:19`：指针移动到右上角 `New application` 并处于悬停位置；按钮仍保持原样，向导尚未打开。
- UX 判定：录屏指针的青绿色圆环不属于产品组件；本组只展示讲解时的指针移动。不能因为最后一秒指针落到按钮上就提前触发点击。
- 现有实现映射：本地独立“开发者控制台”总览已经包含对应的“新建应用”真实按钮、两条应用和 OAuth 计数，本组无需补充代码。
- 验证：上一组的实时 DOM 和截图已确认相同总览及“新建应用”按钮存在；本组浏览器控制标签在继续执行时已经过期，没有为了复刻纯指针位置重新导航。类型检查、3/3 组件测试与生产构建结果沿用上一组，期间代码未变化。
- 验证边界：严格停在按钮悬停状态，未点击“新建应用”；下一组从 `03:20` 判断真实点击和向导切换时点。

### 0021 · 03:20–03:29

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `03:30` 及之后的帧。
- 逐秒证据：
  - `03:20`：点击 `New application` 后进入四步创建向导的 `Basic information`。视频中保留蓝色环境条和左侧平台轨；本地按既有平台设计语言改为顶部 ProductTopBar。应用标题栏变为 `Developer Console / Home / Create new application`，右侧出现 `Exit`。向导内部步骤栏依次为 Basic information、Application type、Permissions、Review。
  - `03:20` 首屏中央为 `Application details` 卡片，包含名称、可选描述、可选 Logo、自定义图标、图片拖放上传、Location、Organization；底部 `Continue` 因名称为空而禁用。
  - `03:21`：名称框获得焦点，浏览器自动填充建议显示 `TEst Task Master` 与 `sample coffee app`；Location 从骨架加载为 `Apps` 与 `Browse`，底部短暂出现加载指示。
  - `03:22–03:25`：Organization 加载为 `Ontologize Public`，名称仍空，自动填充建议保持展开，Continue 禁用。
  - `03:26`：名称开始输入为 `Coffe`；自动填充建议关闭，基本信息步骤显示绿色完成勾，Application type 变为可用，Continue 启用。
  - `03:27`：名称补全为 `Coffee`。
  - `03:28–03:29`：名称继续输入到 `Coffee Ope`，并在本组末尾进入 `Coffee Operati…` 的中间状态；尚未点击 Continue。
- UX 判定：名称输入框下面的两个历史名称属于浏览器自动填充 UI，不是 Developer Console 产品组件；本地保留标准 `autocomplete` 语义，但不硬编码浏览器建议面板。
- 代码影响：开发者控制台创建向导嵌入本地平台原生顶部导航壳，不保留视频的环境条和左侧平台导航；向导自身保留步骤栏，并新增应用面包屑与退出按钮、Logo 预览、自定义图标、虚线拖放上传、Location/Browse 组合控件、Ontologize Public 组织标识；步骤根据名称有效性展示完成勾和下一步可用状态，底部 Continue 按必填项启用。
- 点击验证：在新的本地浏览器会话进入 `section=developerConsole`，真实点击“新建应用”，DOM 确认四步导航、应用详情全部字段与禁用的“继续”；随后依次输入 `Coffe`、`Coffee`、`Coffee Ope`、`Coffee Operati`，确认基本信息步骤变为完成、应用类型变为可用、继续按钮启用且仍停留在第一步。实时截图与 `03:29` 的信息架构和布局一致。
- 自动验证：`DeveloperConsole.test.ts` 3/3 通过；TypeScript 类型检查通过；生产构建成功，仅保留既有大 chunk 警告。
- 验证边界：没有点击 Continue，没有进入 Application type；下一组从当前名称输入状态继续。

### 0022 · 03:30–03:39

- 状态：已逐秒核对、实现并通过真实 UI 复演；没有查看 `03:40` 及之后的帧。
- 逐秒证据：
  - `03:30–03:32`：应用名称从上一组的中间状态继续输入，依次完成为 `Coffee Operating`、`Coffee Operating Pictur`、`Coffee Operating Picture`；基本信息步骤保持完成，Continue 保持启用。
  - `03:33`：指针从名称输入框移到空的描述输入框，没有输入描述。
  - `03:34–03:36`：指针悬停 Logo 预览，预览右上角出现圆形移除按钮；没有确认点击，Logo 保持不变。
  - `03:37`：指针移动到 `Customize icon`，按钮仅进入悬停态，没有打开弹层。
  - `03:38–03:39`：指针返回 Logo 预览，移除按钮再次出现；没有点击 Continue，也没有进入下一步。
- 本地设计语言约束：视频里的左侧平台轨和环境条继续不复制；Developer Console 使用平台原生顶部菜单栏。组织与“新建应用”位于顶部操作区，内容区不重复显示应用图标和标题；顶部也不继承项目文件夹或重复的 Developer Console 上下文命名。
- 代码影响：基本信息 Logo 预览新增悬停显示的圆形移除控件，并允许“自定义图标”恢复预览；`ProductContextActions` 承载组织和新建应用操作；Developer Console 的顶部上下文从项目上下文中隔离。
- 点击验证：本地总览确认品牌区之后直接进入主页、文件和应用导航，项目文件夹、项目箭头与重复上下文标题均不存在；顶部“新建应用”可正常打开向导。输入 `Coffee Operating Picture` 后 Continue 启用；Logo 预览存在，真实指针悬停后移除控件可见，内部平台左栏数量为 0。
- 自动验证：`DeveloperConsole.test.ts` 与 `ProductTopBar.test.tsx` 共 8/8 通过；TypeScript 类型检查通过。
- 验证边界：没有点击 Logo 移除按钮、Customize icon 或 Continue；下一组从 `03:40` 继续。

### 0023 · 03:40–03:49

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `03:50` 及之后的帧。
- 逐秒证据：
  - `03:40`：点击 `Customize icon` 后，Logo 下方打开图标面板；面板顶部为 `Search for an icon...`，中部为可滚动图标网格，底部保留十个颜色色块和 `Use a custom color`。
  - `03:41–03:43`：指针在图标网格内向下滚动，右侧滚动条连续下移；`03:42` 悬停图标时出现 `git-rebase` 提示，但没有确认选择任何图标或颜色。
  - `03:44`：图标面板关闭，指针回到 Logo 预览，右上角圆形移除按钮重新出现；Logo 本身没有变化。
  - `03:45–03:46`：指针短暂停留 Logo 移除区后移向空白处，没有点击移除、上传或 Continue。
  - `03:47–03:48`：指针移到 Location 的 `Browse`，末尾触发位置浏览器展开。
  - `03:49`：Location 下方出现内嵌位置浏览器；搜索框自动聚焦，右端有筛选按钮，`Show hidden` 已勾选，项目列表处于三行骨架加载态，底部出现 `Create new project`。
- UX 判定：图标选择器是 Logo 字段的局部浮层，位置浏览器是 Basic information 卡片内的纵向展开区；二者都不是新页面。继续遵循本地平台规则，不复制视频的环境条和左侧平台轨，四步流程仍位于顶部步骤导航。
- 代码影响：恢复四步 `Basic information / Application type / Permissions / Review` 向导基础；Basic information 增加 Blueprint 图标选择浮层、可搜索且可滚动的图标网格、颜色色块、Logo 悬停移除控件，以及 Location/Browse 内嵌项目浏览器、自动聚焦搜索、隐藏项开关、加载骨架和真实项目结果。打开位置浏览器会关闭图标浮层；后端应用创建请求与项目边界协议保持不变。
- 点击验证：在本地真实页面进入开发者控制台并点击“新建应用”，输入 `Coffee Operating Picture` 后确认“应用类型”和“继续”启用；点击“自定义图标”确认面板展开、图标网格 `scrollHeight > clientHeight`；随后点击“浏览”确认图标面板关闭、位置搜索自动聚焦并出现 3 行骨架，1.2 秒后骨架消失且加载出 3 个真实项目，Continue 仍可用。
- 自动验证：`DeveloperConsole.test.ts` 与 `ProductTopBar.test.tsx` 共 12/12 通过；TypeScript 类型检查通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击 Logo 移除、任一图标或颜色、项目结果、`Create new project` 或 Continue；下一组只查看 `frame_0230.png` 至 `frame_0239.png`，从已展开的位置浏览器继续。

### 0024 · 03:50–03:59

- 状态：已逐秒核对、实现并通过真实 UI 点击复演；没有查看 `04:00` 及之后的帧。
- 逐秒证据：
  - `03:50`：Location 浏览器已加载到一个项目内部，面包屑显示 `All / All projects / [Gena] AIP Study Buddy / Apps / ...`，列表展示该位置下的文件夹、应用和代码仓库。
  - `03:51`：点击面包屑 `All projects` 返回项目层级，项目列表重新进入三行骨架加载状态。
  - `03:52`：全部项目加载完成；每行显示项目名称、路径和右侧进入箭头。
  - `03:53`：搜索框输入 `coffee`，下方出现 `Search: Everywhere / All projects` 搜索范围，结果区短暂显示骨架。
  - `03:54–03:55`：结果收敛为 `[Gena] Coffee Operating Picture`，悬停行右侧显示 `Open` 和箭头，随后点击打开。
  - `03:56`：Location 主路径切换为 `[Gena] Coffee Operating Picture`；面包屑进入该项目根目录。`z-Archive` 是可进入文件夹，三个表资源和 `sample coffee app` 以禁用态显示，提示只能保存到文件夹。
  - `03:57–03:58`：项目根目录状态保持不变，`Show hidden` 继续勾选，底部 `Create new project` 和向导 `Continue` 保持可用。
  - `03:59`：指针落到 `Continue` 并触发点击；本帧仍停留在 Basic information，下一步画面留给下一组确认。
- UX 判定：位置选择不是普通下拉框，而是支持层级面包屑、全项目搜索、异步加载、项目进入和资源可选性表达的内嵌浏览器。选择项目后不关闭浏览器，而是进入项目根目录；只有文件夹可作为继续保存的候选，数据表和现有应用只读展示。
- 代码影响：扩展 `DeveloperConsole.tsx/.css` 的 Blueprint Location 浏览器，新增“全部项目 / 当前项目”两级状态、可点击面包屑、搜索范围标签、带路径与 `Open` 的项目结果、项目根目录子项和禁用资源态；选择项目仍写入真实 `projectId`，应用创建 API 与后端治理边界不变。补充中英文位置浏览器文案。
- 点击验证：本地数据库当前没有名称含 `coffee` 的项目，因此未伪造目录数据；在真实页面输入 `Coffee Operating Picture` 后，依次点击“浏览”→“全部项目”→搜索真实项目 `66`→打开结果→等待项目根目录加载→点击“继续”。实时 DOM 确认搜索范围、`Open` 结果、项目面包屑、一个可进入文件夹、四个禁用资源均存在，并成功进入“应用类型”；随后返回“基本信息”，保留浏览器展开、真实项目已选和根目录已加载的交接状态。
- 自动验证：`DeveloperConsole.test.ts` 7/7 通过；Foundry Web TypeScript 类型检查通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有创建新项目、没有创建应用、没有查看 `frame_0240.png` 及之后的帧；下一组从 `Continue` 点击后的实际状态继续确认。

### 0025 · 04:00–04:09

- 状态：已逐秒核对、实现并通过真实 UI 交互复演；没有查看 `04:10` 及之后的帧。
- 逐秒证据：
  - `04:00`：上一组的 `Continue` 点击完成，向导进入第二步 `Application type`；Basic information 显示完成勾，Application type 成为当前步骤，Permissions 与 Review 仍禁用。
  - `04:00–04:09`：中央卡片始终保持同一初始状态。说明文字为 `What are you building? The way your code connects to Foundry affects the type of OAuth client created. (Select all that apply)`。
  - 两个纵向大卡片分别为 `Client-facing application` 与 `Backend service`，并各自说明直连 Web/桌面/移动端与经应用服务器、守护进程或后台进程连接 Foundry 的差异。
  - 指针先在客户端卡片上停留，再移动到后端服务卡片，最后回到客户端卡片；没有出现选择高亮、勾选、步骤完成或页面切换。
  - 底部 `Back` 全程可用，`Continue` 全程禁用，证明类型步骤进入时没有默认值，必须显式选择至少一种连接方式。
- UX 判定：应用类型不是预选单选框，而是可“选择所有适用项”的大面积卡片选择器；初始空选是流程约束，而不只是视觉状态。类型选择属于 OAuth 客户端建模输入，选择前不能继续。
- 代码影响：将原先默认选中 `client` 的 RadioGroup 改为两个 Blueprint Checkbox 卡片；新增独立的多选状态、空选时禁用 `Continue`、选中后步骤完成状态和中英文连接方式说明。当前后端创建协议仍使用既有单一 `applicationType` 字段：仅选后端时提交 `backend_service`，包含客户端时以 `client` 作为当前兼容主类型；没有在本组证据不足时扩展数据库协议。
- 点击验证：在真实本地页面进入“新建应用”，填写名称后进入第二步。实时 DOM 确认两个 checkbox 均未选、Permissions/Review 与 Continue 均禁用；依次选择客户端和后端服务后，两项可同时保持选中且 Continue 启用；再次取消两项后恢复空选和 Continue 禁用，并将页面保留在视频本组末尾状态。
- 自动验证：`DeveloperConsole.test.ts` 7/7 通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。全量 Foundry Web 类型检查中的本组 `DeveloperConsole` 诊断已清零，但命令仍被工作区内无关的 Agent Studio 测试夹具缺少 `agentSpeechModel/speechModel` 字段及德语 runtime-diagnostics 重复键错误阻断，本组未越界修改这些并行文件。
- 验证边界：没有在最终交接状态保留任何应用类型选择、没有进入 Permissions、没有创建应用，也没有查看 `frame_0250.png` 及之后的帧。

### 0026 · 04:10–04:19

- 状态：已完成本组逐秒复核与实现；未查看 `04:20` 及之后画面。
- `04:10–04:11`（`frame_0250.png`–`frame_0251.png`）：Application type 保持初始空选，两张类型卡都未选中，Continue 禁用；指针停在 Client-facing application 区域。
- `04:12`（`frame_0252.png`）：点击 Client-facing application 后，卡片出现蓝色选中边框、蓝色标题和右侧勾选；下方出现 Public client / 无需处理 client secret 的说明。Basic information、Application type、Permissions 三步均显示完成勾选，Continue 启用。
- `04:13`（`frame_0253.png`）：保持上述选中与可继续状态，指针移出卡片。
- `04:14`（`frame_0254.png`）：点击 Continue。
- `04:15–04:19`（`frame_0255.png`–`frame_0259.png`）：进入 Permissions。Data permissions 中 User permissions 已选，Application permissions 灰置不可用，并解释 Public client 只能采用用户权限与 Authorization Code Grant；“What does this mean?” 保持折叠。Authorization code grant 显示 Enabled，提供 Redirect URLs、Add another、本地 `http://localhost:8080/auth/callback` 建议及 Autofill；指针仅在 User permissions 附近移动，界面不再变化。
- UX 决策：客户端应用选择不只改变视觉状态，而是配置真实 Public client 语义：固定为 `user_delegated` 授权，开启授权码许可，并把 Redirect URL 纳入创建请求的授权配置；视频未操作的帮助与回调地址控件仍做成可用交互。
- 代码落点：`DeveloperConsole.tsx` 增加类型选中勾选和 Public client 提示，按视频重建 Data permissions / Authorization code grant 两张权限卡，支持帮助展开、回调地址增删与一键填充，并将 `redirectUris` 通过现有后端契约持久化；`DeveloperConsole.css` 补齐卡片、选中态、禁用态、授权与建议区布局；中英文词条同步补齐，并将权限名称统一为 User permissions / 用户权限。
- 稳定性补充：真实浏览器回放发现“页面刚载入就点新建应用”时项目异步数据尚未到达会令 Location 为空、Continue 永久禁用；向导现会在项目数据到达后补齐默认项目，同时保留用户已选位置。
- 点击验证：真实本地页面确认 Basic information 名称填写后可继续；Application type 初始 Client 未选且 Continue 禁用，选择后 checkbox 进入 checked、Public client 提示唯一出现、Permissions 步骤带 `is-complete`、Continue 启用。进入 Permissions 后确认 Data permissions、唯一 User permissions 卡、禁用的 Application permissions、Public client 约束、Authorization code grant、Enabled、Add another 与 Autofill 均存在；帮助文案可展开再折叠，本地回调可自动填入并移除。最终恢复到视频末尾的 Permissions 初始状态。
- 自动验证：`DeveloperConsole.test.ts` 7/7 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有在最终状态保留 Redirect URL，没有展开帮助，没有进入 Review 或创建应用，也没有查看 `frame_0260.png` 及之后帧。

### 0027 · 04:20–04:29

- 状态：已完成本组逐秒复核与实现；未查看 `04:30` 及之后画面。
- `04:20–04:22`（`frame_0260.png`–`frame_0262.png`）：Permissions 页面保持不变，指针停留并点击 User permissions 区域，选择、禁用与授权码配置均无变化。
- `04:23`（`frame_0263.png`）：返回 Application type；Client-facing application 仍保持蓝色选中、右侧勾选和 Public client 说明，Basic information、Application type、Permissions 的完成状态也保留。
- `04:24`（`frame_0264.png`）：在状态保留的 Application type 页面点击 Continue。
- `04:25`（`frame_0265.png`）：重新进入 Permissions，User permissions 仍选中、Application permissions 仍禁用。
- `04:26`（`frame_0266.png`）：悬停禁用的 Application permissions，出现原因提示：Public client 无法使用 service user。
- `04:27`（`frame_0267.png`）：指针移开，提示消失，页面状态不变。
- `04:28–04:29`（`frame_0268.png`–`frame_0269.png`）：指针重新移到 User permissions 区域，无进一步点击或状态变化。
- UX 决策：向导步骤往返不重置已完成配置；禁用选项必须解释“为什么不可用”，而不是只灰置。原因提示使用 Blueprint Tooltip，并同时支持鼠标悬停、键盘焦点与触摸点击；它是瞬时说明，离开 Permissions 后会清理，不会在再次进入时自动残留。
- 代码落点：`DeveloperConsole.tsx` 为 Application permissions 增加可聚焦的 Tooltip 目标、Public client 禁用原因与瞬时开关状态，并在离开权限步骤时复位；`DeveloperConsole.css` 让 Tooltip 目标完整覆盖禁用卡片、保留 `not-allowed` 光标并把指针事件交给提示层；中英文新增对应禁用原因词条。
- 点击验证：真实本地页面完成 Permissions → Application type → Permissions 往返，确认 Client checkbox、Public client 提示和 Continue 可用状态全部保留；Application permissions 保持 disabled，提示目标唯一，原因文案可打开；再次往返后提示计数恢复为 0，最终停留在无提示的 Permissions 页面。
- 自动验证：`DeveloperConsole.test.ts` 7/7 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有更改应用类型选择，没有展开帮助、添加 Redirect URL、进入 Review 或创建应用，也没有查看 `frame_0270.png` 及之后帧。

### 0028 · 04:30–04:39

- 状态：已完成本组逐秒复核与实现；未查看 `04:40` 及之后画面。
- `04:30`（`frame_0270.png`）：Permissions 保持上一组末尾状态，指针从 User permissions 移到 “What does this mean?” 附近，未展开说明。
- `04:31–04:34`（`frame_0271.png`–`frame_0274.png`）：指针向 Authorization code grant 的 Redirect URLs / Suggestion 区移动，空状态帮助、本地回调建议和 Autofill 按钮均保持可见。
- `04:35–04:37`（`frame_0275.png`–`frame_0277.png`）：指针悬停并点击 Autofill for me；点击前界面不变。
- `04:38–04:39`（`frame_0278.png`–`frame_0279.png`）：Redirect URLs 出现值为 `http://localhost:8080/auth/callback` 的可编辑输入框和移除按钮；Add another 保留，原先的“需要有效 URL”帮助与 Suggestion / Autofill 空状态全部收起。
- UX 决策：本地回调建议属于“尚未配置有效 Redirect URL”时的空状态引导，不应在已经配置后继续占据空间；空输入或非法 URL 仍保留引导，有效的 HTTP/HTTPS 回调才视为完成。删除最后一个有效回调后引导会恢复，便于纠错与重复操作。
- 代码落点：`DeveloperConsole.tsx` 新增 `hasValidRedirectUri` 判定，并以真实 `draft.redirectUris` 决定是否渲染帮助与 Suggestion 卡；Autofill 继续写入现有 OAuth 授权配置，输入可编辑、可删除。`DeveloperConsole.test.ts` 增加空值、非法值、本地 HTTP 与生产 HTTPS 回调的判定覆盖。
- 点击验证：真实本地页面确认空状态帮助和 Autofill 各唯一出现；点击 Autofill 后输入框唯一出现、值为 `http://localhost:8080/auth/callback`，帮助和 Autofill 计数均变为 0，Add another 仍存在。移除回调后输入消失、引导恢复；再次 Autofill 后恢复视频末尾的已填写状态。
- 自动验证：`DeveloperConsole.test.ts` 8/8 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4016 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：最终保留本地 Redirect URL，没有展开帮助、点击 Continue、进入 Review 或创建应用，也没有查看 `frame_0280.png` 及之后帧。

### 0029 · 04:40–04:49

- 状态：已完成本组逐秒复核、实现并通过真实 UI 交互复演；未查看 `04:50` 及之后画面。
- `04:40–04:44`（`frame_0280.png`–`frame_0284.png`）：Permissions 页面保持已配置状态；`http://localhost:8080/auth/callback` 继续显示在 Redirect URLs 输入框中，空状态帮助与 Autofill 建议保持收起，Add another 和底部 Continue 可用。
- `04:45`（`frame_0285.png`）：点击底部 Continue。
- `04:46–04:47`（`frame_0286.png`–`frame_0287.png`）：进入 Review；前三步显示完成，Review 成为当前步骤。页面顶部说明哪些设置创建后仍可编辑，并用 Cannot be changed later 标记不可变项。Application summary 包含 Details、应用图标/名称/位置/描述、Authorization consent screen preview 和 Organization；每个可回改分组提供 Edit。
- `04:48–04:49`（`frame_0288.png`–`frame_0289.png`）：向下滚动到 Permissions summary；Client type 显示 Public client 及不可变标记，Authorization grant types 显示 Authorization code grant / Enabled 和用户权限说明，组织访问说明位于摘要底部；Back 与 Create application 固定在底部。视频本组没有点击创建。
- UX 决策：Review 不是简单的字段列表，而是创建前的风险与授权确认页。它应同时预演最终用户看到的 OAuth 同意界面、明确组织边界和不可变配置，并让 Details、Organization、Client type、Authorization grant types 的 Edit 回到真实向导步骤。进入 Review 时应从顶部开始，滚动到底仍保留 Back / Create application 操作条。
- 代码落点：重建 `DeveloperConsole.tsx` 的 Review 为 Blueprint Card 摘要结构，绑定当前草稿图标、名称、项目、描述、组织、公共客户端与授权码许可；四组 Edit 分别返回 Basic information、Application type 或 Permissions；Review 底部操作调整为左侧 Back、右侧 Create application，创建仍复用现有真实 API。`DeveloperConsole.css` 增加同意页预览、摘要卡片、不可变标记、权限分组和滚动布局；中英文词条同步补齐。步骤内容以 `step` 为 key，避免 Review 继承 Permissions 的滚动位置。
- 点击验证：在真实本地页面从“新建应用”依次填写 Coffee Operating Picture、选择面向客户端的应用、Autofill 本地回调，再通过底部 Continue 进入 Review。实时 DOM 确认 Review 标题、Application summary、4 个 Edit、Organization、Permissions summary、Public client、Authorization code grant、Enabled、Back 与 Create application 全部存在；顶部标题进入时可见，滚动到底后 Create application 仍可见且未点击，草稿中的回调地址保持为 `http://localhost:8080/auth/callback`。
- 自动验证：`DeveloperConsole.test.ts` 8/8 通过；本组实现后的首轮全量 `npm run foundry:typecheck` 通过。最终复跑时工作区并行文件出现两处与本组无关的既存阻断：`agent-studio/hooks/useAgentRunActions.ts:110` 将 `undefined` 赋给非 undefined 返回类型，`ja-JP.ts:26` 缺少 `agentStudio.voiceInputPrompt`；未越界修改。生产构建成功，4017 个模块完成转换，仅保留既有大 chunk 警告；`git diff --check` 通过。
- 验证边界：没有点击 Create application、没有产生新应用、没有查看 `frame_0290.png` 及之后帧；最终浏览器保持在 Review 底部，作为下一组交接状态。

### 0030 · 04:50–04:59

- 状态：已完成本组逐秒复核、实现并通过真实 UI 创建与交互复演；未查看 `05:00` 及之后画面。
- `04:50–04:51`（`frame_0290.png`–`frame_0291.png`）：Review 底部的 Create application 已被点击，按钮进入提交中 spinner / loading 状态，Back 暂时不可继续驱动流程。
- `04:52`（`frame_0292.png`）：创建完成后直接进入新应用 Overview。页面显示应用身份、`Continue setting up your application / Add an Ontology SDK` 引导，以及 Application scope、Client type、Application RID、Client ID 等元数据。
- `04:53–04:56`（`frame_0293.png`–`frame_0296.png`）：指针从 Overview 主区移动到应用内的 `Ontology SDK` 导航，期间页面内容不变。
- `04:57`（`frame_0297.png`）：点击 `Ontology SDK`，进入 SDK 初始页。
- `04:58–04:59`（`frame_0298.png`–`frame_0299.png`）：页面保持 `Add an Ontology SDK (optional)` 空状态，解释 SDK 用途，并提供 `Get started by selecting an Ontology / Select…`；本组没有点击 Select。
- UX 决策：保留我们既有的“无左侧栏”设计语言，把视频中的应用内导航收敛为标题下方的顶部横向菜单；Overview、Ontology SDK、SDK 版本、授权客户端、运行与治理、设置均在同一横向层级。创建后的引导不是静态装饰：Overview 的 `Add an Ontology SDK` 和顶部 `Ontology SDK` 都进入同一真实资源选择流程，但在没有资源时先呈现视频一致的空状态。
- 真实能力落点：创建 client-facing / user-delegated 应用时，先调用现有应用创建 API，再调用现有授权客户端 API 创建 Public client；Overview 从真实 operations 数据读取客户端类型与 Client ID，并基于已持久化的 project/application ID 生成稳定 Application RID。新应用因此不再只是 UI 草稿，而是数据库中的应用记录与 OAuth 公共客户端记录。
- 代码落点：`DeveloperConsole.tsx` 增加创建后 Public client、Overview 设置引导与元数据、Ontology SDK 空状态和顶部页签入口；`DeveloperConsole.css` 补齐概览元数据、空状态插画和横向导航布局；中英文词条及 RID 单测同步补齐。真实回放还发现向导状态变化时顶部 Exit 动作节点未稳定 memoize，会反复刷新产品栏并最终重置向导；现已把 context action 节点稳定化，Autofill、Continue 与创建链路可连续完成。
- 点击验证：在真实本地页面依次完成 `Coffee Operating Picture` → Client-facing application → Autofill → Review → Create application。创建后 DOM 显示真实 `ri.developer-applications...` RID 和 `foundry-client...` Client ID、`范围受控`、`公共客户端`；顶部 `Ontology SDK` 唯一可点击且无左侧栏，点击后显示 `添加 Ontology SDK（可选）`、`选择一个本体以开始使用` 与唯一 `选择…` 按钮。
- 自动验证：`DeveloperConsole.test.ts` 9/9 通过；生产构建成功，4019 个模块完成转换，仅保留既有大 chunk 警告。全量 `npm run foundry:typecheck` 当前被并行的 Agent Studio 语音改动阻断：`AgentStudioEditor.tsx` 引用的 `agentStudio.voiceModeSpeaking/Processing/Listening` 尚未完整进入 `MessageKey`；本组 Developer Console 构建与专项测试均无诊断，未越界修改该并行模块。
- 验证边界：本组已真实创建应用与 Public client；最终交接停在 Ontology SDK 空状态，Select 尚未点击；没有查看 `frame_0300.png` 及之后画面。

### 0031 · 05:00–05:09

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `05:10` 及之后画面。
- `05:00`（`frame_0300.png`）：Ontology SDK 空状态保持不变，`Select…` 尚未点击。
- `05:01`（`frame_0301.png`）：指针移动到视频左侧应用内导航的 `Platform SDK`，仅出现悬停意图。
- `05:02–05:04`（`frame_0302.png`–`frame_0304.png`）：点击进入 `Platform SDK`。页面显示 `Platform SDK / Scoped`，顶部说明卡为 `Platform SDK resources`；`Project access` 提供 `Add project` 并显示 `No projects added`；下方 `Client-allowed operations` 按 API 分组列出客户端可调用操作与开关。
- `05:05–05:06`（`frame_0305.png`–`frame_0306.png`）：指针移动、悬停并点击 `Start developing`。
- `05:07–05:09`（`frame_0307.png`–`frame_0309.png`）：主内容区切换为 spinner 与 `Loading documentation…`，本组结束前尚未加载出后续文档页面。
- UX 决策：继续遵守既定的“无左侧栏”设计语言，把 `Platform SDK` 与 `开始开发` 放入应用标题下方的顶部横向菜单；Ontology SDK 资源与 Platform SDK 操作是两套独立配置，不把平台操作混入本体选择器，也不让平台操作数量污染 Ontology SDK 的选择计数和空状态。
- 真实能力落点：Platform SDK 页面读取现有 `resourceSelection.platformOperations`，对象、动作、函数三组共 6 个 Blueprint `Switch` 通过现有 `replaceDeveloperApplicationResources` API 自动持久化；项目访问显示应用创建时的真实当前项目。由于后端契约目前是项目范围受控，跨项目访问没有真实写入能力，`添加项目` 明确禁用并说明约束，不伪造保存。`开始开发` 本组只实现视频可见的持续加载状态，后续文档内容留待下一组画面确认。
- 代码落点：`DeveloperApplicationManagementPanels.tsx` 新增独立 Platform SDK 面板、平台操作分组与无副作用选择更新 helper，并从 Ontology SDK 分类中移除平台操作；`DeveloperConsole.tsx` 把 `Platform SDK`、`开始开发` 纳入顶部横向应用菜单并渲染加载态；`DeveloperConsole.css` 补齐说明卡、项目访问、操作表格、开关和加载状态布局；中英文词条与专项单测同步补齐。
- 点击验证：真实本地页面确认顶部菜单同时存在 `Ontology SDK / Platform SDK / 开始开发` 且无应用内左侧栏；Ontology SDK 仍只显示空状态与唯一 `选择…`。Platform SDK 显示真实项目、禁用的 `添加项目`、三组 API 和 6 个开关。开启 `查询对象` 后点击应用内 `刷新`，开关仍为 checked，证明变更已由真实接口持久化；随后关闭并再次刷新，恢复视频一致的全关闭状态。点击 `开始开发` 后，活动页签与 `正在加载开发文档…` 状态、spinner 均唯一可见。
- 自动验证：`DeveloperConsole.test.ts` 10/10 通过；`npm run foundry:typecheck` 通过；生产构建成功，4019 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击 Ontology SDK 的 `选择…`，没有启用并遗留任何 Platform SDK 操作，没有伪造跨项目访问，也没有查看 `frame_0310.png` 及之后帧；最终浏览器停留在 `开始开发` 加载状态。

### 0032 · 05:10–05:19

- 状态：已完成本组逐秒复核与真实 UI 交互复演；未查看 `05:20` 及之后画面。
- `05:10–05:11`（`frame_0310.png`–`frame_0311.png`）：`Start developing` 保持选中，主内容区继续显示 spinner 与 `Loading documentation…`，没有文档正文出现。
- `05:12`（`frame_0312.png`）：加载仍在继续，指针移动到 `Platform SDK`；底部目标地址已经指向平台 SDK 配置入口。
- `05:13`（`frame_0313.png`）：点击 `Platform SDK` 后退出加载态，重新显示 `Platform SDK / Scoped`、资源说明、Project access 与 Client-allowed operations；已有开关状态没有被这次导航改变。
- `05:14–05:19`（`frame_0314.png`–`frame_0319.png`）：指针停留在灰置的 `Ontology SDK documentation`，持续显示 `Generate an Ontology SDK to view the documentation` 原因提示；本组没有点击其他入口或改变授权。
- UX 决策：文档加载态不能锁死应用内导航，用户应能随时返回 Platform SDK 配置；尚未生成可用 Ontology SDK 时，文档入口保持不可操作，但必须明确解释前置条件。继续采用本地顶部横向应用菜单，不复制视频左侧栏；原因提示使用 Blueprint `Tooltip`，同时支持鼠标悬停和键盘焦点。
- 代码落点：`DeveloperConsole.tsx` 的 Start developing 加载面板保持可被顶部菜单切换；当 operations 中不存在 `ready` SDK 版本时，导航插入禁用的 Ontology SDK 文档入口及原因提示，`hasReadyOntologySdk` 负责状态判定。`DeveloperConsole.test.ts` 覆盖无版本、生成中和 ready 三种状态。本轮还统一了 `useCodeMonacoRuntime.ts` 的 Monaco 类型导入来源，消除迁移安装后暴露的两套编辑器接口冲突，不改变编辑器运行行为。
- 点击验证：真实本地页面进入 `Coffee Operating Picture`，点击 `开始开发` 后确认加载提示唯一出现；加载期间点击 `Platform SDK`，确认加载提示消失且 Platform SDK 标题、项目访问和 6 个操作开关恢复。随后用键盘聚焦禁用的 `Ontology SDK 文档`，原因提示唯一出现，入口仍不可点击。
- 自动验证：`DeveloperConsole.test.ts` 11/11 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有启用或遗留 Platform SDK 操作，没有生成 Ontology SDK，没有进入任何文档正文，也没有查看 `frame_0320.png` 及之后帧；最终浏览器停留在 Platform SDK，禁用文档原因提示已验证。

### 0033 · 05:20–05:29

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `05:30` 及之后画面。
- `05:20`（`frame_0320.png`）：Platform SDK 页面与上一组末态一致，禁用的 Ontology SDK documentation 原因提示仍然可见。
- `05:21`（`frame_0321.png`）：原因提示收起，指针经过 Code repository 并移向 Deployment 区域；页面内容和操作授权均未改变。
- `05:22`（`frame_0322.png`）：点击 `Deploy applications`，主内容区显示 spinner 与 `Loading…`。
- `05:23–05:25`（`frame_0323.png`–`frame_0325.png`）：部署指南加载完成。顶部提供 TypeScript / 2.0 选择；四张路径卡依次为 Foundry 工作区、终端、手动上传和外部托管；下方包含 Prerequisites、代码仓库前置条件、Git tag / push 命令示例及注册网站域名提示。本组没有执行部署。
- `05:26`（`frame_0326.png`）：点击 `Website hosting`，页面先显示标题与居中加载态。
- `05:27–05:29`（`frame_0327.png`–`frame_0329.png`）：网站托管空状态完成加载，展示云上传图标、域名前缀输入、域名后缀和禁用的 `Request website domain`；输入保持为空，没有申请域名。
- UX 决策：部署与托管继续映射到应用标题下方的顶部横向菜单，不复制视频左侧栏。部署指南先帮助用户选择交付路径，再展示共同前置条件与可执行命令；网站托管把域名作为独立后续步骤，空值时禁止申请。两页均保留短暂加载反馈，切换不会修改应用资源或 Platform SDK 操作。
- 真实能力与安全边界：部署路径卡可真实切换选中态，SDK 语言和版本使用 Blueprint `HTMLSelect`，命令示例可复制阅读；网站域名使用 Blueprint `InputGroup` 和格式校验。当前本地环境没有域名供应后端，输入合法域名后点击只显示“没有发送外部请求”的明确提示，不伪造注册或部署成功。
- 代码落点：`DeveloperConsole.tsx` 新增 Deploy applications / Website hosting 两个详情页签、550ms 指南加载态、四路径部署指南、域名空状态与 `isWebsiteSubdomainValid`；`DeveloperConsole.css` 补齐部署卡片、命令区、托管空状态及响应式布局；中英日词条同步补齐，`DeveloperConsole.test.ts` 增加域名合法性覆盖。
- 点击验证：真实本地应用中点击 `部署应用`，确认加载提示唯一出现，随后页面包含 4 个部署路径、两个 SDK 选择器、前置条件和 Git 命令；点击 `网站托管` 后确认加载态、唯一域名输入和初始禁用按钮。额外输入 `coffee-picture` 验证按钮启用并显示本地安全边界提示，随后刷新并恢复为空输入、禁用按钮的视频末态。
- 自动验证：`DeveloperConsole.test.ts` 12/12 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有执行真实部署、上传文件、创建代码仓库或申请网站域名，没有改变任何应用资源授权，也没有查看 `frame_0330.png` 及之后帧；最终浏览器停留在 Website hosting 空状态。

### 0034 · 05:30–05:39

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `05:40` 及之后画面。
- `05:30`（`frame_0330.png`）：从 Website hosting 点击 `OAuth & scopes`，主内容区出现 spinner 与 `Loading…`。
- `05:31–05:38`（`frame_0331.png`–`frame_0338.png`）：OAuth 页面保持稳定。`App credentials` 展示 Public client、真实 Client ID 与复制入口；`Application scope` 中 Scoped 选中、Unscoped 未选；`Authorization code grant` 为 Enabled，回调列表包含 `http://localhost:8080/auth/callback`，底部 Discard / Save 因未编辑而禁用；`Resource access scope` 显示 0 个资源和项目范围。期间指针移动但没有改写配置。
- `05:39`（`frame_0339.png`）：点击 `Sharing & tokens` 后进入共享页。左侧默认选中 `View and edit application`，同时提供 Login to hosted website、Manage OAuth client 与 Generate long-lived scoped token；右侧说明权限由 `[Gena] Coffee Operating Picture` 项目级管理。本帧没有继续点击或生成令牌。
- UX 决策：OAuth 与共享继续映射到应用标题下方的顶部横向菜单，不复制视频左侧栏。OAuth 页面使用真实应用和授权客户端记录，回调地址编辑只有通过 HTTP/HTTPS 校验后才可经现有更新 API 持久化；项目范围和 0 资源来自当前应用数据。共享页的托管与 OAuth 入口真实导航到现有页面；由于本地后端没有长期令牌签发契约，令牌入口明确禁用并解释原因，不伪造令牌或成功状态。
- 代码落点：`DeveloperConsole.tsx` 新增 OAuth / Sharing 两个详情页签、550ms 加载态、真实客户端与回调数据、回调去重/校验/保存、项目级权限摘要及安全导航；所有触及控件继续使用 Blueprint `Radio`、`InputGroup`、`Button`、`Card`、`Tooltip`、`Callout`。`DeveloperConsole.css` 补齐凭据卡、范围选项、授权回调、资源范围与双栏共享页布局；中英文词条与 OAuth helper 单测同步补齐。
- 点击验证：真实本地应用中点击 `OAuth 与范围`，确认加载提示唯一出现；加载后确认真实 Public Client ID、Scoped 选中、Unscoped 禁用、回调地址 `http://localhost:8080/auth/callback`、0 个资源以及未编辑时禁用的放弃/保存按钮。随后点击 `共享与令牌`，再次确认唯一加载态，最终默认停在 `查看和编辑应用`，项目级权限说明可见，长期令牌按钮禁用。
- 自动验证：`DeveloperConsole.test.ts` 13/13 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告；`git diff --check` 通过，仅有工作区既有换行符提示。
- 验证边界：没有编辑或保存 OAuth 回调，没有修改应用范围或资源授权，没有生成长期令牌，也没有查看 `frame_0340.png` 及之后帧；最终浏览器停留在 Sharing & tokens 的默认 View and edit application 状态。

### 0035 · 05:40–05:49

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `05:50` 及之后画面。
- `05:40–05:44`（`frame_0340.png`–`frame_0344.png`）：Sharing & tokens 保持默认 `View and edit application`。右侧标题和文件夹空状态不变，说明应用权限由 `[Gena] Coffee Operating Picture` 在项目级管理；指针经过选中项、空白区和项目链接，但没有导航或状态变化。
- `05:45`（`frame_0345.png`）：指针移动到 `Login to hosted website`，仅出现悬停反馈。
- `05:46–05:48`（`frame_0346.png`–`frame_0348.png`）：点击 `Login to hosted website` 后，选中态从 View and edit application 切换到该选项；右侧标题同步变化，仍保留文件夹空状态，并在项目级权限说明后追加“如需将网站与应用分开共享，可配置自定义角色”。页面没有跳转到 Website hosting。
- `05:49`（`frame_0349.png`）：指针移动到 `Manage OAuth client` 并出现悬停反馈，尚未点击；Login to hosted website 仍保持选中。
- UX 决策：Sharing & tokens 内的共享选项是同页局部状态，不等同于顶部 Website hosting / OAuth 配置页签。切换选项只更新活动行、标题图标和项目级说明，不改变 URL、不触发网络写入，也不丢失当前应用上下文；Manage OAuth client 的后续行为留待下一组连续帧确认。
- 代码落点：`DeveloperApplicationSharingTokens` 将托管登录改为 Blueprint Button 驱动的本地 `application / hosting` 状态切换，移除错误的 Website hosting 导航；右侧标题、图标和说明按选中项派生，并去除视频中不存在的重复空状态标题和项目 ID 标签。中英文新增托管网站独立共享说明。
- 点击验证：真实本地页面先确认 View and edit application 默认态；点击 `登录托管网站` 后，浏览器 URL 前后完全一致，按钮获得 `bp6-active`，唯一右侧标题切换为 `登录托管网站`，自定义角色说明唯一出现。最终 DOM 和视觉截图均确认仍停留在 Sharing & tokens，`管理 OAuth 客户端` 保持可操作但未点击，长期令牌入口仍禁用。
- 自动验证：`DeveloperConsole.test.ts` 13/13 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告；`git diff --check` 通过，仅有工作区既有换行符提示。
- 验证边界：没有打开项目链接、没有点击 Manage OAuth client、没有申请托管域名、没有生成令牌，也没有查看 `frame_0350.png` 及之后帧；最终浏览器停留在 Login to hosted website 选中态。

### 0036 · 05:50–05:59

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `06:00` 及之后画面。
- `05:50`（`frame_0350.png`）：`Manage OAuth client` 已被点击并在 Sharing & tokens 内部选中。右侧显示“与组织共享 OAuth 客户端”卡片、说明、组织搜索框及已勾选的 `Ontologize Public`；下方“与用户和组共享 OAuth 客户端”保持折叠，并标记 Advanced。
- `05:51`（`frame_0351.png`）：点击 Analytics 分组中的 `Metrics`，主内容区出现 Loading spinner；页面顶部已切换为 Metrics 的 Overview / Analytics 子页签和时间范围栏。
- `05:52–05:53`（`frame_0352.png`–`frame_0353.png`）：Metrics 加载完成。默认 Overview 与 1 month 选中，右上提供 1 day、7 days、1 month、3 months、6 months、Custom；中央提示当前范围没有指标、指标约需 24 小时且只适用于 OSDK / Platform APIs，并提供 `View metrics for the past 6 months`。
- `05:54–05:57`（`frame_0354.png`–`frame_0357.png`）：指标空状态保持不变；指针依次经过 Overview 和 Ontology SDK，仅出现悬停反馈。
- `05:58`（`frame_0358.png`）：点击 Ontology SDK，返回 `Add an Ontology SDK (optional)` 空状态，保留 Scoped 标记、说明与 `Select…`。
- `05:59`（`frame_0359.png`）：指针从 Ontology SDK 内容区向 Platform SDK 移动，尚未点击，Ontology SDK 仍保持选中。
- UX 决策：Manage OAuth client 与前两项一样是 Sharing & tokens 内部状态，显示组织级共享边界，而不是跳转到 OAuth 回调配置；组织级入口默认展示本地租户公共组织，用户/组共享作为 Advanced 折叠项。Metrics 映射为应用顶部横向菜单中的独立页签，短暂加载后以真实 `operations.usage` 决定显示空状态或摘要；当前 usage 为 0，因此呈现视频一致的空状态。时间范围控件可真实切换，6 个月 CTA 真实更新选择，而不是静态装饰。
- 代码落点：`DeveloperApplicationSharingTokens` 新增 oauth 内部状态、组织搜索、公共组织 Checkbox 与可展开高级共享卡；`DeveloperApplicationMetrics` 新增 Overview / Analytics、本地时间范围、真实 usage 分支和无数据 CTA；`DetailTab`、加载态和顶部菜单同步纳入 Metrics。所有新控件继续使用 Blueprint Card、Button、ButtonGroup、InputGroup、Checkbox、Collapse、Callout、NonIdealState；CSS 与中英文词条同步补齐。
- 点击验证：真实本地页面依次恢复 Sharing & tokens、登录托管网站，再点击 `管理 OAuth 客户端`，确认组织标题、搜索框、`CedgeCo. Public` 和高级共享入口各唯一出现；点击 `指标` 后确认唯一加载提示，加载完成后确认 Overview / Analytics、1 个月、无数据说明和 6 个月 CTA。最后点击唯一 Ontology SDK，DOM 与视觉截图确认其活动态、Scoped、空状态和 `选择…`，未进入 Platform SDK。
- 自动验证：`DeveloperConsole.test.ts` 13/13 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告；`git diff --check` 通过，仅有工作区既有换行符提示。
- 验证边界：没有改写组织共享范围、没有展开或保存高级用户/组共享、没有产生指标数据、没有点击 Ontology SDK 的 Select，也没有查看 `frame_0360.png` 及之后帧；最终浏览器停留在 Ontology SDK 空状态。

### 0037 · 06:00–06:09

- 状态：已完成逐秒复核、实现、自动验证与真实浏览器复演；未查看 `06:10` 及之后画面。
- `06:00–06:06`（`frame_0360.png`–`frame_0366.png`）：Ontology SDK 空状态保持稳定，显示 `Add an Ontology SDK (optional)`、Scoped、说明和 `Select…`；没有页面或状态变化。
- `06:07`（`frame_0367.png`）：指针悬停 `Select…`，只出现悬停反馈。
- `06:08`（`frame_0368.png`）：点击 `Select…` 后打开 `Select an Ontology` 对话框；对话框明确提示选择不可逆，默认本体为公共 Ontology，并提供 Cancel / Save。
- `06:09`（`frame_0369.png`）：指针悬停默认本体下拉框；本组没有打开下拉框，也没有点击 Save。
- UX 决策：选择 Ontology 必须先经过不可逆操作确认，不能在点击 `Select…` 时直接进入资源配置。确认对话框使用 Blueprint `Dialog`、`DialogBody`、`DialogFooter`、`HTMLSelect` 和 `Button`，延续现有控件约束；只有 Save 后才进入已有资源选择流程，Cancel 只关闭对话框。
- 代码落点：`DeveloperConsole.tsx` 新增独立的确认对话框状态和保存/取消路径，并在应用切换时重置；`DeveloperConsole.css` 补齐对话框和本体选择器布局；中英文新增标题、不可逆提示、本体字段和公共本体词条。
- 自动验证：`DeveloperConsole.test.ts` 13/13 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告；`git diff --check` 通过，仅有工作区既有换行符提示。
- 点击验证：登录会话恢复后，从 Overview 进入 Ontology SDK，点击 `选择…` 打开确认框；点击 Cancel 后确认对话框唯一消失、资源配置没有出现，再次点击 `选择…` 后确认框恢复，公共本体唯一选中且 Save 可用。
- 验证边界：没有点击 Save、没有进入资源配置，也没有在完成本组验证前查看 `frame_0370.png` 及之后帧；最终停在公共本体默认选中的确认框末态。

### 0038 · 06:10–06:19

- 状态：已完成本组逐秒复核、实现与真实 UI 交互复演；未查看 `06:20` 及之后画面。
- `06:10–06:11`（`frame_0370.png`–`frame_0371.png`）：`Select an Ontology` 确认框保持打开，默认公共 Ontology 仍选中；指针在字段附近移动，没有展开下拉框。
- `06:12–06:14`（`frame_0372.png`–`frame_0374.png`）：指针移动到 Save 并点击；保存期间按钮进入 loading，确认框仍保持显示，Cancel 不再允许重复提交。
- `06:15`（`frame_0375.png`）：保存完成，顶部出现 `Successfully added Ontology SDK` 成功提示；确认框开始退出。
- `06:16–06:18`（`frame_0376.png`–`frame_0378.png`）：进入 Ontology SDK 资源配置页。视频展示 Resources / SDK versions、资源说明和 Object types / Action types / Interfaces / Functions 四类零资源状态；Discard / Save changes 因没有编辑而禁用。
- `06:19`（`frame_0379.png`）：指针悬停 Object types 区域，没有展开分类、添加资源或保存资源变更。
- UX 决策：继续采用本地顶部横向应用菜单和现有受治理资源编辑器，不复制视频左侧栏或逐像素表格。关键流程保持一致：不可逆确认 → 明确保存中 → 成功反馈 → 可配置的零选择资源页。现有编辑器以对象类型、链接类型、动作类型、逻辑函数四类呈现真实 catalog，并保留无编辑时禁用保存的约束。
- 代码落点：`DeveloperConsole.tsx` 为确认动作增加 650ms 保存态、重复操作保护、成功 Toast 和保存完成后的资源编辑器切换；`DeveloperConsole.css` 增加顶部居中的 Toast 布局；中英文新增成功提示词条。所有新增交互继续使用 Blueprint `Button`、`Dialog` 和 `Toast`。
- 点击验证：真实本地页面点击 Save 后立即确认对话框仍唯一存在；等待保存完成后确认对话框消失、`已成功添加 Ontology SDK` Toast 唯一出现、`配置 SDK 资源` 与 `已选择 0 项` 同时可见。页面保留对象类型零选择状态，没有选择或写入任何资源。
- 自动验证：`DeveloperConsole.test.ts` 13/13 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有展开公共本体下拉框、没有添加对象/动作/接口/函数资源、没有保存资源变更，也没有查看 `frame_0380.png` 及之后帧；最终浏览器停留在零选择资源编辑器。

### 0039 · 06:20–06:29

- 状态：已逐秒核对并完成本地闭环。
- 逐秒证据：
  - `06:20–06:24`：指针依次经过 `Action types`、`Interfaces`、`Functions` 和空白区域；资源编辑器没有切换分类，也没有产生选择。
  - `06:25–06:26`：指针悬停 `Add object types`，按钮保持可用。
  - `06:27`：点击后打开三栏对象类型选择器；顶部提供搜索与筛选，左侧为筛选器，中间资源列表先显示加载骨架，右侧选择概览为空。
  - `06:28–06:29`：分组筛选与资源区域完成加载，但没有选择任何对象类型；选择概览仍为空，`Confirm selection` 保持禁用。
- 实现：资源编辑器新增 Blueprint `Add object types` 入口和大尺寸资源选择对话框；使用真实 catalog 生成全部/收藏/命名空间分组、可搜索资源列表、选择概览与确认逻辑，并保留短暂加载骨架以还原可见状态变化。
- 点击验证：真实本地页面从零选择资源编辑器点击 `添加对象类型`，立即确认唯一对话框、搜索框、加载骨架和选择概览出现；加载后确认筛选器、资源结果与选择概览继续存在，勾选数为 0，`确认选择` 唯一处于禁用状态。浏览器最终保持选择器打开且未选择资源。
- 自动验证：`DeveloperConsole.test.ts` 14/14 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有选择、确认或写入任何对象类型，没有切换其他资源分类，也没有查看 `frame_0390.png` 及之后帧。

### 0040 · 06:30–06:39

- 状态：已逐秒核对并完成本地闭环。
- 逐秒证据：
  - `06:30–06:31`：对象类型选择器从加载骨架过渡到完整资源列表，搜索框获得焦点。
  - `06:32–06:33`：搜索框依次输入 `os`、`osdk`，结果收敛为 `[OSDK] Supplier`、`[OSDK] Delivery Log`、`[OSDK] Ingredient` 三个对象类型。
  - `06:34–06:37`：依次点击三行的 `Select`；每行转为勾选状态，确认按钮在首次选择后启用，最终三项全部选中。
  - `06:38–06:39`：指针移动到并点击 `Confirm selection`；视频在点击边界结束，本组未出现后续保存动作。
- 实现：对象类型 catalog 增加 Coffee OSDK 引导资源；搜索覆盖名称、ID、描述与元数据；结果区增加搜索标题、对象类型分组、悬停 `Select` 与已选择勾选状态，所有交互继续使用 Blueprint 控件。
- 点击验证：真实本地页面输入 `osdk` 后唯一呈现三项目标资源；连续选择时活动项计数严格按 1、2、3 递增，`确认选择` 从禁用变为可用；点击确认后对话框关闭，资源编辑器显示 `已选择 3 项`。三项只进入前端待保存选择，本组没有写入后端。
- 自动验证：`DeveloperConsole.test.ts` 15/15 通过；全量 `npm run foundry:typecheck` 通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击资源编辑器的保存/验证动作，没有写入或生成 SDK，也没有查看 `frame_0400.png` 及之后帧。

### 0041 · 06:40–06:49

- 状态：已逐秒核对并完成真实运行时闭环。
- 逐秒证据：
  - `06:40–06:41`：三项选择仍停留在对象类型选择器中，`Confirm selection` 点击完成。
  - `06:42`：选择器关闭，资源表短暂回到对象类型空状态，等待选择结果投影。
  - `06:43–06:47`：对象类型区显示 `[OSDK] Supplier`、`[OSDK] Delivery Log`、`[OSDK] Ingredient`；Supplier 带 2 个 link type，另两项各带 1 个，底部变更摘要为 `+5`（3 个对象类型与 2 条唯一 link 依赖）。指针依次检查对象行和依赖摘要。
  - `06:48–06:49`：指针移动到并点击 `Save changes`，末帧按钮进入加载状态；本组没有出现保存完成后的下一屏。
- 实现：确认选择后对象类型区切换为三行 OSDK 资源摘要，展示稳定 RID、依赖数量、悬停移除入口、`+5` 变更计数以及底部 `Discard changes / Save changes`；保存至少保留 650ms 加载反馈，并继续执行真实资源替换与治理校验。
- 后端闭环：在 Foundry 平台本体 registry 中新增真实 `OsdkSupplier`、`OsdkDeliveryLog`、`OsdkIngredient` 对象类型，以及 Supplier→Delivery Log、Supplier→Ingredient 两条 link；重启后 Web/API 均返回 200，Postgres、Redis、Milvus、MinIO、etcd 健康，Postgres 接受连接。
- 点击验证：真实浏览器确认三行资源、Supplier 的 2 个 link、另外两行各 1 个 link，以及可用的保存/放弃按钮；点击保存后立即确认 Blueprint Spinner 唯一出现、两个变更按钮禁用。保存完成后无请求错误，刷新并重新进入 Ontology SDK 后仍显示 `已选择 3 项` 与三行资源，证明后端状态已保留。
- 治理结果：资源保存成功；校验如实提示还需 `objects.query` 与 `objects.read` Platform SDK 操作。该提示属于后续视频链路，本组不提前配置。
- 自动验证：`DeveloperConsole.test.ts` 16/16 通过；平台本体专项测试 4/4 通过；根 TypeScript 检查与 Foundry Web TypeScript 检查均通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有配置 Platform SDK 操作、没有生成 SDK，也没有查看 `frame_0410.png` 及之后帧。

### 0042 · 06:50–06:59

- 状态：已逐秒核对并完成真实浏览器闭环。
- 逐秒证据：
  - `06:50`：`Save changes` 延续上一组的加载状态。
  - `06:51–06:53`：保存完成，顶部出现 `Successfully updated resources.` 成功 Toast；三项对象资源保持已保存，底部编辑按钮恢复禁用。
  - `06:54–06:56`：指针移动并悬停 `Start developing`，页面状态不变。
  - `06:57`：点击 `Start developing` 后出现居中 Spinner 和 `Loading documentation...`。
  - `06:58`：Get started 页面完成加载：TypeScript / 2.0 默认选中，四种接入方式完整呈现，`Bootstrap in Foundry` 默认选中并带 Recommended；下方展示 Code Repositories、VS Code workspaces、Foundry 优势说明，以及 `No SDK generated yet / Generate first version` 空状态。
  - `06:59`：指针悬停 `Add the Ontology and Platform SDKs to an existing project`，没有点击或切换默认方法。
- 实现：资源保存成功后增加顶部 Blueprint `Toast`；`Start developing` 增加 550ms 文档加载过渡，并落地四种接入方式、语言/版本选择器、Foundry 引导内容和未生成 SDK 的版本入口。触及的按钮、选择器、卡片和提示继续使用 Blueprint 组件。
- 点击验证：在真实浏览器中通过可逆的移除/恢复 Ingredient 操作验证后端保存与成功 Toast，最终恢复为三项资源；随后点击 `开始开发`，确认加载状态唯一出现并自动切换到 Get started。最终确认四张方法卡完整、默认方法活动数为 1、TypeScript 与 2.0 选中、现有项目卡未点击、`生成第一个版本` 可见。
- 自动验证：`DeveloperConsole.test.ts` 16/16 通过；Foundry Web TypeScript 检查与根 TypeScript 全量检查均通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有切换接入方式、没有点击 `生成第一个版本`、没有生成 SDK，也没有查看 `frame_0420.png` 及之后帧；浏览器最终停留在 Bootstrap in Foundry 默认选中的 Get started 页面。

### 0043 · 07:00–07:09

- 状态：已逐秒核对并完成真实浏览器闭环。
- 逐秒证据：
  - `07:00–07:01`：Get started 页面保持 `Bootstrap in Foundry` 默认选中；指针从现有项目卡移动到默认卡，未点击。
  - `07:02`：指针移入本地开发环境卡；默认 Foundry 卡仍保持选中。
  - `07:03–07:05`：本地开发环境卡显示受限提示 `Add an Ontology to your application or use TypeScript 2.x`，页面没有切换方法。
  - `07:06–07:08`：指针移动到 `Add the Ontology and Platform SDKs to an existing project`；该卡可用但没有点击，Foundry 说明和 SDK 空状态保持不变。
  - `07:09`：指针移动到 `Generate the Ontology SDK locally`，显示 `Add an Ontology to your application` 提示；本组结束时仍未切换方法或生成版本。
- 实现：为本地引导与本地生成两种暂不可用方法增加 Blueprint `Tooltip`、禁用按钮和可聚焦包装目标；现有项目方式继续可用。SDK 尚未生成时补充“先生成 SDK 才能创建代码仓库”的上下文说明，并保持 Foundry 默认方法为唯一活动项。
- 点击验证：真实浏览器依次验证本地引导与本地生成卡的受限提示；现有项目卡 `isEnabled=true`，方法区活动项计数始终为 1。最终画面停留在本地生成卡的 Ontology 提示上，没有触发任何方法切换或后端写入。
- 自动验证：`DeveloperConsole.test.ts` 16/16 通过；Foundry Web TypeScript 检查与根 TypeScript 全量检查均通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击现有项目方式、没有点击生成第一个版本、没有生成 SDK，也没有查看 `frame_0430.png` 及之后帧。

### 0044 · 07:10–07:19

- 状态：已逐秒核对并完成真实浏览器闭环。
- 逐秒证据：
  - `07:10`：本地生成方式的 `Add an Ontology to your application` 提示延续上一组末态。
  - `07:11`：指针移到本地开发环境卡，上一提示开始淡出；没有切换方法。
  - `07:12–07:13`：指针移到页面空白处，提示完全消失，Bootstrap in Foundry 仍为默认选中。
  - `07:14–07:16`：页面持续向下滚动，Foundry 优势说明、SDK 空状态以及底部 `Next: Load data` 入口依次进入视口。
  - `07:17–07:19`：指针移动并悬停 `Generate first version`；按钮保持可用但没有出现页面跳转，本组没有生成 SDK。
- 实现：Get started 页面增加底部 `Next: Load data` Blueprint 导航按钮，并连接到现有 Ontology SDK 资源流程；SDK 空状态改为浅灰承载面，生成按钮使用与参考一致的描边强调与悬停反馈。页面内容自然支持向下滚动，保留上一组的四种方式和受限提示。
- 点击验证：真实浏览器进入 Get started 后滚动到底部，确认 `生成第一个版本` 与 `下一步：加载数据` 同时可见且均可用，方法区活动项仍为 1；最终只将指针停在生成按钮上，没有点击，SDK 版本仍为 0。
- 自动验证：`DeveloperConsole.test.ts` 16/16 通过；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。
- 验证边界：没有点击生成第一个版本、没有点击下一步加载数据、没有生成 SDK，也没有查看 `frame_0440.png` 及之后帧。

### 0045 · 07:20–07:29

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0449.png`，未查看 `frame_0450.png` 及之后画面。
- 逐秒画面事实：`frame_0440.png` 中点击生成后空状态切换为包生成中；`frame_0441.png` 起页面回到顶部并持续展示 SDK 生成告警；`frame_0442.png` 起生成空状态收起，Foundry 引导区出现 Create code repository；`frame_0448.png` 打开 TypeScript / Python / Java / cURL 四项语言菜单；`frame_0449.png` 仅悬停 Python，仍未选择。
- 功能实现：Generate first version 不再跳转到版本页，而是自动补齐所选 Ontology 资源必需的 Platform SDK 操作后调用真实 SDK 生成接口；保留至少 900ms 的生成中反馈、顶部告警和失败反馈，生成成功后展示 Create code repository 并解锁依赖 SDK 的开发方式。
- 语言菜单：使用 Blueprint `Popover`、`Menu`、`MenuItem` 重建四项菜单；TypeScript 保持选中，Python 可选，Java 与 cURL 以禁用状态呈现。
- 浏览器闭环：真实生成 Coffee Operating Picture 的首个 `0.1.0` SDK，应用由草稿变为活动；SDK 版本页确认状态为 `ready`，TypeScript 与 Python 两种制品均存在。最终浏览器回到 Get started 顶部，保留生成告警，语言菜单打开且 Python 仅悬停未选择。
- 自动验证：`DeveloperConsole.test.ts` 17/17 通过；Foundry 前端 TypeScript 检查通过；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0046 · 07:30–07:39

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0459.png`，未查看 `frame_0460.png` 及之后画面。
- 逐秒画面事实：`frame_0450.png`–`frame_0451.png` 中语言菜单保持打开，指针从 Python 移向禁用项；`frame_0452.png` 悬停 cURL 后出现 `Unsupported on this page`；`frame_0453.png`–`frame_0454.png` 指针移出但菜单保持；`frame_0455.png` Create code repository 短暂显示收尾加载；`frame_0456.png` 起菜单关闭，橙色生成中提示切换为蓝色完成提示，并出现 Reload page；`frame_0457.png`–`frame_0459.png` 完成态保持，末帧指针停在 Generate the Ontology SDK locally 卡片，未点击。
- 功能实现：语言选择器改为受控 Blueprint Popover；Java / cURL 禁用项提供 `Unsupported on this page` Tooltip；真实 SDK 返回后保留生成阶段，再经过 finishing 状态切换为 generated，切换时自动关闭语言菜单。完成提示使用 Blueprint Callout，并提供真实页面重新加载动作。
- 浏览器闭环：实时 DOM 确认蓝色“新的 SDK 版本已生成”提示、重新加载页面按钮、TypeScript 仍选中、四项语言菜单及 cURL 禁用说明；最终关闭菜单，代码仓库按钮可用，指针停在本地生成卡片且没有触发动作。
- 自动验证：`DeveloperConsole.test.ts` 17/17 通过；Foundry 前端 TypeScript 检查通过；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0047 · 07:40–07:49

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0469.png`，未查看 `frame_0470.png` 及之后画面。
- 逐秒画面事实：`frame_0460.png`–`frame_0462.png` 指针悬停 Reload page；`frame_0463.png` 触发重新加载；`frame_0464.png` 显示 Loading documentation 与页面骨架；`frame_0465.png` 起重新回到 Start developing，蓝色完成提示已消失，指针悬停 Create code repository；`frame_0467.png`–`frame_0469.png` 指针移到 Ontology SDK documentation，末帧仍未点击。
- 功能实现：Developer Application 当前页签写入 `developerTab` URL 状态，页面重载后恢复 Start developing；SDK 完成 Callout 改为一次性生成会话状态，不再因已有版本在每次加载后重复出现。生成成功后 Ontology SDK documentation 从禁用导航切换为可用 Blueprint Button。
- 浏览器闭环：真实重新导航当前 URL 后确认仍停在 Start developing、完成提示已消费、代码仓库入口可用、Ontology SDK 文档导航可用；最终只悬停文档导航，没有进入文档页面。
- 自动验证：`DeveloperConsole.test.ts` 18/18 通过，新增有效/无效 Developer Application 页签恢复断言；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0048 · 07:50–07:59

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0479.png`，未查看 `frame_0480.png` 及之后画面。
- 逐秒画面事实：`frame_0470.png` 保持 Start developing 且 Ontology SDK documentation 仍只悬停；`frame_0471.png` 点击进入 API Documentation，默认打开 Loading data，出现 Guides / Advanced / Object types 二级目录、TypeScript 2.7 选择器和深色代码示例；`frame_0472.png`–`frame_0474.png` 仅悬停外部指南；`frame_0475.png` 点击 `[OSDK] Delivery Log`；`frame_0476.png` 显示对象描述、属性表及首个接口示例；`frame_0477.png`–`frame_0479.png` 向下滚动经过单对象、分页、全部、排序及关联 Supplier 示例，末帧停在排序与关联区域且未继续点击。
- 功能实现：基于真实 `0.1.0` OSDK resource manifest 构建 API Documentation；二级导航使用 Blueprint `Button` / `AnchorButton`，自动列出 Delivery Log、Ingredient、Supplier；实现 Loading data 指南、对象详情、真实属性表、TypeScript 2.7 选择器，以及单对象 / 分页 / 全部 / 排序 / 关联代码示例。文档目录与内容采用独立滚动，保留本地顶部平台导航。
- 浏览器闭环：实时 DOM 验证默认指南、三个真实 OSDK 对象、Delivery Log 真实描述和属性、所有目标代码段；最终内部滚动到 `Load ordered results` 与 `Load linked [OSDK] Supplier`，文档目录保持可见，未再点击。
- 自动验证：`DeveloperConsole.test.ts` 19/19 通过，新增 `[OSDK]` 文档标签去重断言；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0049 · 08:00–08:09

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0489.png`，未查看 `frame_0490.png` 及之后画面。
- 逐秒画面事实：`frame_0480.png` 从 Delivery Log 的关联示例继续向下进入 Filtering；`frame_0481.png`–`frame_0484.png` 指针在对象类型及展开目录间移动，未改变主内容；`frame_0485.png` 点击 `[OSDK] Ingredient` 后回到对象文档顶部，展示描述、属性表和首个单对象示例；`frame_0486.png` 向下滚过分页、全部与排序；`frame_0487.png`–`frame_0489.png` 停在 `Load linked [OSDK] Supplier` 与 Filtering 区域，指针最终仅悬停 `Subscribe to object sets`，未再次点击。
- 功能实现：选中对象会展开完整的对象文档目录，包含单对象、分页、全部、排序、关联、过滤、聚合、对象集、元数据与订阅入口；对象切换会将独立内容区可靠复位到顶部；新增 Filtering 参数与 POST 搜索代码示例，并让目录跳转只滚动文档内容、不牵动平台外层页面。所有新增目录控件继续使用 Blueprint `Button`。
- 浏览器闭环：先在 Delivery Log 跳转到 Filtering，再真实点击 Ingredient，确认真实 manifest 描述与属性表、展开目录及回顶行为；随后滚动到关联 Supplier/Filtering，确认 Ingredient 代码与 `/search` 示例，目录独立滚动到 `Subscribe to object sets` 并保留悬停末态。
- 自动验证：`DeveloperConsole.test.ts` 19/19 通过，补充 Ingredient 展开目录关键项断言；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0050 · 08:10–08:19

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0499.png`，未查看 `frame_0500.png` 及之后画面。
- 逐秒画面事实：`frame_0490.png`–`frame_0491.png` 保持 Ingredient 的关联 Supplier / Filtering 内容，指针悬停 `Subscribe to object sets`；`frame_0492.png`–`frame_0493.png` 指针移回正文与展开目录，主内容仍停在关联段；`frame_0494.png` 回到 Ingredient 文档顶部，显示描述、属性表及单对象示例；`frame_0495.png`–`frame_0496.png` 保持顶部状态；`frame_0497.png` 悬停 Start developing；`frame_0498.png` 点击后出现 `Loading documentation...`；`frame_0499.png` 进入 Get started，展示四种启动方式、Bootstrap in Foundry 详情、Create code repository 和 Next: Load data，未继续点击。
- 功能实现：复用并校准现有 Start developing 真实过渡与 Get started 工作流；将该页加载过渡调整为约 850 ms，使点击后可感知加载态并在下一拍进入指南；SDK 版本选择器从 `2.0` 校准为参考中的 `2.7`。四种启动方式、Foundry 推荐卡、代码仓库/VS Code 工作区说明、创建仓库和下一步入口均保持 Blueprint 组件。
- 浏览器闭环：真实点击 Ingredient 回到对象文档顶部，再进入 Start developing；确认最终指南包含四种启动方式、Foundry 推荐方案、创建代码仓库、下一步加载数据和已选 `2.7`，末态保留在 Bootstrap in Foundry 区域且未触发下一步。
- 自动验证：`DeveloperConsole.test.ts` 19/19 通过；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0051 · 08:20–08:29

- 状态：已逐秒检查并完成复刻；检查范围严格止于 `frame_0509.png`，未查看 `frame_0510.png` 及之后画面。
- 逐秒画面事实：`frame_0500.png` 保持 Get started 的 Foundry 推荐方案；`frame_0501.png`–`frame_0502.png` 悬停并点击 Create code repository；`frame_0503.png` 打开创建仓库弹窗，默认 React 模板，展示 SDK package、Public client ID、未设置的 Application subdomain、两种 CI/CD 策略与 Next；`frame_0504.png`–`frame_0506.png` 点击模板选择器并短暂展开 React / Embedded Ontology React 两项，未改变选择；`frame_0507.png`–`frame_0508.png` 指针经过 SDK 与客户端信息；`frame_0509.png` 悬停默认的立即部署生产环境策略，未点击 Next。
- 功能实现：Create code repository 现已打开真实 Blueprint `Dialog`；模板使用 Blueprint `HTMLSelect`，支持 React 与 Embedded Ontology React；SDK 包名由应用 slug 生成，版本读取真实 ready SDK（当前 `0.1.0`），客户端 ID 读取真实活动 Public client；补齐未设置子域名说明、两项 Blueprint `Radio` CI/CD 策略与 Next。新增中英文完整文案和弹窗视觉样式。
- 浏览器闭环：真实打开弹窗，验证模板两项可切换并恢复 React；确认真实 `@coffee-operating-picture/sdk`、`0.1.0`、真实客户端 ID、公共客户端标签、子域名空态和 Next；切换两种 CI/CD 策略后恢复默认立即部署生产环境，最终仅悬停该行，未点击 Next。
- 自动验证：`DeveloperConsole.test.ts` 19/19 通过，新增 SDK 包名生成断言；根 TypeScript 全量检查通过；生产构建成功，4012 个模块完成转换，仅保留既有大 chunk 警告。

### 0052 · 08:30–08:39

- 状态：待逐秒推进。
- 下一步：只查看 `frame_0510.png` 至 `frame_0519.png`，从创建代码仓库弹窗的 React 模板、默认立即部署生产环境且 Next 尚未点击状态继续。

## 已识别但不提前跳转的后续界面

- 约 `00:50`：Coffee Operating Picture 深色样例应用。
- 约 `01:55`：Foundry Home。
- 约 `03:10`：Developer Console 与 New application 四步向导。

这些时间点只作为路线标记；实现与验收仍按上面的逐组顺序推进。
