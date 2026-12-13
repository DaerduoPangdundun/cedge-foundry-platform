import type { CadExtrudedMetadataEvidence } from "./bridge_dwg_extruded_metadata.js";

export interface CadExtrudedSourceCatalog {
  readonly schemaVersion:"cad-dwg-extruded-metadata-source-v1";
  readonly scope:"indexed_objects";
  readonly sceneComplete:false;
  readonly quantityEligible:false;
  readonly pins:CadExtrudedMetadataEvidence["pins"];
  readonly surfaceProofSha256:string;
  readonly authoringProofSha256:string;
  /** Original canonical JSONL, including unknown body bits and binary64 hex.
   * Native consumers must validate these bytes rather than trust a JSON
   * reserialization of derived floating point values (which loses -0). */
  readonly proofJsonl:string;
}
