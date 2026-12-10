import type { Locale } from "../../../i18n";

export type ObjectExplorerCopy = {
  title: string;
  subtitle: string;
  newExploration: string;
  explorations: string;
  lists: string;
  searchTypes: string;
  searchObjects: string;
  overview: string;
  objects: string;
  objectTypes: string;
  artifacts: string;
  all: string;
  favorites: string;
  groups: string;
  list: string;
  graph: string;
  preview: string;
  startExploration: string;
  backToCatalog: string;
  result: string;
  results: string;
  filter: string;
  columns: string;
  noTypes: string;
  unavailableTypeTarget: string;
  noRecords: string;
  selectObject: string;
  properties: string;
  linkedObjects: string;
  updatedAt: string;
  loadFailed: string;
  recordLoadFailed: string;
  retry: string;
  runtimeUnavailable: string;
  objectTypeName: string;
  group: string;
  propertyCount: string;
  objectCount: string;
  sortBy: string;
  sortName: string;
  sortObjects: string;
  sortProperties: string;
  explore: string;
  objectsDescription: string;
  objectTypesDescription: string;
  artifactsDescription: string;
  noArtifacts: string;
  searchResults: string;
  objectResults: string;
  objectTypeResults: string;
  artifactResults: string;
  searching: string;
  noSearchResults: string;
  partialSearchFailure: string;
  viewAll: string;
  searchHelp: string;
  searchSyntax: string;
  searchSyntaxDescription: string;
  searchPhrase: string;
  searchBoolean: string;
  searchWildcard: string;
  searchFuzzy: string;
  searchAnalyzerNote: string;
  searchLeadingWildcardWarning: string;
  invalidSearchSyntax: string;
  addFilter: string;
  filterDescription: string;
  searchProperties: string;
  searchPropertiesAndLinks: string;
  selectProperty: string;
  selectPropertyOrLink: string;
  selectPropertyDescription: string;
  condition: string;
  value: string;
  applyFilter: string;
  filterValuePlaceholder: string;
  equals: string;
  isNot: string;
  contains: string;
  startsWith: string;
  oneOf: string;
  trueValue: string;
  falseValue: string;
  clearFilters: string;
  keywords: string;
  relationships: string;
  relationshipCondition: string;
  hasLink: string;
  hasNoLink: string;
  linkedProperty: string;
  linkedObject: string;
  outgoing: string;
  incoming: string;
  objectIds: string;
  objectIdsPlaceholder: string;
  matchFilters: string;
  and: string;
  or: string;
  explorePerspective: string;
  resultsPerspective: string;
  addChart: string;
  removeChart: string;
  previewResults: string;
  chartDataUnavailable: string;
  chartSqlUnavailable: string;
  chartTextSearchUnavailable: string;
  inlineEditProposalCreated: (proposalId: string) => string;
  viewsAria: string;
  close: string;
  discardInlineEdits: string;
  submitInlineEdits: string;
  number: (value: number) => string;
  dateTime: (value: Date | number | string) => string;
};

type ObjectExplorerMessages = Omit<ObjectExplorerCopy, "number" | "dateTime">;

