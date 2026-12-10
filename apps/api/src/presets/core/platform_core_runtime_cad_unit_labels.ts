// Labels for the declaration codes supported by native declared_meters_per_unit.
// This is presentation only: never select, infer or override a conversion here.
const LABELS: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  "1": ["inch", "in"], "2": ["foot", "ft"], "3": ["mile", "mi"],
  "4": ["millimetre", "mm"], "5": ["centimetre", "cm"], "6": ["metre", "m"],
  "7": ["kilometre", "km"], "8": ["microinch", "µin"], "9": ["mil", "mil"],
  "10": ["yard", "yd"], "11": ["angstrom", "Å"], "12": ["nanometre", "nm"],
  "13": ["micrometre", "µm"], "14": ["decimetre", "dm"], "15": ["decametre", "dam"],
  "16": ["hectometre", "hm"], "17": ["gigametre", "Gm"], "18": ["astronomical unit", "au"],
  "19": ["light year", "ly"], "20": ["parsec", "pc"], "21": ["US survey foot", "ft (US survey)"],
  "22": ["US survey inch", "in (US survey)"], "23": ["US survey yard", "yd (US survey)"],
  "24": ["US survey mile", "mi (US survey)"]
});

export function cadDeclaredUnitLabel(code: unknown): {name: string; symbol: string; basis: string} | null {
  const key = typeof code === "string" ? code : typeof code === "number" && Number.isSafeInteger(code) ? String(code) : "";
  const value = Object.hasOwn(LABELS, key) ? LABELS[key] : undefined;
  return value ? {name: value[0], symbol: value[1], basis: "source_units_code_only_not_resolved_scale_or_calibration"} : null;
}
