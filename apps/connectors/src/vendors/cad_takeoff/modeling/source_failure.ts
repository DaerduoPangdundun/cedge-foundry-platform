import {BuildingModelError} from './contract.js';

/** Classify the native source restriction without projecting or repairing its XYZ. */
export function rethrowCadSourceModelFailure(error:unknown):never{
 if(error instanceof BuildingModelError&&error.code==='cad_model_invalid'&&error.message==='Source CIRCLE requires a horizontal OCS plane')
  throw new BuildingModelError('cad_model_source_unsupported','Source circles require an original horizontal CIRCLE plane.',422);
 if(error instanceof BuildingModelError&&error.code==='cad_model_invalid'&&[
  'Source profile requires a closed LWPOLYLINE','Source profile requires 3 to 256 vertices',
  'Source profile contains curved edges','Source profile requires zero-width edges','Source profile requires a horizontal OCS plane',
 ].includes(error.message)){
  throw new BuildingModelError('cad_model_source_unsupported','Source profiles require closed, horizontal, straight-edged, zero-width LWPOLYLINE boundaries with 3 to 256 vertices.',422);
 }
 if(error instanceof BuildingModelError&&error.code==='cad_model_invalid'&&
   error.message==='Sloping source LINE cannot define a vertical wall in this model version'){
  throw new BuildingModelError('cad_model_source_unsupported',
   'A selected source LINE has different endpoint elevations and cannot define a vertical wall.',422);
 }
 throw error;
}
