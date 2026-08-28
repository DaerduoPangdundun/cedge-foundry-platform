import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import { applyPipelineTransformSteps } from "./pipelineTransforms";
import type { PipelineTransformStep } from "../core/pipelineTypes";

const sampleOcrBlocks: Array<Record<string, unknown>> = [
  {
    block_index: 0,
    block_type: "Text",
    content: "Table 1. B12 Construction and Light Transmission measurements.",
    bounding_box: { x1: 1, y1: 2, x2: 3, y2: 4 },
    languages: ["eng"],
    confidence: 0.96
  },
  {
    block_index: 1,
    block_type: "Table",
    content: "| Trial | Light transmission (%) | B12 concentration (pg/ml) |",
    bounding_box: { x1: 4, y1: 5, x2: 6, y2: 7 },
    languages: ["eng"],
    confidence: 0.92
  }
];

describe("applyPipelineTransformSteps", () => {
  it("executes custom expressions with bound column arguments", () => {
    const result = applyPipelineTransformSteps(
      [{ key: "first", label: "first", type: "String" }, { key: "last", label: "last", type: "String" }],
      [["Ada", "Lovelace"]],
      [{
        id: "call-full-name",
        kind: "customFunction",
        columnKey: "",
        customFunctionId: "full-name",
        customFunctionArguments: {
          first: { kind: "column", columnKey: "first" },
          last: { kind: "column", columnKey: "last" }
        },
        outputColumnKey: "full_name"
      }],
      {
        customFunctions: [{
          id: "full-name",
          kind: "expression",
          name: "Full name",
          arguments: [
            { id: "first", name: "first", valueType: "String" },
            { id: "last", name: "last", valueType: "String" }
          ],
          definition: {
            language: "calculation",
            source: "concat(first, ' ', last)",
            expression: {
              kind: "operator",
              operator: "concat",
              args: [
                { kind: "input", path: "first" },
                { kind: "literal", value: " " },
                { kind: "input", path: "last" }
              ]
            }
          }
        }]
      }
    );
    expect(result.columns.at(-1)?.key).toBe("full_name");
    expect(result.rows[0]?.at(-1)).toBe("Ada Lovelace");
  });

  it("executes nested custom expressions with literal and pipeline-parameter bindings", () => {
    const result = applyPipelineTransformSteps(
      [{ key: "score", label: "score", type: "Double" }],
      [["70"]],
      [{
        id: "call-score-label",
        kind: "customFunction",
        columnKey: "",
        customFunctionId: "score-label",
        customFunctionArguments: {
          score: { kind: "literal", value: "85" },
          threshold: { kind: "parameter", parameterId: "pass-threshold" }
        },
        outputColumnKey: "result"
      }],
      {
        parameters: [{
          id: "pass-threshold",
          name: "Pass threshold",
          kind: "constant",
          valueType: "Double",
          value: 80
        }],
        customFunctions: [{
          id: "score-label",
          kind: "expression",
          name: "Score label",
          arguments: [
            { id: "score", name: "score", valueType: "Double" },
            { id: "threshold", name: "threshold", valueType: "Double" }
          ],
          definition: {
            language: "calculation",
            source: "if(score >= threshold, uppercase('pass'), 'review')",
            expression: {
              kind: "operator",
              operator: "if",
              args: [{
                kind: "operator",
                operator: "greater_than_or_equal",
                args: [
                  { kind: "input", path: "score" },
                  { kind: "input", path: "threshold" }
                ]
              }, {
                kind: "operator",
                operator: "uppercase",
                args: [{ kind: "literal", value: "pass" }]
              }, { kind: "literal", value: "review" }]
            }
          }
        }]
      }
    );

    expect(result.columns.at(-1)?.type).toBe("String");
    expect(result.rows[0]?.at(-1)).toBe("PASS");
  });

  it("executes a parameterized custom transform against its bound source column", () => {
    const result = applyPipelineTransformSteps(
      [
        { key: "first", label: "first", type: "String" },
        { key: "last", label: "last", type: "String" }
      ],
      [[" Ada ", " Lovelace "]],
      [{
        id: "call-normalize-name",
        kind: "customFunction",
        columnKey: "",
        customFunctionId: "normalize-name",
        customFunctionArguments: {
          source: { kind: "column", columnKey: "last" }
        }
      }],
      {
        customFunctions: [{
          id: "normalize-name",
          kind: "transform",
          name: "Normalize name",
          arguments: [{
            id: "source",
            name: "source",
            valueType: "String",
            bindingMode: "column"
          }],
          steps: [{
            id: "trim-source",
            kind: "trimWhitespace",
            columnKey: "{{customFunctionArgument:source}}"
          }]
        }]
      }
    );

    expect(result.rows).toEqual([[" Ada ", "Lovelace"]]);
  });

  it("uses a custom expression inside a filter transform", () => {
    const result = applyPipelineTransformSteps(
      [
        { key: "vessel", label: "vessel", type: "String" },
        { key: "score", label: "score", type: "Double" }
      ],
      [["ALPHA", "92"], ["BRAVO", "64"]],
      [{
        id: "filter-ready",
        kind: "filterRows",
        columnKey: "vessel",
        filterMode: "keep",
        conditions: [{
          columnKey: "",
          operator: "equals",
          customFunctionId: "is-ready",
          customFunctionArguments: {
            score: { kind: "column", columnKey: "score" }
          }
        }]
      }],
      {
        customFunctions: [{
          id: "is-ready",
          kind: "expression",
          name: "Is ready",
          arguments: [{ id: "score", name: "score", valueType: "Double" }],
          definition: {
            language: "calculation",
            source: "score >= 80",
            expression: {
              kind: "operator",
              operator: "greater_than_or_equal",
              args: [
                { kind: "input", path: "score" },
                { kind: "literal", value: 80 }
              ]
            }
          }
        }]
      }
    );

    expect(result.rows).toEqual([["ALPHA", "92"]]);
  });
  it("resolves constant and column parameters in transform expressions", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "amount", label: "Amount", type: "Double" },
      { key: "currency", label: "Currency", type: "String" }
    ];
    const transformed = applyPipelineTransformSteps(columns, [["4", "USD"]], [{
      id: "parameterized-expression",
      kind: "concatenateStrings",
      columnKey: "currency",
      separator: " ",
      expressionValues: [
        { kind: "parameter", parameterId: "currency-column" },
        { kind: "parameter", parameterId: "suffix" }
      ],
      outputColumnKey: "label"
    }], {
      parameters: [{
        id: "currency-column",
        name: "Currency column",
        kind: "column",
        value: "currency"
      }, {
        id: "suffix",
        name: "Suffix",
        kind: "constant",
        valueType: "String",
        value: "amount"
      }]
    });

    expect(transformed.columns.map((column) => column.key)).toEqual(["amount", "currency", "label"]);
    expect(transformed.rows).toEqual([["4", "USD", "USD amount"]]);
  });

  it("concatenates literal and column expressions into a String output column", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "name", label: "name", type: "String", origin: "hauntology_houses" },
      { key: "description", label: "description", type: "String", origin: "hauntology_houses" }
    ];
    const rows = [
      ["Blood Manor", "Shambling hilltop castle"],
      ["The Wicker Hollow", "A hidden grove"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "build-embedding-text",
      kind: "concatenateStrings",
      columnKey: "name",
      separator: " ",
      expressionValues: [
        { kind: "literal", value: "The house is called" },
        { kind: "column", columnKey: "name" },
        { kind: "literal", value: "and is described as" },
        { kind: "column", columnKey: "description" }
      ],
      outputColumnKey: "text_to_embeddings_input"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual(["name", "description", "text_to_embeddings_input"]);
    expect(transformed.rows.map((row) => row[2])).toEqual([
      "The house is called Blood Manor and is described as Shambling hilltop castle",
      "The house is called The Wicker Hollow and is described as A hidden grove"
    ]);
  });

  it("multiplies numeric expressions into a Double output column", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "products_price", label: "products_price", type: "Double" },
      { key: "units", label: "units", type: "Double" },
      { key: "customer_id", label: "customer_id", type: "String" }
    ];
    const rows = [
      ["42.50", "610", "customer-1"],
      ["18.99", "2", "customer-2"],
      ["not-a-number", "3", "customer-3"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "multiply-revenue",
      kind: "multiplyNumbers",
      columnKey: "products_price",
      sourceColumnKeys: ["products_price", "units"],
      outputColumnKey: "multiply"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns[0]).toEqual({
      key: "multiply",
      label: "multiply",
      type: "Double",
      origin: undefined
    });
    expect(transformed.rows.map((row) => row[0])).toEqual(["25925", "37.98", ""]);
  });

  it("aggregates numeric columns by selected group columns", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "customer_id", label: "customer_id", type: "String" },
      { key: "name", label: "name", type: "String" },
      { key: "revenue", label: "revenue", type: "Double" }
    ];
    const rows = [
      ["customer-1", "Ava", "100"],
      ["customer-1", "Ava", "25.5"],
      ["customer-2", "Ben", "40"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "aggregate-customer-revenue",
      kind: "aggregate",
      columnKey: "customer_id",
      groupColumnKeys: ["customer_id", "name"],
      aggregateColumnKey: "revenue",
      aggregateFunction: "sum",
      outputColumnKey: "revenue"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual(["customer_id", "name", "revenue"]);
    expect(transformed.rows).toEqual([
      ["customer-1", "Ava", "125.5"],
      ["customer-2", "Ben", "40"]
    ]);
  });

  it("filters rows with remove-any and regex conditions", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "block_index", label: "block_index", type: "Integer" },
      { key: "content", label: "content", type: "String" }
    ];
    const rows = [
      ["0", "Table 1: Salt Concentration"],
      ["1", "<td>85.23</td>"],
      ["1", "No absorbance detected"],
      ["1", "<td>92.82</td>"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "remove-header-and-notes",
      kind: "filterRows",
      columnKey: "block_index",
      filterMode: "remove",
      conditionMode: "any",
      conditions: [
        { columnKey: "block_index", operator: "equals", value: "0", treatEmptyAsNull: true },
        { columnKey: "content", operator: "regexFind", value: "^No\\s", treatEmptyAsNull: true }
      ]
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.rows).toEqual([
      ["1", "<td>85.23</td>"],
      ["1", "<td>92.82</td>"]
    ]);
  });

  it("extracts layout-aware text content from image media references", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "media_reference", label: "media_reference", type: "media_reference" },
      { key: "path", label: "path", type: "String" }
    ];
    const rows = [["media://scientific-table.png", "scientific-table.png"]];
    const steps: PipelineTransformStep[] = [{
      id: "extract-image-text",
      kind: "extractTextFromImage",
      columnKey: "media_reference",
      outputColumnKey: "extracted_content",
      ocrMethod: "layoutAware",
      imageTextOutputFormat: "textAndTables",
      sourceFileName: "scientific-table.png",
      mediaMimeType: "image/png",
      ocrBlocks: sampleOcrBlocks
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual([
      "extracted_content",
      "timestamp",
      "path",
      "media_reference",
      "_error"
    ]);
    expect(transformed.columns[0].type).toBe("Array<Struct>");
    expect(transformed.rows[0][0]).toContain("Table 1. B12 Construction");
    expect(transformed.rows[0][0]).toContain("Light transmission (%)");
    expect(transformed.rows[0][2]).toBe("scientific-table.png");
    expect(transformed.rows[0][4]).toBe("null");
  });

  it("explodes array columns into one row per element", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "extracted_content", label: "extracted_content", type: "Array<Struct>" },
      { key: "path", label: "path", type: "String" }
    ];
    const rows = [[
      JSON.stringify([
        { block_type: "Text", content: "Table 1" },
        { block_type: "Table", content: "| Trial | Value |" }
      ]),
      "scientific-table.png"
    ]];
    const steps: PipelineTransformStep[] = [{
      id: "explode-content",
      kind: "explodeArray",
      columnKey: "extracted_content",
      outputColumnKey: "extracted_content"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns[0]).toMatchObject({
      key: "extracted_content",
      label: "extracted_content",
      type: "Struct"
    });
    expect(transformed.rows).toEqual([
      [JSON.stringify({ block_type: "Text", content: "Table 1" }), "scientific-table.png"],
      [JSON.stringify({ block_type: "Table", content: "| Trial | Value |" }), "scientific-table.png"]
    ]);
  });

  it("explodes arrays into a configured existing output column and drops empty arrays by default", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "content", label: "content", type: "String" },
      { key: "split_string", label: "split_string", type: "Array<String>" },
      { key: "path", label: "path", type: "String" }
    ];
    const rows = [
      ["original", JSON.stringify(["row-a", "row-b"]), "scientific-table.png"],
      ["empty", "[]", "empty-table.png"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "explode-split-string",
      kind: "explodeArray",
      columnKey: "split_string",
      outputColumnKey: "content",
      keepEmptyArrays: false
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => `${column.key}:${column.type}`)).toEqual([
      "content:String",
      "split_string:Array<String>",
      "path:String"
    ]);
    expect(transformed.rows).toEqual([
      ["row-a", "row-a", "scientific-table.png"],
      ["row-b", "row-b", "scientific-table.png"]
    ]);
  });

  it("keeps empty array rows when explode array is configured to preserve them", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "split_string", label: "split_string", type: "Array<String>" }
    ];
    const rows = [["[]"], ["not-json"]];
    const steps: PipelineTransformStep[] = [{
      id: "explode-optional",
      kind: "explodeArray",
      columnKey: "split_string",
      outputColumnKey: "split_string",
      keepEmptyArrays: true
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.rows).toEqual([["[]"], ["not-json"]]);
  });

  it("transforms array elements with regex replace into an array output column", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "split_string", label: "split_string", type: "Array<String>", origin: "ocr" },
      { key: "path", label: "path", type: "String", origin: "ocr" }
    ];
    const rows = [[JSON.stringify(["<td>85.23", "<td>92.82"]), "scientific-table.png"]];
    const steps: PipelineTransformStep[] = [{
      id: "clean-cell-tags",
      kind: "transformArrayElement",
      columnKey: "split_string",
      arrayElementFunction: "regexReplace",
      arrayElementPattern: "<td>",
      arrayElementReplacement: "",
      outputColumnKey: "clean_cells"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual(["split_string", "path", "clean_cells"]);
    expect(transformed.columns[2]).toMatchObject({
      key: "clean_cells",
      label: "clean_cells",
      type: "Array<String>",
      origin: "ocr"
    });
    expect(JSON.parse(transformed.rows[0][2])).toEqual(["85.23", "92.82"]);
  });

  it("can chain array element regex replacements while replacing the same output column", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "split_string", label: "split_string", type: "Array<String>", origin: "ocr" },
      { key: "path", label: "path", type: "String", origin: "ocr" }
    ];
    const rows = [[
      JSON.stringify(["<td>85.23</td><td>92.82", "<td>100.05</td>"]),
      "scientific-table.png"
    ]];
    const steps: PipelineTransformStep[] = [
      {
        id: "remove-leading-cell-tag",
        kind: "transformArrayElement",
        columnKey: "split_string",
        arrayElementFunction: "regexReplace",
        arrayElementPattern: "<td>",
        arrayElementReplacement: "",
        outputColumnKey: "transform_array_element"
      },
      {
        id: "remove-trailing-cell-tag",
        kind: "transformArrayElement",
        columnKey: "transform_array_element",
        arrayElementFunction: "regexReplace",
        arrayElementPattern: "</td>.*$",
        arrayElementReplacement: "",
        outputColumnKey: "transform_array_element"
      }
    ];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual([
      "transform_array_element",
      "split_string",
      "path"
    ]);
    expect(JSON.parse(transformed.rows[0][0])).toEqual(["85.23", "100.05"]);
  });

  it("extracts array element positions into configured output columns", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "transform_array_element", label: "transform_array_element", type: "Array<String>", origin: "ocr" },
      { key: "path", label: "path", type: "String", origin: "ocr" }
    ];
    const rows = [
      [JSON.stringify(["3", "85.23", "92.82"]), "scientific-table.png"],
      [JSON.stringify(["6", "88.39"]), "scientific-table.png"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "cells-to-columns",
      kind: "arrayElementsToColumns",
      columnKey: "transform_array_element",
      arrayElementOutputColumnKeys: ["trial", "light_transmission", "b12_concentration"]
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => `${column.key}:${column.type}`)).toEqual([
      "transform_array_element:Array<String>",
      "path:String",
      "trial:String",
      "light_transmission:String",
      "b12_concentration:String"
    ]);
    expect(transformed.rows.map((row) => row.slice(2))).toEqual([
      ["3", "85.23", "92.82"],
      ["6", "88.39", ""]
    ]);
  });

  it("selects and reorders configured columns", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "salt_concentration", label: "salt_concentration", type: "String" },
      { key: "transmittance_trial_1", label: "transmittance_trial_1", type: "String" },
      { key: "transmittance_trial_2", label: "transmittance_trial_2", type: "String" },
      { key: "debug_array", label: "debug_array", type: "Array<String>" }
    ];
    const rows = [["3", "85.23", "92.82", "[\"raw\"]"]];
    const steps: PipelineTransformStep[] = [{
      id: "select-output-columns",
      kind: "selectColumns",
      columnKey: "salt_concentration",
      dropColumnKeys: ["transmittance_trial_2", "salt_concentration"]
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual(["transmittance_trial_2", "salt_concentration"]);
    expect(transformed.rows).toEqual([["92.82", "3"]]);
  });

  it("resolves selected column display labels against normalized source keys", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "object_id", label: "Object ID", type: "CHAR" },
      { key: "number", label: "Number", type: "CHAR" },
      { key: "modified_at", label: "Modified At", type: "DATETIME" }
    ];

    const transformed = applyPipelineTransformSteps(columns, [
      ["OR:wt.part.WTPart:1", "PRT-001", "2026-06-28T00:00:00Z"]
    ], [{
      id: "select-number",
      kind: "selectColumns",
      columnKey: "Number",
      dropColumnKeys: ["Number"]
    }]);

    expect(transformed.columns.map((column) => column.key)).toEqual(["number"]);
    expect(transformed.rows).toEqual([["PRT-001"]]);
  });

  it("applies cast expressions across selected columns with optional regex cleanup", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "salt_concentration", label: "salt_concentration", type: "String" },
      { key: "transmittance_trial_1", label: "transmittance_trial_1", type: "String" },
      { key: "transmittance_trial_2", label: "transmittance_trial_2", type: "String" },
      { key: "notes", label: "notes", type: "String" }
    ];
    const rows = [
      ["3", "1,085.23", "92.82", "ok"],
      ["6", "88.39", "1,100.05", "ok"]
    ];
    const steps: PipelineTransformStep[] = [{
      id: "cast-trials",
      kind: "applyToMultipleColumns",
      columnKey: "transmittance_trial_1",
      multiColumnKeys: ["transmittance_trial_1", "transmittance_trial_2"],
      multiColumnFunction: "cast",
      multiColumnCastType: "Double",
      multiColumnRegexPattern: ",",
      multiColumnRegexReplacement: "",
      keepUnmatchedColumns: true
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => `${column.key}:${column.type}`)).toEqual([
      "salt_concentration:String",
      "transmittance_trial_1:Double",
      "transmittance_trial_2:Double",
      "notes:String"
    ]);
    expect(transformed.rows).toEqual([
      ["3", "1085.23", "92.82", "ok"],
      ["6", "88.39", "1100.05", "ok"]
    ]);
  });

  it("flattens extracted OCR blocks after array explosion", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "media_reference", label: "media_reference", type: "media_reference" },
      { key: "path", label: "path", type: "String" }
    ];
    const rows = [["media://scientific-table.png", "scientific-table.png"]];
    const steps: PipelineTransformStep[] = [
      {
        id: "extract-image-text",
        kind: "extractTextFromImage",
        columnKey: "media_reference",
        outputColumnKey: "extracted_content",
        ocrMethod: "layoutAware",
        imageTextOutputFormat: "textAndTables",
        sourceFileName: "scientific-table.png",
        mediaMimeType: "image/png",
        ocrBlocks: sampleOcrBlocks
      },
      {
        id: "explode-content",
        kind: "explodeArray",
        columnKey: "extracted_content",
        outputColumnKey: "extracted_content"
      },
      {
        id: "flatten-content",
        kind: "flattenStruct",
        columnKey: "extracted_content",
        jsonInputColumnKey: "extracted_content",
        maxDepth: 1,
        separator: "_"
      }
    ];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.slice(0, 6).map((column) => column.key)).toEqual([
      "block_index",
      "block_type",
      "content",
      "bounding_box",
      "languages",
      "confidence"
    ]);
    expect(transformed.rows).toHaveLength(2);
    expect(transformed.rows[0][1]).toBe("Text");
    expect(transformed.rows[1][1]).toBe("Table");
    expect(transformed.rows[1][2]).toContain("Light transmission (%)");
  });

  it("splits string columns into configurable array output columns", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "content", label: "content", type: "String", origin: "ocr" },
      { key: "path", label: "path", type: "String", origin: "ocr" }
    ];
    const rows = [[
      "<table><tr><td>A</td></tr><tr><td>B</td></tr><tr><td>C</td></tr></table>",
      "scientific-table.png"
    ]];
    const steps: PipelineTransformStep[] = [{
      id: "split-content",
      kind: "splitString",
      columnKey: "content",
      splitPattern: "</tr><tr>",
      outputColumnKey: "table_rows"
    }];

    const transformed = applyPipelineTransformSteps(columns, rows, steps);

    expect(transformed.columns.map((column) => column.key)).toEqual(["content", "path", "table_rows"]);
    expect(transformed.columns[2]).toMatchObject({
      key: "table_rows",
      label: "table_rows",
      type: "Array<String>",
      origin: "ocr"
    });
    expect(JSON.parse(transformed.rows[0][2])).toEqual([
      "<table><tr><td>A</td>",
      "<td>B</td>",
      "<td>C</td></tr></table>"
    ]);
  });

  it("constructs a typed Ontology GeoPoint while preserving source coordinates", () => {
    const columns: PipelinePreviewColumn[] = [
      { key: "areaLatitude", label: "areaLatitude", type: "Double" },
      { key: "areaLongitude", label: "areaLongitude", type: "Double" }
    ];
    const transformed = applyPipelineTransformSteps(columns, [
      ["1.375", "103.839"],
      ["103.839", "1.375"],
      ["1.2", "220"],
      ["", ""],
      ["0", "0"]
    ], [{
      id: "area-point",
      kind: "constructOntologyGeoPoint",
      columnKey: "areaLatitude",
      latitudeColumnKey: "areaLatitude",
      longitudeColumnKey: "areaLongitude",
      outputColumnKey: "areaGeoPoint"
    }]);
    expect(transformed.columns).toHaveLength(3);
    expect(transformed.columns[2]).toMatchObject({ key: "areaGeoPoint", type: "OntologyGeoPoint" });
    expect(transformed.rows).toEqual([
      ["1.375", "103.839", "1.375,103.839"],
      ["103.839", "1.375", ""],
      ["1.2", "220", ""],
      ["", "", ""],
      ["0", "0", "0,0"]
    ]);
  });
});
