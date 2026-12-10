import {cadDenied} from './cad_source.js';

const GB_CODE = /^(GB(?:[ \t]*\/[ \t]*T)?)[ \t]*([0-9]{4,6})[ \t]*[-‐‑‒–—−][ \t]*([0-9]{4})$/iu;
const DASHES = ['-', '‐', '‑', '‒', '–', '—', '−', '－', ' - ', ' — '];

// These are exact, standalone text alternatives, not a fuzzy text search or a
// statement about the effective edition or the applicability of a standard.
export function cadTextStandardCodeFilters(filters: Record<string,string|string[]>): Record<string,string|string[]> {
  if (!Object.hasOwn(filters, 'standardCode')) return filters;
  const {standardCode, ...nativeFilters} = filters;
  const code = typeof standardCode === 'string' ? GB_CODE.exec(standardCode.normalize('NFKC').trim()) : null;
  if (!code || Object.hasOwn(nativeFilters, 'plainText')) {
    return cadDenied('CAD standardCode requires one complete GB or GB/T number and year (for example GB 50243-2016), without plainText.', 400);
  }
  const family = code[1]!.replace(/[ \t]/gu, '').toUpperCase();
  return {...nativeFilters, plainText: ['', ' '].flatMap(space => DASHES.map(dash => `${family}${space}${code[2]}${dash}${code[3]}`))};
}
