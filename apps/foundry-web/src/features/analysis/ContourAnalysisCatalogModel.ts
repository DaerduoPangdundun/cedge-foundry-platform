import type { I18nApi } from "../../i18n";
import type { ContourSuggestedBoardId } from "./ContourAnalysisModel";

export type ContourI18nKey = Parameters<I18nApi["t"]>[0];

export type ContourJoinMode = "addColumns" | "switchToDataset" | "intersection" | "fullJoin";

export type ContourCatalogPreviewKind =
  | "table"
  | "combine"
  | "expression"
  | "findReplace"
  | "parseDate"
  | "convertTypes"
  | "none";

export type ContourCatalogItem = {
  id: string;
  icon: string;
  labelKey: ContourI18nKey;
  descriptionKey: ContourI18nKey;
  supportLabelKey?: ContourI18nKey;
  searchAliases?: readonly string[];
  capabilityIcons: readonly string[];
  suggestedBoardId?: ContourSuggestedBoardId;
  previewKind?: ContourCatalogPreviewKind;
};

export type ContourFilterToolItem = ContourCatalogItem;

export type ContourEditColumnsToolId =
  | "columnEditor"
  | "combine"
  | "convertTypes"
  | "duplicate"
  | "expression"
  | "multiColumnEditor"
  | "obfuscate"
  | "remove"
  | "removeDuplicates"
  | "rename"
  | "reorderColumns"
  | "split"
  | "unpivot";

export type ContourTransformToolId = "findReplace" | "groupBy" | "parseDate" | "macro" | "sort" | "unpivot" | "obfuscate";

export const CONTOUR_JOIN_MODES: {
  id: ContourJoinMode;
  labelKey: ContourI18nKey;
  descriptionKey: ContourI18nKey;
}[] = [
  {
    id: "addColumns",
    labelKey: "contourAnalysis.joinMode.addColumns",
    descriptionKey: "contourAnalysis.joinMode.addColumnsDescription"
  },
  {
    id: "switchToDataset",
    labelKey: "contourAnalysis.joinMode.switchToDataset",
    descriptionKey: "contourAnalysis.joinMode.switchToDatasetDescription"
  },
  {
    id: "intersection",
    labelKey: "contourAnalysis.joinMode.intersection",
    descriptionKey: "contourAnalysis.joinMode.intersectionDescription"
  },
  {
    id: "fullJoin",
    labelKey: "contourAnalysis.joinMode.fullJoin",
    descriptionKey: "contourAnalysis.joinMode.fullJoinDescription"
  }
];

