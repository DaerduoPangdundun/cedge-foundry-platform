import type { MessageKey } from "../../../i18n";
import type { PipelineTransformCastType } from "../core/pipelineTypes";
import type { AggregateFunction, StructExpressionFunction } from "./pipelineTransformDraftModel";

export type TransformKind =
  | "absoluteValue"
  | "arrayElementsToColumns"
  | "arrayFlatten"
  | "trimWhitespace"
  | "cleanString"
  | "cast"
  | "logicalTypeCast"
  | "constructOntologyGeoPoint"
  | "concatenateStrings"
  | "joinArray"
  | "convertDataToJson"
  | "convertBase"
  | "addConstantColumn"
  | "addNumbers"
  | "multiplyNumbers"
  | "addOrUpdateMap"
  | "addOrUpdateStructField"
  | "addValueToDate"
  | "aggregate"
  | "aggregateMultipleColumns"
  | "applyMultipleExpressions"
  | "applyToMultipleColumns"
  | "pivot"
  | "allArrayElementsSatisfy"
  | "filterArrayElements"
  | "filterGeometryType"
  | "filterRows"
  | "flattenStruct"
  | "explodeArray"
  | "splitString"
  | "transformArrayElement"
  | "dropColumns"
  | "dropDuplicates"
  | "renameColumn"
  | "selectColumns"
  | "sortRows"
  | "subtractMultipleExpressions";

export type FileTransformKind =
  | "extractFileMetadata"
  | "extractRowsFromCsvFile"
  | "extractRowsFromEmailDataset"
  | "extractRowsFromTextDataset"
  | "extractRowsFromGeoJsonFile"
  | "extractJsonRows"
  | "extractTextFromImage"
  | "extractRowsFromExcelFile"
  | "extractRowsFromXmlFile"
  | "extractRowsFromShapefile"
  | "filterFiles"
  | "getMediaReferences"
  | "imageToEmbeddings"
  | "parseKmlFiles";

export type TransformDefinition = {
  id: TransformKind | FileTransformKind;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
  icon: string;
  keywords: string[];
};

export type StructExpressionDefinition = {
  id: string;
  label: string;
  keywords: string[];
  description?: string;
  parameters?: Array<{ name: string; description: string }>;
  selectable?: StructExpressionFunction;
};

export type AggregateFunctionOption = {
  id: string;
  label: string;
  keywords: string[];
  description: string;
  parameters?: Array<{ name: string; description: string }>;
  selectable?: AggregateFunction;
  outputColumn?: string;
};

export const categoryKeys: MessageKey[] = [
  "pipeline.transform.category.all",
  "pipeline.transform.category.popular",
  "pipeline.transform.category.customFunctions",
  "pipeline.transform.category.udfs",
  "pipeline.transform.category.aggregate",
  "pipeline.transform.category.array",
  "pipeline.transform.category.binary",
  "pipeline.transform.category.boolean",
  "pipeline.transform.category.cast",
  "pipeline.transform.category.dataPreparation",
  "pipeline.transform.category.datetime",
  "pipeline.transform.category.distanceMeasure"
];

export const fileCategoryKeys: MessageKey[] = [
  "pipeline.transform.category.all",
  "pipeline.transform.category.popular",
  "pipeline.transform.category.customFunctions",
  "pipeline.transform.category.udfs",
  "pipeline.transform.category.file",
  "pipeline.transform.category.geospatial",
  "pipeline.transform.category.media",
  "pipeline.transform.category.string",
  "pipeline.transform.category.struct"
];