const enUS: ObjectExplorerMessages = {
  viewsAria: "Object Explorer views",
  close: "Close",
  discardInlineEdits: "Discard inline edits",
  submitInlineEdits: "Submit inline edits",
  inlineEditProposalCreated: (proposalId) => `Inline edit proposal ${proposalId} was created for governed review.`,
  title: "Explore your data",
  subtitle: "Select an object type to explore, or search across the active Ontology.",
  newExploration: "New exploration",
  explorations: "Explorations",
  lists: "Lists",
  searchTypes: "Search object types and properties…",
  searchObjects: "Search objects in this object type…",
  overview: "Overview",
  objects: "Objects",
  objectTypes: "Object types",
  artifacts: "Artifacts",
  all: "All",
  favorites: "Favorites",
  groups: "Object type groups",
  list: "List",
  graph: "Graph",
  preview: "Preview",
  startExploration: "Start exploration",
  backToCatalog: "Object Explorer",
  result: "result",
  results: "results",
  filter: "Filter",
  columns: "Columns",
  noTypes: "No object types match this search.",
  unavailableTypeTarget: "Choose an object type from the catalog. The link requires an available object type and its dataset.",
  noRecords: "No accessible objects match this exploration.",
  selectObject: "Select an object to inspect its properties.",
  properties: "Properties",
  linkedObjects: "Linked objects",
  updatedAt: "Updated",
  loadFailed: "Object results could not be loaded.",
  recordLoadFailed: "This object could not be loaded.",
  retry: "Retry",
  runtimeUnavailable: "The active Ontology has no accessible object types.",
  objectTypeName: "Object type",
  group: "Group",
  propertyCount: "Properties",
  objectCount: "Objects",
  sortBy: "Sort by",
  sortName: "Name",
  sortObjects: "Object count",
  sortProperties: "Property count",
  explore: "Explore",
  objectsDescription: "Choose an object type to search its accessible objects.",
  objectTypesDescription: "Inspect the object types published in the active Ontology.",
  artifactsDescription: "Saved explorations and lists available to the current workspace.",
  noArtifacts: "No saved explorations or lists are exposed by the current runtime.",
  searchResults: "Search results",
  objectResults: "Objects",
  objectTypeResults: "Object types",
  artifactResults: "Artifacts",
  searching: "Searching the governed platform index…",
  noSearchResults: "No accessible results match this search.",
  partialSearchFailure: "Some search sources could not be loaded.",
  viewAll: "View all",
  searchHelp: "Search help",
  searchSyntax: "Search syntax",
  searchSyntaxDescription: "Combine terms to search indexed object names, identifiers, and properties.",
  searchPhrase: "Exact phrase",
  searchBoolean: "Boolean logic",
  searchWildcard: "Wildcards",
  searchFuzzy: "Fuzzy match",
  searchAnalyzerNote: "Search is case-insensitive. Adjacent words use OR; use AND when every term is required.",
  searchLeadingWildcardWarning: "Leading or surrounding wildcards such as *term and *term* are not supported in global search.",
  invalidSearchSyntax: "Fix the search expression",
  addFilter: "Add filter",
  filterDescription: "Filter the current object set using properties from the active object type.",
  searchProperties: "Search properties…",
  searchPropertiesAndLinks: "Search properties and relationships…",
  selectProperty: "Select a property",
  selectPropertyOrLink: "Select a property or relationship",
  selectPropertyDescription: "Property definitions are loaded from the active Ontology.",
  condition: "Condition",
  value: "Value",
  applyFilter: "Apply filter",
  filterValuePlaceholder: "Enter a value",
  equals: "Equals",
  isNot: "Is not",
  contains: "Contains",
  startsWith: "Starts with",
  oneOf: "Is one of",
  trueValue: "True",
  falseValue: "False",
  clearFilters: "Clear filters",
  keywords: "Has keywords",
  relationships: "Relationships",
  relationshipCondition: "Relationship condition",
  hasLink: "Has linked object",
  hasNoLink: "Does not have linked object",
  linkedProperty: "Linked object property",
  linkedObject: "Specific linked object",
  outgoing: "Outgoing",
  incoming: "Incoming",
  objectIds: "Object IDs",
  objectIdsPlaceholder: "Enter one or more object IDs, separated by commas",
  matchFilters: "Match filters",
  and: "AND",
  or: "OR",
  explorePerspective: "Explore",
  resultsPerspective: "Results",
  addChart: "Add chart",
  removeChart: "Remove chart",
  previewResults: "Preview results",
  chartDataUnavailable: "No values in the current object set",
  chartSqlUnavailable: "Charts are available for text searches and property filters.",
  chartTextSearchUnavailable: "Charting text search results is unavailable on this server."
};

