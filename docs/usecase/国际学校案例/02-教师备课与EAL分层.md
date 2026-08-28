# 教师备课与 EAL 分层

## 定位

教师备课与 EAL 分层是国际学校 AI 案例的第二个 UI 化项目。它面向教师、教学主任、EAL/SEN lead，把课程标准、单元主题和学生语言水平转化为可审核的备课草案、分层阅读材料、课堂活动和评价工具。

这个项目的重点不是替代教师，而是减少材料准备时间，并把学校课程标准、EAL 支持策略和教师审核状态纳入平台流程。

## 目标用户

| 用户 | 核心问题 |
| --- | --- |
| 学科教师 | 如何快速生成符合课程目标的 lesson plan 和材料？ |
| EAL Lead | 材料是否适合不同英语水平学生？ |
| SEN / Learning Support | 活动是否包含必要 accommodations？ |
| 教学主任 | 输出是否符合学校课程地图和评估要求？ |

## 平台能力

- 文档知识库：课程标准、单元计划、EAL/SEN 支持手册。
- 本体管理：结构化课程、单元、材料、rubric、学生语言水平。
- AIP 逻辑：生成备课草案、材料分层、rubric、课堂问题。
- 智能体工作室：配置 `Teaching Copilot`。
- 审计与状态：标记草稿、教师审核、发布状态。

## 数据与文档

首批数据：

- 示例课程标准：IB MYP Science、English Language Acquisition、Humanities。
- 示例单元：生态系统、可持续发展、身份与文化。
- EAL 分级描述：基础、标准、挑战。
- 示例学生画像：只使用合成数据，不使用真实学生。

首批文档：

- Curriculum map
- Unit planning template
- EAL strategy handbook
- SEN accommodations guide
- Assessment rubric examples

## 本体对象

| 对象 | 关键字段 |
| --- | --- |
| `CurriculumStandard` | id, framework, subject, grade, standardCode, description |
| `UnitPlan` | id, subject, grade, theme, objectives, assessmentMode, status |
| `LessonMaterial` | id, unitId, readingLevel, languageLevel, content, reviewStatus |
| `Rubric` | id, taskId, criteria, levels, languageSupport |
| `EALProfile` | id, level, descriptors, recommendedSupports |

## AIP 逻辑

| 函数 | 输入 | 输出 |
| --- | --- | --- |
| `generateUnitPlanDraft` | 课程标准、主题、年级 | 单元计划草案 |
| `differentiateReadingMaterial` | 原文、语言水平 | 三档阅读材料 |
| `generateAssessmentRubric` | 学习目标、任务类型 | rubric 草案 |
| `suggestEALSupports` | 活动、语言水平 | EAL 支持建议 |

## 智能体

`Teaching Copilot`

能力边界：

- 输出默认是草稿。
- 不直接发布给学生。
- 必须显示所依据的课程标准或教师输入。
- 对 SEN accommodation 只做建议，不能替代专业判断。

## 场景化用例

### 用例 1：MYP Science 生态系统单元分层

触发：Grade 7 MYP Science 老师准备讲 `ecosystem interdependence`，班级里有不同英语水平的学生，需要在同一教学目标下准备三档阅读材料。

输入：
- 课程框架：IB MYP Science。
- 单元主题：ecosystem interdependence。
- 学习目标：解释食物网、能量流动、物种相互依赖。
- 语言水平：基础、标准、挑战。
- 教师约束：45 分钟课堂、包含小组讨论和 exit ticket。

系统应做：
- 生成 lesson plan 草案，明确学习目标、活动流程、评价方式和所依据课程标准。
- 把核心阅读材料拆成三档，但保持同一学科概念，不把基础版降成常识读物。
- 标注每档材料的关键词、句型负荷、图示建议和教师提问句。
- 生成 EAL Lead 复核清单，提示哪些词汇可能需要预教。

输出示例：
- `UnitPlan.status = draft`
- `LessonMaterial.reviewStatus = teacher_review_required`
- 三档材料：Foundation / Standard / Challenge。
- Formative assessment：exit ticket + 观察清单。

### 用例 2：EAL Lead 复核材料是否过度简化

触发：EAL Lead 查看 AI 生成的基础版阅读材料，发现语言更简单了，但食物网中的 `producer / consumer / decomposer` 概念被弱化。

系统应做：
- 对比三档材料中的核心概念覆盖。
- 标记“语言简化导致概念遗漏”的风险。
- 建议补充图示、词汇表和句型框架，而不是删掉关键学科词汇。

输出示例：
- 风险提示：基础版缺少 `decomposer` 与能量循环关系。
- 建议修改：保留核心术语，增加双语词汇表和图示。
- 审核状态：`eal_review_changes_requested`。

### 用例 3：教学主任检查课程地图一致性

触发：Teaching and Learning Director 想确认 AI 生成材料是否符合学校课程地图，而不是只看起来完整。

系统应做：
- 把 lesson plan 与 CurriculumStandard、UnitPlan template 和 assessment rubric 对齐。
- 显示每个活动支持哪个学习目标。
- 标出缺失项，例如没有体现探究问题、ATL skill 或形成性评价。

输出示例：
- 标准映射表。
- 缺口清单：missing inquiry question / assessment evidence incomplete。
- 发布建议：未通过教学主任复核前不能发布到 LMS。

## UI 化范围

第一版 UI 只需要建设四个区域：

1. 输入区：选择课程、年级、主题、语言水平。
2. 生成结果：单元计划、活动、材料、rubric。
3. 分层材料：基础、标准、挑战三个版本并排比较。
4. 审核状态：教师审核、EAL lead 复核、可发布状态。

暂不做：

- 不做真实 LMS 发布。
- 不做学生个人能力预测。
- 不做自动评分。
- 不做真实学生 SEN 记录读取。

## 验收标准

- 输入 MYP Science 主题后生成结构完整的 lesson plan。
- 同一阅读材料可生成三档语言难度。
- 输出包含 EAL 支持建议和教师审核状态。
- 系统不会把生成内容标记为已发布或已审核。