export const transformDefinitions: TransformDefinition[] = [
  {
    id: "absoluteValue",
    labelKey: "pipeline.transform.function.absoluteValue",
    descriptionKey: "pipeline.transform.absoluteValue.description",
    icon: "calculator",
    keywords: ["abs", "number", "popular"]
  },
  {
    id: "trimWhitespace",
    labelKey: "pipeline.transform.function.trimWhitespace",
    descriptionKey: "pipeline.transform.trimWhitespace.description",
    icon: "function",
    keywords: ["trim", "whitespace", "string", "clean"]
  },
  {
    id: "cleanString",
    labelKey: "pipeline.transform.function.cleanString",
    descriptionKey: "pipeline.transform.cleanString.description",
    icon: "function",
    keywords: ["trim", "clean", "string"]
  },
  {
    id: "cast",
    labelKey: "pipeline.transform.function.cast",
    descriptionKey: "pipeline.transform.cast.description",
    icon: "function",
    keywords: ["cast", "double", "date", "type", "convert"]
  },
  {
    id: "logicalTypeCast",
    labelKey: "pipeline.transform.function.logicalTypeCast",
    descriptionKey: "pipeline.transform.logicalTypeCast.description",
    icon: "function",
    keywords: ["cast", "logical", "type", "convert"]
  },
  {
    id: "addConstantColumn",
    labelKey: "pipeline.transform.function.addConstantColumn",
    descriptionKey: "pipeline.transform.addConstantColumn.description",
    icon: "function",
    keywords: ["constant", "column"]
  },
  {
    id: "addNumbers",
    labelKey: "pipeline.transform.function.addNumbers",
    descriptionKey: "pipeline.transform.addNumbers.description",
    icon: "function",
    keywords: ["add", "number", "math"]
  },
  {
    id: "addOrUpdateMap",
    labelKey: "pipeline.transform.function.addOrUpdateMap",
    descriptionKey: "pipeline.transform.addOrUpdateMap.description",
    icon: "function",
    keywords: ["add", "update", "map"]
  },
  {
    id: "addOrUpdateStructField",
    labelKey: "pipeline.transform.function.addOrUpdateStructField",
    descriptionKey: "pipeline.transform.addOrUpdateStructField.description",
    icon: "function",
    keywords: ["add", "update", "struct", "field"]
  },
  {
    id: "addValueToDate",
    labelKey: "pipeline.transform.function.addValueToDate",
    descriptionKey: "pipeline.transform.addValueToDate.description",
    icon: "function",
    keywords: ["add", "value", "date"]
  },
  {
    id: "aggregate",
    labelKey: "pipeline.transform.function.aggregate",
    descriptionKey: "pipeline.transform.aggregate.description",
    icon: "function",
    keywords: ["aggregate", "group"]
  },
  {
    id: "aggregateMultipleColumns",
    labelKey: "pipeline.transform.function.aggregateMultipleColumns",
    descriptionKey: "pipeline.transform.aggregateMultipleColumns.description",
    icon: "function",
    keywords: ["aggregate", "multiple", "columns"]
  },
  {
    id: "pivot",
    labelKey: "pipeline.transform.function.pivot",
    descriptionKey: "pipeline.transform.pivot.description",
    icon: "function",
    keywords: ["pivot", "aggregate", "agg"]
  },
  {
    id: "applyMultipleExpressions",
    labelKey: "pipeline.transform.function.applyMultipleExpressions",
    descriptionKey: "pipeline.transform.applyMultipleExpressions.description",
    icon: "function",
    keywords: ["apply", "multiple", "multi", "expressions"]
  },
  {
    id: "applyToMultipleColumns",
    labelKey: "pipeline.transform.function.applyToMultipleColumns",
    descriptionKey: "pipeline.transform.applyToMultipleColumns.description",
    icon: "function",
    keywords: ["apply", "multiple", "multi", "columns"]
  },
  {
    id: "multiplyNumbers",
    labelKey: "pipeline.transform.function.multiplyNumbers",
    descriptionKey: "pipeline.transform.multiplyNumbers.description",
    icon: "function",
    keywords: ["multiply", "multiple", "multi", "number", "numbers", "product", "math"]
  },
  {
    id: "subtractMultipleExpressions",
    labelKey: "pipeline.transform.function.subtractMultipleExpressions",
    descriptionKey: "pipeline.transform.subtractMultipleExpressions.description",
    icon: "function",
    keywords: ["subtract", "multiple", "multi", "expressions", "math"]
  },
  {
    id: "allArrayElementsSatisfy",
    labelKey: "pipeline.transform.function.allArrayElementsSatisfy",
    descriptionKey: "pipeline.transform.allArrayElementsSatisfy.description",
    icon: "function",
    keywords: ["array", "all", "satisfy"]
  },
  {
    id: "arrayFlatten",
    labelKey: "pipeline.transform.function.arrayFlatten",
    descriptionKey: "pipeline.transform.arrayFlatten.description",
    icon: "function",
    keywords: ["array", "flatten", "flat"]
  },
  {
    id: "flattenStruct",
    labelKey: "pipeline.transform.function.flattenStruct",
    descriptionKey: "pipeline.transform.flattenStruct.description",
    icon: "function",
    keywords: ["flatten", "flat", "struct", "json", "address"]
  },
  {
    id: "constructOntologyGeoPoint",
    labelKey: "pipeline.transform.function.constructOntologyGeoPoint",
    descriptionKey: "pipeline.transform.constructOntologyGeoPoint.description",
    icon: "map-marker",
    keywords: ["geopoint", "latitude", "longitude", "geospatial", "ontology"]
  },
  {
    id: "explodeArray",
    labelKey: "pipeline.transform.function.explodeArray",
    descriptionKey: "pipeline.transform.explodeArray.description",
    icon: "array",
    keywords: ["explode", "array", "flatten", "rows", "json", "table", "popular"]
  },
  {
    id: "arrayElementsToColumns",
    labelKey: "pipeline.transform.function.arrayElementsToColumns",
    descriptionKey: "pipeline.transform.arrayElementsToColumns.description",
    icon: "function",
    keywords: ["array", "elements", "columns", "flatten", "flat"]
  },
  {
    id: "transformArrayElement",
    labelKey: "pipeline.transform.function.transformArrayElement",
    descriptionKey: "pipeline.transform.transformArrayElement.description",
    icon: "function",
    keywords: ["transform", "array", "element", "regex", "replace", "map"]
  },
  {
    id: "concatenateStrings",
    labelKey: "pipeline.transform.function.concatenateStrings",
    descriptionKey: "pipeline.transform.concatenateStrings.description",
    icon: "function",
    keywords: ["concatenate", "concat", "conca", "string", "strings"]
  },
  {
    id: "joinArray",
    labelKey: "pipeline.transform.function.joinArray",
    descriptionKey: "pipeline.transform.joinArray.description",
    icon: "function",
    keywords: ["join", "array", "concatenate", "conca", "cast"]
  },
  {
    id: "splitString",
    labelKey: "pipeline.transform.function.splitString",
    descriptionKey: "pipeline.transform.splitString.description",
    icon: "function",
    keywords: ["split", "string", "regex", "delimiter", "array", "popular"]
  },
  {
    id: "convertDataToJson",
    labelKey: "pipeline.transform.function.convertDataToJson",
    descriptionKey: "pipeline.transform.convertDataToJson.description",
    icon: "function",
    keywords: ["convert", "data", "json", "cast"]
  },
  {
    id: "convertBase",
    labelKey: "pipeline.transform.function.convertBase",
    descriptionKey: "pipeline.transform.convertBase.description",
    icon: "function",
    keywords: ["convert", "base", "number", "cast"]
  },
  {
    id: "filterArrayElements",
    labelKey: "pipeline.transform.function.filterArrayElements",
    descriptionKey: "pipeline.transform.filterArrayElements.description",
    icon: "filter",
    keywords: ["filter", "array", "elements"]
  },
  {
    id: "filterGeometryType",
    labelKey: "pipeline.transform.function.filterGeometryType",
    descriptionKey: "pipeline.transform.filterGeometryType.description",
    icon: "filter",
    keywords: ["filter", "geometry", "type"]
  },
  {
    id: "dropColumns",
    labelKey: "pipeline.transform.function.dropColumns",
    descriptionKey: "pipeline.transform.dropColumns.description",
    icon: "trash",
    keywords: ["drop", "column", "columns", "remove"]
  },
  {
    id: "dropDuplicates",
    labelKey: "pipeline.transform.function.dropDuplicates",
    descriptionKey: "pipeline.transform.dropDuplicates.description",
    icon: "duplicate",
    keywords: ["drop", "duplicate", "duplicates", "dedupe"]
  },
  {
    id: "filterRows",
    labelKey: "pipeline.transform.function.filterRows",
    descriptionKey: "pipeline.transform.filterRows.description",
    icon: "filter",
    keywords: ["filter", "row", "rows", "where", "drop", "remove"]
  },
  {
    id: "renameColumn",
    labelKey: "pipeline.transform.function.renameColumn",
    descriptionKey: "pipeline.transform.renameColumn.description",
    icon: "function",
    keywords: ["rename", "column"]
  },
  {
    id: "selectColumns",
    labelKey: "pipeline.transform.function.selectColumns",
    descriptionKey: "pipeline.transform.selectColumns.description",
    icon: "function",
    keywords: ["select", "columns"]
  },
  {
    id: "sortRows",
    labelKey: "pipeline.transform.function.sortRows",
    descriptionKey: "pipeline.transform.sortRows.description",
    icon: "function",
    keywords: ["sort", "rows"]
  }
];

