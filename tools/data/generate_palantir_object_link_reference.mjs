import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const reviewedOn = "2026-07-25";
const root = path.join(
  process.cwd(),
  "docs",
  "ontology",
  "object-and-link-types",
  "official-reference"
);
const officialRoot = "https://www.palantir.com/docs/foundry/object-link-types";

const pages = [
  ["reference", "type-reference", "Types reference", "Ontology 属性和值的基础类型、支持边界与序列化约束。"],
  ["object-types", "object-types-overview", "Object types overview", "对象类型、对象实例、对象集合与支撑数据源的核心语义。"],
  ["object-types", "create-object-type", "Create an object type", "创建向导的数据源、元数据、属性、键、动作、保存位置与暂存发布流程。"],
  ["object-types", "edit-object-type", "Edit object types", "对象类型元数据、数据源、属性和配置的后续编辑边界。"],
  ["object-types", "enable-gotham-integration", "Enable Gotham integration", "Gotham 集成开关、前置条件和对象类型行为。"],
  ["object-types", "create-ontology-objects-from-gaia", "Create Ontology objects from Gaia", "从 Gaia 创建对象时的数据、权限和建模流程。"],
  ["object-types", "object-type-metadata", "Object type metadata", "名称、复数名称、API 名、RID、状态、可见性、索引和写回元数据。"],
  ["properties", "properties-overview", "Properties overview", "属性作为对象类型字段的语义、数据映射和用户应用表现。"],
  ["properties", "edit-properties", "Edit object type properties", "属性创建、映射、主键/标题键与编辑器交互。"],
  ["properties", "value-formatting", "Add value formatting", "属性值格式化的配置入口、格式规则和展示行为。"],
  ["properties", "conditional-formatting", "Add conditional formatting", "条件格式的规则、优先级和应用展示。"],
  ["properties", "property-metadata", "Property metadata", "属性 API 名、显示名、类型、状态、可见性和映射元数据。"],
  ["properties", "edit-only-properties", "Edit-only properties", "无支撑列但可通过 Action 编辑的属性。"],
  ["properties", "required-properties", "Required properties", "必填属性的约束、已有数据兼容和 Action 行为。"],
  ["properties", "mandatory-control-properties", "Mandatory control properties", "强制控制属性及安全策略传播。"],
  ["properties", "base-types", "Base types", "属性基础类型、允许的值和兼容性约束。"],
  ["properties", "property-reducers", "Property reducers", "多源属性归并与 reducer 配置。"],
  ["properties", "derived-properties", "Derived properties", "派生属性的表达、依赖和计算边界。"],
  ["structs", "structs-overview", "Structs overview", "Struct 类型、字段与对象属性的组合语义。"],
  ["structs", "create-struct-type", "Create a struct type", "Struct 创建流程和必要元数据。"],
  ["structs", "edit-struct-type", "Edit struct types", "Struct 类型和字段的编辑流程。"],
  ["structs", "struct-automapping", "Automapping struct types", "Struct 字段自动映射规则和例外。"],
  ["structs", "struct-shared-properties", "Structs and shared properties", "Struct 与共享属性的组合和复用约束。"],
  ["structs", "struct-main-fields", "Designate struct main fields", "Struct 主字段配置及默认展示。"],
  ["shared-properties", "shared-property-overview", "Shared properties overview", "共享属性的复用语义、适用范围和治理。"],
  ["shared-properties", "create-shared-property", "Create shared properties", "共享属性创建流程和基础契约。"],
  ["shared-properties", "edit-shared-property", "Edit shared properties", "共享属性修改及对实现对象类型的影响。"],
  ["shared-properties", "use-shared-property", "Use shared properties on object types", "对象类型实现共享属性的映射流程。"],
  ["shared-properties", "shared-property-metadata", "Shared property metadata", "共享属性标识、类型、状态和显示元数据。"],
  ["link-types", "link-types-overview", "Link types overview", "一条双向关系、两个独立 side 与基数语义。"],
  ["link-types", "create-link-type", "Create a link type", "一对一/一对多/多对多关系创建和键映射。"],
  ["link-types", "edit-link-types", "Edit link types", "关系元数据、side 和支撑数据的编辑边界。"],
  ["link-types", "link-type-metadata", "Link type metadata", "关系 RID、状态、基数、键及每个 side 的显示/API 元数据。"],
  ["link-types", "allow-editing", "Allow users to edit objects and links", "通过 Action 开放对象与关系编辑的治理流程。"],
  ["value-types", "value-types-overview", "Value types overview", "Value Type 的复用、约束和属性绑定语义。"],
  ["value-types", "create-value-type", "Create a value type", "Value Type 创建、基础类型和约束配置。"],
  ["value-types", "use-value-type", "Use value types", "在属性上应用 Value Type 的流程。"],
  ["value-types", "value-types-versions", "Value type versions", "Value Type 版本和兼容性。"],
  ["value-types", "value-types-permissions", "Value type permissions", "Value Type 的查看与管理权限。"],
  ["value-types", "value-type-constraints", "Value type constraints", "允许值、范围、格式等约束。"],
  ["metadata", "metadata-typeclasses", "Type classes", "跨类型语义分类及应用发现能力。"],
  ["metadata", "metadata-render-hints", "Render hints", "面向应用的渲染提示元数据。"],
  ["metadata", "metadata-statuses", "Statuses", "实验、活跃、弃用等生命周期状态。"],
  ["metadata", "type-groups", "Object type groups", "对象类型分组的组织和筛选行为。"],
  ["metadata", "marketplace-ontology-types", "Marketplace Ontology types", "将 Ontology 类型加入 Marketplace 产品的边界。"]
];