export const CONTOUR_CATALOG_SEARCH_ITEMS: ContourCatalogItem[] = [
  {
    id: "columnEditor",
    icon: "panel-table",
    labelKey: "contourAnalysis.catalog.columnEditor",
    descriptionKey: "contourAnalysis.catalog.columnEditorDescription",
    searchAliases: ["column editor", "edit columns", "schema editor"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "table"
  },
  {
    id: "findReplace",
    icon: "exchange",
    labelKey: "contourAnalysis.catalog.findReplace",
    descriptionKey: "contourAnalysis.catalog.findReplaceDescription",
    capabilityIcons: ["search", "panel-table"],
    suggestedBoardId: undefined,
    previewKind: "findReplace"
  },
  {
    id: "split",
    icon: "split-columns",
    labelKey: "contourAnalysis.catalog.split",
    descriptionKey: "contourAnalysis.catalog.splitDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "combine",
    icon: "merge-columns",
    labelKey: "contourAnalysis.catalog.combine",
    descriptionKey: "contourAnalysis.catalog.combineDescription",
    searchAliases: ["merge columns", "concat", "concatenate"],
    capabilityIcons: ["panel-table"],
    previewKind: "combine"
  },
  {
    id: "duplicate",
    icon: "duplicate",
    labelKey: "contourAnalysis.catalog.duplicate",
    descriptionKey: "contourAnalysis.catalog.duplicateDescription",
    searchAliases: ["copy column", "clone column"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "expression",
    icon: "function",
    labelKey: "contourAnalysis.catalog.expression",
    descriptionKey: "contourAnalysis.catalog.expressionDescription",
    supportLabelKey: "contourAnalysis.supportsParameters",
    searchAliases: ["formula", "function", "expression", "derive column", "calculated column"],
    capabilityIcons: ["endorsed", "filter", "flows"],
    previewKind: "expression"
  },
  {
    id: "obfuscate",
    icon: "shield",
    labelKey: "contourAnalysis.catalog.obfuscate",
    descriptionKey: "contourAnalysis.catalog.obfuscateDescription",
    searchAliases: ["hash", "mask", "anonymize", "obfuscation"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "none"
  },
  {
    id: "remove",
    icon: "remove-column",
    labelKey: "contourAnalysis.catalog.remove",
    descriptionKey: "contourAnalysis.catalog.removeDescription",
    searchAliases: ["drop column", "delete column"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "rename",
    icon: "edit",
    labelKey: "contourAnalysis.catalog.rename",
    descriptionKey: "contourAnalysis.catalog.renameDescription",
    searchAliases: ["rename column", "column name"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "reorderColumns",
    icon: "column-layout",
    labelKey: "contourAnalysis.catalog.reorderColumns",
    descriptionKey: "contourAnalysis.catalog.reorderColumnsDescription",
    searchAliases: ["reorder", "move column", "column order"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "text",
    icon: "annotation",
    labelKey: "contourAnalysis.catalog.text",
    descriptionKey: "contourAnalysis.catalog.textDescription",
    capabilityIcons: ["timeline-bar-chart"],
    previewKind: "none"
  },
  {
    id: "union",
    icon: "add-column-left",
    labelKey: "contourAnalysis.catalog.union",
    descriptionKey: "contourAnalysis.catalog.unionDescription",
    capabilityIcons: ["filter", "join-table", "flows"],
    previewKind: "none"
  },
  {
    id: "setMath",
    icon: "intersection",
    labelKey: "contourAnalysis.catalog.setMath",
    descriptionKey: "contourAnalysis.catalog.setMathDescription",
    searchAliases: ["set math", "subtract", "remove rows", "keep rows", "intersection"],
    capabilityIcons: ["filter", "flows"],
    previewKind: "none"
  },
  {
    id: "removeDuplicates",
    icon: "clean",
    labelKey: "contourAnalysis.catalog.removeDuplicates",
    descriptionKey: "contourAnalysis.catalog.removeDuplicatesDescription",
    searchAliases: ["dedupe", "deduplicate", "distinct", "remove duplicate rows"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "convertTypes",
    icon: "flows",
    labelKey: "contourAnalysis.catalog.convertTypes",
    descriptionKey: "contourAnalysis.catalog.convertTypesDescription",
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "convertTypes"
  },
  {
    id: "parseDate",
    icon: "calendar",
    labelKey: "contourAnalysis.catalog.parseDate",
    descriptionKey: "contourAnalysis.catalog.parseDateDescription",
    capabilityIcons: ["flows"],
    previewKind: "none"
  },
  {
    id: "macro",
    icon: "flows",
    labelKey: "contourAnalysis.catalog.macro",
    descriptionKey: "contourAnalysis.catalog.macroDescription",
    searchAliases: ["template", "reusable", "path template", "templatized"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  },
  {
    id: "sort",
    icon: "sort-alphabetical",
    labelKey: "contourAnalysis.catalog.sort",
    descriptionKey: "contourAnalysis.catalog.sortDescription",
    searchAliases: ["order", "ascending", "descending"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  },
  {
    id: "groupBy",
    icon: "group-objects",
    labelKey: "contourAnalysis.board.groupBy",
    descriptionKey: "contourAnalysis.board.groupByDescription",
    searchAliases: ["group", "group by", "aggregate", "rollup", "分组", "聚合"],
    capabilityIcons: ["endorsed", "filter", "timeline-bar-chart", "flows"],
    previewKind: "none"
  },
  {
    id: "unpivot",
    icon: "pivot-table",
    labelKey: "contourAnalysis.catalog.unpivot",
    descriptionKey: "contourAnalysis.catalog.unpivotDescription",
    searchAliases: ["melt", "wide to long", "columns to rows"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  },
  {
    id: "ungroup",
    icon: "split-columns",
    labelKey: "contourAnalysis.catalog.ungroup",
    descriptionKey: "contourAnalysis.catalog.ungroupDescription",
    capabilityIcons: ["flows"],
    previewKind: "none"
  },
  {
    id: "join",
    icon: "join-table",
    labelKey: "contourAnalysis.catalog.join",
    descriptionKey: "contourAnalysis.catalog.joinDescription",
    capabilityIcons: ["endorsed", "join-table", "flows"],
    previewKind: "none"
  },
  {
    id: "enrich",
    icon: "add-column-left",
    labelKey: "contourAnalysis.catalog.enrich",
    descriptionKey: "contourAnalysis.catalog.enrichDescription",
    capabilityIcons: ["endorsed", "join-table", "flows"],
    previewKind: "none"
  },
  {
    id: "link",
    icon: "new-link",
    labelKey: "contourAnalysis.catalog.link",
    descriptionKey: "contourAnalysis.catalog.linkDescription",
    capabilityIcons: ["endorsed", "join-table", "flows"],
    previewKind: "none"
  },
  {
    id: "export",
    icon: "export",
    labelKey: "contourAnalysis.catalog.export",
    descriptionKey: "contourAnalysis.catalog.exportDescription",
    searchAliases: ["download", "csv", "xls", "excel"],
    capabilityIcons: ["panel-table", "download"],
    previewKind: "none"
  },
  {
    id: "multiColumnEditor",
    icon: "multi-select",
    labelKey: "contourAnalysis.catalog.multiColumnEditor",
    descriptionKey: "contourAnalysis.catalog.multiColumnEditorDescription",
    searchAliases: ["multi", "multi column", "multi-column"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "none"
  },
  {
    id: "pivotTable",
    icon: "pivot-table",
    labelKey: "contourAnalysis.catalog.pivotTable",
    descriptionKey: "contourAnalysis.catalog.pivotTableDescription",
    searchAliases: ["multi", "multiple rows", "multiple columns"],
    capabilityIcons: ["endorsed", "filter", "timeline-bar-chart", "flows"],
    previewKind: "none"
  }
];

export const CONTOUR_EDIT_COLUMNS_TOOLS: Array<ContourCatalogItem & { id: ContourEditColumnsToolId }> = [
  {
    id: "columnEditor",
    icon: "panel-table",
    labelKey: "contourAnalysis.catalog.columnEditor",
    descriptionKey: "contourAnalysis.catalog.columnEditorDescription",
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "table"
  },
  {
    id: "combine",
    icon: "merge-columns",
    labelKey: "contourAnalysis.catalog.combine",
    descriptionKey: "contourAnalysis.catalog.combineDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "combine"
  },
  {
    id: "convertTypes",
    icon: "flows",
    labelKey: "contourAnalysis.catalog.convertTypes",
    descriptionKey: "contourAnalysis.catalog.convertTypesDescription",
    capabilityIcons: ["flows"],
    previewKind: "none"
  },
  {
    id: "duplicate",
    icon: "duplicate",
    labelKey: "contourAnalysis.catalog.duplicate",
    descriptionKey: "contourAnalysis.catalog.duplicateDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "expression",
    icon: "function",
    labelKey: "contourAnalysis.catalog.expression",
    descriptionKey: "contourAnalysis.catalog.expressionDescription",
    supportLabelKey: "contourAnalysis.supportsParameters",
    capabilityIcons: ["endorsed", "filter", "flows"],
    previewKind: "expression"
  },
  {
    id: "multiColumnEditor",
    icon: "multi-select",
    labelKey: "contourAnalysis.catalog.multiColumnEditor",
    descriptionKey: "contourAnalysis.catalog.multiColumnEditorDescription",
    searchAliases: ["multi", "multi column", "multi-column"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "none"
  },
  {
    id: "obfuscate",
    icon: "shield",
    labelKey: "contourAnalysis.catalog.obfuscate",
    descriptionKey: "contourAnalysis.catalog.obfuscateDescription",
    searchAliases: ["hash", "mask", "anonymize", "obfuscation"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "none"
  },
  {
    id: "remove",
    icon: "remove-column",
    labelKey: "contourAnalysis.catalog.remove",
    descriptionKey: "contourAnalysis.catalog.removeDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "removeDuplicates",
    icon: "clean",
    labelKey: "contourAnalysis.catalog.removeDuplicates",
    descriptionKey: "contourAnalysis.catalog.removeDuplicatesDescription",
    searchAliases: ["dedupe", "deduplicate", "distinct", "remove duplicate rows"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "rename",
    icon: "edit",
    labelKey: "contourAnalysis.catalog.rename",
    descriptionKey: "contourAnalysis.catalog.renameDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "reorderColumns",
    icon: "column-layout",
    labelKey: "contourAnalysis.catalog.reorderColumns",
    descriptionKey: "contourAnalysis.catalog.reorderColumnsDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "split",
    icon: "split-columns",
    labelKey: "contourAnalysis.catalog.split",
    descriptionKey: "contourAnalysis.catalog.splitDescription",
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "unpivot",
    icon: "pivot-table",
    labelKey: "contourAnalysis.catalog.unpivot",
    descriptionKey: "contourAnalysis.catalog.unpivotDescription",
    searchAliases: ["melt", "wide to long", "columns to rows"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  }
];

export function contourEditColumnsToolUsesMultiColumnEditor(toolId: ContourEditColumnsToolId) {
  return toolId === "columnEditor" || toolId === "multiColumnEditor";
}

export const CONTOUR_TRANSFORM_TOOLS: Array<ContourCatalogItem & { id: ContourTransformToolId }> = [
  {
    id: "findReplace",
    icon: "exchange",
    labelKey: "contourAnalysis.catalog.findReplace",
    descriptionKey: "contourAnalysis.catalog.findReplaceDescription",
    capabilityIcons: ["search", "panel-table"],
    previewKind: "findReplace"
  },
  {
    id: "parseDate",
    icon: "calendar",
    labelKey: "contourAnalysis.catalog.parseDate",
    descriptionKey: "contourAnalysis.catalog.parseDateDescription",
    capabilityIcons: ["flows"],
    previewKind: "parseDate"
  },
  {
    id: "macro",
    icon: "flows",
    labelKey: "contourAnalysis.catalog.macro",
    descriptionKey: "contourAnalysis.catalog.macroDescription",
    searchAliases: ["template", "reusable", "path template", "templatized"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  },
  {
    id: "sort",
    icon: "sort-alphabetical",
    labelKey: "contourAnalysis.catalog.sort",
    descriptionKey: "contourAnalysis.catalog.sortDescription",
    searchAliases: ["order", "ascending", "descending"],
    capabilityIcons: ["panel-table"],
    previewKind: "none"
  },
  {
    id: "groupBy",
    icon: "group-objects",
    labelKey: "contourAnalysis.board.groupBy",
    descriptionKey: "contourAnalysis.board.groupByDescription",
    searchAliases: ["group", "group by", "aggregate", "rollup", "分组", "聚合"],
    capabilityIcons: ["endorsed", "filter", "timeline-bar-chart", "flows"],
    previewKind: "none"
  },
  {
    id: "unpivot",
    icon: "pivot-table",
    labelKey: "contourAnalysis.catalog.unpivot",
    descriptionKey: "contourAnalysis.catalog.unpivotDescription",
    searchAliases: ["melt", "wide to long", "columns to rows"],
    capabilityIcons: ["flows", "panel-table"],
    previewKind: "none"
  },
  {
    id: "obfuscate",
    icon: "shield",
    labelKey: "contourAnalysis.catalog.obfuscate",
    descriptionKey: "contourAnalysis.catalog.obfuscateDescription",
    searchAliases: ["hash", "mask", "anonymize", "obfuscation"],
    capabilityIcons: ["endorsed", "panel-table"],
    previewKind: "none"
  }
];

export const CONTOUR_MULTI_COLUMN_RENAME_DEMO: Record<string, string> = {
  part_production_date: "production_date"
};

export function contourCatalogItemMatches(
  item: Pick<ContourCatalogItem, "id" | "labelKey" | "descriptionKey" | "supportLabelKey" | "searchAliases">,
  query: string,
  translate: (key: ContourI18nKey) => string
) {
  const label = translate(item.labelKey).toLowerCase();
  const description = translate(item.descriptionKey).toLowerCase();
  const support = item.supportLabelKey ? translate(item.supportLabelKey).toLowerCase() : "";
  const id = item.id.toLowerCase();
  const idWords = item.id.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const aliases = item.searchAliases?.join(" ").toLowerCase() ?? "";
  return label.includes(query) || description.includes(query) || support.includes(query) || id.includes(query) || idWords.includes(query) || aliases.includes(query);
}

export function isContourCatalogSuggestedBoard(value: string): value is ContourSuggestedBoardId {
  return value === "summary" || value === "table" || value === "filter" || value === "histogram" || value === "chart" || value === "groupBy" || value === "pivotTable";
}