export const fileTransformDefinitions: TransformDefinition[] = [
  {
    id: "extractFileMetadata",
    labelKey: "pipeline.transform.function.extractFileMetadata",
    descriptionKey: "pipeline.transform.extractFileMetadata.description",
    icon: "function",
    keywords: ["extract", "file", "metadata", "dataset", "rows"]
  },
  {
    id: "extractRowsFromCsvFile",
    labelKey: "pipeline.transform.function.extractRowsFromCsvFile",
    descriptionKey: "pipeline.transform.extractRowsFromCsvFile.description",
    icon: "function",
    keywords: ["extract", "rows", "csv", "file"]
  },
  {
    id: "extractRowsFromEmailDataset",
    labelKey: "pipeline.transform.function.extractRowsFromEmailDataset",
    descriptionKey: "pipeline.transform.extractRowsFromEmailDataset.description",
    icon: "function",
    keywords: ["extract", "rows", "email", "dataset", "files"]
  },
  {
    id: "extractRowsFromTextDataset",
    labelKey: "pipeline.transform.function.extractRowsFromTextDataset",
    descriptionKey: "pipeline.transform.extractRowsFromTextDataset.description",
    icon: "function",
    keywords: ["extract", "rows", "text", "dataset", "files"]
  },
  {
    id: "extractRowsFromGeoJsonFile",
    labelKey: "pipeline.transform.function.extractRowsFromGeoJsonFile",
    descriptionKey: "pipeline.transform.extractRowsFromGeoJsonFile.description",
    icon: "function",
    keywords: ["extract", "rows", "geojson", "json", "file"]
  },
  {
    id: "extractJsonRows",
    labelKey: "pipeline.transform.function.extractJsonRows",
    descriptionKey: "pipeline.transform.extractJsonRows.description",
    icon: "function",
    keywords: ["extract", "rows", "json", "file"]
  },
  {
    id: "extractTextFromImage",
    labelKey: "pipeline.transform.function.extractTextFromImage",
    descriptionKey: "pipeline.transform.extractTextFromImage.description",
    icon: "media",
    keywords: ["extract", "text", "image", "ocr", "layout", "table", "media", "recommended"]
  },
  {
    id: "extractRowsFromExcelFile",
    labelKey: "pipeline.transform.function.extractRowsFromExcelFile",
    descriptionKey: "pipeline.transform.extractRowsFromExcelFile.description",
    icon: "function",
    keywords: ["extract", "rows", "excel", "file"]
  },
  {
    id: "extractRowsFromXmlFile",
    labelKey: "pipeline.transform.function.extractRowsFromXmlFile",
    descriptionKey: "pipeline.transform.extractRowsFromXmlFile.description",
    icon: "function",
    keywords: ["extract", "rows", "xml", "file"]
  },
  {
    id: "extractRowsFromShapefile",
    labelKey: "pipeline.transform.function.extractRowsFromShapefile",
    descriptionKey: "pipeline.transform.extractRowsFromShapefile.description",
    icon: "function",
    keywords: ["extract", "rows", "shapefile", "file"]
  },
  {
    id: "filterFiles",
    labelKey: "pipeline.transform.function.filterFiles",
    descriptionKey: "pipeline.transform.filterFiles.description",
    icon: "filter",
    keywords: ["filter", "files"]
  },
  {
    id: "getMediaReferences",
    labelKey: "pipeline.transform.function.getMediaReferences",
    descriptionKey: "pipeline.transform.getMediaReferences.description",
    icon: "media",
    keywords: ["get", "media", "references", "datasets"]
  },
  {
    id: "imageToEmbeddings",
    labelKey: "pipeline.transform.function.imageToEmbeddings",
    descriptionKey: "pipeline.transform.imageToEmbeddings.description",
    icon: "search-template",
    keywords: ["image", "embedding", "embeddings", "media", "vision", "model", "recommended"]
  },
  {
    id: "parseKmlFiles",
    labelKey: "pipeline.transform.function.parseKmlFiles",
    descriptionKey: "pipeline.transform.parseKmlFiles.description",
    icon: "function",
    keywords: ["parse", "kml", "files", "geometry", "lists"]
  }
];

