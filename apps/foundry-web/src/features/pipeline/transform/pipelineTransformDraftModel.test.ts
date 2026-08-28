import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  compileTransformDraft,
  inferFieldsFromJsonSample,
  preferredColumn,
  type TransformDraft
} from "./pipelineTransformDraftModel";

const columns: PipelinePreviewColumn[] = [
  { key: "customer_id", label: "Customer ID", type: "String" },
  { key: "revenue", label: "Revenue", type: "Double" },
  { key: "payload", label: "Payload", type: "String" }
];

const rows = [
  ["customer-1", "100", "{\"city\":\"Austin\",\"score\":7}"],
  ["customer-1", "25", "{\"city\":\"Austin\",\"score\":9}"],
  ["customer-2", "", "null"]
];

const ocrBlocks: Array<Record<string, unknown>> = [
  { block_index: 0, block_type: "Text", content: "Table 1" }
];

function draft(overrides: Partial<TransformDraft>): TransformDraft {
  return {
    kind: "cast",
    columnKey: "revenue",
    castType: "",
    castTypeOpen: false,
    castTypeQuery: "",
    castFormats: [],
    timeZone: "",
    generationSummary: "",
    previewApplied: false,
    expressionOpen: false,
    expressionQuery: "",
    jsonInputColumnKey: "",
    filterValue: "",
    filterValueOpen: false,
    jsonInputOpen: false,
    operator: "equals",
    filterMode: "keep",
    conditionMode: "all",
    sampleJson: "",
    jsonSchema: "",
    maxDepth: 1,
    columnPrefix: "",
    separator: "_",
    flattenFields: [],
    concatenateSeparator: "",
    concatenateExpressions: [],
    concatenateOutputColumn: "concat_strings",
    nullOutputIfAnyInputNull: false,
    aggregateGroupColumnKeys: [],
    aggregateGroupQuery: "",
    aggregateGroupOpen: false,
    aggregateFunction: "",
    aggregateFunctionQuery: "",
    aggregateFunctionOpen: false,
    aggregateFunctionInfoId: "collectArray",
    aggregateColumnKey: "",
    aggregateExpressionQuery: "",
    aggregateExpressionOpen: false,
    aggregateOutputColumn: "",
    dropColumnKeys: [],
    dropColumnQuery: "",
    dropColumnOpen: false,
    multiColumnCastType: "",
    multiColumnRegexPattern: "",
    multiColumnRegexReplacement: "",
    keepUnmatchedColumns: true,
    explodeOutputColumn: "",
    keepEmptyArrays: false,
    splitPattern: "",
    splitLimit: "",
    splitOutputColumn: "split_string",
    arrayElementFunction: "regexReplace",
    arrayElementExpressionColumn: "element",
    arrayElementPattern: "",
    arrayElementReplacement: "",
    arrayElementOutputColumn: "transform_array_element",
    arrayElementsToColumnsOutputColumns: ["column_1"],
    allowJsonMultiline: true,
    imageTextOcrMethod: "layoutAware",
    imageTextErrorHandling: "fail",
    imageTextOutputFormat: "textAndTables",
    imageTextOutputColumn: "extracted_content",
    imageEmbeddingModel: "Google SIGLIP 2",
    imageEmbeddingOutputMode: "simple",
    imageEmbeddingOutputColumn: "image_embeddings",
    conditions: [],
    ...overrides
  };
}

