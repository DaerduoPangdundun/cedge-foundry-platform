export type CalculationUnitDimension =
  | "angle"
  | "length"
  | "mass"
  | "pressure"
  | "speed"
  | "temperature";

export type CalculationUnitConversionResult =
  | { ok: true; value: number; dimension: CalculationUnitDimension }
  | { ok: false; error: string };

type LinearUnit = {
  dimension: Exclude<CalculationUnitDimension, "temperature">;
  scaleToBase: number;
};

const LINEAR_UNITS = new Map<string, LinearUnit>([
  ["degree", { dimension: "angle", scaleToBase: Math.PI / 180 }],
  ["rad", { dimension: "angle", scaleToBase: 1 }],
  ["m", { dimension: "length", scaleToBase: 1 }],
  ["km", { dimension: "length", scaleToBase: 1_000 }],
  ["nm", { dimension: "length", scaleToBase: 1_852 }],
  ["mi", { dimension: "length", scaleToBase: 1_609.344 }],
  ["kg", { dimension: "mass", scaleToBase: 1 }],
  ["t", { dimension: "mass", scaleToBase: 1_000 }],
  ["lb", { dimension: "mass", scaleToBase: 0.45359237 }],
  ["pa", { dimension: "pressure", scaleToBase: 1 }],
  ["hpa", { dimension: "pressure", scaleToBase: 100 }],
  ["kpa", { dimension: "pressure", scaleToBase: 1_000 }],
  ["m/s", { dimension: "speed", scaleToBase: 1 }],
  ["km/h", { dimension: "speed", scaleToBase: 1 / 3.6 }],
  ["kn", { dimension: "speed", scaleToBase: 1_852 / 3_600 }],
  ["mph", { dimension: "speed", scaleToBase: 1_609.344 / 3_600 }]
]);

const UNIT_ALIASES = new Map<string, string>([
  ["°", "degree"],
  ["deg", "degree"],
  ["degrees", "degree"],
  ["radian", "rad"],
  ["radians", "rad"],
  ["meter", "m"],
  ["meters", "m"],
  ["metre", "m"],
  ["metres", "m"],
  ["kilometer", "km"],
  ["kilometers", "km"],
  ["kilometre", "km"],
  ["kilometres", "km"],
  ["nauticalmile", "nm"],
  ["nauticalmiles", "nm"],
  ["kilogram", "kg"],
  ["kilograms", "kg"],
  ["tonne", "t"],
  ["tonnes", "t"],
  ["metricton", "t"],
  ["metrictons", "t"],
  ["knot", "kn"],
  ["knots", "kn"],
  ["kph", "km/h"],
  ["kmh", "km/h"],
  ["mps", "m/s"],
  ["ms-1", "m/s"],
  ["pascal", "pa"],
  ["pascals", "pa"],
  ["celsius", "c"],
  ["°c", "c"],
  ["fahrenheit", "f"],
  ["°f", "f"],
  ["kelvin", "k"]
]);

export function convertCalculationUnit(
  value: number,
  fromUnit: string,
  toUnit: string
): CalculationUnitConversionResult {
  if (!Number.isFinite(value)) return { ok: false, error: "Unit conversion value must be finite." };
  const from = normalizeCalculationUnit(fromUnit);
  const to = normalizeCalculationUnit(toUnit);
  if (!from || !to) {
    return { ok: false, error: `Unsupported calculation unit conversion: ${fromUnit} to ${toUnit}.` };
  }
  if (temperatureUnit(from) || temperatureUnit(to)) {
    if (!temperatureUnit(from) || !temperatureUnit(to)) {
      return { ok: false, error: `Cannot convert between incompatible units: ${fromUnit} and ${toUnit}.` };
    }
    return {
      ok: true,
      value: fromKelvin(toKelvin(value, from), to),
      dimension: "temperature"
    };
  }
  const fromDefinition = LINEAR_UNITS.get(from);
  const toDefinition = LINEAR_UNITS.get(to);
  if (!fromDefinition || !toDefinition || fromDefinition.dimension !== toDefinition.dimension) {
    return { ok: false, error: `Cannot convert between incompatible units: ${fromUnit} and ${toUnit}.` };
  }
  return {
    ok: true,
    value: value * fromDefinition.scaleToBase / toDefinition.scaleToBase,
    dimension: fromDefinition.dimension
  };
}

export function normalizeCalculationUnit(unit: string): string | null {
  const compact = unit.trim().toLowerCase().replaceAll(" ", "");
  if (!compact) return null;
  const normalized = UNIT_ALIASES.get(compact) ?? compact;
  return LINEAR_UNITS.has(normalized) || temperatureUnit(normalized)
    ? normalized
    : null;
}

function temperatureUnit(unit: string): unit is "c" | "f" | "k" {
  return unit === "c" || unit === "f" || unit === "k";
}

function toKelvin(value: number, unit: "c" | "f" | "k"): number {
  if (unit === "c") return value + 273.15;
  if (unit === "f") return (value - 32) * 5 / 9 + 273.15;
  return value;
}

function fromKelvin(value: number, unit: "c" | "f" | "k"): number {
  if (unit === "c") return value - 273.15;
  if (unit === "f") return (value - 273.15) * 9 / 5 + 32;
  return value;
}