export const castTypes: PipelineTransformCastType[] = ["Date", "Timestamp", "Double", "String", "Integer", "Long", "Boolean"];
export const castTypeOptions: Array<{ label: string; value: PipelineTransformCastType }> = [
  { label: "Binary", value: "String" },
  { label: "Byte", value: "Integer" },
  { label: "Date", value: "Date" },
  { label: "Decimal", value: "Double" },
  { label: "Double", value: "Double" },
  { label: "Float", value: "Double" },
  { label: "Integer", value: "Integer" },
  { label: "Long", value: "Long" },
  { label: "Short", value: "Integer" },
  { label: "String", value: "String" },
  { label: "Timestamp", value: "Timestamp" },
  { label: "Boolean", value: "Boolean" }
];

export function defaultCastFormats(castType: PipelineTransformCastType | ""): string[] {
  if (castType === "Date") return ["yyyy-MM-dd", "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"];
  if (castType === "Timestamp") return ["yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd"];
  return [];
}

export function isTemporalCast(castType: PipelineTransformCastType | ""): boolean {
  return castType === "Date" || castType === "Timestamp";
}

export function columnIconForType(type: string): "citation" | "numerical" | "time" {
  if (type === "Timestamp") return "time";
  if (type === "Double" || type === "Integer" || type === "Long") return "numerical";
  return "citation";
}

