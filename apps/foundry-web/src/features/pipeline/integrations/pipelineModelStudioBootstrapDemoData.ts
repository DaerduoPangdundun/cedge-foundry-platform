import type { PipelineLocalFilePreview } from "../core/pipelineTypes";

export const cropInferenceColumns: PipelineLocalFilePreview["columns"] = [
  { key: "field_id", label: "field_id", type: "String" },
  { key: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "Double" },
  { key: "seed_variety_yield_score", label: "seed_variety_yield_score", type: "Integer" },
  { key: "fertilizer_rate_lbs_per_acre", label: "fertilizer_rate_lbs_per_acre", type: "Integer" },
  { key: "total_precip_inches", label: "total_precip_inches", type: "Double" },
  { key: "irrigation_hours", label: "irrigation_hours", type: "Integer" },
  { key: "growing_degree_days", label: "growing_degree_days", type: "Integer" },
  { key: "soil_organic_matter_pct", label: "soil_organic_matter_pct", type: "Double" },
];

const cropModelOutputReferenceRows = [
  ["FLD-01001", "27.6", "133", "182", "3", "14.5", "3032", "3.66", "165.33917236328125"],
  ["FLD-01002", "55.2", "12", "115", "8", "23.1", "2107", "2.43", "128.17613220214844"],
  ["FLD-01003", "31.4", "95", "123", "1", "22.8", "2173", "4.59", "136.80963134765625"],
  ["FLD-01004", "59.1", "3", "90", "6", "29.4", "2904", "1.78", "134.77429199218750"],
  ["FLD-01005", "47.8", "74", "208", "2", "22.1", "2178", "3.48", "150.53973388671875"],
  ["FLD-01006", "41.8", "104", "211", "2", "19.6", "2372", "4.09", "165.20918273925780"],
  ["FLD-01007", "57.1", "85", "216", "7", "15.5", "2516", "3.56", "175.42199707031250"],
  ["FLD-01008", "49.4", "83", "132", "8", "19.5", "2488", "2.93", "162.52670288085938"],
  ["FLD-01009", "44.9", "80", "169", "7", "21.9", "2846", "3.66", "179.27355957031250"],
  ["FLD-01010", "46.9", "89", "135", "5", "30.8", "2647", "2.11", "166.30509948730470"]
];

const cropInferenceReferenceRows = cropModelOutputReferenceRows.map((row) => [
  row[0],
  row[1],
  row[4],
  row[3],
  row[5],
  row[2],
  row[6],
  row[7]
]);

const generatedCropInferenceRows = Array.from({ length: 100 }, (_, index) => {
  const fieldNumber = String(1001 + index).padStart(5, "0");
  const fertilizerRate = 90 + ((index * 13) % 120);
  const growingDegreeDays = 2030 + ((index * 97) % 1150);
  const irrigationHours = 3 + ((index * 11) % 140);
  const seedScore = 1 + (index % 9);
  const soilNitrogen = (24.2 + ((index * 37) % 360) / 10).toFixed(1);
  const soilOrganicMatter = (2.4 + ((index * 17) % 24) / 10).toFixed(1);
  const totalPrecip = (9.4 + ((index * 23) % 165) / 10).toFixed(1);
  return [
    `FLD-${fieldNumber}`,
    soilNitrogen,
    String(seedScore),
    String(fertilizerRate),
    totalPrecip,
    String(irrigationHours),
    String(growingDegreeDays),
    soilOrganicMatter
  ];
});

export const cropInferenceRows = generatedCropInferenceRows.map((row, index) => cropInferenceReferenceRows[index] ?? row);

export const cropModelOutputColumns: PipelineLocalFilePreview["columns"] = [
  { key: "field_id", label: "field_id", type: "String" },
  { key: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "Double" },
  { key: "irrigation_hours", label: "irrigation_hours", type: "Integer" },
  { key: "fertilizer_rate_lbs_per_acre", label: "fertilizer_rate_lbs_per_acre", type: "Integer" },
  { key: "seed_variety_yield_score", label: "seed_variety_yield_score", type: "Integer" },
  { key: "total_precip_inches", label: "total_precip_inches", type: "Double" },
  { key: "growing_degree_days", label: "growing_degree_days", type: "Integer" },
  { key: "soil_organic_matter_pct", label: "soil_organic_matter_pct", type: "Double" },
  { key: "yield_bu_per_acre", label: "yield_bu_per_acre", type: "Double" }
];

export const cropModelOutputRows = cropInferenceRows.map((row, index) => [
  ...(cropModelOutputReferenceRows[index] ?? [
    row[0],
    row[1],
    row[5],
    row[3],
    row[2],
    row[4],
    row[6],
    row[7],
    (132 + ((index * 19) % 780) / 10).toFixed(1)
  ])
]);

export const modelMissingParameterIds = [
  "field_id",
  "irrigation_hours",
  "fertilizer_rate_lbs_per_acre",
  "total_precip_inches",
  "growing_degree_days",
  "soil_organic_matter_pct",
  "soil_nitrogen_ppm",
  "seed_variety_yield_score"
];