describe("pipelineTransformDraftModel", () => {
  it("prefers exact, fuzzy, and fallback columns", () => {
    expect(preferredColumn(columns, "revenue")).toBe("revenue");
    expect(preferredColumn(columns, "Customer")).toBe("customer_id");
    expect(preferredColumn(columns, "missing")).toBe("customer_id");
  });

  it("compiles aggregate drafts with typed group and output defaults", () => {
    const result = compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 123,
      draft: draft({
        kind: "aggregate",
        aggregateGroupQuery: "customer",
        aggregateColumnKey: "revenue",
        aggregateFunction: "sum"
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "aggregate-123",
        kind: "aggregate",
        columnKey: "customer_id",
        groupColumnKeys: ["customer_id"],
        aggregateColumnKey: "revenue",
        aggregateFunction: "sum",
        outputColumnKey: "revenue"
      }
    });
  });

  it("compiles filter drafts with inferred values", () => {
    const result = compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 456,
      draft: draft({
        kind: "filterRows",
        conditions: [{
          id: "condition-1",
          columnKey: "",
          expressionQuery: "revenue",
          filterValue: "",
          expressionOpen: false,
          operator: "equals",
          treatEmptyAsNull: true
        }]
      })
    });

    expect(result).toEqual({
      ok: true,
      step: {
        id: "filterRows-456",
        kind: "filterRows",
        columnKey: "revenue",
        operator: "equals",
        value: "100",
        filterMode: "keep",
        conditionMode: "all",
        conditions: [{
          columnKey: "revenue",
          operator: "equals",
          value: "100",
          treatEmptyAsNull: true
        }]
      }
    });
  });

  it("compiles an embedded custom expression as a boolean filter condition", () => {
    const result = compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 458,
      draft: draft({
        kind: "filterRows",
        conditions: [{
          id: "condition-custom",
          columnKey: "",
          expressionQuery: "High revenue",
          filterValue: "",
          expressionOpen: false,
          operator: "equals",
          treatEmptyAsNull: false,
          customFunctionId: "high-revenue",
          customFunctionArguments: {
            revenue: { kind: "column", columnKey: "revenue" }
          }
        }]
      })
    });

    expect(result).toEqual({
      ok: true,
      step: {
        id: "filterRows-458",
        kind: "filterRows",
        columnKey: "customer_id",
        operator: "equals",
        value: undefined,
        filterMode: "keep",
        conditionMode: "all",
        conditions: [{
          columnKey: "",
          operator: "equals",
          customFunctionId: "high-revenue",
          customFunctionArguments: {
            revenue: { kind: "column", columnKey: "revenue" }
          },
          treatEmptyAsNull: false
        }]
      }
    });
  });

  it("compiles filter drafts with remove-any regex conditions", () => {
    const result = compileTransformDraft({
      activeColumns: [
        { key: "block_index", label: "block_index", type: "Integer" },
        { key: "content", label: "content", type: "String" }
      ],
      columns: [
        { key: "block_index", label: "block_index", type: "Integer" },
        { key: "content", label: "content", type: "String" }
      ],
      rows: [
        ["0", "Table 1: Salt Concentration"],
        ["1", "<td>85.23</td>"]
      ],
      timestamp: 457,
      draft: draft({
        kind: "filterRows",
        filterMode: "remove",
        conditionMode: "any",
        conditions: [
          {
            id: "condition-1",
            columnKey: "block_index",
            expressionQuery: "block_index",
            filterValue: "0",
            expressionOpen: false,
            operator: "equals",
            treatEmptyAsNull: true
          },
          {
            id: "condition-2",
            columnKey: "content",
            expressionQuery: "content",
            filterValue: "^Table",
            expressionOpen: false,
            operator: "regexFind",
            treatEmptyAsNull: true
          }
        ]
      })
    });

    expect(result).toEqual({
      ok: true,
      step: {
        id: "filterRows-457",
        kind: "filterRows",
        columnKey: "block_index",
        operator: "equals",
        value: "0",
        filterMode: "remove",
        conditionMode: "any",
        conditions: [
          {
            columnKey: "block_index",
            operator: "equals",
            value: "0",
            treatEmptyAsNull: true
          },
          {
            columnKey: "content",
            operator: "regexFind",
            value: "^Table",
            treatEmptyAsNull: true
          }
        ]
      }
    });
  });

  it("compiles JSON flatten drafts and reports invalid JSON configuration", () => {
    expect(inferFieldsFromJsonSample(rows[0][2])).toEqual([
      { key: "city", type: "String" },
      { key: "score", type: "Long" }
    ]);

    const valid = compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 789,
      draft: draft({
        kind: "flattenStruct",
        columnKey: "payload",
        jsonInputColumnKey: "payload",
        flattenFields: []
      })
    });
    expect(valid).toMatchObject({
      ok: true,
      clearStructValidation: true,
      recomputePreview: true,
      step: {
        id: "flattenStruct-789",
        kind: "flattenStruct",
        columnKey: "payload",
        jsonInputColumnKey: "payload",
        flattenFields: [
          { key: "city", type: "String" },
          { key: "score", type: "Long" }
        ]
      }
    });

    expect(compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      draft: draft({
        kind: "flattenStruct",
        columnKey: "payload",
        jsonInputColumnKey: "",
        flattenFields: []
      })
    })).toEqual({ ok: false, validation: "jsonMustBeNonEmpty" });
  });

  it("compiles drop column and expression list drafts", () => {
    expect(compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 111,
      draft: draft({
        kind: "dropColumns",
        dropColumnKeys: ["payload"],
        dropColumnQuery: "customer"
      })
    })).toEqual({
      ok: true,
      step: {
        id: "dropColumns-111",
        kind: "dropColumns",
        columnKey: "payload",
        dropColumnKeys: ["payload", "customer_id"]
      }
    });

    expect(compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 112,
      draft: draft({
        kind: "selectColumns",
        dropColumnKeys: ["customer_id", "revenue"]
      })
    })).toEqual({
      ok: true,
      step: {
        id: "selectColumns-112",
        kind: "selectColumns",
        columnKey: "customer_id",
        dropColumnKeys: ["customer_id", "revenue"]
      }
    });

    expect(compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 113,
      draft: draft({
        kind: "applyToMultipleColumns",
        dropColumnKeys: ["revenue"],
        dropColumnQuery: "payload",
        multiColumnCastType: "Double",
        multiColumnRegexPattern: ",",
        multiColumnRegexReplacement: "",
        keepUnmatchedColumns: true
      })
    })).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "applyToMultipleColumns-113",
        kind: "applyToMultipleColumns",
        columnKey: "revenue",
        multiColumnKeys: ["revenue", "payload"],
        multiColumnFunction: "cast",
        multiColumnCastType: "Double",
        multiColumnRegexPattern: ",",
        multiColumnRegexReplacement: "",
        keepUnmatchedColumns: true
      }
    });

    expect(compileTransformDraft({
      activeColumns: columns,
      columns,
      rows,
      timestamp: 222,
      draft: draft({
        kind: "multiplyNumbers",
        concatenateExpressions: [
          { id: "left", kind: "column", columnKey: "revenue", literalValue: "", parameterId: "", menuTab: "columns", query: "", open: false },
          { id: "right", kind: "column", columnKey: "customer_id", literalValue: "", parameterId: "", menuTab: "columns", query: "", open: false }
        ],
        concatenateOutputColumn: ""
      })
    })).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "multiplyNumbers-222",
        kind: "multiplyNumbers",
        columnKey: "revenue",
        expressionValues: [
          { kind: "column", columnKey: "revenue" },
          { kind: "column", columnKey: "customer_id" }
        ],
        sourceColumnKeys: ["revenue", "customer_id"],
        outputColumnKey: "multiply"
      }
    });
  });

  it("compiles image text extraction drafts with layout-aware defaults", () => {
    const result = compileTransformDraft({
      activeColumns: [{ key: "media_reference", label: "media_reference", type: "media_reference" }],
      columns,
      rows,
      timestamp: 333,
      sourceFilePreview: {
        kind: "unstructured",
        fileName: "scientific-table.png",
        sizeBytes: 438272,
        mimeType: "image/png",
        columns: [],
        rows: [],
        rowCount: 1,
        datasetName: "scientific-table",
        ocrBlocks
      },
      draft: draft({
        kind: "extractTextFromImage",
        columnKey: "media_reference",
        imageTextOcrMethod: "layoutAware",
        imageTextOutputFormat: "textAndTables",
        imageTextOutputColumn: "extracted_content"
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "extractTextFromImage-333",
        kind: "extractTextFromImage",
        columnKey: "media_reference",
        outputColumnKey: "extracted_content",
        ocrMethod: "layoutAware",
        imageTextOutputFormat: "textAndTables",
        outputMode: "simple",
        sourceFileName: "scientific-table.png",
        mediaMimeType: "image/png",
        mediaSizeBytes: 438272,
        ocrBlocks
      }
    });
  });

  it("compiles explode array drafts as same-column replacements", () => {
    const result = compileTransformDraft({
      activeColumns: [{ key: "extracted_content", label: "extracted_content", type: "Array<Struct>" }],
      columns,
      rows,
      timestamp: 444,
      draft: draft({
        kind: "explodeArray",
        columnKey: "extracted_content"
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "explodeArray-444",
        kind: "explodeArray",
        columnKey: "extracted_content",
        outputColumnKey: "extracted_content",
        keepEmptyArrays: false
      }
    });
  });

  it("compiles explode array drafts with output and empty-array options", () => {
    const result = compileTransformDraft({
      activeColumns: [
        { key: "content", label: "content", type: "String" },
        { key: "split_string", label: "split_string", type: "Array<String>" }
      ],
      columns,
      rows,
      timestamp: 445,
      draft: draft({
        kind: "explodeArray",
        columnKey: "split_string",
        explodeOutputColumn: "content",
        keepEmptyArrays: true
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "explodeArray-445",
        kind: "explodeArray",
        columnKey: "split_string",
        outputColumnKey: "content",
        keepEmptyArrays: true
      }
    });
  });

  it("compiles split string drafts into array output columns", () => {
    const result = compileTransformDraft({
      activeColumns: [{ key: "content", label: "content", type: "String" }],
      columns,
      rows,
      timestamp: 555,
      draft: draft({
        kind: "splitString",
        columnKey: "content",
        splitPattern: "</tr><tr>",
        splitLimit: "4",
        splitOutputColumn: "table_rows"
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "splitString-555",
        kind: "splitString",
        columnKey: "content",
        splitPattern: "</tr><tr>",
        splitLimit: 4,
        outputColumnKey: "table_rows"
      }
    });
  });

  it("compiles transform array element drafts with regex replace configuration", () => {
    const result = compileTransformDraft({
      activeColumns: [{ key: "split_string", label: "split_string", type: "Array<String>" }],
      columns,
      rows,
      timestamp: 556,
      draft: draft({
        kind: "transformArrayElement",
        columnKey: "split_string",
        arrayElementPattern: "<td>",
        arrayElementReplacement: "",
        arrayElementOutputColumn: "clean_cells"
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "transformArrayElement-556",
        kind: "transformArrayElement",
        columnKey: "split_string",
        arrayElementFunction: "regexReplace",
        arrayElementPattern: "<td>",
        arrayElementReplacement: "",
        outputColumnKey: "clean_cells"
      }
    });
  });

  it("compiles array elements to columns drafts", () => {
    const result = compileTransformDraft({
      activeColumns: [{ key: "transform_array_element", label: "transform_array_element", type: "Array<String>" }],
      columns,
      rows,
      timestamp: 557,
      draft: draft({
        kind: "arrayElementsToColumns",
        columnKey: "transform_array_element",
        arrayElementsToColumnsOutputColumns: ["trial", "light_transmission", "b12_concentration"]
      })
    });

    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "arrayElementsToColumns-557",
        kind: "arrayElementsToColumns",
        columnKey: "transform_array_element",
        arrayElementOutputColumnKeys: ["trial", "light_transmission", "b12_concentration"]
      }
    });
  });

  it("compiles a dedicated two-column Ontology GeoPoint draft", () => {
    const geoColumns = [
      { key: "areaLatitude", label: "areaLatitude", type: "Double" },
      { key: "areaLongitude", label: "areaLongitude", type: "Double" }
    ];
    const result = compileTransformDraft({
      activeColumns: geoColumns,
      columns: geoColumns,
      rows: [["1.375", "103.839"]],
      timestamp: 558,
      draft: draft({
        kind: "constructOntologyGeoPoint",
        latitudeColumnKey: "areaLatitude",
        longitudeColumnKey: "areaLongitude",
        ontologyGeoPointOutputColumn: "areaGeoPoint"
      })
    });
    expect(result).toEqual({
      ok: true,
      recomputePreview: true,
      step: {
        id: "constructOntologyGeoPoint-558",
        kind: "constructOntologyGeoPoint",
        columnKey: "areaLatitude",
        latitudeColumnKey: "areaLatitude",
        longitudeColumnKey: "areaLongitude",
        outputColumnKey: "areaGeoPoint"
      }
    });
    expect(compileTransformDraft({
      activeColumns: geoColumns,
      columns: geoColumns,
      rows: [],
      draft: draft({
        kind: "constructOntologyGeoPoint",
        latitudeColumnKey: "areaLatitude",
        longitudeColumnKey: "areaLatitude",
        ontologyGeoPointOutputColumn: "areaGeoPoint"
      })
    })).toEqual({ ok: false });
  });
});