const byCategory = new Map();
const categoryTitles = new Map([
  ["reference", "Types reference"],
  ["object-types", "Object types"],
  ["properties", "Properties"],
  ["structs", "Structs"],
  ["shared-properties", "Shared properties"],
  ["link-types", "Link types"],
  ["value-types", "Value types"],
  ["metadata", "Metadata"]
]);
for (const page of pages) {
  const categoryPages = byCategory.get(page[0]) ?? [];
  categoryPages.push(page);
  byCategory.set(page[0], categoryPages);
}

await mkdir(root, { recursive: true });

for (const [category, slug, title, focus] of pages) {
  const directory = path.join(root, category);
  await mkdir(directory, { recursive: true });
  const status = slug === "create-object-type" ? "进行中" : "待逐页审计";
  const content = `# ${title}

- 官方来源：${officialRoot}/${slug}/
- 基线日期：${reviewedOn}
- 对齐状态：${status}
- 参考方式：结构化摘要与实现映射；不在仓库中镜像官方整页正文。

## 本页关注点

${focus}

## 官方行为清单

- [ ] 提取页面结构与入口。
- [ ] 提取字段、默认值和校验。
- [ ] 提取交互状态、空状态和错误状态。
- [ ] 提取暂存、保存、发布与权限边界。

## 当前实现映射

- 待审计。

## 差距与验收证据

- 待补充代码位置、自动化测试和运行态截图证据。
`;
  await writeFile(path.join(directory, `${slug}.md`), content, "utf8");
}

for (const [category, categoryPages] of byCategory) {
  const categoryTitle = categoryTitles.get(category) ?? category;
  const rows = categoryPages
    .map(([, slug, title]) => `- [${title}](./${slug}.md)`)
    .join("\n");
  await writeFile(
    path.join(root, category, "README.md"),
    `# ${categoryTitle}\n\n${rows}\n`,
    "utf8"
  );
}

const indexRows = Array.from(byCategory.entries())
  .map(([category, categoryPages]) => {
    const categoryTitle = categoryTitles.get(category) ?? category;
    const rows = categoryPages
      .map(([, slug, title]) => `  - [${title}](./${category}/${slug}.md)`)
      .join("\n");
    return `- [${categoryTitle}](./${category}/README.md)\n${rows}`;
  })
  .join("\n");

const index = `# Palantir Object and link types 官方参考基线

基线日期：${reviewedOn}

此目录逐页记录 Palantir Object and link types 官方文档与当前平台实现的对应关系。
官方页面可能持续更新，因此每个页面文件都保留官方链接、基线日期、对齐状态、
行为清单、实现位置和验收证据。仓库不镜像官方整页正文。

## 对齐规则

1. 官方页面是界面结构、字段语义和操作顺序的首要参考。
2. 所有真实选项必须来自当前租户、项目、Ontology 和数据源能力，禁止硬编码业务身份。
3. “Create” 只暂存 Ontology 变更；右上角 “Save” 才发布变更。
4. 对齐完成必须同时具备代码、自动化测试和本地运行态操作证据。

## 页面索引

${indexRows}
`;

await writeFile(path.join(root, "README.md"), index, "utf8");
console.log(`Generated ${pages.length} page references under ${root}`);