const zhCN: ObjectExplorerMessages = {
  viewsAria: "对象浏览器视图",
  close: "关闭",
  discardInlineEdits: "放弃内联编辑",
  submitInlineEdits: "提交内联编辑",
  inlineEditProposalCreated: (proposalId) => `已创建内联编辑提案 ${proposalId}，等待受治理审核。`,
  title: "探索你的数据",
  subtitle: "选择一个对象类型开始探索，或在当前本体中搜索。",
  newExploration: "新建探索",
  explorations: "探索",
  lists: "列表",
  searchTypes: "搜索对象类型和属性…",
  searchObjects: "搜索该对象类型中的对象…",
  overview: "概览",
  objects: "对象",
  objectTypes: "对象类型",
  artifacts: "资产",
  all: "全部",
  favorites: "收藏",
  groups: "对象类型分组",
  list: "列表",
  graph: "关系图",
  preview: "预览",
  startExploration: "开始探索",
  backToCatalog: "对象浏览器",
  result: "条结果",
  results: "条结果",
  filter: "筛选",
  columns: "列",
  noTypes: "没有符合当前搜索的对象类型。",
  unavailableTypeTarget: "请从目录中选择对象类型。此链接需要当前项目中可用的对象类型及其数据集。",
  noRecords: "没有可访问且符合条件的对象。",
  selectObject: "选择一个对象以查看属性。",
  properties: "属性",
  linkedObjects: "关联对象",
  updatedAt: "更新时间",
  loadFailed: "对象结果加载失败。",
  recordLoadFailed: "此对象加载失败。",
  retry: "重试",
  runtimeUnavailable: "当前本体中没有可访问的对象类型。",
  objectTypeName: "对象类型",
  group: "分组",
  propertyCount: "属性",
  objectCount: "对象",
  sortBy: "排序",
  sortName: "名称",
  sortObjects: "对象数量",
  sortProperties: "属性数量",
  explore: "探索",
  objectsDescription: "选择一个对象类型，搜索其中可访问的对象。",
  objectTypesDescription: "查看当前本体中已发布的对象类型。",
  artifactsDescription: "当前工作区可用的已保存探索和列表。",
  noArtifacts: "当前运行时尚未提供已保存探索或列表。",
  searchResults: "搜索结果",
  objectResults: "对象",
  objectTypeResults: "对象类型",
  artifactResults: "资产",
  searching: "正在搜索受治理的平台索引…",
  noSearchResults: "没有可访问且符合条件的搜索结果。",
  partialSearchFailure: "部分搜索来源暂时无法加载。",
  viewAll: "查看全部",
  searchHelp: "搜索帮助",
  searchSyntax: "搜索语法",
  searchSyntaxDescription: "组合搜索词，查找索引中的对象名称、标识符和属性。",
  searchPhrase: "精确短语",
  searchBoolean: "布尔逻辑",
  searchWildcard: "通配符",
  searchFuzzy: "模糊匹配",
  searchAnalyzerNote: "搜索不区分大小写。相邻词默认使用 OR；需要同时满足时请使用 AND。",
  searchLeadingWildcardWarning: "全域搜索不支持 *term 或 *term* 这类前置、环绕通配符。",
  invalidSearchSyntax: "请修正搜索表达式",
  addFilter: "添加筛选",
  filterDescription: "使用当前对象类型的本体属性筛选对象集合。",
  searchProperties: "搜索属性…",
  searchPropertiesAndLinks: "搜索属性和关系…",
  selectProperty: "选择一个属性",
  selectPropertyOrLink: "选择属性或关系",
  selectPropertyDescription: "属性定义来自当前本体，不使用预设字段。",
  condition: "条件",
  value: "值",
  applyFilter: "应用筛选",
  filterValuePlaceholder: "输入筛选值",
  equals: "等于",
  isNot: "不等于",
  contains: "包含",
  startsWith: "开头为",
  oneOf: "属于其中之一",
  trueValue: "是",
  falseValue: "否",
  clearFilters: "清除筛选",
  keywords: "包含关键词",
  relationships: "关系",
  relationshipCondition: "关系条件",
  hasLink: "存在关联对象",
  hasNoLink: "不存在关联对象",
  linkedProperty: "关联对象属性",
  linkedObject: "指定关联对象",
  outgoing: "出向",
  incoming: "入向",
  objectIds: "对象 ID",
  objectIdsPlaceholder: "输入一个或多个对象 ID，以逗号分隔",
  matchFilters: "筛选逻辑",
  and: "并且",
  or: "或者",
  explorePerspective: "探索",
  resultsPerspective: "结果",
  addChart: "添加图表",
  removeChart: "移除图表",
  previewResults: "结果预览",
  chartDataUnavailable: "当前对象集合没有可聚合的值",
  chartSqlUnavailable: "图表适用于文本搜索和属性筛选。",
  chartTextSearchUnavailable: "当前服务暂不支持对文本搜索结果绘制图表。"
};

