

import type { DataConnectionMirrorProjectionResult } from "./mirror_projection.js";

export function emptyMirrorProjectionResult(): DataConnectionMirrorProjectionResult {
  return {
    mirrorRuns: [],
    rowEvents: [],
    ontologyDefinitions: [],
    summary: {
      mirrorRuns: 0,
      rowEvents: 0,
      ontologyDefinitions: 0,
      rowsMirrored: 0,
      bytesMirrored: 0
    }
  };
}