export const aggregateFunctionOptions: AggregateFunctionOption[] = [
  { id: "allOf", label: "All of", keywords: ["all", "boolean"], description: "Returns true when every value in the group is true." },
  { id: "anyOf", label: "Any of", keywords: ["any", "boolean"], description: "Returns true when any value in the group is true." },
  { id: "approximateMedian", label: "Approximate median", keywords: ["median"], description: "Approximates the median value in each group." },
  { id: "approximatePercentile", label: "Approximate percentile", keywords: ["percentile"], description: "Approximates a configured percentile within each group." },
  {
    id: "collectArray",
    label: "Collect array",
    keywords: ["collect", "array"],
    description: "Collects an array of values within each group. Null values are ignored.",
    parameters: [{ name: "Expression", description: "The column of values to collect into an array." }]
  },
  { id: "collectDistinctArray", label: "Collect distinct array", keywords: ["collect", "distinct", "array"], description: "Collects unique values within each group." },
  { id: "covariance", label: "Covariance", keywords: ["covariance"], description: "Calculates covariance between two numeric expressions." },
  { id: "simpleGeometries", label: "Create simple geometries from ordered rows of GeoPoints", keywords: ["geometry", "geopoints"], description: "Creates geometry values from ordered point rows." },
  { id: "distinctCount", label: "Distinct count", keywords: ["distinct", "count"], description: "Counts distinct values in each group.", selectable: "count", outputColumn: "count" },
  { id: "first", label: "First", keywords: ["first"], description: "Returns the first value in each group." },
  { id: "groupedGeometryEnvelope", label: "Grouped geometry envelope", keywords: ["geometry", "envelope"], description: "Calculates the envelope for grouped geometries." },
  { id: "groupedGeometryUnion", label: "Grouped geometry union", keywords: ["geometry", "union"], description: "Calculates the union of grouped geometries." },
  { id: "groupedLatLongBoundingBox", label: "Grouped latitude/longitude bounding box", keywords: ["latitude", "longitude", "bounding", "box"], description: "Calculates a bounding box from latitude and longitude values." },
  { id: "last", label: "Last", keywords: ["last"], description: "Returns the last value in each group." },
  { id: "linearRegressionGradient", label: "Linear regression gradient", keywords: ["linear", "regression", "gradient"], description: "Calculates a linear regression gradient for grouped values." },
  { id: "max", label: "Max", keywords: ["max", "maximum"], description: "Calculate maximum value in column.", parameters: [{ name: "Expression", description: "The column of values on which max is computed." }] },
  { id: "mean", label: "Mean", keywords: ["mean", "average"], description: "Calculates the average numeric value in each group.", selectable: "average", outputColumn: "average" },
  { id: "min", label: "Min", keywords: ["min", "minimum"], description: "Calculate minimum value in column.", parameters: [{ name: "Expression", description: "The column of values on which min is computed." }] },
  { id: "mode", label: "Mode", keywords: ["mode"], description: "Returns the most common value in each group." },
  { id: "product", label: "Product", keywords: ["product", "multiply"], description: "Multiplies values within each group." },
  { id: "rowCount", label: "Row count", keywords: ["row", "count"], description: "Counts rows in each group.", selectable: "count", outputColumn: "count" },
  { id: "sum", label: "Sum", keywords: ["sum", "total"], description: "Calculate total numeric value in column.", parameters: [{ name: "Expression", description: "The column of values on which sum is computed." }], selectable: "sum", outputColumn: "sum" }
];

