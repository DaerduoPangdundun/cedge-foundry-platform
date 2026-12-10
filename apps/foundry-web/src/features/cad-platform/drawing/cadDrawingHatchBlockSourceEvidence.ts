import type {LoadCadMcpEntityGeometryEvidenceInput} from '../native/cadMcpEntityGeometryEvidence';
import {loadCadDrawingPlanarBlockSourceEvidence} from './cadDrawingPlanarBlockSourceEvidence';

export type {CadDrawingSourceBlockHatchEvidence} from './cadDrawingPlanarBlockSourceEvidence';

/** The existing HATCH entry retains its typed result while sharing the bounded
 * native identity and geometry hydration implementation. */
export async function loadCadDrawingHatchBlockSourceEvidence(input: LoadCadMcpEntityGeometryEvidenceInput) {
  const binding = input.binding;
  if (!Number.isFinite(binding.scaleToMetres) || binding.scaleToMetres <= 0 || !Number.isInteger(binding.unitsCode)
    || binding.unitsCode < 1 || binding.unitsCode > 24 || !['insunits', 'project_default', 'project_source_override'].includes(binding.unitSource)) throw Error('Invalid source HATCH unit binding');
  if ((input.entityType ?? 'HATCH') !== 'HATCH' || input.requests.some(request => (request.entityType ?? 'HATCH') !== 'HATCH')) throw Error('Source HATCH requests must identify HATCH definitions');
  const result = await loadCadDrawingPlanarBlockSourceEvidence(input);
  return Object.freeze({evidenceBytes: result.evidenceBytes, hatches: result.hatches, unsupported: result.hatchUnsupported});
}
