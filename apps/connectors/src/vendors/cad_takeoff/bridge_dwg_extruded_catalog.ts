import {createHash} from "node:crypto";
import type {LibreDwgCatalogRecords,LibreDwgClassCatalog} from "./bridge_dwg_catalog_types.js";
import type {CadSurfaceSabEvidence} from "./bridge_dwg_surface_sab.js";
import {createCadStorageDiagnosedOriginalSurfaceCatalog} from "./bridge_dwg_surface_catalog.js";
import {cadExtrudedMetadataSourceProof,type CadExtrudedMetadataEvidence} from "./bridge_dwg_extruded_metadata.js";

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

/** Kept separate until a qualified native consumer supports v32. */
export type CadExtrudedClassCatalog=Omit<LibreDwgClassCatalog,"schemaVersion"> & {
  schemaVersion:"cad-libredwg-class-catalog-v32";
  sourceExtrudedMetadata:Readonly<CadExtrudedSourceCatalog>;
};

export function createCadExtrudedSourceClassCatalog(records:LibreDwgCatalogRecords,
  surface:Readonly<CadSurfaceSabEvidence>,authoring:Readonly<CadExtrudedMetadataEvidence>,
  canonicalDxfSha256:string):CadExtrudedClassCatalog{
  const proofJsonl=cadExtrudedMetadataSourceProof(authoring,surface);
  const catalog=createCadStorageDiagnosedOriginalSurfaceCatalog(records,surface,canonicalDxfSha256);
  if(authoring.pins!==surface.pins||authoring.surfaceProofSha256!==surface.surfaceProofSha256||
      createHash("sha256").update(proofJsonl,"utf8").digest("hex")!==authoring.authoringProofSha256)
    throw new Error("DWG extruded catalog source proof differs");
  const sourceExtrudedMetadata:Readonly<CadExtrudedSourceCatalog>=Object.freeze({
    schemaVersion:"cad-dwg-extruded-metadata-source-v1",scope:"indexed_objects",
    sceneComplete:false,quantityEligible:false,pins:authoring.pins,
    surfaceProofSha256:authoring.surfaceProofSha256,
    authoringProofSha256:authoring.authoringProofSha256,proofJsonl
  });
  return {...catalog,schemaVersion:"cad-libredwg-class-catalog-v32",sourceExtrudedMetadata};
}