export const structExpressionDefinitions: StructExpressionDefinition[] = [
  {
    id: "addOrUpdateStructField",
    label: "Add or update struct field",
    keywords: ["add", "update", "struct", "field"]
  },
  {
    id: "arrayElement",
    label: "Array element",
    keywords: ["array", "element"],
    description: "Returns the element at a given position from the input array. Positions outside of the array will return null.",
    parameters: [
      { name: "Array", description: "Array from which to extract element." },
      { name: "Position", description: "Position of element to extract from array. First element is at position 1." }
    ]
  },
  {
    id: "arrayMaximum",
    label: "Array maximum",
    keywords: ["array", "maximum", "max"]
  },
  {
    id: "arrayMinimum",
    label: "Array minimum",
    keywords: ["array", "minimum", "min"]
  },
  {
    id: "calculateDestinationPoint",
    label: "Calculate destination point",
    keywords: ["calculate", "destination", "point"]
  },
  {
    id: "case",
    label: "Case",
    keywords: ["case", "conditional"]
  },
  {
    id: "cast",
    label: "Cast",
    keywords: ["cast", "type"]
  },
  {
    id: "parseJsonString",
    label: "Parse JSON string",
    keywords: ["parse", "json", "string", "par"],
    selectable: "parseJsonString"
  },
  {
    id: "parseKmlGeometry",
    label: "Parse KML string as geometry",
    keywords: ["parse", "kml", "geometry", "par"]
  },
  {
    id: "parseKmlGeometryList",
    label: "Parse KML string as geometry list",
    keywords: ["parse", "kml", "geometry", "list", "par"]
  },
  {
    id: "parseXmlSchema",
    label: "Parse XML as schema",
    keywords: ["parse", "xml", "schema", "par"]
  },
  {
    id: "parseClassification",
    label: "Parse classification string",
    keywords: ["parse", "classification", "string", "par"]
  },
  {
    id: "prepareGeometry",
    label: "Prepare geometry",
    keywords: ["prepare", "geometry", "par"]
  },
  {
    id: "convertDms",
    label: "Convert DMS to GeoPoint",
    keywords: ["convert", "dms", "geopoint"]
  },
  {
    id: "convertMgrs",
    label: "Convert MGRS to GeoPoint",
    keywords: ["convert", "mgrs", "geopoint"]
  },
  {
    id: "convertOntologyGeoPoint",
    label: "Convert from Ontology GeoPoint",
    keywords: ["convert", "ontology", "geopoint"]
  },
  {
    id: "convertGeocentric",
    label: "Convert geocentric coordinates to WGS 84 geodesic coordinates",
    keywords: ["convert", "geocentric", "wgs"]
  }
];

