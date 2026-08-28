# Map 官方能力推进日志（2026-07-29）

## 记录规则

- 本日志是当前 Map 官方能力补齐的持续记录；每完成一段能力、测试或真实界面验收后及时更新。
- 以 Palantir 官方 Map 文档、当前代码、当前数据库与真实运行态页面为准。
- Map 业务能力必须来自系统 Ontology Objects、ObjectSets、Functions 和 Action Types，不写死船舶、天气或演示对象。
- 对象瓦片固定使用 Martin 链路，地点搜索与边界数据固定使用 Nominatim 链路。
- Map TypeScript/TSX/CSS 单文件不得超过 1200 行。

## 官方参考

- [Loading methods](https://www.palantir.com/docs/foundry/map/objects-loading-methods/)
- [Selection](https://www.palantir.com/docs/foundry/map/selection/)
- [Shapes](https://www.palantir.com/docs/foundry/map/shapes/)

## 2026-07-29 已完成

### 对象瓦片与加载方法

- Object Tile Provider URL 绑定 ObjectSet 的 `generatedAt` 快照版本，避免刷新期间对象 ID 与瓦片内容漂移。
- PostgreSQL 瓦片查询按 `indexed_at <= objectSetGeneratedAt` 读取同一快照。
- Provider 刷新由服务端能力与策略控制，不在 UI 写死刷新规则。
- Tile/Auto/Object 的有效加载方式由发布的空间绑定、Searchable、Provider、显示类型和样式能力统一计算。
- Tile 不兼容原因在图层样式界面明确显示并 fail closed，不使用静默回退。

### Selection

- 单击选择、多选、全选、当前类型全选、反选、相交选择、Shift 框选和绘制选择均已进入统一选择模型。
- Shift 框选不再只查询旧的普通点图层；当前同时覆盖：
  - 普通 Object 点图层；
  - Martin Object Tile 点与面图层；
  - Map 标注图层。
- 框选结果统一经过 `mapHitSelection`，共同执行图层可见性、锁定、过滤、对象身份和去重规则。
- 右键对象菜单补齐“选择当前类型的全部对象”。
- Tile 选择在官方不兼容操作上明确禁用：从选择创建 Shape、过滤到选择、Search Around。

### Shapes

- 已存在并确认真实实现：
  - 点、线、多边形、矩形、圆绘制；
  - 顶点编辑；
  - Buffer；
  - Translate；
  - Replace；
  - Search within；
  - Ontology geometry Actions；
  - Delete。
- “选择相交对象”原先只扫描浏览器内普通对象，现已补为双路径统一能力：
  - 普通对象继续使用本地精确几何相交；
  - Martin Tile 对象通过系统 ObjectSet 空间过滤查询。
- Tile 相交查询使用当前项目作用域、图层成员过滤、排除对象过滤和活动 Shape 几何。
- 查询仅绑定当前可见且实际以 Tile 渲染的空间显示，不会因 Provider 中存在隐藏绑定而选中未显示几何。
- ObjectSet 查询结果转换为统一 `MapSelection`，保留对象类型、对象 ID、空间绑定、图层 ID、对象记录和 `renderSource: tile`。
- 多图层查询原子完成；失败时不提交部分选择，并在 Shapes 工具栏显示错误状态。

### Search Around 与 Functions

- Search Around 候选来自受治理的 Logic Registry，不写死 Function。
- 按发布版本执行，标量输入由系统定义生成。
- Function 结果、关系边与测量结果进入统一 Map 结果链路。
- Tile 对象因官方加载方式限制，不开放 Search Around。

## 验证证据

### 自动化

- Selection 聚焦测试：19/19 通过。
- Shapes / Spatial / Loading 聚焦测试：40/40 通过。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- `git diff --check` 对 Map 改动通过。

### 文件体量

- `MapAppView.tsx`：732 行。
- `useMapAppController.ts`：1154 行。
- `mapLoadingMethod.ts`：339 行。
- `useMapShapeSelectionRuntime.ts`：91 行。
- `mapShapeSelectionService.ts`：88 行。
- `MapToolbar.tsx`：431 行。
- 当前涉及的 Map 文件均低于 1200 行。

### 真实运行态

- 真实 Map 资源：`新加坡海事与天气综合态势案例`。
- `Vessel position observation` 显示已映射 1125 个对象。
- 时间轴绑定真实 `VesselPositionObservation / Observed at`。
- 实际点击地图对象 `S23` 后，右侧正确显示：
  - `WeatherObservation` 对象类型；
  - 系统对象标识；
  - `longitude:latitude` 空间绑定；
  - 真实对象属性。
- 未出现 `object not found`。
- 浏览器日志无 error。
- 绘制菜单可见点、线、多边形、矩形和圆五种官方绘制模式。
- 在真实 Map 画布完成矩形 Shape 创建，活动 Shape 工具栏正确出现：
  - 修改形状；
  - 选择相交对象；
  - 在形状内搜索；
  - 删除形状。
- 实际执行“选择相交对象”后未出现空间查询失败或浏览器 error；验收 Shape 随后已从画布删除。

## 当前边界与下一段

- 本日志不宣称整个 Map 已完成；官方 Map 能力仍需逐页审计。
- 下一段优先继续验证 Shapes 的真实画布操作，然后进入官方 Annotations / Histogram and filtering 差距审计。
- 每段完成后继续在本文件追加日期、实现、测试和真实页面证据。

## 2026-07-29 Annotations 官方样式与测量推进

官方依据：

- https://www.palantir.com/docs/foundry/map/annotations/
- https://www.palantir.com/docs/foundry/map/histogram/

本段完成：

- Annotation 样式契约补齐并持久化：
  - 文字内容可选择只显示标题或同时显示标题与备注；
  - 文字描边颜色；
  - 位置点显示；
  - Tooltip 显示；
  - 多边形填充开关；
  - 线/多边形颜色、透明度、线宽和虚线样式。
- Annotation 按文本、线、多边形、矩形和圆形类型归入左侧图层面板；同类型标注共享一套图层样式。右侧“选中对象”只保留标题、备注和几何编辑，职责与官方设计一致。
- 补齐官方 Annotation 测量显示：
  - 线长度：不显示、逐段、总计；
  - 多边形周长：不显示、逐段、总计；
  - 多边形面积显示开关；
  - 圆形周长只提供总计，避免将渲染近似圆的内部离散段暴露为用户线段。
- 测量单位由现有 Map 用户设置决定，统一支持公制、英制和海里制。
- 测量计算位于独立通用模块，Annotation 样式与 Map 资源一起保存；旧资源缺少新字段时使用确定性的官方默认值。
- 测量标签通过统一 MapLibre GeoJSON Source 和 Symbol Layer 渲染，并进入 Annotation 点击、框选与 Tooltip 交互层集合。
- Annotation 通用模型现在拒绝零长度线、零面积矩形/多边形、零半径圆和无可见内容的文本标注；资源恢复与保存构建器使用同一校验，退化记录不会继续进入画布或再次落库。

自动化证据：

- Annotation / Measurement / Resource / Selection 聚焦测试：40/40 通过。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- `git diff --check` 通过。
- `useMapToolsRuntime.ts` 1040 行，当前涉及的 Map 文件仍低于 1200 行。

真实页面与持久化证据：

- 在真实 `新加坡海事与天气综合态势案例` Map 画布创建有效矩形标注，橙色填充、`5.69 km²` 面积标签和 `9.54 km` 周长标签均可见。
- 左侧图层面板显示 `矩形标注 / 1 个标注`；图层样式面板中的颜色、填充、透明度、线宽、线型、周长、面积和 Tooltip 控件均真实可用。
- 标注标题保存为 `港区官方测量验收`；数据库中的系统 Map 资源只保留一个有效 Annotation，坐标为两个不同经纬度点。
- 两次重新载入 Map 后，矩形、面积、周长、共享图层样式和标题均恢复；浏览器日志无 error/warn。
- 在真实画布对同一点连续点击两次尝试创建矩形时，标注数量保持为 1，未产生“未命名标注”，证明零面积校验在运行路径生效。

## 2026-07-29 Capture 与 Navigation 官方对齐

官方依据：

- https://www.palantir.com/docs/foundry/map/getting-started/
- https://www.palantir.com/docs/foundry/map/navigation/index.html

本段完成：

- 顶部工具栏从非官方的“导出”命名收敛为官方 `Capture / 捕获`，仍保留复制到剪贴板和下载文件两种真实截图输出。
- 主 Map 恢复官方 Navigation 交互：
  - 按住 Ctrl（Windows）或 Cmd（macOS）拖动可旋转和倾斜；
  - 最大俯仰角为 60°；
  - 左下角 Navigation Control 启用方向指南针；
  - 原有缩放与 `0` 键聚焦选中对象/全图能力不变。
- `MapViewState` 增加可选 `bearing` 和 `pitch`，同时写入用户作用域的本地视角与系统 Map 资源；旧资源缺少两个字段时仍按北向、俯视状态恢复。
- bearing 仅接受 `[-180, 180]`，pitch 仅接受 `[0, 60]`；损坏或越界的资源视角 fail closed。
- 将视角资源解析从接近上限的 `mapResource.ts` 提取为完整的 `mapViewportResource.ts` 子模块，主文件回落到 1173 行。

自动化证据：

- Navigation / Viewport / Resource / Annotation / Architecture 聚焦测试：68/68 通过。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- `git diff --check` 通过。
- Map 架构 1200 行硬门槛通过。

真实页面与持久化证据：

- 真实 Map 工具栏显示 `捕获`，页面 DOM 出现官方指南针控件 `Drag to rotate map, click to reset north`。
- 在真实画布执行 Ctrl 拖动后，地图成功旋转并倾斜到 `bearing=-170.82089676745014 / pitch=60`；系统 Map 资源中的 viewport 同步保存该值。
- 重新载入真实 Map 后，旋转与 60° 俯仰状态恢复，1125 个 Vessel 对象、天气叠加层和矩形测量标注仍正常显示。
- 验收结束后已将系统 Map 资源恢复为 `bearing=0 / pitch=0`，避免改变用户后续默认观察方向。
- 浏览器页面日志无 error/warn。

## 2026-07-29 Ontology 对象级地理配准影像

官方依据：

- https://www.palantir.com/docs/foundry/map/integrate-objects/

本段完成：

- 新增对象 display `georectified-image`，不复用独立 Raster Overlay，也不存在静态图层回退。
- 能力仅从当前 Ontology 元数据推导，并同时要求：
  - 图片属性类型为 `String`；
  - 边界属性类型为 `geoshape`；
  - 边界属性带有 `kind=geo / name=bounds.<图片属性 ID>` 类型类；
  - 边界属性已发布 WGS84 shape binding。
- Map 资源显式保存图片 URL 属性、边界属性、shape binding 与缩放范围；元数据或配置不完整时 fail closed。
- 对象值运行时只接受官方列出的图片扩展名，并拒绝非 HTTP(S) 协议、非四边形、非单环、自相交、重复顶点或非顺时针边界。
- 官方从左下角开始的顺时针四角顺序会转换为 MapLibre Image Source 所需的左上、右上、右下、左下顺序。
- 每个对象影像使用独立 Image Source 与 Raster Layer；同一 display 使用统一 GeoJSON 命中层和选中轮廓，继续进入现有对象选择、过滤、时间透明度和图层排序链路。
- 图层样式面板新增地理配准影像编辑器，可在 Ontology 已发布的合法 URL/边界属性对之间选择。

自动化证据：

- Georectified image / Display capability / Resource / Runtime 聚焦测试：50/50 通过。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- `git diff --check` 通过。
- `mapResource.ts` 当前 1188 行，本段涉及的 Map TypeScript/TSX 文件均低于 1200 行。
- 全仓 `architecture:check` 当前仍被 Map 之外的既有治理问题和同事正在推进的阿里云部署规则阻断；输出中没有本段 Map 文件或对象影像能力错误。

真实页面证据：

- 在真实 `新加坡海事与天气综合态势案例` Map 中打开 `Maritime reporting point` 的“添加显示”目录，已出现“地理配准影像”官方能力条目及契约说明。
- 当前该对象类型没有发布图片 URL 与 `geo:bounds.<属性 ID>` geoshape 契约，因此条目真实处于禁用状态；未创建演示对象、未伪造属性，也未退回 Raster Overlay。
- 返回并重新载入真实 Map 后，`Vessel position observation` 仍显示 1125 个对象，浏览器日志无 error/warn。
- 当前真实 Ontology 中尚无满足契约的对象类型，因此正向影像渲染由运行时测试覆盖，真实页面只确认了系统能力发现与 fail-closed 状态；后续应在业务数据真正发布该契约后完成正向页面验收。

## 2026-07-29 Map Templates 与 Workshop Map Widget

官方依据：

- https://www.palantir.com/docs/foundry/map/templates/
- https://www.palantir.com/docs/foundry/map/widget/

本段完成：

- Workshop Map 模板继续从已发布的项目资源和模板参数实例化，不要求额外绑定本地 ObjectSet；本地 Map 模式仍保留 ObjectSet 变量校验。
- Map Action 表单参数可绑定 Workshop 实时变量作为初始值：
  - 文本输入组件的当前值；
  - ObjectSet 变量中首个实时对象的已发布属性。
- 初始值只用于打开受治理 Action 表单，用户提交前仍可检查和修改；实际执行继续走系统 Action Type、参数校验、审批和提案链路。
- Action 候选项按当前 Workshop 项目严格过滤；无项目上下文、跨项目 Action、未知 Action、未知参数、未知文本组件或未知对象属性均 fail closed。
- Map 创建事件、选中对象输出、可见对象输出、Scenario 变更后重建、底图与图层面板、直方图、序列面板、保存设置和剪贴板捕获继续沿用现有 Workshop Map Widget 契约。
- 所有绑定均来自当前 Workshop 配置、Ontology 元数据、项目资源与 Action Registry，没有写死船舶、天气、Action ID 或业务参数值。

自动化证据：

- Shared / Workshop Map runtime / Map Action 聚焦测试：24/24 通过。
- Workshop publish service：13/13 通过，包含合法实时文本默认值与跨项目 Action 拒绝。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- 全仓 TypeScript typecheck 通过。
- `git diff --check` 通过。

真实运行与页面证据：

- API ready、API health、Map health 与 Workshop Web 页面均返回 200。
- 已登录真实 `Singapore Maritime Infrastructure Readiness` 草稿中的 Map Widget 可进入配置面板；本地配置、Martin 托管矢量瓦片、经纬度属性和活动对象绑定均由真实系统状态显示。
- 第一次切换模板模式时恰逢 Vite HMR 窗口，动态模块请求短暂失败并被前端错误边界接住；随后模块直接请求恢复 200，未保存测试草稿。
- 页面刷新后项目上下文被当前 Workshop 入口重置，并暴露 `Workshop` 的既有 `Maximum update depth exceeded` 警告；因此本段不把该次模板切换计作完整正向页面验收，也不宣称页面日志全绿。
- Action 项目过滤与默认值链路已由自动化测试、类型检查和发布校验完整覆盖；后续先由 Workshop 主线修复无项目上下文的状态循环，再从稳定项目上下文补一次无 HMR 干扰的可见验收。

## 2026-08-02 Workshop Map Auto / Tile / Object 有界检查点

本检查点仅记录 Workshop Map 对象图层加载方法 Phase A-C 的已验证范围，不代表 Map 或 Workshop Map 已全部完成。

官方依据：

- https://www.palantir.com/docs/foundry/map/objects-loading-methods
- https://www.palantir.com/docs/foundry/workshop/widgets-map

官方语义与配置对齐：

- 加载方法统一为官方 `Auto`、`Tile`、`Object`；旧配置 `all` 迁移为 `object`，旧 `viewport` 迁移为最接近且安全的 `auto`。
- 点显示使用 canonical published spatial binding：规范配置为 `geometrySource: { type: "geopoint", bindingId }`；旧经纬度字段仅保留读取兼容，新配置同时保存 binding ID 与派生经纬度字段，以兼容当前对象渲染器。
- 图层目录只读取当前项目中 `loadMapOntologyCatalog(...).canonicalObjectTypes` 返回的已发布对象类型，不合并本地草稿或伪造绑定。
- 显式 `Tile` 不可用时 fail closed，并展示可翻译的不可用原因；`Auto` 在瓦片能力不满足时回落到 `Object`，不会静默渲染空图层。

受治理的瓦片资格与复用链路：

- Workshop 复用现有 `useMapObjectTileProviders`、`useMapObjectTileRuntime`、`mapHitSelection`、`updateMapSelections` 和 `useMapSelectionHydration`，没有另建 provider、请求竞态处理或选择 hydration 实现。
- provider 请求只使用当前 `resourceBinding.projectId`；缺少项目范围时不请求 catalog/provider，也不产生选择输出。
- ObjectSet 只有在 `state=ready`、`totalMode=exact` 且 `returned === total === records.length` 时才成为 `complete_explicit` membership；任何 partial、估算或不一致状态均 fail closed。
- Workshop provider candidate 固定使用 `membershipMode: "explicit"`，并将精确成员转换为 `object_ids` filter；不允许退化为无边界的 `all`。
- Tile 命中仅接受当前 Workshop tile layer、匹配 canonical object type 且 binding ID 属于当前显示的受管 feature；完整对象必须经当前项目范围内的 hydration 返回后，才进入 selected ObjectSet 输出。404 选择沿用共享清理行为，其他错误只暴露翻译后的治理错误，不泄露原始后端错误。

真实浏览器与验证证据：

- 已登录 Workshop 页面中，临时本地图层从已发布 catalog 自动解析出真实 `reported-position (longitude / latitude)` 空间绑定。
- 配置显示 `Auto`，实际有效方法为 `Object`；`Tile` 明确禁用并显示两个真实 blocker：该绑定未启用 `Searchable`，且当前没有 object-tile provider。
- 上述 Object fallback 在地图上稳定显示 10 个真实 reported points；这证明当前配置、catalog、诊断和 Object 渲染链路可用，但不作为 Tile 正向 E2E 证据。
- Phase A 聚焦测试：5 个文件、34 项通过；Phase B：6 个文件、26 项通过；Phase C：7 个文件、25 项通过，最终选择修复后定向复核 4 个文件、10 项通过。各阶段集合存在重叠，不合并计数。
- Phase C 后生产构建通过，生成的 Workshop 产物为 289,556 bytes；浏览器运行态地图 ready 且 10 个对象点可见。`git diff --check` 对本段改动通过后方可收口。
- 当前全局 typecheck 仍受并行、与本段无关的测试文件阻塞：`useSynchronizedMapLayers.test.tsx` 缺失 `@testing-library/react` 类型并有 `current` 隐式 `any`；`MapPointDisplayEditor.test.tsx` 使用了当前 mapping 不接受的 `inputMin`。本段未越界修改这些文件，因此不宣称当前全局 typecheck 通过。

当前环境边界与下一步路由：

- 当前数据库中 `Searchable` spatial binding 数量为 0，因此无法完成真实 Tile 正向 E2E；本轮没有修改数据库或 Ontology，也没有创建演示绑定。
- 下一优先项依次为 Workshop Geoshape tile path、按 geometry 类型校准 zoom 行为，以及在真实业务 Ontology 中发布 `Searchable` spatial binding 后完成正向 Tile E2E。
- 发布或修改真实 `Searchable` spatial binding 会改变 Ontology / 外部状态，必须获得单独授权后再执行。

## 2026-08-02 Workshop Geometry 与 display zoom 有界检查点

本段继续依据官方 Workshop Map Widget 与 Map object loading 文档：Workshop Geometry 支持 `Geopoint`、`Geoshape`，受支持 geometry 可配置 beta `Auto`、`Tile`、`Object` 加载方法；Map display 的 zoom levels 决定该显示生效的视图缩放范围。本检查点不代表真实 Geoshape 或 Tile live E2E 已完成。

配置与治理边界：

- canonical `geometrySource` 现在同时支持 `{ type: "geopoint", bindingId }` 与 `{ type: "geoshape", bindingId }`。Geoshape 候选只来自当前项目 canonical published ObjectType 的 `spatial.shapeBindings`；`propertyId` 只由选中 binding 派生，不从普通 geoshape property 伪造。
- `geoshapePropertyId` 和旧经纬度属性对仅作为无 canonical geometry source 时的读取兼容。只要配置了 canonical source，kind/source 类型不匹配、binding 缺失或歧义都 fail closed，不再回退到 legacy property。
- Point 与 Geoshape canonical binding 均校验 WGS84：非 `SRID 4326` 或非 `longitude_latitude` axis order 不进入对象渲染或 Tile candidate。
- 每个 Point/Geoshape display 支持 canonical `zoom: { min, max }`。parser 将两端约束到 `0..24`、取整，并在 `max < min` 时将 max 收敛到 min，避免倒置范围产生不确定行为。
- Object marker、Object Geoshape 和 visible-object output 使用同一当前 zoom 过滤结果；zoom 范围外的 geometry 不渲染，也不计入 visible ObjectSet 输出。
- Geoshape Tile adapter 生成独立 Map `MapGeoshapeDisplay`，保留 display zoom，并直接复用 `useMapObjectTileProviders`、`useMapObjectTileRuntime`。exact explicit membership、project scope、canonical、`Searchable` 与 provider 条件保持不变，partial membership 继续 fail closed。
- Tile selection hit 对 Point 与 Geoshape 都验证当前 layer、canonical object type 和当前 display binding ID；未经项目范围 hydration 的 tile feature 不进入 selected ObjectSet 输出。

UI、依赖与自动化证据：

- Point 与 Geoshape 共用同一 zoom range 编辑行为。`MapZoomRangeEditor` 已从 `MapLayerControls.tsx` 抽为轻量独立组件，现有独立 Map 编辑器也改用该组件；Workshop 源码对 `MapLayerControls` 的直接依赖数量为 0，未恢复先前的大 UI 依赖。
- 独立聚焦测试 8 个文件、54 项通过，覆盖 parser clamp/order、legacy 映射、binding missing/ambiguous/type mismatch、WGS84、zoom 边界、Object render 与 visible output、fake eligible Geoshape tile candidate/runtime、Geoshape tile hit 和 zoom editor 可见文本。
- 当前生产构建通过；Workshop 产物为 292,394 bytes。Map/Workshop health 为 ready。
- 当前全局 TypeScript typecheck 仍被并行、与本段无关的 `MapPointDisplayEditor.test.tsx` 阻塞：测试 fixture 对 `mapping: "none"` 使用了类型不接受的 `inputMin`。本段没有越界修改该测试，因此不宣称全局 typecheck 通过。

真实浏览器证据与未验证边界：

- 当前 canonical ObjectType 没有 published shape binding，Geoshape 在 Workshop 配置中真实处于 disabled 状态并显示能力不可用；没有创建演示 binding，也没有修改数据库或 Ontology。
- 对真实 Point display 将 `minZoom` 从 `0` 调整为 `12` 后，当前缩放级别下 marker 数量从 10 变为 0；恢复为 `0` 后重新显示 10 个真实 marker。页面与 Map health 保持 ready。
- 上述浏览器证据验证了 Point zoom、禁用态和回归链路，不构成真实 Geoshape object render、Geoshape Tile 或 Point Tile 的正向 live E2E。

下一官方差距路由：

- 下一批先只读审计 Workshop Map Interface 能力：legend panel 配置、base layer picker、selection panel、viewport bounds-follow，以及从 Workshop widget 进入完整 Map 的 transition。
- 审计后再按当前实现与官方契约将差距分为 P0/P1，选择最小安全批次；在审计前不预设这些项目均为缺陷，也不扩张 Ontology 或数据库状态。
