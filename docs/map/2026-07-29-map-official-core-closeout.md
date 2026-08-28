# Map 官方核心能力收口日志（2026-07-29）

## 结论

截至 2026-07-29，当前系统已经完成 Map 官方核心分析主干的大部分能力，可以结束今天的开发。

按“用户能否完成官方核心地理分析工作流”统计，当前约完成 **85%**；按“Map Application、Workshop Map Widget、Control Panel 与所有配置细节完全同构”统计，约完成 **80%**。这两个比例是基于下方能力矩阵的工程判断，不代表官方认证，也不把仅有界面、仅有类型或仅有测试的能力算作完整完成。

当前不应宣称整个 Map 已 100% 完成。剩余工作已经从底层瓦片、对象加载和分析能力，收敛到 Workshop 配置面、少量资源发现/治理细节和真实数据正向验收。

## 官方核对范围

- [Map overview](https://www.palantir.com/docs/foundry/map)
- [Getting started and interface](https://www.palantir.com/docs/foundry/map/getting-started)
- [Map interface overview](https://www.palantir.com/docs/foundry/map/map-overview)
- [Core concepts](https://www.palantir.com/docs/foundry/map/core-concepts)
- [Visualize Ontology data](https://www.palantir.com/docs/foundry/map/visualize-objects)
- [Track displays](https://www.palantir.com/docs/foundry/map/visualize-tracks)
- [Add data to a map](https://www.palantir.com/docs/foundry/map/add-to-map)
- [Layer management](https://www.palantir.com/docs/foundry/map/layer-management)
- [Selection](https://www.palantir.com/docs/foundry/map/selection)
- [Histogram and filtering](https://www.palantir.com/docs/foundry/map/histogram)
- [Annotations](https://www.palantir.com/docs/foundry/map/annotations)
- [Navigation](https://www.palantir.com/docs/foundry/map/navigation/index.html)
- [Settings](https://www.palantir.com/docs/foundry/map/settings)
- [Map templates](https://www.palantir.com/docs/foundry/map/templates)
- [Workshop Map widget](https://www.palantir.com/docs/foundry/workshop/widgets-map)
- [Embed a Map template in Workshop](https://www.palantir.com/docs/foundry/map/widget/)
- [Map Control Panel](https://www.palantir.com/docs/foundry/map/control-panel)

## 已完成的官方核心主干

### 1. Map Application 界面与导航

- Layers、Find、Histogram、Info、Selection、Time Selection 与 Series 主界面均已存在。
- Select、Search Around、Draw、Capture、Measure、Annotate、Delete 主工具已进入统一工具栏。
- 平移、缩放、旋转、倾斜、键盘聚焦和恢复北向已实现。
- Capture 支持剪贴板与文件输出。

状态：**核心完成**。

### 2. Ontology 对象、空间绑定与大规模加载

- 对象图层来自当前 Ontology Object Type、ObjectSet 与已发布空间绑定。
- 点、线、面和时间轨迹不依赖业务对象硬编码。
- 普通对象、自动加载和 Martin Object Tile 加载方法统一受系统能力与策略控制。
- Object Tile 使用 ObjectSet 快照版本，PostgreSQL 空间瓦片与前端对象身份保持一致。
- Martin 固定承担大规模对象瓦片；Nominatim 固定承担地点搜索和边界数据。

状态：**核心完成**。

### 3. 对象显示、样式与图例

- 已覆盖点、图标、圆、线段、Geoshape、Heatmap、Track line、Track breadcrumb、Cluster、Choropleth、Timeline event 和对象级地理配准影像。
- 已有固定值、属性、Function、Time Series、颜色、透明度、大小、标签、Tooltip、缩放范围和图例配置。
- Track 支持 linear / last-known 插值与 max time gap。
- 显示配置与 Map Resource 一起保存，损坏或缺少 Ontology 契约时 fail closed。

状态：**核心完成**。

### 4. 图层管理

- 图层显示/隐藏、锁定、删除、重命名和拖拽排序已实现。
- 同一对象类型的选中对象可移动到新图层或已有图层。
- Display 可增加、移除和配置；图例标题与条目可控制。
- Overlay 与 Annotation 进入统一图层面板。

状态：**核心完成**。

### 5. 查找、添加对象与 Overlay

- 可搜索 Ontology 对象、筛选结果、添加选中或全部结果。
- 可按 Shape 空间相交查询对象。
- Find 支持图上对象、Nominatim 地点和经纬度定位。
- Map Layer Editor、Overlay Resource、GeoJSON、Raster、Vector、Heatmap 等运行链路已经存在。

状态：**核心完成，资源发现筛选仍有小缺口**。

### 6. Selection 与对象详情

- 点击、多选、框选、全选、按类型全选、反选和空间相交选择已实现。
- 锁定图层不会被画布、快捷键或相交 Shape 选中。
- Selection 面板覆盖 Properties、Series、Events、Ontology Functions 与 governed Actions。
- 属性固定、只看固定属性、Function 派生字段和对象上下文菜单已实现。
- 普通对象与 Martin Tile 对象进入同一选择模型。

状态：**核心完成**。

### 7. Histogram 与过滤

- 对象类型和属性聚合、Top values、Selected count、排序和分段加载已实现。
- 数值支持 none / equal-size / logarithmic 分箱。
- 日期支持 year / year-month / quarter / month / day 分箱。
- 行选择、范围选择、追加选择、Filter to、Filter out 和清除过滤已进入统一链路。

状态：**核心完成**。

### 8. 时间、Series、Events 与 View Latest

- Time Selection、时间范围、当前时间、时间透明度和 Series 面板已实现。
- Track line、breadcrumb 和 timeline event 与时间窗口联动。
- View Latest、轮询间隔、Time Series buckets、时区和时间格式已有 Map 设置。
- Control Panel 的默认轮询、最小轮询、默认/最大 Time Series 点数进入运行约束。

状态：**核心完成**。

### 9. Shapes、Measure、Annotations 与 GeoJSON

- 点、线、多边形、矩形、圆绘制和编辑已实现。
- Shape 支持 Buffer、Translate、Replace、Search within、选择相交对象、Ontology Geometry Action 和删除。
- Measure 支持 Metric、Imperial 与 Nautical。
- Text、Line、Polygon、Rectangle、Circle Annotation 及标题、备注、颜色、透明度、线宽、虚线、填充、Tooltip、周长、面积和线段/总长显示已实现。
- GeoJSON 面板可创建 Annotation。

状态：**核心完成**。

### 10. Search Around、Functions 与 Actions

- Search Around 候选来自当前 Logic Registry 与 Ontology link，不写死业务 Function。
- Function 按发布版本和参数契约执行，结果对象、关系边与 Measure 进入 Map。
- 对象 Action 与 Geometry Action 使用系统 Action Type、参数校验、审批和 proposal-only 链路。
- Workshop Map Action 默认值可来自实时文本变量或 Ontology 对象属性，且按当前 Workshop 项目过滤。

状态：**核心完成**。

### 11. Map Template

- 支持 Save as template。
- 支持 Object 与 scalar 参数。
- 支持 Ontology link Search Around 和 Function Search Around。
- 支持常量图层、仅样式图层、Overlay、Series 与界面配置。
- 支持 `objectRids` / `objectSetRid` URL 预载、参数对话框、重新生成和模板实例化。
- 支持嵌入 Workshop、变量参数映射、Scenario 变化后重新生成、已保存 Map RID 覆盖和 Map 创建事件。

状态：**代码主链完成；当前新加坡航运项目尚无可选择的已发布 Map Template，因此缺少该项目的完整正向浏览器验收**。

### 12. Map Resource、设置与治理

- Map 创建、Save As、后续 Save 和资源恢复已实现。
- Map Resource 保存图层、样式、视口、时间、Annotation、Overlay、Template 与设置。
- 用户设置覆盖 Metric / Imperial / Nautical 与 GeoJSON panel。
- Map 设置覆盖 polling interval、time series buckets、time zone、time format、light/dark theme 与 experimental labels。
- Control Panel 已覆盖默认视口、默认时间、默认单位、对象搜索限制、Search Around 限制、自动搜索、Tile 阈值和时间序列加载限制。

状态：**主体完成**。

## 剩余核心工作

### P0：Workshop Local Map Widget 完整官方配置面

当前 Workshop 本地 Map 主要还是“一个 ObjectSet + 经纬度/标签 + 基础视口/底图”的简化配置，尚未完全达到官方当前 Map Widget：

- 多 Object Layer，而不是单一 ObjectSet；
- 每个图层独立的 Input ObjectSet；
- 每层 Selected objects 双向变量；
- 每层可由 boolean 变量控制 visibility；
- 每层 lock；
- 每层多 Geometry 的新增、排序、删除与 loading method；
- 每层 Legend visibility；
- Workshop 内添加 Overlay layer；
- Draw options、颜色、透明度、shape output type；
- Drawn shapes / selected shape 双向变量；
- On drawn shape 事件；
- Single draw mode；
- 操作后 clear shapes。

这是剩余最大的官方功能块，建议下一工作日首先推进。

### P0：Workshop 无项目上下文刷新循环

- 已确认带有效项目上下文进入真实 Workshop 时页面稳定，Map Template 配置可用，浏览器无 error/warn。
- 直接刷新无项目上下文的 `section=workshop` 时仍出现 `Maximum update depth exceeded`。
- 今天已经加入 Workshop Resource Binding 的语义相等判断和稳定标量依赖，消除一条对象身份循环风险，但真实刷新证明仍存在第二条状态循环。
- 该问题不是 Map 分析内核缺失，但会影响 Workshop Map Widget 的可靠验收，不能标为已完成。

### P1：Overlay 资源发现筛选

- 当前 Overlay Picker 支持文本与 tag 匹配。
- 官方还提供按项目/文件夹路径和 Created by 筛选；当前界面未形成等价完整筛选面。

### P1：Control Panel 的剩余组织级外观治理

- 当前默认值、加载限制和平台托管底图开关已实现。
- 官方水印默认值/按组配置、完整自定义底图目录管理尚未看到同等完整能力。
- Mapbox/Bing 的产品专属 API Key 不作为本系统目标；本系统固定使用 Martin 与 Nominatim，但仍应保持同等级别的 provider policy、权限、健康检查和 fail-closed 行为。

### P1：真实数据正向验收

- 地理配准影像能力已经代码与运行时测试覆盖，但当前 Ontology 没有满足图片 URL + `geo:bounds.<属性 ID>` 契约的真实对象类型，因此只有 fail-closed 页面证据。
- 当前新加坡航运项目没有已发布 Map Template 资源，模板编辑、保存、实例化和 Workshop 变量映射尚缺同一真实项目的完整正向链路。

## 2026-07-29 最终验证

自动化：

- Shared / Workshop Map runtime / Map Action / Workshop binding 聚焦测试：27/27 通过。
- Workshop publish service：13/13 通过。
- `apps/foundry-web` TypeScript 全量 typecheck 通过。
- 全仓 TypeScript typecheck 通过。
- Map 相关文件继续满足 1200 行限制。

真实页面：

- 在已登录的 `Singapore Maritime Infrastructure Readiness` 草稿中打开真实 Map Widget。
- 切换到“导入 Map 模板”后，Action 配置从原先跨项目的 11 组收敛为当前项目的 6 组。
- 页面中不再出现 Flight 或 Windchill Action。
- Action 参数下拉可以选择真实 `Official MPA reporting and reference points · Reporting Point ID` 作为 Workshop 实时默认值。
- 真实项目上下文中的上述操作期间浏览器日志为零。
- 验收后已恢复“本地配置”，未保存、未发布草稿。
- 随后的无项目刷新再次复现 Workshop 状态循环；该问题已记录为 P0，未虚报全绿。

## 下一工作日唯一建议起点

先修复 Workshop 无项目上下文状态循环，使入口稳定；随后直接进入 **Workshop Local Map Widget 多图层与 Draw/Shape 变量契约**。不要再回头重写已经完成的 Martin、Nominatim、对象加载、Selection、Histogram、Track、Annotation 或 Map Template 内核。

## 今日停止点

今天到此结束。不继续扩功能、不重建数据库、不保存 Workshop 测试草稿、不宣称 Map 100% 完成。
