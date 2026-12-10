import type { RegisteredToolDescriptor } from "#shared";
import {z} from "zod";
import {drawingDocumentNativePathRequestSchema} from "./platform_core_runtime_drawing_document_index_path_contract.js";
import {drawingDocumentMeasurementRequestSchema} from "./platform_core_runtime_drawing_document_measurement_contract.js";
import {drawingDocumentRevisionOptionsSchema} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {drawingDocumentVisualComparisonSchema} from "./platform_core_runtime_drawing_document_visual_contract.js";

// The planner sees the same nested fields, variants and bounds as the runtime.
// Numeric/topology refinements and source authority remain runtime checks.
const nativePathSchema=z.toJSONSchema(drawingDocumentNativePathRequestSchema,{target:"draft-7"});
const measurementSchema=z.toJSONSchema(drawingDocumentMeasurementRequestSchema,{target:"draft-7"});
const comparisonSchema=z.toJSONSchema(drawingDocumentRevisionOptionsSchema,{target:"draft-7"});
const visualComparisonSchema=z.toJSONSchema(drawingDocumentVisualComparisonSchema,{target:"draft-7"});

/** Optional source capability. A PDF page is evidence, never an inferred engineering quantity. */
export const PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL: RegisteredToolDescriptor = {
  name: "agent.inspect_drawing_document",
  permission: "read",
  category: "document",
  toolboxId: "platform.agent-studio",
  description: "Read an authorized project PDF drawing by fileId and its expected raw-file SHA256. Inspect, render, index, query and search full native evidence without a visual model. Analyze a sealed native index into a bounded regional review map distinguishing glyph text, affine raster footprints, unmapped text and possible outlined content without authorizing OCR. Metadata independently reports repair/password state, bounded page annotation types including links/widgets, and actual default optional-content state; metadata does not prove native-paint assignment or layer toggling. Measure explicit native segments or manually grouped instances with source-bound checked calibration, and compare two independently authorized sealed native indices with explicit sheet pairing and alignment. Native compare optionally accepts compact_unaligned_refs_v1 only for explicit unaligned record enumeration without manual record pairs; it preserves bounded full-source scanning and returns unpaired candidates. The separate compact_aligned_signatures_v1 profile requires confirmed manual sheet pairing and affine alignment, permits explicit one-to-one manual record pairs, and preserves the existing unique native-evidence matching policy and fixed budgets. Measurement and revision outputs are candidates for human review; neither grants engineering approval. Raster or outlined text may use a separately authorized, language-qualified ROI OCR capability; parser/sample limits never authorize that fallback.",
  inputSchema: {
    type: "object",
    required: ["fileId", "expectedSourceSha256"],
    allOf: [{
      if: {properties: {operation: {const: "search_matches"}}, required: ["operation"]},
      then: {required: ["indexResultId", "indexResultSha256", "text"], properties: {
        pageNumber: {default: 1}, limit: {maximum: 128, default: 64}, scanRecords: {default: 2048}
      }},
      else: {if: {properties: {operation: {enum: ["query", "search"]}}, required: ["operation"]},
        then: {properties: {limit: {default: 256}}}}
    }, {if: {properties: {operation: {const: "analyze"}}, required: ["operation"]},
      then: {required: ["indexResultId", "indexResultSha256", "expectedPageFingerprint"]}},
    {if: {required: ["nativePath"]}, then: {required: ["operation", "indexResultId", "indexResultSha256"], properties: {operation: {const: "query"}}}}],
    properties: {
      operation: {type: "string", enum: ["inspect", "page", "metadata", "index", "query", "search", "search_matches", "analyze", "measure", "compare", "compare_visual"], default: "inspect"},
      sourceResourceId: {type: "string", minLength: 1, maxLength: 200},
      fileId: {type: "string", minLength: 1, maxLength: 200},
      expectedSourceSha256: {type: "string", pattern: "^[a-f0-9]{64}$"},
      pageNumber: {type: "integer", minimum: 1, maximum: 500},
      rotation: {type: "integer", enum: [0, 90, 180, 270], default: 0},
      pageStart: {type: "integer", minimum: 1, maximum: 500, default: 1},
      pageLimit: {type: "integer", minimum: 1, maximum: 50, default: 50},
      indexResultId: {type: "string", minLength: 36, maxLength: 36},
      indexResultSha256: {type: "string", pattern: "^[a-f0-9]{64}$"},
      expectedPageFingerprint: {type: "string", pattern: "^[a-f0-9]{64}$", description: "Canonical native page fingerprint; required for analyze, optional for search_matches. Extra view rotation does not change this binding."},
      gridColumns: {type: "integer", minimum: 1, maximum: 8, default: 6, description: "analyze only: regional grid columns; at most 64 cells."},
      gridRows: {type: "integer", minimum: 1, maximum: 8, default: 6, description: "analyze only: regional grid rows. Analysis reads existing sealed chunks and never invokes a model."},
      kinds: {type: "array", items: {type: "string", enum: ["vector", "text", "image", "clip", "context"]}, minItems: 1, maxItems: 5},
      bounds: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4},
      layer: {type: "string", maxLength: 512}, text: {type: "string", minLength: 1, maxLength: 256},
      limit: {type: "integer", minimum: 1, maximum: 512, description: "query/search: at most 512 records, default 256. search_matches: at most 128 matches, default 64."},
      searchMode: {type:"string",enum:["sealed_text_directory_v1"],description:"search_matches only. Explicit qualified producer-sealed native text-directory mode with an independent result schema and cursor binding. Omit for the unchanged legacy scan protocol; never reinterpret a cursor across modes."},
      scanRecords: {type: "integer", minimum: 1, maximum: 8192, description: "search_matches only: soft native-record scan window, default 2048. Complete native lines are atomic and may exceed the window by at most 511 records. An empty window with a cursor is a continuation."},
      cursor: {type: "string", maxLength: 2048},
      nativePath: {...nativePathSchema, description: "query only: explicit original vector id and ordinal from this sealed index. Returns a separate bounded nativePath sidecar; ordinary query records, filters and cursor remain unchanged. Complete proves qualified path membership and required contexts within fixed limits. It does not prove whole-page coverage, a PDF close operator, final paint visibility or engineering quantities."},
      measurement: {...measurementSchema,description: "Canonical source/index/frame binding for length, area or manual grouped count. Length and area need two independent known native distances and an explicit uniform-scale assumption. Record references are sealed native id+ordinal locators. The nested source/index binding must match the outer request exactly. No approval or physical component classification is inferred."},
      comparison: {oneOf:[comparisonSchema,visualComparisonSchema],description: "compare: sealed native geometry/text/style differences with explicit sheet/alignment selection. compare_visual: mode=visual, the same two independently sealed page references, confirmed manual sheet pair and nonsingular affine alignment; render the original PDFs to detect bounded raster/outlined/vector pixel differences. Pixel tolerance, registration tolerance and small-region suppression are explicit. Red is removed ink, green added ink, purple both. Neither mode proves engineering changes or quantities."}
    }
  },
  outputHint: "kind drawing_document; source.sourceSha256 is the raw PDF SHA. Page coordinateFrame/pageFingerprint identifies page, effective rotation and crop. Index manifests and compressed native chunks are sealed artifacts. Query/search records carry stable native IDs. An explicit query nativePath sidecar separately reports complete qualified path membership and required contexts, or an unavailable code. Its original-index binding and all-kind bookends are independent of the ordinary filtered query window; loadedPageComplete and sourceClosureProved remain false. search_matches returns textMatches.matches with same-native-line decoded UTF-16 source ranges and native glyph bbox evidence; it does not return quads, clipping visibility, operator/byte/CID/GID offsets or inferred reading order. textMatches.pageComplete and scan continuation remain distinct from index coverage. Rendered pages remain binary PNG artifacts. quantityEligible=false; optional visual fallbacks require actual missing native information."
};