const zhHK: ObjectExplorerMessages = {
  viewsAria: "物件瀏覽器檢視",
  close: "關閉",
  discardInlineEdits: "放棄內嵌編輯",
  submitInlineEdits: "提交內嵌編輯",
  inlineEditProposalCreated: (proposalId) => `已建立內嵌編輯提案 ${proposalId}，等待受治理審核。`,
  title: "探索你的數據",
  subtitle: "選擇一個物件類型開始探索，或在目前本體中搜尋。",
  newExploration: "新增探索",
  explorations: "探索",
  lists: "清單",
  searchTypes: "搜尋物件類型和屬性…",
  searchObjects: "搜尋該物件類型中的物件…",
  overview: "概覽",
  objects: "物件",
  objectTypes: "物件類型",
  artifacts: "資產",
  all: "全部",
  favorites: "收藏",
  groups: "物件類型群組",
  list: "清單",
  graph: "關係圖",
  preview: "預覽",
  startExploration: "開始探索",
  backToCatalog: "物件瀏覽器",
  result: "項結果",
  results: "項結果",
  filter: "篩選",
  columns: "欄",
  noTypes: "沒有符合目前搜尋的物件類型。",
  unavailableTypeTarget: "請從目錄中選擇物件類型。此連結需要目前專案中可用的物件類型及其資料集。",
  noRecords: "沒有可存取且符合條件的物件。",
  selectObject: "選擇一個物件以查看屬性。",
  properties: "屬性",
  linkedObjects: "關聯物件",
  updatedAt: "更新時間",
  loadFailed: "物件結果載入失敗。",
  recordLoadFailed: "此物件載入失敗。",
  retry: "重試",
  runtimeUnavailable: "目前本體中沒有可存取的物件類型。",
  objectTypeName: "物件類型",
  group: "群組",
  propertyCount: "屬性",
  objectCount: "物件",
  sortBy: "排序",
  sortName: "名稱",
  sortObjects: "物件數量",
  sortProperties: "屬性數量",
  explore: "探索",
  objectsDescription: "選擇一個物件類型，搜尋其中可存取的物件。",
  objectTypesDescription: "查看目前本體中已發佈的物件類型。",
  artifactsDescription: "目前工作區可用的已儲存探索和清單。",
  noArtifacts: "目前執行階段尚未提供已儲存探索或清單。",
  searchResults: "搜尋結果",
  objectResults: "物件",
  objectTypeResults: "物件類型",
  artifactResults: "資產",
  searching: "正在搜尋受治理的平台索引…",
  noSearchResults: "沒有可存取且符合條件的搜尋結果。",
  partialSearchFailure: "部分搜尋來源暫時無法載入。",
  viewAll: "查看全部",
  searchHelp: "搜尋說明",
  searchSyntax: "搜尋語法",
  searchSyntaxDescription: "組合搜尋詞，尋找索引中的物件名稱、識別碼和屬性。",
  searchPhrase: "完整詞組",
  searchBoolean: "布林邏輯",
  searchWildcard: "萬用字元",
  searchFuzzy: "模糊比對",
  searchAnalyzerNote: "搜尋不區分大小寫。相鄰詞預設使用 OR；需要同時符合時請使用 AND。",
  searchLeadingWildcardWarning: "全域搜尋不支援 *term 或 *term* 這類前置、環繞萬用字元。",
  invalidSearchSyntax: "請修正搜尋表達式",
  addFilter: "新增篩選",
  filterDescription: "使用目前物件類型的本體屬性篩選物件集合。",
  searchProperties: "搜尋屬性…",
  searchPropertiesAndLinks: "搜尋屬性和關係…",
  selectProperty: "選擇一個屬性",
  selectPropertyOrLink: "選擇屬性或關係",
  selectPropertyDescription: "屬性定義來自目前本體，不使用預設欄位。",
  condition: "條件",
  value: "值",
  applyFilter: "套用篩選",
  filterValuePlaceholder: "輸入篩選值",
  equals: "等於",
  isNot: "不等於",
  contains: "包含",
  startsWith: "開頭為",
  oneOf: "屬於其中之一",
  trueValue: "是",
  falseValue: "否",
  clearFilters: "清除篩選",
  keywords: "包含關鍵字",
  relationships: "關係",
  relationshipCondition: "關係條件",
  hasLink: "存在關聯物件",
  hasNoLink: "不存在關聯物件",
  linkedProperty: "關聯物件屬性",
  linkedObject: "指定關聯物件",
  outgoing: "傳出",
  incoming: "傳入",
  objectIds: "物件 ID",
  objectIdsPlaceholder: "輸入一個或多個物件 ID，以逗號分隔",
  matchFilters: "篩選邏輯",
  and: "且",
  or: "或",
  explorePerspective: "探索",
  resultsPerspective: "結果",
  addChart: "新增圖表",
  removeChart: "移除圖表",
  previewResults: "預覽結果",
  chartDataUnavailable: "目前物件集合沒有可彙總的值",
  chartSqlUnavailable: "圖表適用於文字搜尋與屬性篩選。",
  chartTextSearchUnavailable: "目前服務暫不支援對文字搜尋結果繪製圖表。"
};

const copyByLocale: Partial<Record<Locale, ObjectExplorerMessages>> = {
  "en-US": enUS,
  "zh-CN": zhCN,
  "zh-HK": zhHK
};

export function objectExplorerCopy(locale: Locale): ObjectExplorerCopy {
  return {
    ...(copyByLocale[locale] ?? enUS),
    number: (value) => new Intl.NumberFormat(locale).format(value),
    dateTime: (value) => new Intl.DateTimeFormat(locale).format(value instanceof Date ? value : new Date(value))
  };
}
